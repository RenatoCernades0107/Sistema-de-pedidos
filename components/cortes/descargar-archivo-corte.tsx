"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { BUCKET_CORTES_ARCHIVOS } from "@/lib/cortes/archivos";
import type { DibujoArchivo } from "@/lib/cortes/figuras";
import { clienteNavegador } from "@/lib/supabase-cliente";
import { cn } from "@/lib/utils";

/** El archivo original (PDF o DXF) de una pieza cargada, para el taller: un enlace firmado que dura un minuto. */
export function DescargarArchivoCorte({ dibujo, className }: { dibujo: Pick<DibujoArchivo, "ruta" | "nombre">; className?: string }) {
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(false);
  if (!dibujo.ruta) return null;
  const bajar = async () => {
    setCargando(true);
    setError(false);
    const { data } = await clienteNavegador()
      .storage.from(BUCKET_CORTES_ARCHIVOS)
      .createSignedUrl(dibujo.ruta, 60, { download: dibujo.nombre });
    setCargando(false);
    if (data?.signedUrl) window.location.assign(data.signedUrl);
    else setError(true);
  };
  return (
    <button
      type="button"
      onClick={bajar}
      disabled={cargando}
      className={cn("text-primary inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline print:hidden", className)}
      title={`Descargar ${dibujo.nombre}`}
    >
      {cargando ? <Loader2 className="size-3 animate-spin" /> : <Download className="size-3" />}
      {error ? "No se pudo bajar" : "Original"}
    </button>
  );
}
