"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowLeftRight, Download, Loader2, Maximize, Minus, Plus, X } from "lucide-react";
import { urlFirmada } from "@/components/chat/urls-firmadas";
import { PaginasPdf } from "@/components/paginas-pdf";
import { Button } from "@/components/ui/button";
import { BUCKET_CAD_ADJUNTOS, esImagenAdjunto, type AdjuntoCad } from "@/lib/cad/adjuntos";
import { cn } from "@/lib/utils";
import { guardarArchivo } from "./dxf-planchas";

const AJUSTADO = 100;
const MAX_ZOOM = 250;
const PASO_ZOOM = 25;

export function VisorAdjunto({
  adjunto,
  onCerrar,
  mover,
  className,
}: {
  adjunto: AdjuntoCad;
  onCerrar: () => void;
  mover?: { hacia: "izquierda" | "derecha"; onMover: () => void };
  className?: string;
}) {
  const tituloId = useId();
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [intento, setIntento] = useState(0);
  const [zoom, setZoom] = useState(AJUSTADO);
  const [carga, setCarga] = useState<{ intento: number; datos: Blob | null }>();
  const [imagenRota, setImagenRota] = useState(false);
  const datos = carga?.intento === intento ? carga.datos : undefined;
  const imagen = esImagenAdjunto(adjunto.mime);

  useEffect(() => {
    cerrarRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const control = new AbortController();
    void (async () => {
      try {
        const url = await urlFirmada(adjunto.ruta, BUCKET_CAD_ADJUNTOS);
        if (control.signal.aborted) return;
        if (!url) throw new Error("Archivo no disponible");
        const respuesta = await fetch(url, { signal: control.signal });
        if (!respuesta.ok) throw new Error("Archivo no disponible");
        const datos = await respuesta.blob();
        if (!control.signal.aborted) setCarga({ intento, datos });
      } catch {
        if (!control.signal.aborted) setCarga({ intento, datos: null });
      }
    })();
    return () => control.abort();
  }, [adjunto.ruta, intento]);

  const mostrarImagen = useCallback((elemento: HTMLImageElement | null) => {
    if (!elemento || !datos) return;
    const src = URL.createObjectURL(datos);
    elemento.src = src;
    return () => URL.revokeObjectURL(src);
  }, [datos]);

  const ajustar = () => {
    setZoom(AJUSTADO);
    areaRef.current?.scrollTo({ left: 0 });
  };
  const escala = `${zoom}%`;

  return (
    <section
      aria-labelledby={tituloId}
      className={cn("bg-muted/35 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden", className)}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onCerrar();
      }}
    >
      <header className="bg-card flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b p-2">
        <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-2">
          <Button ref={cerrarRef} variant="ghost" size="icon-sm" onClick={onCerrar} aria-label="Cerrar archivo" title="Cerrar archivo">
            <ArrowLeft className="lg:hidden" />
            <X className="max-lg:hidden" />
          </Button>
          <h2 id={tituloId} title={adjunto.nombre} className="min-w-0 truncate text-sm font-medium">{adjunto.nombre}</h2>
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          <Button variant="ghost" size="icon-sm" aria-label="Reducir zoom" title="Reducir zoom" disabled={!datos || zoom <= AJUSTADO || imagenRota} onClick={() => setZoom(zoom - PASO_ZOOM)}>
            <Minus />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Ajustar al panel" title="Ajustar al panel" disabled={!datos || imagenRota} onClick={ajustar}>
            <Maximize />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Aumentar zoom" title="Aumentar zoom" disabled={!datos || zoom >= MAX_ZOOM || imagenRota} onClick={() => setZoom(zoom + PASO_ZOOM)}>
            <Plus />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Descargar archivo" title="Descargar archivo" disabled={!datos} onClick={() => datos && guardarArchivo(datos, adjunto.nombre)}>
            <Download />
          </Button>
          {mover && (
            <Button variant="ghost" size="icon-sm" className="hidden lg:inline-flex" aria-label={`Mover a la ${mover.hacia}`} title={`Mover a la ${mover.hacia}`} onClick={mover.onMover}>
              <ArrowLeftRight />
            </Button>
          )}
        </div>
      </header>

      <div ref={areaRef} tabIndex={0} aria-label="Vista previa" className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain focus-visible:outline-ring focus-visible:-outline-offset-2">
        {datos === undefined && (
          <div role="status" className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm">
            <Loader2 aria-hidden className="size-4 animate-spin" /> Abriendo…
          </div>
        )}
        {(datos === null || imagenRota) && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-sm">
            <p role="status" className="text-muted-foreground">No se pudo mostrar el archivo.</p>
            <Button variant="outline" size="sm" onClick={() => {
              setImagenRota(false);
              setIntento((valor) => valor + 1);
            }}>Reintentar</Button>
          </div>
        )}
        {datos && !imagenRota && (imagen ? (
          <div className="p-3" style={{ width: escala, height: escala }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- se muestra el blob privado de Storage */}
            <img ref={mostrarImagen} alt={adjunto.nombre} className="block size-full object-contain" onError={() => setImagenRota(true)} />
          </div>
        ) : (
          <div className="min-h-full p-3" style={{ width: escala }}>
            <PaginasPdf archivo={datos} anchoMinimo={960} className="mx-auto flex flex-col gap-3" />
          </div>
        ))}
      </div>
    </section>
  );
}
