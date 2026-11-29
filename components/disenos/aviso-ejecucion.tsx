"use client";

import { CirclePause, LoaderCircle } from "lucide-react";
import type { EstadoEjecucion } from "@/lib/cad/ejecuciones";

/**
 * Una línea sobre el cuadro de texto que dice que el asistente sigue trabajando
 * aunque se cierre la pestaña, o que se pausó (y se retoma solo con esta
 * pantalla abierta).
 */
export function AvisoEjecucion({ estado }: { estado: EstadoEjecucion | null }) {
  if (estado === "pausada") {
    return (
      <p className="text-muted-foreground mx-3 mb-1 flex items-center gap-1.5 text-xs" role="status">
        <CirclePause className="size-3.5 shrink-0" aria-hidden />
        Pausado: se retoma solo en unos segundos con esta pantalla abierta.
      </p>
    );
  }
  if (estado === "corriendo") {
    return (
      <p className="text-muted-foreground mx-3 mb-1 flex items-center gap-1.5 text-xs" role="status">
        <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden />
        Trabajando en segundo plano: puedes cerrar esta pestaña y volver después.
      </p>
    );
  }
  return null;
}
