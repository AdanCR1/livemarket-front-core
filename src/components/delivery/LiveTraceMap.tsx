import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import 'leaflet/dist/leaflet.css';
import { FiCrosshair, FiFlag, FiMaximize2, FiNavigation, FiUser, FiX } from 'react-icons/fi';

export interface LiveTraceMapProps {
  routeGeoJson?: { type?: string; coordinates?: [number, number][] } | null;
  lastLat: number | null;
  lastLng: number | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
  heightClass?: string;
  title?: string;
  /** Cuando es true (IN_TRANSIT), mantiene la cámara centrada siguiendo al repartidor */
  isLive?: boolean;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function extractTrailLatLngs(routeGeoJson?: LiveTraceMapProps['routeGeoJson']): [number, number][] {
  if (!routeGeoJson || routeGeoJson.type !== 'LineString' || !Array.isArray(routeGeoJson.coordinates)) {
    return [];
  }
  return routeGeoJson.coordinates
    .filter(
      (pt): pt is [number, number] =>
        Array.isArray(pt) &&
        pt.length >= 2 &&
        typeof pt[0] === 'number' &&
        typeof pt[1] === 'number' &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1])
    )
    .map(([lng, lat]) => [lat, lng]);
}

function createPinHtml(kind: 'origin' | 'driver' | 'destination', live = false): string {
  if (kind === 'origin') {
    return `
      <div style="width:30px;height:30px;border-radius:9999px;background:#16a34a;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(22,163,74,0.45);display:flex;align-items:center;justify-content:center;color:#ffffff;">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>
        </svg>
      </div>`;
  }

  if (kind === 'destination') {
    return `
      <div style="width:34px;height:34px;border-radius:9999px;background:#e11d48;border:2.5px solid #ffffff;box-shadow:0 4px 12px rgba(225,29,72,0.45);display:flex;align-items:center;justify-content:center;color:#ffffff;">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
        </svg>
      </div>`;
  }

  // Repartidor (moto)
  const pulse = live
    ? `<span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(49,46,129,0.28);animation:ping 1.6s cubic-bezier(0,0,0.2,1) infinite;"></span>`
    : '';
  return `
    <div style="position:relative;width:38px;height:38px;display:flex;align-items:center;justify-content:center;">
      ${pulse}
      <div style="position:relative;width:38px;height:38px;border-radius:9999px;background:linear-gradient(135deg,#1e3a8a,#0284c7);border:3px solid #ffffff;box-shadow:0 4px 14px rgba(30,58,138,0.55);display:flex;align-items:center;justify-content:center;color:#ffffff;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="5.5" cy="17.5" r="3"/><circle cx="18.5" cy="17.5" r="3"/>
          <path d="M15 6h2l3 5h-4l-2-3h-4l-2 4h5"/>
          <path d="M5.5 17.5L9 11h4"/>
        </svg>
      </div>
    </div>`;
}

