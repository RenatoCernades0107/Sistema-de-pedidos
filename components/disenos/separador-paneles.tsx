"use client";

import { useState, type CSSProperties } from "react";

const MINIMO = 28;
const MAXIMO = 72;

export function useAnchoPaneles() {
  const [ancho, setAncho] = useState(50);
  return { ancho, setAncho, estilo: { "--ancho-panel": `${ancho}%` } as CSSProperties };
}

export const COLUMNAS_AJUSTABLES = "lg:grid-cols-[minmax(0,var(--ancho-panel))_minmax(0,1fr)]";

export function SeparadorPaneles({ ancho, onAncho }: { ancho: number; onAncho: (ancho: number) => void }) {
  const ajustar = (valor: number) => onAncho(Math.min(MAXIMO, Math.max(MINIMO, valor)));

  return (
    <div
      role="separator"
      aria-label="Ajustar el ancho de los paneles"
      aria-orientation="vertical"
      aria-valuemin={MINIMO}
      aria-valuemax={MAXIMO}
      aria-valuenow={Math.round(ancho)}
      tabIndex={0}
      className="group absolute inset-y-0 left-(--ancho-panel) z-10 hidden w-3 -translate-x-1/2 touch-none cursor-col-resize items-center justify-center outline-none lg:flex"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const rect = e.currentTarget.parentElement?.getBoundingClientRect();
        if (rect?.width) ajustar(((e.clientX - rect.left) / rect.width) * 100);
      }}
      onDoubleClick={() => ajustar(50)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") ajustar(ancho - 3);
        else if (e.key === "ArrowRight") ajustar(ancho + 3);
        else if (e.key === "Home") ajustar(MINIMO);
        else if (e.key === "End") ajustar(MAXIMO);
        else return;
        e.preventDefault();
      }}
    >
      <span className="bg-border group-hover:bg-primary/60 group-focus-visible:bg-primary h-full w-px" aria-hidden />
      <span className="bg-border group-hover:bg-primary group-focus-visible:bg-primary absolute h-9 w-1 rounded-full" aria-hidden />
    </div>
  );
}
