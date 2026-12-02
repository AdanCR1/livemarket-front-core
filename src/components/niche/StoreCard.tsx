import { FallbackImage } from "../ui/FallbackImage";
import { buildMediaUrl } from "../../lib/constants";
import type { B2BStore } from "../../lib/types/types";

interface StoreCardProps {
  store: B2BStore;
  nicheSlug: string;
}

export function StoreCard({ store, nicheSlug }: StoreCardProps) {
  const logoUrl = buildMediaUrl(store.logo_url);

  return (
    <a
      href={`/${nicheSlug}/${store.profile_id}`}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:border-[#0284c7]/60 hover:shadow-xl hover:shadow-sky-900/10 no-underline animate-scale-in"
    >
      {/* Logo / Portada */}
      <div className="relative h-44 overflow-hidden bg-slate-950 border-b border-slate-200/80">
        <FallbackImage
          src={logoUrl}
          alt={`Logo de ${store.store_name}`}
          fallbackName={store.store_name}
          className="w-full h-full object-contain bg-slate-950 p-2 transition-transform duration-500 group-hover:scale-105"
        />

        {store.is_live && (
          <div className="absolute top-3 right-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-600 text-white text-[10px] font-bold uppercase tracking-wider shadow-md">
              <span className="h-1.5 w-1.5 rounded-full bg-white motion-safe:animate-pulse" />
              En vivo
            </span>
          </div>
        )}
      </div>

      {/* Información */}
      <div className="flex-1 p-5 space-y-2">
        <h3 className="text-base font-bold text-slate-900 group-hover:text-[#0284c7] transition-colors line-clamp-1">
          {store.store_name}
        </h3>

        <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
          <svg
            className="w-3.5 h-3.5 shrink-0 text-[#0284c7]"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
            />
          </svg>
          <span className="truncate">
            {store.city_name || "Ciudad"}
            {store.department_name ? `, ${store.department_name}` : ""}
          </span>
        </div>

        {store.local_address && (
          <p className="text-xs text-slate-500 truncate pl-5">
            {store.local_address}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70">
        <div className="flex items-center justify-between text-xs">
          <span
            className={`font-semibold inline-flex items-center gap-1.5 ${
              store.is_live ? "text-red-600" : "text-[#0284c7]"
            }`}
          >
            {store.is_live ? (
              <>
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                Transmitiendo ahora
              </>
            ) : (
              "Ver catálogo"
            )}
          </span>
          <svg
            className="w-4 h-4 text-slate-400 group-hover:text-[#0284c7] group-hover:translate-x-1 transition-all"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M9 5l7 7-7 7"
            />
          </svg>
        </div>
      </div>
    </a>
  );
}