function TraceCanvas({
  routeGeoJson,
  lastLat,
  lastLng,
  dropoffLat,
  dropoffLng,
  heightClass,
  isLive = false,
  recenterSignal = 0,
}: LiveTraceMapProps & { recenterSignal?: number }) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);
  const layerGroupRef = useRef<import('leaflet').LayerGroup | null>(null);
  const fittedRef = useRef(false);

  const trail = useMemo(() => extractTrailLatLngs(routeGeoJson), [routeGeoJson]);
  const trailKey = useMemo(() => JSON.stringify(trail), [trail]);
  const hasDriver = typeof lastLat === 'number' && typeof lastLng === 'number';
  const hasDropoff = typeof dropoffLat === 'number' && typeof dropoffLng === 'number';

  useEffect(() => {
    if (!mapEl.current) return;
    let disposed = false;

    import('leaflet').then((L) => {
      if (disposed || !mapEl.current) return;
      const center: [number, number] = hasDriver
        ? [lastLat!, lastLng!]
        : hasDropoff
          ? [dropoffLat!, dropoffLng!]
          : trail[0] ?? [-19.0431, -65.2592];

      const map = L.map(mapEl.current, {
        zoomControl: true,
        attributionControl: true,
      }).setView(center, 16);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap',
        maxZoom: 19,
        keepBuffer: 4,
        updateWhenIdle: false,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerGroupRef.current = group;
      fittedRef.current = false;

      window.setTimeout(() => {
        if (!disposed) map.invalidateSize();
      }, 120);
    });

    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !mapRef.current || !layerGroupRef.current) return;
      const map = mapRef.current;
      const group = layerGroupRef.current;
      group.clearLayers();

      const boundsPoints: [number, number][] = [];

      // Trazabilidad con doble capa: halo blanco + línea índigo oscuro de alto contraste
      if (trail.length >= 2) {
        L.polyline(trail, {
          color: '#ffffff',
          weight: 8,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);

        L.polyline(trail, {
          color: '#312e81',
          weight: 4.5,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);

        boundsPoints.push(...trail);
      }

      if (trail.length >= 1) {
        const origin = trail[0];
        boundsPoints.push(origin);
        L.marker(origin, {
          icon: L.divIcon({
            className: '',
            html: createPinHtml('origin'),
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          }),
          zIndexOffset: 100,
        })
          .addTo(group)
          .bindPopup('<strong>Punto de partida</strong><br/>Inicio real del recorrido');
      }

      if (hasDropoff) {
        const dest: [number, number] = [dropoffLat!, dropoffLng!];
        boundsPoints.push(dest);
        L.marker(dest, {
          icon: L.divIcon({
            className: '',
            html: createPinHtml('destination'),
            iconSize: [34, 34],
            iconAnchor: [17, 17],
          }),
          zIndexOffset: 200,
        })
          .addTo(group)
          .bindPopup('<strong>Destino del comprador</strong>');
      }

      if (hasDriver) {
        const curr: [number, number] = [lastLat!, lastLng!];
        boundsPoints.push(curr);
        L.marker(curr, {
          icon: L.divIcon({
            className: '',
            html: createPinHtml('driver', isLive),
            iconSize: [38, 38],
            iconAnchor: [19, 19],
          }),
          zIndexOffset: 400,
        })
          .addTo(group)
          .bindPopup(isLive ? '<strong>Repartidor en camino</strong>' : '<strong>Última ubicación del repartidor</strong>');
      }

      // Modo en vivo: siempre mantiene centrado al repartidor
      if (isLive && hasDriver) {
        if (!fittedRef.current) {
          map.setView([lastLat!, lastLng!], Math.max(map.getZoom(), 16), { animate: false });
          fittedRef.current = true;
        } else {
          map.panTo([lastLat!, lastLng!], { animate: true, duration: 0.55 });
        }
        return;
      }

      // Modo histórico/evidencia: encuadra el recorrido completo
      if (!fittedRef.current && boundsPoints.length >= 2) {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [40, 40], maxZoom: 16 });
        fittedRef.current = true;
      } else if (!fittedRef.current && boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 16);
        fittedRef.current = true;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [lastLat, lastLng, dropoffLat, dropoffLng, trailKey, isLive]);

  // Botón manual de recentrado
  useEffect(() => {
    if (recenterSignal === 0 || !mapRef.current) return;
    if (hasDriver) {
      mapRef.current.setView([lastLat!, lastLng!], 16, { animate: true });
    } else if (hasDropoff) {
      mapRef.current.setView([dropoffLat!, dropoffLng!], 16, { animate: true });
    }
  }, [recenterSignal]);

  return (
    <div
      ref={mapEl}
      className={`${heightClass ?? 'h-56'} w-full rounded-xl overflow-hidden bg-slate-100`}
    />
  );
}

