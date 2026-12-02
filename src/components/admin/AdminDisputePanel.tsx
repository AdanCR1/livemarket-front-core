import { useEffect, useState } from 'react';
import { LiveTraceMap } from '../delivery/LiveTraceMap';
import {
  FiShield,
  FiRefreshCw,
  FiAlertCircle,
  FiCheckCircle,
  FiRotateCcw,
  FiMapPin,
  FiMessageSquare,
  FiDollarSign,
  FiCalendar,
} from 'react-icons/fi';
import { commerceFetch } from '../../lib/commerce/client';
import { formatBOB } from '../../lib/types/commerce';

type DisputeRecord = {
  id: string;
  source?: 'DELIVERY' | 'PICKUP';
  delivery_id: string | null;
  customer_id: string;
  reason: string;
  status: 'OPEN' | 'RESOLVED' | 'REJECTED';
  resolution_notes?: string | null;
  created_at: string;
  resolved_at?: string | null;
  deliveries?: {
    id: string | null;
    order_id: string;
    store_id: string;
    driver_name?: string | null;
    status: string;
    last_latitude: number | null;
    last_longitude: number | null;
    dropoff_lat: number | null;
    dropoff_lng: number | null;
    route_geojson?: any | null;
    orders?: {
      id: string;
      total: number;
      status: string;
      address_snapshot?: string | null;
      notes?: string | null;
      pickup_deadline?: string | null;
      created_at: string;
      order_items?: { name_snapshot: string; quantity: number; subtotal: number }[];
    };
  };
};

type ChatMessage = {
  id: string;
  sender_role: string;
  body: string;
  created_at: string;
};

