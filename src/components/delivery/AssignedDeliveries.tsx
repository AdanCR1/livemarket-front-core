import { useEffect, useState } from 'react';
import {
  FiTruck,
  FiMapPin,
  FiUser,
  FiCopy,
  FiCheck,
  FiRefreshCw,
  FiAlertCircle,
  FiKey,
  FiCheckCircle,
  FiNavigation,
  FiClock,
  FiShield,
  FiAlertTriangle,
} from 'react-icons/fi';
import { commerceFetch } from '../../lib/commerce/client';
import { LiveTraceMap } from './LiveTraceMap';

type Assignment = { id: string; order_id: string; status: string; created_at: string };

const labels: Record<string, string> = {
  PENDING: 'Pendiente de asignación',
  PENDING_PAIRING: 'Pendiente de vinculación',
  ASSIGNED: 'Asignado',
  IN_TRANSIT: 'En ruta',
  DELIVERED: 'Llegada registrada',
  CONFIRMED: 'Recepción confirmada',
  CONFIRMED_CUSTOMER: 'Recepción confirmada',
  DISPUTED: 'En disputa',
};

export function AssignedDeliveries() {
  const [assignments, setAssignments] = useState<Assignment[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    commerceFetch<Assignment[]>('/api/deliveries/assigned', { signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result)) throw new Error('Respuesta inválida de logística');
        if (!controller.signal.aborted) setAssignments(result);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : 'No pudimos cargar tus envíos.');
        }
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <section className="space-y-4 py-4" aria-label="Asignaciones de reparto">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-600">Tus asignaciones activas de reparto.</p>
        <button
          type="button"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 hover:bg-sky-50 hover:border-sky-300 cursor-pointer"
          onClick={() => setAttempt((value) => value + 1)}
        >
          <FiRefreshCw className="w-3.5 h-3.5" /> Actualizar
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-red-600 text-xs">{error}</p>
      ) : assignments === null ? (
        <p role="status" className="text-xs text-slate-500">Cargando asignaciones…</p>
      ) : assignments.length === 0 ? (
        <p role="status" className="text-xs text-slate-500">No tienes envíos asignados.</p>
      ) : (
        <ul className="space-y-3">
          {assignments.map((assignment) => (
            <li key={assignment.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="font-semibold text-sm text-slate-900">
                Pedido #{assignment.order_id.slice(0, 8).toUpperCase()}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">{labels[assignment.status] ?? assignment.status}</p>
              <time className="text-[11px] text-slate-400 block mt-1" dateTime={assignment.created_at}>
                {new Date(assignment.created_at).toLocaleString('es-BO')}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type DeliveryDetail = {
  id: string;
  status: string;
  driver_id?: string | null;
  driver_name?: string | null;
  pairing_code_expires_at?: string | null;
  last_latitude: number | null;
  last_longitude: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  route_geojson?: { type?: string; coordinates?: [number, number][] } | null;
};

type FleetDriver = {
  driver_user_id: string;
  full_name: string;
  phone?: string;
  is_active: boolean;
};

type PersistedToken = {
  code: string;
  expiresAt: number;
};

type CachedDeliveryEntry = {
  delivery: DeliveryDetail;
  address: string;
};

const STORAGE_PREFIX = 'mc_pairing_code_';
const FINAL_CACHE_PREFIX = 'mc_delivery_final_v1_';
const FINAL_STATUSES = new Set(['CONFIRMED_CUSTOMER', 'DISPUTED']);
const memoryDeliveryCache = new Map<string, CachedDeliveryEntry>();

function readCachedDelivery(orderId: string): CachedDeliveryEntry | null {
  const inMem = memoryDeliveryCache.get(orderId);
  if (inMem) return inMem;
  try {
    const raw = window.sessionStorage.getItem(`${FINAL_CACHE_PREFIX}${orderId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedDeliveryEntry;
    if (parsed?.delivery?.id && FINAL_STATUSES.has(parsed.delivery.status)) {
      memoryDeliveryCache.set(orderId, parsed);
      return parsed;
    }
  } catch {
    // ignorar errores de storage
  }
  return null;
}

function writeCachedDelivery(orderId: string, entry: CachedDeliveryEntry) {
  if (!FINAL_STATUSES.has(entry.delivery.status)) return;
  memoryDeliveryCache.set(orderId, entry);
  try {
    window.sessionStorage.setItem(`${FINAL_CACHE_PREFIX}${orderId}`, JSON.stringify(entry));
  } catch {
    // ignorar si sessionStorage está lleno
  }
}

function readPersistedToken(orderId: string): PersistedToken | null {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${orderId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedToken;
    if (/^[A-Z0-9]{6}$/.test(parsed.code) && Number.isFinite(parsed.expiresAt)) {
      return parsed;
    }
    window.localStorage.removeItem(`${STORAGE_PREFIX}${orderId}`);
  } catch {
    // ignorar errores de storage
  }
  return null;
}

function savePersistedToken(orderId: string, code: string, expiresAtIso?: string) {
  const expiresAt = expiresAtIso ? Date.parse(expiresAtIso) : Date.now() + 15 * 60_000;
  const payload: PersistedToken = { code, expiresAt };
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${orderId}`, JSON.stringify(payload));
  } catch {
    // ignorar errores de storage
  }
  return payload;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function OrderDelivery({
  orderId,
  merchant = false,
  ready = false,
  onOrderUpdated,
}: {
  orderId: string;
  merchant?: boolean;
  ready?: boolean;
  onOrderUpdated?: () => void;
}) {
  const initialCached = typeof window !== 'undefined' ? readCachedDelivery(orderId) : null;

  const [delivery, setDelivery] = useState<DeliveryDetail | null>(() => initialCached?.delivery ?? null);
  const [address, setAddress] = useState(() => initialCached?.address ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [tokenInfo, setTokenInfo] = useState<PersistedToken | null>(() =>
    typeof window !== 'undefined' ? readPersistedToken(orderId) : null
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);

  const [drivers, setDrivers] = useState<FleetDriver[]>([]);
  const [loadingDrivers, setLoadingDrivers] = useState(false);
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [showReassignPanel, setShowReassignPanel] = useState(false);

  const [showDisputeForm, setShowDisputeForm] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!merchant || delivery?.status !== 'PENDING_PAIRING') return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [merchant, delivery?.status]);

  useEffect(() => {
    if (!merchant) return;
    let cancelled = false;
    setLoadingDrivers(true);
    commerceFetch<FleetDriver[]>('/api/panel/drivers')
      .then((result) => {
        if (cancelled) return;
        const active = Array.isArray(result) ? result.filter((d) => d.is_active === true) : [];
        setDrivers(active);
        if (active.length > 0 && !selectedDriverId) {
          setSelectedDriverId(active[0].driver_user_id);
        }
      })
      .catch(() => {
        if (!cancelled) setDrivers([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDrivers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [merchant]);

  useEffect(() => {
    // Si ya está en caché con estado final y el usuario no forzó "Actualizar", evitar peticiones innecesarias
    if (attempt === 0) {
      const cached = readCachedDelivery(orderId);
      if (cached) {
        setDelivery(cached.delivery);
        setAddress(cached.address);
        return;
      }
    }

    const controller = new AbortController();
    let reading = false;
    let timer: number | undefined;

    async function load() {
      if (reading) return;
      reading = true;
      try {
        const order = await commerceFetch<{
          address_snapshot?: string;
          delivery_address?: string;
          deliveries?: { id: string }[] | { id: string };
        }>('/api/orders/' + orderId, { signal: controller.signal });

        const reference = Array.isArray(order.deliveries) ? order.deliveries[0] : order.deliveries;
        const result = reference
          ? await commerceFetch<DeliveryDetail>('/api/deliveries/' + reference.id, { signal: controller.signal })
          : null;

        if (!controller.signal.aborted) {
          const resolvedAddress = order.address_snapshot ?? order.delivery_address ?? '';
          setDelivery(result);
          setAddress(resolvedAddress);
          setError('');
          if (!tokenInfo) {
            const stored = readPersistedToken(orderId);
            if (stored) setTokenInfo(stored);
          }
          if (result && FINAL_STATUSES.has(result.status)) {
            writeCachedDelivery(orderId, { delivery: result, address: resolvedAddress });
            if (timer !== undefined) {
              window.clearInterval(timer);
              timer = undefined;
            }
          }
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : 'No se pudo consultar la entrega');
        }
      } finally {
        reading = false;
      }
    }

    void load();
    timer = window.setInterval(() => void load(), 4000);
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [orderId, attempt]);

  const lat = delivery?.last_latitude ?? null;
  const lng = delivery?.last_longitude ?? null;
  const validGPS =
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    Math.abs(lat) <= 90 &&
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    Math.abs(lng) <= 180;

  const hasTrail =
    delivery?.route_geojson?.type === 'LineString' &&
    Array.isArray(delivery.route_geojson.coordinates) &&
    delivery.route_geojson.coordinates.length > 0;

  const showTraceMap =
    Boolean(delivery) &&
    ['IN_TRANSIT', 'DELIVERED', 'CONFIRMED_CUSTOMER', 'DISPUTED'].includes(delivery!.status) &&
    (validGPS || hasTrail);

  async function handleGenerateOrRegenerateCode(forceReassign = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const chosenDriver = drivers.find((d) => d.driver_user_id === selectedDriverId);
      if (drivers.length === 0) {
        throw new Error('No tienes repartidores activos en tu flota. Activa uno en la pestaña Repartidores.');
      }

      const result = await commerceFetch<{
        id: string;
        pairing_code: string;
        pairing_code_expires_at?: string;
      }>('/api/deliveries/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: orderId,
          ...(chosenDriver?.full_name ? { driver_name: chosenDriver.full_name } : {}),
          ...(chosenDriver?.phone ? { driver_phone: chosenDriver.phone } : {}),
          ...(forceReassign ? { force_reassign: true } : {}),
        }),
      });

      if (!/^[A-Z0-9]{6}$/.test(result.pairing_code)) {
        throw new Error('Entrega creada; actualiza para comprobar su estado');
      }

      const saved = savePersistedToken(orderId, result.pairing_code, result.pairing_code_expires_at);
      setTokenInfo(saved);
      setShowReassignPanel(false);
      setNowMs(Date.now());
      setAttempt((value) => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo generar el código de entrega');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyCode() {
    if (!tokenInfo?.code) return;
    try {
      await navigator.clipboard.writeText(tokenInfo.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('No se pudo copiar automáticamente; selecciona el código manualmente.');
    }
  }

  async function confirm() {
    if (busy || !delivery) return;
    setBusy(true);
    setError('');
    try {
      await commerceFetch('/api/deliveries/' + delivery.id + '/confirm', { method: 'POST' });
      setAttempt((value) => value + 1);
      onOrderUpdated?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Recepción no confirmada');
    } finally {
      setBusy(false);
    }
  }

  async function submitDispute(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !delivery) return;
    if (disputeReason.trim().length < 10) {
      setError('Describe el motivo del reclamo (mínimo 10 caracteres).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await commerceFetch('/api/deliveries/' + delivery.id + '/disputes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: disputeReason.trim() }),
      });
      setShowDisputeForm(false);
      setDisputeReason('');
      setAttempt((value) => value + 1);
      onOrderUpdated?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo registrar la disputa');
    } finally {
      setBusy(false);
    }
  }

  const deliveryLabels: Record<string, string> = {
    PENDING_PAIRING: 'Esperando vinculación del repartidor',
    ASSIGNED: 'Repartidor vinculado · listo para salir',
    IN_TRANSIT: 'En camino hacia el destino',
    DELIVERED: 'Llegada registrada por el repartidor',
    CONFIRMED_CUSTOMER: 'Recepción confirmada · fondos liberados',
    DISPUTED: 'En disputa · fondos retenidos en Escrow',
  };

  const effectiveExpiresAt = delivery?.pairing_code_expires_at
    ? Date.parse(delivery.pairing_code_expires_at)
    : tokenInfo?.expiresAt ?? 0;
  const remainingMs = effectiveExpiresAt - nowMs;
  const isExpired = effectiveExpiresAt > 0 && remainingMs <= 0;
  const isPendingPairing = delivery?.status === 'PENDING_PAIRING';
  const canForceReassign = delivery?.status === 'ASSIGNED' || delivery?.status === 'IN_TRANSIT';

  return (
    <section
      aria-label="Logística de entrega"
      className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 space-y-3.5 text-xs text-slate-800"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <span className="font-bold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
          <FiTruck className="w-4 h-4 text-sky-600" />
          Logística de Envío
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => setAttempt((v) => v + 1)}
          title="Actualizar estado de entrega"
          className="text-[11px] font-semibold text-slate-500 hover:text-sky-700 inline-flex items-center gap-1 cursor-pointer"
        >
          <FiRefreshCw className="w-3 h-3" /> Actualizar
        </button>
      </div>

      {address && (
        <div className="flex items-start gap-2 text-slate-700 bg-white border border-slate-200/80 p-2.5 rounded-xl">
          <FiMapPin className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Destino</span>
            <span className="leading-relaxed text-slate-800">{address}</span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200/80">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            delivery?.status === 'IN_TRANSIT'
              ? 'bg-emerald-500 animate-pulse'
              : delivery?.status === 'DISPUTED'
                ? 'bg-red-500'
                : 'bg-sky-500'
          }`}
        />
        <span role="status" className="font-semibold text-slate-800">
          {delivery ? deliveryLabels[delivery.status] ?? delivery.status : 'Aún sin código de despacho'}
        </span>
      </div>

      {error && (
        <div role="alert" className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center gap-2 font-medium">
          <FiAlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {merchant && (
        <div className="space-y-3 pt-1">
          {!delivery && !ready && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-xl">
              Prepara el pedido y márcalo como <strong>"Listo para despachar"</strong> para habilitar la asignación de repartidor.
            </p>
          )}

          {((!delivery && ready) || isPendingPairing) && (
            <div className="space-y-2.5 bg-white p-3 rounded-xl border border-slate-200">
              <label className="block text-[11px] font-semibold text-slate-700">
                Repartidor activo
              </label>

              {loadingDrivers ? (
                <p className="text-[11px] text-slate-500">Cargando repartidores disponibles…</p>
              ) : drivers.length === 0 ? (
                <p className="text-[11px] text-red-700">
                  No hay repartidores activos. Activa uno en la sección <strong>Repartidores</strong>.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <div className="relative">
                    <FiUser className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <select
                      value={selectedDriverId}
                      onChange={(e) => setSelectedDriverId(e.target.value)}
                      className="w-full rounded-lg bg-slate-50 border border-slate-200 pl-8 pr-3 py-2 text-xs text-slate-800 focus:outline-none focus:bg-white focus:border-sky-500"
                    >
                      {drivers.map((d) => (
                        <option key={d.driver_user_id} value={d.driver_user_id}>
                          {d.full_name} {d.phone ? `(${d.phone})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!delivery && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGenerateOrRegenerateCode(false)}
                      className="w-full panel-btn-primary py-2.5 px-4 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <FiKey className="w-3.5 h-3.5" />
                      <span>{busy ? 'Generando código...' : 'Asignar y generar código'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {isPendingPairing && (
            <div
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                tokenInfo && !isExpired
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-amber-50 border-amber-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                    tokenInfo && !isExpired ? 'text-emerald-800' : 'text-amber-800'
                  }`}
                >
                  <FiKey className="w-3.5 h-3.5" /> Token de Vinculación
                </span>

                {effectiveExpiresAt > 0 && (
                  <span
                    className={`text-[11px] font-mono inline-flex items-center gap-1 px-2 py-0.5 rounded-full ${
                      isExpired
                        ? 'bg-red-100 text-red-700'
                        : 'bg-white text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    <FiClock className="w-3 h-3" />
                    {isExpired ? 'Expirado' : `Expira en ${formatCountdown(remainingMs)}`}
                  </span>
                )}
              </div>

              {tokenInfo && !isExpired ? (
                <>
                  <div className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded-lg px-3 py-2">
                    <strong className="font-mono text-xl tracking-[0.25em] text-slate-900 select-all">
                      {tokenInfo.code}
                    </strong>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <FiCheck className="w-3.5 h-3.5" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <FiCopy className="w-3.5 h-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-emerald-900/80">
                      Comparte este código con el repartidor.
                    </span>
                    <button
                      type="button"
                      disabled={busy || drivers.length === 0}
                      onClick={() => void handleGenerateOrRegenerateCode(false)}
                      className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <FiRefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                      <span>Regenerar</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    {isExpired
                      ? 'El código anterior caducó antes de ser vinculado por el repartidor.'
                      : 'El código anterior no está guardado en este navegador.'}
                  </p>
                  <button
                    type="button"
                    disabled={busy || drivers.length === 0}
                    onClick={() => void handleGenerateOrRegenerateCode(false)}
                    className="w-full py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <FiRefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                    <span>{busy ? 'Generando nuevo token...' : 'Generar nuevo código de 6 dígitos'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {canForceReassign && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setShowReassignPanel((v) => !v)}
                className="text-[11px] font-semibold text-amber-700 hover:text-amber-900 inline-flex items-center gap-1.5 underline cursor-pointer"
              >
                <FiAlertTriangle className="w-3.5 h-3.5" />
                <span>¿Algún problema con el repartidor? Reasignar entrega</span>
              </button>

              {showReassignPanel && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2.5">
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    Esto desvinculará al repartidor actual y generará un nuevo token de 6 dígitos para otro conductor de tu flota.
                  </p>
                  {drivers.length > 0 && (
                    <select
                      value={selectedDriverId}
                      onChange={(e) => setSelectedDriverId(e.target.value)}
                      className="w-full rounded-lg bg-white border border-amber-300 px-3 py-2 text-xs text-slate-800"
                    >
                      {drivers.map((d) => (
                        <option key={d.driver_user_id} value={d.driver_user_id}>
                          {d.full_name} {d.phone ? `(${d.phone})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    disabled={busy || drivers.length === 0}
                    onClick={() => void handleGenerateOrRegenerateCode(true)}
                    className="w-full py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <FiRefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                    <span>{busy ? 'Reasignando...' : 'Invalidar anterior y generar nuevo código'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {(delivery?.driver_id || delivery?.driver_name) && (
        <div className="flex items-center gap-2 text-slate-700 bg-white border border-slate-200/80 px-3 py-2 rounded-xl">
          <FiUser className="w-3.5 h-3.5 text-sky-600" />
          <span>
            Repartidor:{' '}
            <strong className="text-slate-900">
              {delivery.driver_name ??
                drivers.find((d) => d.driver_user_id === delivery.driver_id)?.full_name ??
                `#${delivery.driver_id?.slice(0, 8)}`}
            </strong>
          </span>
        </div>
      )}

      {showTraceMap && delivery ? (
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1.5">
            <FiNavigation className="w-3 h-3" />
            {delivery.status === 'IN_TRANSIT'
              ? 'Rastreo GPS activo en tiempo real (cada 4s)'
              : 'Evidencia de trazabilidad GPS registrada'}
          </span>
          <LiveTraceMap
            routeGeoJson={delivery.route_geojson}
            lastLat={lat}
            lastLng={lng}
            dropoffLat={delivery.dropoff_lat ?? null}
            dropoffLng={delivery.dropoff_lng ?? null}
            isLive={delivery.status === 'IN_TRANSIT'}
            title={`Trazabilidad Pedido #${orderId.slice(0, 8).toUpperCase()}`}
          />
        </div>
      ) : (
        delivery?.status === 'IN_TRANSIT' && (
          <p className="text-[11px] text-slate-500 italic">
            Esperando señal GPS del repartidor…
          </p>
        )
      )}

      {!merchant && delivery?.status === 'DELIVERED' && (
        <div className="space-y-3 pt-1">
          <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900 flex items-start gap-2">
            <FiShield className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <span>
              Tu pago sigue protegido en custodia. Confirma si todo llegó bien o abre una disputa para solicitar el reembolso del 100%.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
              className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
            >
              <FiCheckCircle className="w-4 h-4" />
              <span>Confirmar recepción</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => setShowDisputeForm((v) => !v)}
              className="py-2.5 px-4 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <FiAlertCircle className="w-4 h-4" />
              <span>Abrir disputa (Reembolso)</span>
            </button>
          </div>

          {showDisputeForm && (
            <form onSubmit={submitDispute} className="space-y-2 bg-white border border-red-200 rounded-xl p-3">
              <label className="block text-[11px] font-semibold text-red-800">
                Motivo del reclamo (mínimo 10 caracteres)
              </label>
              <textarea
                required
                minLength={10}
                maxLength={2000}
                rows={3}
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Describe el problema con el producto o la entrega para congelar el pago..."
                className="w-full rounded-lg bg-slate-50 border border-slate-200 p-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-400"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDisputeForm(false)}
                  className="px-3 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Enviando...' : 'Confirmar disputa'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}