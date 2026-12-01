"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AdjuntoCad } from "@/lib/cad/adjuntos";
import type { MensajeChat } from "./chat-mensajes";

export type AbrirAdjunto = (adjunto: AdjuntoCad, boton: HTMLButtonElement) => void;

/** Más recientes primero. Un mismo archivo puede estar en más de un mensaje. */
export function usePublicarAdjuntos(mensajes: MensajeChat[], publicar?: (archivos: AdjuntoCad[]) => void) {
  useEffect(() => {
    if (!publicar) return;
    const adjuntos = new Map<string, AdjuntoCad>();
    for (let i = mensajes.length - 1; i >= 0; i--) {
      for (const adjunto of mensajes[i].adjuntos ?? []) {
        if (!adjuntos.has(adjunto.ruta)) adjuntos.set(adjunto.ruta, adjunto);
      }
    }
    publicar([...adjuntos.values()]);
  }, [mensajes, publicar]);
}

export function useArchivosConversacion() {
  const [archivos, setArchivos] = useState<AdjuntoCad[]>([]);
  const [archivo, setArchivo] = useState<AdjuntoCad | null>(null);
  const origen = useRef<HTMLButtonElement | null>(null);

  const actualizar = useCallback((nuevos: AdjuntoCad[]) => {
    setArchivos((actuales) =>
      actuales.length === nuevos.length && actuales.every((a, i) => a.ruta === nuevos[i].ruta)
        ? actuales
        : nuevos,
    );
  }, []);

  const abrir: AbrirAdjunto = (adjunto, boton) => {
    origen.current ??= boton;
    setArchivo(adjunto);
  };

  const cerrar = useCallback((restaurarFoco = true) => {
    setArchivo(null);
    const boton = origen.current;
    origen.current = null;
    if (restaurarFoco) requestAnimationFrame(() => boton?.focus({ preventScroll: true }));
  }, []);

  return { archivos, archivo, actualizar, abrir, cerrar };
}
