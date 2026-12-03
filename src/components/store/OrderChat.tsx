import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  FiArrowLeft,
  FiCheck,
  FiLock,
  FiMessageCircle,
  FiSend,
  FiShoppingBag,
  FiUser,
  FiX,
} from 'react-icons/fi';
import { commerceFetch, CommerceError } from '../../lib/commerce/client';
import { buildMediaUrl } from '../../lib/constants';

type Message = { id: string; sender_id: string; body: string; created_at: string };
type Page = { messages: Message[]; viewer_id: string; next_cursor: string | null };
type Notice = { id: string; read_at: string | null };

interface OrderChatProps {
  orderId: string;
  peerName?: string;
  /** 'B2B' muestra logo de tienda (o ícono tienda); 'B2C' muestra ícono de comprador */
  peerRole?: 'B2B' | 'B2C';
  peerLogoUrl?: string | null;
}

const jsonHeaders = { 'Content-Type': 'application/json' };

function formatDayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(date, today)) return 'Hoy';
  if (sameDay(date, yesterday)) return 'Ayer';
  return date.toLocaleDateString('es-BO', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' });
}

export function OrderChat({
  orderId,
  peerName = 'Participante del pedido',
  peerRole = 'B2C',
  peerLogoUrl = null,
}: OrderChatProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const pageRef = useRef<Page | null>(null);
  const [history, setHistory] = useState<Message[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [logoBroken, setLogoBroken] = useState(false);

  const pending = useRef<{ text: string; id: string } | null>(null);
  const request = useRef(false);
  const refreshRef = useRef<() => Promise<void>>(async () => { });
  const bottomRef = useRef<HTMLLIElement>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const [viewportStyle, setViewportStyle] = useState<CSSProperties | undefined>(undefined);

  // En móvil, sincronizar el modal con el área visible real sobre el teclado (efecto WhatsApp)
  useEffect(() => {
    if (!isOpen) {
      setViewportStyle(undefined);
      return;
    }

    const vv = window.visualViewport;
    if (!vv) return;

    const syncViewport = () => {
      if (window.innerWidth >= 640) {
        setViewportStyle(undefined);
        return;
      }
      setViewportStyle({
        height: `${vv.height}px`,
        top: `${vv.offsetTop}px`,
      });
      requestAnimationFrame(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      });
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);

    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, [isOpen]);

  const resolvedLogo = useMemo(() => {
    if (peerRole !== 'B2B' || !peerLogoUrl || logoBroken) return null;
    return peerLogoUrl.startsWith('http') ? peerLogoUrl : buildMediaUrl(peerLogoUrl) ?? null;
  }, [peerRole, peerLogoUrl, logoBroken]);

  async function openModal() {
    setIsOpen(true);
    if (chatId || request.current) return;
    request.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await commerceFetch<{ id: string }>('/api/chat/conversations', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ order_id: orderId }),
      });
      setChatId(result.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Chat no disponible');
    } finally {
      request.current = false;
      setBusy(false);
    }
  }

  function closeModal() {
    setIsOpen(false);
    setOnline(false);
  }

  // Cerrar con Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Bloquear scroll del documento mientras el modal está abierto
  useEffect(() => {
    if (!isOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isOpen]);

  // Conexión SSE y refresco: SOLO activa mientras el modal está abierto
  useEffect(() => {
    if (!isOpen || !chatId) return;
    const controller = new AbortController();
    let reading = false;
    const endpoint = `/api/chat/conversations/${chatId}`;
    const events = new EventSource(`${endpoint}/events`);

    async function refresh() {
      if (reading || controller.signal.aborted) return;
      reading = true;
      try {
        const result = await commerceFetch<Page>(`${endpoint}/messages`, { signal: controller.signal });
        if (!controller.signal.aborted) {
          const previousPage = pageRef.current;
          if (previousPage?.messages?.length) {
            setHistory((prev) => [
              ...new Map([...prev, ...previousPage.messages].map((m) => [m.id, m])).values(),
            ]);
          }
          pageRef.current = result;
          setPage(result);
          setError('');
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          if (failure instanceof CommerceError && [401, 403, 404].includes(failure.status)) {
            pageRef.current = null;
            setPage(null);
            setHistory([]);
            setCursor(null);
            events.close();
            setOnline(false);
          }
          setError(failure instanceof Error ? failure.message : 'Historial no disponible');
        }
      } finally {
        reading = false;
      }
    }

    refreshRef.current = refresh;
    events.onopen = () => {
      if (!controller.signal.aborted) {
        setOnline(true);
        void refresh();
      }
    };
    events.onerror = () => {
      if (!controller.signal.aborted) {
        setOnline(false);
      }
    };
    events.addEventListener('refresh', () => void refresh());
    void refresh();

    return () => {
      controller.abort();
      events.close();
      setOnline(false);
      refreshRef.current = async () => { };
    };
  }, [isOpen, chatId]);

  // Notificaciones solo cuando el modal está abierto
  useEffect(() => {
    if (!isOpen || !chatId || !page) return;
    const controller = new AbortController();
    commerceFetch<Notice[]>(`/api/chat/notifications?conversation_id=${chatId}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setNotices(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotices([]);
      });
    return () => controller.abort();
  }, [isOpen, chatId, page]);

  async function loadOlder() {
    const next = cursor ?? page?.next_cursor;
    if (!next || !chatId || request.current) return;
    request.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await commerceFetch<Page>(
        `/api/chat/conversations/${chatId}/messages?cursor=${encodeURIComponent(next)}`
      );
      setHistory((prev) => [
        ...new Map([...prev, ...result.messages].map((m) => [m.id, m])).values(),
      ]);
      setCursor(result.next_cursor ?? '');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Historial no disponible');
    } finally {
      request.current = false;
      setBusy(false);
    }
  }

  async function sendMessage() {
    if (!chatId || !text.trim() || request.current) return;
    request.current = true;
    const content = text.trim();
    if (pending.current?.text !== content) {
      pending.current = { text: content, id: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    try {
      await commerceFetch(`/api/chat/conversations/${chatId}/messages`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ client_message_id: pending.current.id, text: content }),
      });
      pending.current = null;
      setText('');
      await refreshRef.current();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo enviar el mensaje');
    } finally {
      request.current = false;
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage();
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!busy && page && text.trim()) {
        void sendMessage();
      }
    }
  }

  async function markRead(id: string) {
    if (request.current) return;
    request.current = true;
    setBusy(true);
    try {
      await commerceFetch(`/api/chat/notifications/${id}/read`, { method: 'PATCH' });
      setNotices((prev) => prev.filter((n) => n.id !== id));
    } catch {
      // silencioso
    } finally {
      request.current = false;
      setBusy(false);
    }
  }

  const messages = useMemo(
    () =>
      [...new Map([...history, ...(page?.messages ?? [])].map((m) => [m.id, m])).values()].sort(
        (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id)
      ),
    [history, page]
  );

  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [lastId, isOpen]);

  const unread = page ? notices.filter((n) => !n.read_at) : [];

  return (
    <>
      {/* Botón compacto en la tarjeta del pedido */}
      <button
        type="button"
        onClick={() => void openModal()}
        className="w-full rounded-xl border border-slate-200 bg-white hover:bg-sky-50/70 hover:border-sky-300 px-3.5 py-2.5 text-xs font-semibold text-slate-800 shadow-xs transition-all flex items-center justify-between gap-2 cursor-pointer"
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-full bg-gradient-to-br from-sky-500 to-teal-500 text-white flex items-center justify-center shrink-0">
            <FiMessageCircle className="w-3.5 h-3.5" />
          </span>
          <span className="truncate">Chat con {peerName}</span>
        </span>
        <span className="text-[11px] font-bold text-sky-600 shrink-0">Abrir →</span>
      </button>

      {/* Modal estilo WhatsApp móvil */}
      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Chat con ${peerName}`}
            onClick={closeModal}
            style={viewportStyle}
            className="fixed inset-x-0 top-0 h-dvh sm:inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-hidden overscroll-none animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full h-full sm:max-w-md sm:h-[88dvh] sm:max-h-[700px] rounded-none sm:rounded-3xl overflow-hidden bg-white shadow-2xl sm:border sm:border-slate-200/80 flex flex-col"
            >
              {/* Header estilo WhatsApp */}
              <header className="bg-gradient-to-r from-sky-600 via-cyan-600 to-teal-600 text-white px-3.5 py-3 flex items-center gap-3 shrink-0 shadow-sm">
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Cerrar chat"
                  className="p-1.5 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <FiArrowLeft className="w-5 h-5" />
                </button>

                {/* Avatar: logo B2B o ícono comprador B2C */}
                <div className="w-10 h-10 rounded-full bg-white/95 border-2 border-white/60 overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
                  {resolvedLogo ? (
                    <img
                      src={resolvedLogo}
                      alt={peerName}
                      onError={() => setLogoBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : peerRole === 'B2B' ? (
                    <FiShoppingBag className="w-5 h-5 text-sky-600" />
                  ) : (
                    <FiUser className="w-5 h-5 text-sky-600" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold leading-tight truncate text-white">{peerName}</h3>
                  <div className="flex items-center gap-1.5 text-[11px] text-white/85 mt-0.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${online ? 'bg-emerald-300' : 'bg-amber-300 animate-pulse'
                        }`}
                    />
                    <span className="truncate">
                      Pedido #{orderId.slice(0, 8).toUpperCase()} · {online ? 'En línea' : 'Conectando…'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Cerrar ventana"
                  className="p-1.5 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <FiX className="w-4 h-4" />
                </button>
              </header>

              {/* Barra de avisos sin leer o errores */}
              {unread.length > 0 && (
                <div className="bg-sky-50 border-b border-sky-200 px-3.5 py-1.5 flex items-center justify-between text-[11px] text-sky-800 shrink-0">
                  <span>Tienes {unread.length} aviso(s) sin leer</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void markRead(unread[0].id)}
                    className="font-bold underline hover:text-sky-950 cursor-pointer"
                  >
                    Marcar leído
                  </button>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="bg-red-50 border-b border-red-200 px-3.5 py-2 text-xs text-red-700 font-medium shrink-0"
                >
                  {error}
                </div>
              )}

              {/* Lienzo de mensajes */}
              <div
                ref={listRef}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-4 space-y-2.5"
                style={{
                  backgroundColor: '#eef4fa',
                  backgroundImage:
                    'radial-gradient(rgba(2, 132, 199, 0.07) 1px, transparent 1px)',
                  backgroundSize: '18px 18px',
                }}
              >
                {/* Aviso de privacidad tipo WhatsApp */}
                <div className="mx-auto max-w-[92%] rounded-xl bg-amber-50/95 border border-amber-200/80 px-3 py-1.5 text-[11px] text-amber-900 text-center flex items-center justify-center gap-1.5 shadow-2xs">
                  <FiLock className="w-3 h-3 shrink-0 text-amber-600" />
                  <span>Evita compartir PIN, códigos QR o datos bancarios en este chat.</span>
                </div>

                {(cursor ?? page?.next_cursor) && (
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void loadOlder()}
                      className="px-3 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 shadow-2xs cursor-pointer disabled:opacity-50"
                    >
                      Cargar mensajes anteriores
                    </button>
                  </div>
                )}

                {!page && !error && (
                  <p role="status" className="py-10 text-center text-xs text-slate-500">
                    Cargando conversación…
                  </p>
                )}

                {page && messages.length === 0 && (
                  <p className="py-10 text-center text-xs text-slate-500">
                    Aún no hay mensajes. Escribe para coordinar tu pedido.
                  </p>
                )}

                <ul aria-label="Mensajes" className="space-y-1.5">
                  {messages.map((message, index) => {
                    const isMine = message.sender_id === page?.viewer_id;
                    const currentDay = formatDayLabel(message.created_at);
                    const prevDay = index > 0 ? formatDayLabel(messages[index - 1].created_at) : null;
                    const showDayDivider = currentDay !== prevDay;

                    return (
                      <li key={message.id} className="space-y-1.5">
                        {showDayDivider && (
                          <div className="flex justify-center my-2">
                            <span className="px-3 py-0.5 rounded-full bg-white/90 border border-slate-200/80 text-[10px] font-semibold text-slate-500 shadow-2xs">
                              {currentDay}
                            </span>
                          </div>
                        )}

                        <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`relative max-w-[82%] px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words shadow-xs ${isMine
                              ? 'bg-gradient-to-br from-sky-500 to-cyan-600 text-white rounded-2xl rounded-tr-sm'
                              : 'bg-white text-slate-800 border border-slate-200/80 rounded-2xl rounded-tl-sm'
                              }`}
                          >
                            <p>{message.body}</p>
                            <div
                              className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${isMine ? 'text-white/80' : 'text-slate-400'
                                }`}
                            >
                              <time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
                              {isMine && <FiCheck className="w-3 h-3" />}
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                  <li ref={bottomRef} aria-hidden="true" />
                </ul>
              </div>

              {/* Footer estilo WhatsApp: input pill + botón circular de envío */}
              <form
                onSubmit={handleSubmit}
                className="bg-slate-100/95 border-t border-slate-200 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] flex items-end gap-2 shrink-0"
              >
                <div className="flex-1 bg-white border border-slate-200 rounded-3xl px-4 py-2 shadow-2xs focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-500/15 transition-all">
                  <textarea
                    rows={1}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={handleTextareaKeyDown}
                    maxLength={1500}
                    placeholder="Escribe un mensaje..."
                    aria-label="Escribe un mensaje"
                    className="block w-full max-h-24 resize-none bg-transparent text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none leading-5"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || !page || !text.trim()}
                  aria-label="Enviar mensaje"
                  title="Enviar"
                  className="w-11 h-11 rounded-full bg-gradient-to-br from-sky-500 to-teal-500 hover:brightness-105 active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md shadow-sky-500/25 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <FiSend className="w-4 h-4 translate-x-[-1px]" />
                </button>
              </form>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}