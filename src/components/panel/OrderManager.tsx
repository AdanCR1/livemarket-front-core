import { useEffect, useState } from 'react';
import {
  FiRefreshCw,
  FiTruck,
  FiShoppingBag,
  FiClock,
  FiCheckCircle,
  FiAlertCircle,
  FiAlertTriangle,
  FiPackage,
  FiPlay,
  FiCheck,
  FiFileText,
  FiCalendar,
} from 'react-icons/fi';
import { listSales, setMerchantOrderStatus } from '../../lib/commerce/client';
import { formatBOB, type PurchaseOrder } from '../../lib/types/commerce';
import { OrderChat } from '../store/OrderChat';
import { OrderDelivery } from '../delivery/AssignedDeliveries';

const STATUS_FILTERS = [
  { key: '', label: 'Todos' },
  { key: 'PENDING_PAYMENT', label: 'Por pagar' },
  { key: 'CONFIRMED', label: 'Confirmados' },
  { key: 'PREPARING', label: 'En preparación' },
  { key: 'READY', label: 'Listos' },
  { key: 'COMPLETED', label: 'Completados' },
  { key: 'DISPUTED', label: 'En disputa' },
  { key: 'CANCELLED', label: 'Cancelados' },
] as const;

function getOrderBadge(status: string) {
  switch (status) {
    case 'PENDING_PAYMENT':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <FiClock className="w-3.5 h-3.5" /> Pendiente de pago
        </span>
      );
    case 'CONFIRMED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-50 text-sky-800 border border-sky-200">
          <FiCheckCircle className="w-3.5 h-3.5" /> Confirmado
        </span>
      );
    case 'PREPARING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200">
          <FiPackage className="w-3.5 h-3.5" /> En preparación
        </span>
      );
    case 'READY':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-violet-50 text-violet-800 border border-violet-200">
          <FiTruck className="w-3.5 h-3.5" /> Listo para entrega
        </span>
      );
    case 'COMPLETED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <FiCheckCircle className="w-3.5 h-3.5" /> Completado
        </span>
      );
    case 'DISPUTED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-orange-50 text-orange-800 border border-orange-200">
          <FiAlertTriangle className="w-3.5 h-3.5" /> En disputa
        </span>
      );
    case 'CANCELLED':
    case 'EXPIRED':
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
          <FiAlertCircle className="w-3.5 h-3.5" /> {status === 'EXPIRED' ? 'Expirado' : 'Cancelado'}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
          {status}
        </span>
      );
  }
}

