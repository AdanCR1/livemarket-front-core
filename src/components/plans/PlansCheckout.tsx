import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  FiAlertCircle,
  FiAward,
  FiBriefcase,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiCreditCard,
  FiLayers,
  FiLock,
  FiMail,
  FiRefreshCw,
  FiShield,
  FiX,
  FiZap,
} from 'react-icons/fi';

type Subscription = {
  store_id: string;
  plan: string;
  status: string;
  can_accept_orders: boolean;
  current_period_end: string | null;
  trial_end_at: string | null;
  prices: { PRO: number | null };
  currency: string;
  period_days: number;
};

type GeneratedQr = {
  payment_id: string;
  qr_token: string;
  amount: number | string;
  currency: string;
  expires_at: string;
};

type Payment = {
  id: string;
  status: string;
  requested_plan: string;
  amount: number | string;
  paid_at: string | null;
};

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    signal: init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data?.success) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Error HTTP ${r.status}`);
  }
  return data.data as T;
}

function money(n: number | string | null) {
  return n === null
    ? 'No configurado'
    : new Intl.NumberFormat('es-BO', { style: 'currency', currency: 'BOB' }).format(Number(n));
}

function formatDate(v: string | null) {
  return v
    ? new Date(v).toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';
}

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Activa',
  TRIALING: 'Periodo de prueba',
  EXPIRED: 'Vencida',
  CANCELLED: 'Cancelada',
  INACTIVE: 'Inactiva',
};

const FREE_FEATURES = [
  { text: 'Escaparate público de tienda en MarketCloud', included: true },
  { text: 'Gestión de catálogo con atributos y hasta 3 imágenes WebP', included: true },
  { text: 'Modo Live para destacar productos y compartir enlaces', included: true },
  { text: 'Checkout con reserva de inventario y pagos QR', included: false },
  { text: 'Custodia Escrow, chat por pedido y logística GPS', included: false },
];

const PRO_FEATURES = [
  { text: 'Todo lo incluido en el plan FREE', included: true },
  { text: 'Ventas habilitadas con reserva automática de stock', included: true },
  { text: 'Cobros QR con Solari Móvil y custodia temporal Escrow', included: true },
  { text: 'Pedidos para recogida en tienda (PICKUP) y envío a domicilio', included: true },
  { text: 'Flota propia en Sucre Delivery + rastreo GPS en tiempo casi real', included: true },
  { text: 'Mensajería privada por pedido y panel de ingresos acreditados', included: true },
];

const ENTERPRISE_FEATURES = [
  { text: 'Todo lo incluido en el plan PRO', included: true },
  { text: 'Operación multi-sucursal y flotas ampliadas', included: true },
  { text: 'Acompañamiento técnico e integraciones a medida', included: true },
  { text: 'Facturación y condiciones comerciales personalizadas', included: true },
];

export function PlansCheckout({
  checkoutEnabled,
  contactEmail,
}: {
  checkoutEnabled: boolean;
  contactEmail: string | null;
}) {
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [qr, setQr] = useState<GeneratedQr | null>(null);
  const [qrImage, setQrImage] = useState('');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const generating = useRef(false);
  const storageKey = subscription ? `mc:subscription:${subscription.store_id}:PRO` : null;
  const [payment, setPayment] = useState<Payment | null>(null);
  const [syncError, setSyncError] = useState(false);
  const [now, setNow] = useState(Date.now());

  async function refresh() {
    try {
      setSubscription(await json<Subscription>('/api/plans'));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo consultar el plan');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = sessionStorage.getItem(`${storageKey}:qr`);
      if (saved) setQr(JSON.parse(saved) as GeneratedQr);
    } catch {
      // El reintento conserva la misma obligación mientras la pestaña pueda guardar la clave.
    }
  }, [storageKey]);

  useEffect(() => {
    if (!qr) return;
    let cancelled = false;
    QRCode.toDataURL(qr.qr_token, { width: 300, margin: 2, errorCorrectionLevel: 'M' })
      .then((img) => {
        if (!cancelled) setQrImage(img);
      })
      .catch(() => {
        if (!cancelled) setError('Error al dibujar QR');
      });
    return () => {
      cancelled = true;
    };
  }, [qr?.qr_token]);

  useEffect(() => {
    if (!qr) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [qr?.payment_id]);

  useEffect(() => {
    if (!qr || payment?.status === 'PAID') return;
    let alive = true;
    let polling = false;
    const controller = new AbortController();

    const poll = async () => {
      if (document.hidden || polling) return;
      polling = true;
      try {
        const p = await json<Payment>(`/api/plans/payment/${encodeURIComponent(qr.payment_id)}`, {
          signal: controller.signal,
        });
        if (!alive) return;
        setPayment(p);
        setSyncError(false);
        if (p.status === 'PAID') {
          if (storageKey) {
            sessionStorage.removeItem(storageKey);
            sessionStorage.removeItem(`${storageKey}:qr`);
          }
          await refresh();
        }
      } catch {
        if (alive) setSyncError(true);
      } finally {
        polling = false;
      }
    };

    void poll();
    const id = window.setInterval(poll, 5000);
    return () => {
      alive = false;
      controller.abort();
      window.clearInterval(id);
    };
  }, [qr?.payment_id, payment?.status, storageKey]);

  useEffect(() => {
    if (!qr || !qrModalOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQrModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [qr, qrModalOpen]);

  const priceVerified =
    subscription?.prices?.PRO === 59 &&
    subscription.currency === 'BOB' &&
    subscription.period_days === 30;

  async function generate() {
    if (!checkoutEnabled || !priceVerified || !storageKey || generating.current) return;
    generating.current = true;
    setWorking(true);
    setError('');
    try {
      let key = sessionStorage.getItem(storageKey);
      if (!key || payment?.status === 'CANCELLED' || payment?.status === 'EXPIRED') {
        key = crypto.randomUUID();
        sessionStorage.setItem(storageKey, key);
        sessionStorage.removeItem(`${storageKey}:qr`);
      }
      const created = await json<GeneratedQr>('/api/plans/qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'PRO', idempotency_key: key }),
      });
      setNow(Date.now());
      setQrImage('');
      setPayment(null);
      setQr(created);
      setQrModalOpen(true);
      sessionStorage.setItem(`${storageKey}:qr`, JSON.stringify(created));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar QR');
    } finally {
      generating.current = false;
      setWorking(false);
    }
  }

  const remaining = qr ? Math.max(0, Math.ceil((Date.parse(qr.expires_at) - now) / 1000)) : 0;
  const expired = !!qr && remaining === 0;
  const hasActiveQr = qr !== null && payment?.status !== 'PAID' && !expired;
  const currentStatusLabel = subscription ? STATUS_LABELS[subscription.status] ?? subscription.status : '';
  const isProActive = subscription?.plan === 'PRO' && subscription.can_accept_orders;
  const isFreeCurrent = subscription?.plan === 'FREE' || !subscription?.can_accept_orders;

  return (
    <div className="space-y-7 text-slate-900 animate-fade-in">
      {/* Error global */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700 text-xs sm:text-sm font-medium flex items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <FiAlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            className="px-3 py-1 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 text-xs font-bold cursor-pointer shrink-0"
            onClick={() => void refresh()}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Resumen de suscripción actual */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${subscription?.can_accept_orders
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-600'
                : 'bg-sky-50 border border-sky-200 text-sky-600'
              }`}
          >
            {subscription?.can_accept_orders ? (
              <FiAward className="w-6 h-6" />
            ) : (
              <FiLayers className="w-6 h-6" />
            )}
          </div>

          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Tu suscripción actual
            </span>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <span className="text-xl font-extrabold text-slate-900">
                {loading
                  ? 'Consultando…'
                  : subscription
                    ? `${subscription.plan} · ${currentStatusLabel}`
                    : 'No disponible'}
              </span>
              {!loading && subscription && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${subscription.can_accept_orders
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                >
                  {subscription.can_accept_orders ? 'Compras habilitadas' : 'Solo catálogo'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
              <FiClock className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Vigencia hasta:{' '}
                <strong className="text-slate-700">
                  {formatDate(
                    subscription?.status === 'TRIALING'
                      ? subscription.trial_end_at
                      : subscription?.current_period_end ?? null
                  )}
                </strong>
              </span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-700 hover:text-sky-700 text-xs font-semibold inline-flex items-center justify-center gap-2 self-start sm:self-auto cursor-pointer transition-colors"
        >
          <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar estado</span>
        </button>
      </section>

      {/* Grilla de 3 Planes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {/* PLAN FREE */}
        <section className="rounded-3xl p-6 border border-slate-200/90 bg-white/95 shadow-sm flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                <FiLayers className="w-4 h-4 text-slate-400" /> FREE
              </span>
              {isFreeCurrent && !loading && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                  Plan actual
                </span>
              )}
            </div>

            <div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-extrabold text-slate-900">{money(0)}</span>
                <span className="text-xs text-slate-500">/ siempre</span>
              </div>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Ideal para dar visibilidad a tu tienda y mostrar tu inventario durante transmisiones en vivo.
              </p>
            </div>

            <ul className="space-y-2.5 pt-3 border-t border-slate-100 text-xs">
              {FREE_FEATURES.map((item) => (
                <li
                  key={item.text}
                  className={`flex items-start gap-2.5 ${item.included ? 'text-slate-700' : 'text-slate-400'}`}
                >
                  {item.included ? (
                    <span className="mt-0.5 w-4 h-4 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                      <FiCheck className="w-3 h-3" />
                    </span>
                  ) : (
                    <span className="mt-0.5 w-4 h-4 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                      <FiX className="w-3 h-3" />
                    </span>
                  )}
                  <span className="leading-relaxed">{item.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-2">
            <div className="w-full py-2.5 px-4 rounded-xl bg-slate-100 text-slate-500 text-xs font-bold text-center">
              Incluido por defecto
            </div>
          </div>
        </section>

        {/* PLAN PRO (Destacado) */}
        <section className="relative rounded-3xl p-6 border-2 border-sky-500 bg-gradient-to-b from-sky-50/70 via-white to-white shadow-xl shadow-sky-900/10 flex flex-col justify-between space-y-6">
          <div className="absolute -top-3 left-1/2 -translate-x-1/2">
            <span className="px-3.5 py-1 rounded-full bg-gradient-to-r from-sky-600 to-cyan-500 text-white text-[10px] font-extrabold uppercase tracking-wider shadow-md inline-flex items-center gap-1">
              <FiZap className="w-3 h-3" /> Recomendado para vender
            </span>
          </div>

          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-700">
                <FiZap className="w-4 h-4 text-sky-600" /> PRO
              </span>
              {isProActive && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Activo
                </span>
              )}
            </div>

            <div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-extrabold text-slate-900">
                  {priceVerified ? money(subscription.prices.PRO) : 'Bs 59,00'}
                </span>
                <span className="text-xs font-medium text-slate-500">/ 30 días</span>
              </div>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                Desbloquea el ciclo completo de compraventa protegida: reservas, cobros QR, Escrow, chat y envíos.
              </p>
            </div>

            <ul className="space-y-2.5 pt-3 border-t border-sky-100 text-xs">
              {PRO_FEATURES.map((item) => (
                <li key={item.text} className="flex items-start gap-2.5 text-slate-800 font-medium">
                  <span className="mt-0.5 w-4 h-4 rounded-full bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                    <FiCheck className="w-3 h-3" />
                  </span>
                  <span className="leading-relaxed">{item.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5 pt-2">
            {!checkoutEnabled && (
              <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Cobro pendiente de habilitación en este entorno.
              </p>
            )}
            {checkoutEnabled && !loading && !priceVerified && (
              <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                MS6 no confirmó la tarifa PRO vigente.
              </p>
            )}

            <button
              type="button"
              disabled={
                hasActiveQr
                  ? false
                  : !checkoutEnabled ||
                  !priceVerified ||
                  working ||
                  (qr !== null && payment?.status !== 'PAID' && (!payment || syncError))
              }
              onClick={() => (hasActiveQr ? setQrModalOpen(true) : void generate())}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-600 via-cyan-500 to-teal-500 hover:brightness-105 active:scale-[0.99] text-white font-bold text-sm shadow-md shadow-sky-500/25 transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <FiCreditCard className="w-4 h-4" />
              <span>
                {working
                  ? 'Generando QR…'
                  : hasActiveQr
                    ? 'Ver QR de pago activo'
                    : qr && payment?.status !== 'PAID'
                      ? 'Reintentar QR'
                      : isProActive
                        ? 'Renovar plan PRO con QR'
                        : 'Activar PRO con QR'}
              </span>
            </button>
          </div>
        </section>

        {/* PLAN ENTERPRISE */}
        <section className="rounded-3xl p-6 border border-slate-200/90 bg-white/95 shadow-sm flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-700">
                <FiBriefcase className="w-4 h-4 text-indigo-600" /> ENTERPRISE
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700 border border-indigo-200">
                A medida
              </span>
            </div>

            <div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-extrabold text-slate-900">Personalizado</span>
              </div>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Pensado para comercios con múltiples sucursales, flotas dedicadas o necesidades de integración específicas.
              </p>
            </div>

            <ul className="space-y-2.5 pt-3 border-t border-slate-100 text-xs">
              {ENTERPRISE_FEATURES.map((item) => (
                <li key={item.text} className="flex items-start gap-2.5 text-slate-700">
                  <span className="mt-0.5 w-4 h-4 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <FiCheck className="w-3 h-3" />
                  </span>
                  <span className="leading-relaxed">{item.text}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-2">
            {contactEmail ? (
              <a
                href={`mailto:${contactEmail}?subject=Consulta%20Plan%20Enterprise%20MarketCloud`}
                className="w-full py-3 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-slate-800 hover:text-indigo-700 font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors"
              >
                <FiMail className="w-4 h-4" />
                <span>Contactar equipo comercial</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="w-full py-3 px-4 rounded-xl border border-slate-200 bg-slate-100 text-slate-400 font-semibold text-xs cursor-not-allowed"
              >
                Contacto comercial no disponible
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Sección de Pago QR activa */}
      {/* Modal centrado de Pago QR */}
      {qr &&
        qrModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pago de suscripción PRO"
            onClick={() => setQrModalOpen(false)}
            className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-none animate-fade-in"
          >
            <section
              onClick={(e) => e.stopPropagation()}
              className="relative rounded-3xl p-6 sm:p-8 bg-white border border-slate-200 shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto space-y-5 text-center text-slate-900"
            >
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                aria-label="Cerrar modal de pago"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <FiX className="w-5 h-5" />
              </button>

              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-bold uppercase tracking-wider">
                  <FiCreditCard className="w-3.5 h-3.5" /> Pago de suscripción PRO
                </span>
                <p className="text-3xl font-extrabold text-slate-900 pt-1">{money(qr.amount)}</p>
              </div>

              {payment?.status === 'PAID' ? (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 text-sm font-semibold flex items-center justify-center gap-2">
                  <FiCheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>Pago confirmado por MS6. Tu plan PRO ya se encuentra activo.</span>
                </div>
              ) : (
                <>
                  <div className="inline-flex flex-col items-center justify-center p-4 rounded-2xl bg-slate-50 border border-slate-200">
                    {qrImage && !expired && checkoutEnabled ? (
                      <img
                        className="mx-auto rounded-xl bg-white p-2.5 shadow-sm border border-slate-200"
                        width={250}
                        height={250}
                        src={qrImage}
                        alt="QR de pago de suscripción"
                      />
                    ) : (
                      <div className="w-[250px] h-[250px] flex items-center justify-center text-sm font-semibold text-amber-700 px-4">
                        {!checkoutEnabled
                          ? 'Cobro temporalmente deshabilitado'
                          : expired
                            ? 'QR vencido'
                            : 'Preparando código QR…'}
                      </div>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-xs font-mono font-bold text-slate-700">
                    <FiClock className="w-3.5 h-3.5 text-sky-600" />
                    <span>
                      {expired
                        ? 'Código expirado'
                        : `Vence en ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`}
                    </span>
                  </div>

                  <div className="rounded-xl bg-sky-50/80 border border-sky-200/80 p-3.5 text-xs text-sky-900 flex items-start gap-2 text-left">
                    <FiLock className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      Escanea este QR desde <strong>Solari Móvil</strong> y autoriza la operación con tu PIN dentro de
                      la aplicación. Nunca introduzcas tu PIN en el navegador.
                    </p>
                  </div>

                  {syncError && (
                    <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                      No se pudo comprobar el pago. Verifica tu saldo/historial antes de repetir la operación.
                    </p>
                  )}

                  {expired && (
                    <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                      El QR venció. Consulta el estado del pago antes de generar uno nuevo.
                    </p>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => void refresh()}
                className="mx-auto px-5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-700 hover:text-sky-700 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <FiRefreshCw className="w-3.5 h-3.5" />
                <span>Actualizar estado del plan</span>
              </button>
            </section>
          </div>,
          document.body
        )}
    </div>
  );
}