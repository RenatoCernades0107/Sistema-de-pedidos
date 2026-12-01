"use client";

import dynamic from "next/dynamic";

const Visor3D = dynamic(() => import("./visor-3d"), {
  ssr: false,
  loading: () => <p role="status" className="text-muted-foreground grid h-full place-items-center text-sm">Cargando modelo 3D…</p>,
});
const PIEZAS: string[] = [];

export function VisorCompartido({ modelo }: { modelo: string }) {
  return (
    <div className="bg-card h-[min(75dvh,760px)] min-h-80 overflow-hidden rounded-2xl border">
      <Visor3D glbBase64={modelo} idsPiezas={PIEZAS} sinMedidas className="h-full" />
    </div>
  );
}
