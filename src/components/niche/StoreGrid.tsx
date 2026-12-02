import { useState, useEffect } from "react";
import { StoreCard } from "./StoreCard";
import { SkeletonLoader } from "../ui/SkeletonLoader";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { StoreService, SUCRE_CITY_ID, normalizeSearch } from "../../lib/types/services";
import type { B2BStore } from "../../lib/types/types";
import { FiAlertCircle, FiMapPin, FiRotateCcw, FiSearch, FiSliders } from "react-icons/fi";

interface StoreGridProps {
  /** Slug del nicho (ej: "tecnologia") */
  nicheSlug: string;
}

export function StoreGrid({ nicheSlug }: StoreGridProps) {
  const [stores, setStores] = useState<B2BStore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [zone, setZone] = useState("");
  const [liveOnly, setLiveOnly] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setZone(params.get("zona") ?? "");
    setLiveOnly(params.get("vivo") === "1");
    let active = true;
    let reading = false;

    async function refresh() {
      if (reading || document.hidden) return;
      reading = true;
      const result = await StoreService.getStoresByNiche(nicheSlug);
      reading = false;
      if (!active) return;
      setStores(
        (result.data ?? []).filter(
          (store) => store.business_model === nicheSlug && store.city_id === SUCRE_CITY_ID
        )
      );
      setError(Boolean(result.error));
      setLoading(false);
    }

    void refresh();
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [nicheSlug]);

  function changeFilters(address: string, live: boolean) {
    setZone(address);
    setLiveOnly(live);
    const url = new URL(window.location.href);
    if (address) url.searchParams.set("zona", address);
    else url.searchParams.delete("zona");
    if (live) url.searchParams.set("vivo", "1");
    else url.searchParams.delete("vivo");
    window.history.replaceState(window.history.state, "", url);
  }

  const filteredStores = stores.filter(
    (store) =>
      normalizeSearch(store.local_address ?? "").includes(normalizeSearch(zone)) &&
      (!liveOnly || store.is_live === true)
  );

  const hasActiveFilters = zone.trim().length > 0 || liveOnly;
  const liveCount = filteredStores.filter((s) => s.is_live).length;

  if (loading) {
    return <SkeletonLoader variant="grid" count={6} message="Cargando tiendas del mercado..." />;
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 flex items-center justify-between gap-3"
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <FiAlertCircle className="w-4 h-4 shrink-0" />
          No pudimos consultar las tiendas.
        </span>
        <button
          type="button"
          className="px-3.5 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer"
          onClick={() => window.location.reload()}
        >
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Sidebar de filtros (fijo debajo del navbar en móvil y escritorio) */}
        <aside className="w-full lg:w-72 shrink-0 sticky top-[68px] lg:top-24 z-20">
          <div className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-2.5 sm:p-3 lg:p-5 shadow-sm lg:space-y-5">
            {/* Cabecera visible solo en escritorio */}
            <div className="hidden lg:flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-800 inline-flex items-center gap-2">
                <FiSliders className="w-3.5 h-3.5 text-[#0284c7]" />
                Filtros
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => changeFilters("", false)}
                  className="text-[11px] font-semibold text-[#0284c7] hover:text-sky-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <FiRotateCcw className="w-3 h-3" /> Limpiar
                </button>
              )}
            </div>

            {/* Controles: 1 fila compacta en móvil / columna en escritorio */}
            <div className="flex items-center gap-2 lg:flex-col lg:items-stretch lg:gap-4">
              {/* Buscador por zona */}
              <div className="flex-1 min-w-0 lg:space-y-2">
                <label
                  htmlFor="store-zone-search"
                  className="hidden lg:block text-xs font-semibold text-slate-700"
                >
                  Dirección o zona
                </label>
                <div className="relative">
                  <FiMapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="store-zone-search"
                    type="search"
                    value={zone}
                    maxLength={120}
                    placeholder="Zona o dirección..."
                    onChange={(event) => changeFilters(event.target.value, liveOnly)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 lg:py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/15 transition-all"
                  />
                </div>
              </div>

              {/* Interruptor En vivo ahora */}
              <label
                className={`shrink-0 flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 lg:px-3.5 lg:py-3 cursor-pointer transition-colors ${
                  liveOnly
                    ? "border-red-300 bg-red-50/90 text-red-700"
                    : "border-slate-200 bg-slate-50/80 hover:border-slate-300 text-slate-800"
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      liveOnly ? "bg-red-500 animate-pulse" : "bg-slate-400"
                    }`}
                  />
                  <span className="lg:hidden">En vivo</span>
                  <span className="hidden lg:inline">En vivo ahora</span>
                </span>
                <input
                  type="checkbox"
                  checked={liveOnly}
                  onChange={(event) => changeFilters(zone, event.target.checked)}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`hidden lg:flex w-9 h-5 rounded-full p-0.5 transition-colors items-center ${
                    liveOnly ? "bg-red-500 justify-end" : "bg-slate-300 justify-start"
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                </span>
              </label>

              {/* Botón limpiar compacto solo en móvil */}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => changeFilters("", false)}
                  aria-label="Limpiar filtros"
                  title="Limpiar filtros"
                  className="lg:hidden shrink-0 p-2 rounded-xl border border-slate-200 bg-slate-50 text-[#0284c7] hover:bg-sky-50 cursor-pointer"
                >
                  <FiRotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>

            {!hasActiveFilters && (
              <p className="hidden lg:block text-[11px] text-slate-400 leading-relaxed">
                Filtra comercios por ubicación en Sucre o muestra únicamente los que están transmitiendo en vivo.
              </p>
            )}
          </div>
        </aside>

        {/* Grilla de tiendas */}
        <div className="flex-1 w-full">
          {/* Barra superior de resultados */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5 pb-3 border-b border-slate-200/70">
            <p className="text-base text-[#0284c7]">
              <strong className="text-[#04abff] font-bold">{filteredStores.length}</strong>{" "}
              tienda{filteredStores.length !== 1 ? "s" : ""} encontrada
              {filteredStores.length !== 1 ? "s" : ""}
            </p>

            {liveCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-red-50 border border-red-200 text-xs text-red-600 font-semibold inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse-live" />
                {liveCount} en vivo
              </span>
            )}
          </div>

          {filteredStores.length === 0 ? (
            <div className="rounded-2xl border border-slate-200/90 bg-white/90 py-16 px-6 flex flex-col items-center justify-center text-center shadow-xs animate-fade-in">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                <FiSearch className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900 mb-1">Sin resultados</h3>
              <p className="text-slate-500 text-xs max-w-sm">
                {liveOnly
                  ? "No hay tiendas en vivo con estos filtros."
                  : "No se encontraron tiendas con estos filtros."}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => changeFilters("", false)}
                  className="mt-4 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Restablecer filtros
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredStores
                .sort((a, b) => (b.is_live ? 1 : 0) - (a.is_live ? 1 : 0))
                .map((store) => (
                  <StoreCard
                    key={store.profile_id}
                    store={store}
                    nicheSlug={nicheSlug}
                  />
                ))}
            </div>
          )}
        </div>
      </div>
    </ErrorBoundary>
  );
}