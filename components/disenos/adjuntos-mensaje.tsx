"use client";

import { FileText, ImageOff } from "lucide-react";
import { useUrlFirmada } from "@/components/chat/urls-firmadas";
import { cn } from "@/lib/utils";
import { BUCKET_CAD_ADJUNTOS, esImagenAdjunto, pesoTexto, type AdjuntoCad } from "@/lib/cad/adjuntos";
import type { AbrirAdjunto } from "./archivos-conversacion";

function Adjunto({
  adjunto,
  onAbrir,
  tarjeta = false,
  activo = false,
}: {
  adjunto: AdjuntoCad;
  onAbrir?: AbrirAdjunto;
  tarjeta?: boolean;
  activo?: boolean;
}) {
  const imagen = esImagenAdjunto(adjunto.mime);
  const url = useUrlFirmada(imagen || !onAbrir ? adjunto.ruta : null, BUCKET_CAD_ADJUNTOS);
  const mostrarNombre = tarjeta || !imagen;
  const clase = cn(
    "bg-card hover:bg-muted/60 hover:border-primary/50 focus-visible:outline-ring flex min-w-0 max-w-full cursor-pointer items-center rounded-lg border text-left text-xs transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2",
    tarjeta ? "w-full gap-2 p-1.5" : imagen ? "size-24 overflow-hidden" : "w-fit max-w-60 gap-2 py-1.5 pr-3 pl-2",
    activo && "border-primary bg-primary/10",
  );
  const contenido = (
    <>
      <span className={cn(
        "grid shrink-0 place-items-center overflow-hidden",
        imagen ? "bg-muted text-muted-foreground" : "bg-red-500/10 text-red-600 dark:text-red-400",
        tarjeta ? "size-9 rounded-md" : imagen ? "size-full" : "size-7 rounded",
      )}>
        {imagen ? (
          url ? (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada de Storage, de vida corta
            <img src={url} alt="" loading="lazy" className="size-full object-cover" />
          ) : url === null ? (
            <ImageOff className="size-4" aria-hidden />
          ) : (
            <span className="bg-muted-foreground/10 size-full animate-pulse" />
          )
        ) : (
          <FileText className="size-4" aria-hidden />
        )}
      </span>
      {mostrarNombre && (
        <span className="min-w-0">
          <span className="block truncate font-medium">{adjunto.nombre}</span>
          <span className="text-muted-foreground block text-2xs">
            {imagen ? "Imagen" : "PDF"} · {pesoTexto(adjunto.tamano)}
            {!onAbrir && url === null && " · no disponible"}
          </span>
        </span>
      )}
    </>
  );

  return onAbrir ? (
    <button
      type="button"
      className={clase}
      title={adjunto.nombre}
      aria-label={`Abrir ${adjunto.nombre}`}
      aria-current={tarjeta && activo ? true : undefined}
      onClick={(e) => onAbrir(adjunto, e.currentTarget)}
    >
      {contenido}
    </button>
  ) : (
    <a
      href={url ?? undefined}
      target="_blank"
      rel="noopener noreferrer"
      className={clase}
      title={adjunto.nombre}
      aria-label={`Abrir ${adjunto.nombre}`}
    >
      {contenido}
    </a>
  );
}

export function AdjuntosMensaje({ adjuntos, onAbrir }: { adjuntos: AdjuntoCad[]; onAbrir?: AbrirAdjunto }) {
  if (!adjuntos.length) return null;
  return (
    <ul className="flex min-w-0 max-w-full flex-wrap justify-end gap-1.5" aria-label="Archivos adjuntos">
      {adjuntos.map((adjunto) => (
        <li key={adjunto.ruta} className="min-w-0 max-w-full">
          <Adjunto adjunto={adjunto} onAbrir={onAbrir} />
        </li>
      ))}
    </ul>
  );
}

export function GaleriaAdjuntos({
  adjuntos,
  activo,
  onAbrir,
  enFila = false,
}: {
  adjuntos: AdjuntoCad[];
  activo?: string;
  onAbrir: AbrirAdjunto;
  enFila?: boolean;
}) {
  return (
    <ul
      aria-label="Archivos de la conversación"
      className={cn(
        "min-w-0 gap-2",
        enFila ? "flex overflow-x-auto overscroll-x-contain pb-1" : "grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))]",
      )}
    >
      {adjuntos.map((adjunto) => (
        <li key={adjunto.ruta} className={enFila ? "w-36 shrink-0" : "min-w-0"}>
          <Adjunto adjunto={adjunto} onAbrir={onAbrir} activo={activo === adjunto.ruta} tarjeta />
        </li>
      ))}
    </ul>
  );
}
