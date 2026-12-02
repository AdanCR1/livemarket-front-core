import type { ReactNode, CSSProperties } from "react";
import { getPanelTheme } from "../../lib/panel-themes";

interface ThemeProviderProps {
  niche: string;
  children: ReactNode;
}

export function ThemeProvider({ niche, children }: ThemeProviderProps) {
  const theme = getPanelTheme(niche);

  const customStyles: CSSProperties = {
    "--panel-primary": theme.primaryColor,
    "--panel-accent": theme.accentColor,
    "--panel-bg": theme.bgColor,
    "--panel-surface": theme.surfaceColor,
    "--panel-font-display": theme.fontDisplay,
  } as CSSProperties;

  return (
    <div
      className="panel relative min-h-screen overflow-x-hidden"
      data-niche={theme.niche}
      style={customStyles}
    >
      {/* ── Fondo Temático Fijo para el Panel B2B ── */}
      {/* ── Fondo Temático Fijo y Centrado para el Panel ── */}
      <div
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden w-screen h-screen"
        aria-hidden="true"
      >
        {/* 1. Imagen más oscura, nítida (sin blur) y con menos contraste para que los colores resalten */}
        <img
          src={theme.dashboardBgImage}
          alt=""
          className="w-full h-full object-cover object-center min-w-full min-h-full filter brightness-[0.5]"
        />

        {/* 2. Gradientes con mayor claridad e intensidad (colores más vivos) */}
        <div
          className="absolute inset-0 w-full h-full"
          style={{
            background: `linear-gradient(180deg, rgba(253, 253, 253, 0.95) 15%, rgba(253, 253, 253, 0) 55%)`,
          }}
        />
      </div>

      {/* Contenedor relativo para asegurar z-index sobre el fondo */}
      <div className="relative z-10 flex flex-col min-h-screen">
        {children}
      </div>
    </div>
  );
}