export function LiveTraceMap(props: LiveTraceMapProps) {
  const [expanded, setExpanded] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);

  const trail = useMemo(() => extractTrailLatLngs(props.routeGeoJson), [props.routeGeoJson]);
  const hasDriver = typeof props.lastLat === 'number' && typeof props.lastLng === 'number';
  const hasDropoff = typeof props.dropoffLat === 'number' && typeof props.dropoffLng === 'number';
  const distanceMeters =
    hasDriver && hasDropoff
      ? Math.round(haversineMeters(props.lastLat!, props.lastLng!, props.dropoffLat!, props.dropoffLng!))
      : null;

  // Cerrar con Escape y bloquear scroll mientras el modal está abierto
  useEffect(() => {
    if (!expanded) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const distanceText =
    distanceMeters === null
      ? null
      : distanceMeters >= 1000
        ? `${(distanceMeters / 1000).toFixed(2)} km`
        : `${distanceMeters} m`;

  return (
    <div className="space-y-2">
      {/* isolate evita que Leaflet o el botón Ampliar se superpongan a otros elementos de la página */}
      <div className="relative isolate rounded-xl border border-slate-200 overflow-hidden bg-slate-100 shadow-xs">
        <TraceCanvas {...props} />
        <button
          type="button"
          onClick={() => setExpanded(true)}
          title="Ampliar mapa"
          className="absolute top-2.5 right-2.5 z-[500] px-2.5 py-1.5 rounded-lg bg-white/95 hover:bg-sky-50 text-slate-800 hover:text-sky-700 border border-slate-200 text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-md cursor-pointer backdrop-blur-sm transition-colors"
        >
          <FiMaximize2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Ampliar</span>
        </button>
      </div>

      {/* Leyenda clara y entendible */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
          <FiFlag className="w-3 h-3 text-emerald-600" /> Inicio
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 font-medium">
          <FiNavigation className="w-3 h-3 text-indigo-700" /> Repartidor ({trail.length} pts)
        </span>
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 font-medium">
          <FiUser className="w-3 h-3 text-rose-600" /> Destino
        </span>
        {distanceText && (
          <span className="ml-auto px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
            A {distanceText}
          </span>
        )}
      </div>

      {/* Modal centrado en document.body sin scroll del fondo */}
      {expanded &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={props.title ?? 'Mapa de trazabilidad GPS'}
            onClick={() => setExpanded(false)}
            className="fixed inset-0 z-[9999] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5 overflow-hidden overscroll-none animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-5xl h-[88dvh] max-h-[820px] rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
            >
              {/* Header del modal */}
              <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-amber-50 via-orange-50/80 to-rose-50/70 text-stone-800 border-b border-stone-200/60 flex items-center justify-between gap-3 shrink-0">

                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold truncate">
                    {props.title ?? 'Trazabilidad GPS del Recorrido'}
                  </h3>
                  <p className="text-[11px] text-white/85">
                    {props.isLive
                      ? 'Seguimiento centrado en tiempo real del repartidor'
                      : 'Evidencia del recorrido registrado por el servidor'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasDriver && (
                    <button
                      type="button"
                      onClick={() => setRecenterSignal((n) => n + 1)}
                      title="Centrar en repartidor"
                      className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FiCrosshair className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Centrar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="p-2 rounded-xl bg-white/15 hover:bg-black/10 text-black transition-colors cursor-pointer"
                    aria-label="Cerrar mapa"
                  >
                    <FiX className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Mapa ocupando todo el cuerpo del modal */}
              <div className="flex-1 relative isolate bg-slate-100 p-2 sm:p-3 min-h-0">
                <TraceCanvas
                  {...props}
                  heightClass="h-full"
                  recenterSignal={recenterSignal}
                />
              </div>

              {/* Leyenda inferior del modal */}
              <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-2 text-xs shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                  <FiFlag className="w-3.5 h-3.5 text-emerald-600" /> Origen real
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold">
                  <span className="w-3 h-1 rounded-full bg-indigo-900 inline-block" /> Ruta recorrida ({trail.length} pts)
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 border border-sky-200 text-sky-900 font-semibold">
                  <FiNavigation className="w-3.5 h-3.5 text-sky-700" /> Repartidor (moto)
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                  <FiUser className="w-3.5 h-3.5 text-rose-600" /> Destino comprador
                </span>
                {distanceText && (
                  <span className="ml-auto px-3 py-1 rounded-full bg-white border border-slate-200 text-slate-800 font-bold">
                    Distancia al destino: {distanceText}
                  </span>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}