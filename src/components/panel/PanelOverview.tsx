import { useState, useEffect, useMemo } from "react";
import { FiCalendar, FiFilter } from "react-icons/fi";
import { getPanelTheme } from "../../lib/panel-themes";
import { listSales } from "../../lib/commerce/client";
import { type PurchaseOrder, formatBOB } from "../../lib/types/commerce";
import type { ProductWithMedia } from "../../lib/types/types";

interface PanelOverviewProps {
  niche: string;
  storeName: string;
  products: ProductWithMedia[];
  onNavigateProducts: () => void;
  onNavigateNewProduct: () => void;
}

type DatePreset = "ALL" | "TODAY" | "WEEK" | "MONTH" | "CUSTOM";
type LimitOption = "5" | "10" | "25" | "ALL";

const STATUS_META: Record<string, { label: string; cls: string }> = {
  COMPLETED: { label: "Completado", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
  CONFIRMED: { label: "Pagado", cls: "bg-sky-50 text-sky-700 border border-sky-200" },
  PREPARING: { label: "Preparando", cls: "bg-indigo-50 text-indigo-700 border border-indigo-200" },
  READY: { label: "Listo", cls: "bg-violet-50 text-violet-700 border border-violet-200" },
  PENDING_PAYMENT: { label: "Pendiente", cls: "bg-amber-50 text-amber-700 border border-amber-200" },
  DISPUTED: { label: "En disputa", cls: "bg-orange-50 text-orange-700 border border-orange-200" },
  CANCELLED: { label: "Cancelado / Reembolsado", cls: "bg-red-50 text-red-700 border border-red-200" },
  EXPIRED: { label: "Vencido", cls: "bg-slate-100 text-slate-600 border border-slate-200" },
};

function toLocalDateInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

export function PanelOverview({
  niche,
  storeName,
  products,
  onNavigateProducts,
  onNavigateNewProduct,
}: PanelOverviewProps) {
  const theme = getPanelTheme(niche);

  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersFailed, setOrdersFailed] = useState(false);

  // Filtros del card de pedidos
  const [datePreset, setDatePreset] = useState<DatePreset>("ALL");
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return toLocalDateInput(d);
  });
  const [customTo, setCustomTo] = useState(() => toLocalDateInput(new Date()));
  const [limitOption, setLimitOption] = useState<LimitOption>("5");

  useEffect(() => {
    let active = true;
    listSales()
      .then((sales) => { if (active) setOrders(sales); })
      .catch(() => { if (active) setOrdersFailed(true); })
      .finally(() => { if (active) setLoadingOrders(false); });
    return () => { active = false; };
  }, []);

  // Métricas globales de la tienda
  const settledOrders = orders.filter(
    (order) => order.payment_status === "PAID" && order.status === "COMPLETED"
  );
  const escrowOrders = orders.filter(
    (order) =>
      order.payment_status === "PAID" &&
      ["CONFIRMED", "PREPARING", "READY", "DISPUTED"].includes(order.status)
  );
  const pendingOrders = orders.filter((order) =>
    ["CONFIRMED", "PREPARING", "READY"].includes(order.status)
  );

  const settledSalesBs = settledOrders.reduce((sum, order) => sum + Number(order.total), 0);
  const escrowBs = escrowOrders.reduce((sum, order) => sum + Number(order.total), 0);
  const lowStockCount = products.filter((p) => p.stock <= 5).length;

  // Pedidos filtrados por periodo
  const filteredOrders = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    return orders.filter((ord) => {
      const ts = Date.parse(ord.created_at);
      if (!Number.isFinite(ts)) return false;

      if (datePreset === "TODAY") {
        return ts >= startOfToday;
      }
      if (datePreset === "WEEK") {
        return ts >= startOfToday - 6 * 86400000;
      }
      if (datePreset === "MONTH") {
        return ts >= startOfToday - 29 * 86400000;
      }
      if (datePreset === "CUSTOM") {
        const fromTs = customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : -Infinity;
        const toTs = customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : Infinity;
        return ts >= fromTs && ts <= toTs;
      }
      return true;
    });
  }, [orders, datePreset, customFrom, customTo]);

  const filteredSettledBs = useMemo(
    () =>
      filteredOrders
        .filter((o) => o.payment_status === "PAID" && o.status === "COMPLETED")
        .reduce((sum, o) => sum + Number(o.total), 0),
    [filteredOrders]
  );

  const visibleOrders = useMemo(() => {
    if (limitOption === "ALL") return filteredOrders;
    return filteredOrders.slice(0, Number(limitOption));
  }, [filteredOrders, limitOption]);

  const metrics = [
    {
      icon: theme.icons.sales,
      label: "Ingresos acreditados",
      value: ordersFailed || loadingOrders ? "—" : formatBOB(settledSalesBs),
      delta:
        escrowBs > 0
          ? `${settledOrders.length} cerrados · ${formatBOB(escrowBs)} en Escrow`
          : `${settledOrders.length} completados`,
    },
    {
      icon: theme.icons.activity,
      label: "Pedidos por despachar",
      value: ordersFailed || loadingOrders ? "—" : String(pendingOrders.length),
      delta: pendingOrders.length > 0 ? "En curso" : "Al día",
    },
    {
      icon: theme.icons.products,
      label: "Productos en Catálogo",
      value: String(products.length),
      delta: lowStockCount > 0 ? `${lowStockCount} con stock bajo` : "Stock saludable",
    },
    {
      icon: theme.icons.rating,
      label: "Total Pedidos",
      value: ordersFailed || loadingOrders ? "—" : String(orders.length),
      delta: `${orders.filter((o) => o.status === "CANCELLED").length} cancelados`,
    },
  ];

  const presetButtons: { id: DatePreset; label: string }[] = [
    { id: "ALL", label: "Todo" },
    { id: "TODAY", label: "Hoy" },
    { id: "WEEK", label: "7 días" },
    { id: "MONTH", label: "30 días" },
    { id: "CUSTOM", label: "Rango" },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl lg:text-3xl font-bold panel-font-display text-[var(--panel-text)]">
            Bienvenido, {theme.roleGreeting}
          </h1>
          <p className="text-sm text-[var(--panel-muted)] mt-1">
            Resumen en tiempo real de <span className="text-[var(--panel-text)] font-semibold">{storeName}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={onNavigateNewProduct}
          className="panel-btn-primary px-4 py-2.5 text-sm inline-flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <theme.icons.add className="w-4 h-4" />
          <span>Nuevo producto</span>
        </button>
      </div>

      {/* Métricas Reales */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 metric-grid">
        {metrics.map((m) => {
          const MetricIcon = m.icon;
          return (
            <div key={m.label} className="panel-card metric-card p-4 md:p-5 border border-[var(--panel-border)]">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="metric-icon p-2 rounded-lg text-[var(--panel-primary)] shrink-0">
                  <MetricIcon className="w-5 h-5" />
                </div>
                <span
                  className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider truncate"
                  style={{
                    backgroundColor: `${theme.primaryColor}18`,
                    color: theme.primaryColor,
                  }}
                >
                  {m.delta}
                </span>
              </div>
              <div className="text-lg md:text-xl lg:text-2xl font-bold tracking-tight metric-value text-[var(--panel-text)]">
                {m.value}
              </div>
              <div className="text-xs text-[var(--panel-muted)] mt-1">{m.label}</div>
            </div>
          );
        })}
      </div>

      {/* Grid: Pedidos Recientes (con filtros) y Alertas de Inventario */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 md:gap-6">
        <div className="panel-card p-4 md:p-6 lg:col-span-3 border border-[var(--panel-border)] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200/80">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2 text-[var(--panel-text)]">
                <theme.icons.trend className="w-4 h-4 text-[var(--panel-primary)]" />
                Últimos Pedidos Registrados
              </h2>
              <p className="text-xs text-[var(--panel-muted)] mt-0.5">
                Actividad reciente de compras · Acreditado en filtro:{" "}
                <strong className="text-emerald-700">{formatBOB(filteredSettledBs)}</strong>
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-full self-start sm:self-auto">
              {filteredOrders.length} {filteredOrders.length === 1 ? "pedido" : "pedidos"}
            </span>
          </div>

          {/* Barra de filtros por periodo y cantidad */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <FiFilter className="w-3.5 h-3.5 text-slate-400 mr-0.5 hidden sm:block" />
              {presetButtons.map((btn) => {
                const active = datePreset === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setDatePreset(btn.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-[var(--panel-primary)] text-white shadow-sm"
                        : "bg-white text-slate-600 border border-slate-200 hover:border-sky-300 hover:text-slate-900"
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              <label htmlFor="overview-limit" className="text-[11px] text-slate-500 font-medium">
                Mostrar:
              </label>
              <select
                id="overview-limit"
                value={limitOption}
                onChange={(e) => setLimitOption(e.target.value as LimitOption)}
                className="rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 focus:outline-none focus:border-[var(--panel-primary)] cursor-pointer"
              >
                <option value="5">5</option>
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="ALL">Todos</option>
              </select>
            </div>

            {datePreset === "CUSTOM" && (
              <div className="w-full flex flex-wrap items-center gap-2 pt-2 mt-1 border-t border-slate-200/80 text-[11px]">
                <FiCalendar className="w-3.5 h-3.5 text-[var(--panel-primary)] shrink-0" />
                <label className="flex items-center gap-1.5 text-slate-600">
                  <span>Desde</span>
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] text-slate-800 focus:outline-none focus:border-[var(--panel-primary)]"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-slate-600">
                  <span>Hasta</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] text-slate-800 focus:outline-none focus:border-[var(--panel-primary)]"
                  />
                </label>
              </div>
            )}
          </div>

          {loadingOrders ? (
            <div className="space-y-3 py-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 rounded-lg skeleton-shimmer" />
              ))}
            </div>
          ) : ordersFailed ? (
            <p role="alert" className="py-4 text-xs text-red-600">No se pudieron cargar las ventas.</p>
          ) : visibleOrders.length === 0 ? (
            <div className="text-center py-10 text-slate-500 text-xs bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              {orders.length === 0
                ? "No hay pedidos registrados todavía."
                : "No se encontraron pedidos en el periodo seleccionado."}
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {visibleOrders.map((ord) => {
                const badge = STATUS_META[ord.status] ?? {
                  label: ord.status,
                  cls: "bg-slate-100 text-slate-700 border border-slate-200",
                };
                const isVoided = ord.status === "CANCELLED" || ord.status === "EXPIRED";

                return (
                  <div
                    key={ord.id}
                    className="p-3.5 rounded-xl bg-slate-50/90 hover:bg-sky-50/60 border border-slate-200/80 transition-colors flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-slate-900 block font-mono">
                        Pedido #{ord.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(ord.created_at).toLocaleDateString("es-BO", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <div className="text-right space-y-1 shrink-0">
                      <span
                        className={`font-bold block ${
                          isVoided ? "text-slate-400 line-through" : "text-[var(--panel-primary)]"
                        }`}
                      >
                        {formatBOB(ord.total)}
                      </span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full inline-block ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="panel-card p-4 md:p-6 lg:col-span-2 border border-[var(--panel-border)] flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2 mb-3 text-[var(--panel-text)]">
              <theme.icons.activity className="w-4 h-4 text-[var(--panel-primary)]" />
              Estado del Inventario
            </h2>

            {products.filter((p) => p.stock <= 5).length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
                Todos tus productos cuentan con stock suficiente para atender pedidos.
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-[var(--panel-muted)] mb-2">Productos que requieren reposición:</p>
                {products
                  .filter((p) => p.stock <= 5)
                  .slice(0, 4)
                  .map((p) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-lg bg-slate-50/90 border border-slate-200/80 flex items-center justify-between text-xs"
                    >
                      <span className="truncate max-w-[140px] text-slate-900 font-medium">{p.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          p.stock === 0
                            ? "bg-red-50 text-red-700 border border-red-200"
                            : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}
                      >
                        {p.stock === 0 ? "Agotado" : `${p.stock} und.`}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onNavigateProducts}
            className="mt-5 w-full py-2.5 text-xs font-semibold text-center rounded-lg border border-slate-200 bg-slate-50 hover:border-[var(--panel-primary)] text-slate-700 hover:text-[var(--panel-primary)] transition-colors cursor-pointer"
          >
            Ver catálogo completo ({products.length}) →
          </button>
        </div>
      </div>
    </div>
  );
}