export function OrderManager() {
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState('');

  async function refresh() {
    setLoading(true);
    try {
      setOrders(await listSales());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error consultando pedidos');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function transition(id: string, status: 'PREPARING' | 'READY') {
    setBusy(id);
    try {
      await setMerchantOrderStatus(id, status);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar el estado');
    } finally {
      setBusy('');
    }
  }

  const shown = filter ? orders.filter((o) => o.status === filter) : orders;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--panel-border)] pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold panel-font-display text-[var(--panel-text)]">
            Gestión de Pedidos
          </h1>
          <p className="text-sm text-[var(--panel-muted)] mt-0.5">
            Administra preparación, despacho a domicilio y entregas en tienda.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="panel-btn-secondary px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar lista</span>
        </button>
      </div>

      {/* Filtros de estado con fondo sólido suave */}
      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((f) => {
          const count = f.key ? orders.filter((o) => o.status === f.key).length : orders.length;
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${active
                  ? 'bg-[var(--panel-primary)] text-white border-[var(--panel-primary)] shadow-sm'
                  : 'bg-slate-100/95 text-slate-700 border-slate-200 hover:bg-sky-50 hover:border-sky-300 hover:text-slate-900'
                }`}
            >
              <span>{f.label}</span>
              <span
                className={`text-[11px] px-1.5 py-0.5 rounded-full leading-none ${active
                    ? 'bg-white/20 text-white'
                    : 'bg-white text-slate-600 border border-slate-200/80'
                  }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Mensajes de estado */}
      {loading && (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="h-44 rounded-2xl skeleton-shimmer border border-[var(--panel-border)]" />
          ))}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
          <FiAlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && shown.length === 0 && (
        <div className="panel-card p-10 text-center space-y-2">
          <FiPackage className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No hay pedidos en esta categoría</p>
          <p className="text-xs text-slate-500">
            Cambia el filtro superior o actualiza para ver nuevas órdenes.
          </p>
        </div>
      )}

      {/* Tarjetas de Pedidos */}
      <div className="space-y-4">
        {shown.map((o) => {
          const isDelivery = o.delivery_type === 'DELIVERY';
          const isPaid = o.payment_status === 'PAID';
          const isVoided = o.status === 'CANCELLED' || o.status === 'EXPIRED';

          return (
            <article key={o.id} className="panel-card p-5 md:p-6 space-y-5 border border-[var(--panel-border)]">
              {/* Fila 1: Identificador, Badges y Total */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-bold tracking-tight text-slate-900">
                      Pedido #{o.id.slice(0, 8).toUpperCase()}
                    </span>
                    {getOrderBadge(o.status)}
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${isPaid
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                    >
                      {isPaid ? 'Pagado' : 'Pago pendiente'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      {isDelivery ? (
                        <>
                          <FiTruck className="w-3.5 h-3.5 text-[var(--panel-primary)]" /> Envío a domicilio
                        </>
                      ) : (
                        <>
                          <FiShoppingBag className="w-3.5 h-3.5 text-[var(--panel-primary)]" /> Recogida en tienda
                        </>
                      )}
                    </span>
                    <span>•</span>
                    <span>{new Date(o.created_at).toLocaleString('es-BO')}</span>
                  </div>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-[11px] uppercase tracking-wider text-slate-500 block">Total pedido</span>
                  <span
                    className={`text-xl font-bold ${isVoided ? 'text-slate-400 line-through' : 'text-[var(--panel-primary)]'
                      }`}
                  >
                    {formatBOB(o.total)}
                  </span>
                </div>
              </div>

              {/* Fila 2: Detalle de productos y notas */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 space-y-3">
                  <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-3.5 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                      Artículos solicitados
                    </span>
                    {o.order_items?.map((i, j) => (
                      <div
                        key={i.id || j}
                        className="flex justify-between items-center gap-2 text-xs py-1.5 border-b border-slate-200/70 last:border-0"
                      >
                        <span className="text-slate-800 font-medium">
                          <strong className="text-[var(--panel-primary)] mr-1.5">{i.quantity}x</strong>
                          {i.name_snapshot || i.product_name || i.name || i.product_id}
                        </span>
                        <span className="font-semibold text-slate-700 shrink-0">
                          {formatBOB(i.subtotal ?? Number(i.unit_price) * i.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {!isDelivery && o.pickup_deadline && (
                    <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-xs text-sky-900 flex items-center gap-2">
                      <FiCalendar className="w-4 h-4 text-sky-600 shrink-0" />
                      <span>
                        Fecha límite de recogida:{' '}
                        <strong>{new Date(o.pickup_deadline).toLocaleString('es-BO')}</strong>
                      </span>
                    </div>
                  )}

                  {o.notes && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                      <FiFileText className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block text-[11px] uppercase tracking-wider text-amber-800">
                          Notas del cliente
                        </strong>
                        <p className="whitespace-pre-wrap mt-0.5 text-amber-900/90">{o.notes}</p>
                      </div>
                    </div>
                  )}

                  {/* Acciones de preparación del comercio */}
                  {isPaid &&
                    (o.status === 'CONFIRMED' ||
                      o.status === 'PREPARING' ||
                      (o.status === 'READY' && !isDelivery)) && (
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        {o.status === 'CONFIRMED' && (
                          <button
                            type="button"
                            disabled={busy === o.id}
                            onClick={() => void transition(o.id, 'PREPARING')}
                            className="panel-btn-primary px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                          >
                            <FiPlay className="w-3.5 h-3.5" />
                            <span>Iniciar preparación</span>
                          </button>
                        )}
                        {o.status === 'PREPARING' && (
                          <button
                            type="button"
                            disabled={busy === o.id}
                            onClick={() => void transition(o.id, 'READY')}
                            className="panel-btn-primary px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                          >
                            <FiCheck className="w-4 h-4" />
                            <span>
                              {isDelivery ? 'Marcar listo para despachar' : 'Marcar listo para recoger'}
                            </span>
                          </button>
                        )}
                        {o.status === 'READY' && !isDelivery && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl">
                            <FiCheckCircle className="w-4 h-4" /> Listo en tienda: esperando al comprador
                          </span>
                        )}
                      </div>
                    )}
                </div>

                {/* Columna derecha: Módulo de Asignación Delivery y Chat */}
                <div className="lg:col-span-5 space-y-4">
                  {isDelivery && isPaid && (
                    <OrderDelivery orderId={o.id} merchant ready={o.status === 'READY'} />
                  )}

                  <OrderChat
                    orderId={o.id}
                    peerRole="B2C"
                    peerName={(o as PurchaseOrder & { customer_name?: string }).customer_name ?? 'Comprador'}
                  />
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}