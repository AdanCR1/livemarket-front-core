import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { FiCrosshair, FiMapPin } from 'react-icons/fi';

export interface SelectedRouteData {
  lat: number;
  lng: number;
  routeGeoJson: any | null;
  distanceKm: number | null;
}

export function DeliveryRoutePicker({
  value,
  onChange,
}: {
  value: SelectedRouteData | null;
  onChange: (data: SelectedRouteData) => void;
}) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);
  const markerRef = useRef<import('leaflet').CircleMarker | null>(null);
  const [locating, setLocating] = useState(false);

  async function updateDestination(lat: number, lng: number, L?: typeof import('leaflet')) {
    const leaflet = L ?? (await import('leaflet'));
    const map = mapRef.current;
    if (!map) return;

    if (!markerRef.current) {
      markerRef.current = leaflet
        .circleMarker([lat, lng], {
          radius: 10,
          color: '#dc2626',
          fillColor: '#ef4444',
          fillOpacity: 0.95,
          weight: 3,
        })
        .addTo(map)
        .bindPopup('Punto de entrega seleccionado')
        .openPopup();
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }

    onChange({ lat, lng, routeGeoJson: null, distanceKm: null });
  }

  useEffect(() => {
    if (!mapContainer.current) return;
    let disposed = false;

    import('leaflet').then((L) => {
      if (disposed || !mapContainer.current) return;
      const initialCoords: [number, number] = value ? [value.lat, value.lng] : [-19.0431, -65.2592];
      const map = L.map(mapContainer.current).setView(initialCoords, 15);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);

      map.on('click', (e: import('leaflet').LeafletMouseEvent) => {
        void updateDestination(e.latlng.lat, e.latlng.lng, L);
      });

      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 150);

      if (value) {
        void updateDestination(value.lat, value.lng, L);
      }
    });

    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  function handleUseCurrentGPS() {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        mapRef.current?.setView([latitude, longitude], 16);
        void updateDestination(latitude, longitude);
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-market-border/60 bg-market-darker/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-market-white flex items-center gap-1.5">
          <FiMapPin className="text-theme-primary" /> Toca el mapa para fijar tu destino
        </span>
        <button
          type="button"
          onClick={handleUseCurrentGPS}
          disabled={locating}
          className="text-[11px] px-2.5 py-1 rounded-lg bg-theme-primary/20 text-theme-primary hover:bg-theme-primary/30 flex items-center gap-1 cursor-pointer"
        >
          <FiCrosshair className="w-3 h-3" />
          {locating ? 'Ubicando...' : 'Mi ubicación'}
        </button>
      </div>

      <div ref={mapContainer} className="h-52 w-full rounded-lg overflow-hidden border border-market-border/40 z-0" />

      {value ? (
        <p className="text-[11px] text-emerald-400">
          Destino fijado ({value.lat.toFixed(5)}, {value.lng.toFixed(5)})
        </p>
      ) : (
        <p className="text-[11px] text-amber-300">Haz clic sobre tu calle o domicilio en el mapa para continuar.</p>
      )}
    </div>
  );
}