export function AdminDisputePanel({ adminEmail }: { adminEmail: string }) {
  const [disputes, setDisputes] = useState<DisputeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [chatByOrder, setChatByOrder] = useState<Record<string, ChatMessage[]>>({});
  const [loadingChatOrder, setLoadingChatOrder] = useState<string | null>(null);

  async function loadDisputes() {
    setLoading(true);
    try {
      setError('');
      const data = await commerceFetch<DisputeRecord[]>('/api/admin/disputes');
      setDisputes(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las disputas');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDisputes();
  }, []);

  async function loadOrderChat(orderId: string) {
    setLoadingChatOrder(orderId);
    try {
      const res = await fetch(`/api/chat/admin/orders/${encodeURIComponent(orderId)}/messages`, {
        credentials: 'same-origin',
      });
      const json = await res.json().catch(() => null);
      const msgs = Array.isArray(json?.data?.messages) ? json.data.messages : [];
      setChatByOrder((prev) => ({ ...prev, [orderId]: msgs }));
    } catch {
      setChatByOrder((prev) => ({ ...prev, [orderId]: [] }));
    } finally {
      setLoadingChatOrder(null);
    }
  }

  async function resolve(
    disputeId: string,
    decision: 'REFUND_TO_BUYER' | 'RELEASE_TO_SELLER',
    source: 'DELIVERY' | 'PICKUP'
  ) {
    const notes = (notesById[disputeId] ?? '').trim();
    if (notes.length < 5) {
      setError('Escribe un dictamen de al menos 5 caracteres antes de ejecutar el fallo.');
      return;
    }
    setSubmittingId(disputeId);
    setError('');
    try {
      await commerceFetch('/api/admin/disputes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dispute_id: disputeId, decision, notes, source }),
      });
      await loadDisputes();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo ejecutar la resolución');
    } finally {
      setSubmittingId(null);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 text-slate-900 space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-5">
        <div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-50 border border-amber-200 text-amber-800">
            Centro de Arbitraje Escrow · {adminEmail}
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2.5 mt-2">
            <FiShield className="w-7 h-7 text-[#0284c7]" /> Resolución de Disputas y Custodia
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Audita la trazabilidad GPS, plazos de recogida y el chat B2B/B2C para liberar fondos o reembolsar el 100%.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDisputes()}
          disabled={loading}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-sky-50 hover:border-sky-300 text-slate-700 hover:text-[#0284c7] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer self-start sm:self-auto shadow-2xs transition-colors"
        >
          <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar casos</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2"
        >
          <FiAlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="h-44 rounded-2xl skeleton-shimmer border border-slate-200" />
      ) : disputes.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-10 text-center text-sm text-slate-500 shadow-xs">
          No hay disputas registradas en este momento.
        </div>
      ) : (
        <div className="space-y-6">
          {disputes.map((d) => {
            const source = d.source ?? 'DELIVERY';
            const deliv = d.deliveries;
            const order = deliv?.orders;
            const orderId = deliv?.order_id ?? '';
            const isOpen = d.status === 'OPEN';
            const chatMsgs = orderId ? chatByOrder[orderId] : undefined;

            return (
              <article
                key={`${source}-${d.id}`}
                className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-6 space-y-5 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold text-slate-900">
                        Pedido #{orderId.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-100 border border-slate-200 text-slate-700">
                        {source === 'PICKUP' ? 'Recogida en tienda' : 'Envío a domicilio'}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                          isOpen
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : d.status === 'RESOLVED'
                              ? 'bg-sky-50 text-sky-800 border-sky-200'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {isOpen
                          ? 'Fondos retenidos · Pendiente de fallo'
                          : d.status === 'RESOLVED'
                            ? 'Reembolsado 100% al B2C'
                            : 'Liberado al B2B'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Abierta el {new Date(d.created_at).toLocaleString('es-BO')}
                      {source === 'DELIVERY' && (
                        <>
                          {' '}· Repartidor:{' '}
                          <strong className="text-slate-800">{deliv?.driver_name ?? 'Sin asignar'}</strong>
                        </>
                      )}
                    </p>
                  </div>

                  {order && (
                    <div className="text-left sm:text-right">
                      <span className="text-[11px] text-slate-500 uppercase font-semibold block">
                        Monto en Escrow
                      </span>
                      <span className="text-xl font-extrabold text-[#0284c7] flex items-center sm:justify-end gap-1">
                        <FiDollarSign className="w-4 h-4" />
                        {formatBOB(order.total)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs space-y-1">
                  <span className="font-bold text-red-800 uppercase tracking-wider text-[11px] block">
                    Motivo reportado por el comprador (B2C)
                  </span>
                  <p className="text-red-950 leading-relaxed">{d.reason}</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="space-y-2">
                    {source === 'PICKUP' ? (
                      <>
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <FiCalendar className="text-[#0284c7]" /> Evidencia de Recogida en Tienda
                        </span>
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs min-h-[13rem]">
                          <div>
                            <span className="text-slate-500 block text-[11px]">
                              Fecha límite de recogida acordada:
                            </span>
                            <strong className="text-slate-900">
                              {order?.pickup_deadline
                                ? new Date(order.pickup_deadline).toLocaleString('es-BO')
                                : 'No registrada'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">
                              Fecha de creación del pedido:
                            </span>
                            <span className="text-slate-800 font-medium">
                              {order?.created_at ? new Date(order.created_at).toLocaleString('es-BO') : '—'}
                            </span>
                          </div>
                          {order?.order_items && order.order_items.length > 0 && (
                            <div>
                              <span className="text-slate-500 block text-[11px] mb-1">Artículos:</span>
                              <ul className="space-y-1 text-slate-800 font-medium">
                                {order.order_items.map((it, i) => (
                                  <li key={i}>
                                    {it.quantity}× {it.name_snapshot} ({formatBOB(it.subtotal)})
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <FiMapPin className="text-[#0284c7]" /> Trazabilidad GPS Real
                        </span>
                        {deliv && (
                          <LiveTraceMap
                            routeGeoJson={deliv.route_geojson}
                            lastLat={deliv.last_latitude}
                            lastLng={deliv.last_longitude}
                            dropoffLat={deliv.dropoff_lat}
                            dropoffLng={deliv.dropoff_lng}
                            title={`Trazabilidad Pedido #${orderId.slice(0, 8).toUpperCase()}`}
                          />
                        )}
                        {order?.address_snapshot && (
                          <p className="text-[11px] text-slate-500">Dirección: {order.address_snapshot}</p>
                        )}
                      </>
                    )}
                  </div>

                  <div className="space-y-2 flex flex-col">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <FiMessageSquare className="text-[#0284c7]" /> Auditoría de Chat (B2B ↔ B2C)
                      </span>
                      {orderId && (
                        <button
                          type="button"
                          onClick={() => void loadOrderChat(orderId)}
                          disabled={loadingChatOrder === orderId}
                          className="text-[11px] font-semibold underline text-[#0284c7] hover:text-sky-800 cursor-pointer"
                        >
                          {loadingChatOrder === orderId ? 'Cargando...' : 'Cargar mensajes'}
                        </button>
                      )}
                    </div>

                    <div className="flex-1 min-h-[13rem] max-h-56 overflow-y-auto rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                      {!chatMsgs ? (
                        <p className="text-slate-500 italic">
                          Pulsa "Cargar mensajes" para auditar la conversación del pedido.
                        </p>
                      ) : chatMsgs.length === 0 ? (
                        <p className="text-slate-500 italic">No hay mensajes registrados en este pedido.</p>
                      ) : (
                        chatMsgs.map((m) => (
                          <div
                            key={m.id}
                            className="rounded-lg bg-white border border-slate-200/80 p-2.5 space-y-0.5 shadow-2xs"
                          >
                            <div className="flex justify-between text-[10px] text-slate-400">
                              <strong className="text-slate-800 uppercase">{m.sender_role}</strong>
                              <span>{new Date(m.created_at).toLocaleTimeString('es-BO')}</span>
                            </div>
                            <p className="text-slate-800">{m.body}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {isOpen ? (
                  <div className="pt-4 border-t border-slate-100 space-y-3">
                    <label className="block text-xs font-bold text-slate-800">
                      Dictamen del Administrador (se registrará en el historial contable)
                    </label>
                    <input
                      type="text"
                      value={notesById[d.id] ?? ''}
                      onChange={(e) => setNotesById((prev) => ({ ...prev, [d.id]: e.target.value }))}
                      placeholder="Ej: Evidencia en chat y plazo confirma incumplimiento; procede reembolso total."
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0284c7] focus:ring-2 focus:ring-sky-500/15"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={submittingId === d.id}
                        onClick={() => void resolve(d.id, 'REFUND_TO_BUYER', source)}
                        className="py-3 px-4 rounded-xl bg-[#0284c7] hover:bg-sky-700 text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm transition-colors"
                      >
                        <FiRotateCcw className="w-4 h-4" />
                        <span>A favor del B2C (Reembolsar 100%)</span>
                      </button>

                      <button
                        type="button"
                        disabled={submittingId === d.id}
                        onClick={() => void resolve(d.id, 'RELEASE_TO_SELLER', source)}
                        className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm transition-colors"
                      >
                        <FiCheckCircle className="w-4 h-4" />
                        <span>A favor del B2B (Liberar fondos)</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  d.resolution_notes && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
                      <strong className="text-slate-900">Resolución aplicada:</strong> {d.resolution_notes}
                    </div>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}