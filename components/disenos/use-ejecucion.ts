"use client";

/**
 * Mirar una ejecución del asistente desde el navegador (`lib/cad/ejecucion.ts`):
 * leer sus eventos de `cad_eventos_ejecucion` según llegan y, si se quedó
 * pausada o sin señales, retomarla con la sesión de quien mira.
 *
 * Se leen cada poco (no por Realtime): es una consulta chica por pantalla
 * abierta, y no se pierde nada si la conexión se cae un rato.
 */

import { useEffect, useRef, useState } from "react";
import { clienteNavegador } from "@/lib/supabase-cliente";
import {
  CAMPOS_EJECUCION,
  ESTADOS_ACTIVOS,
  deEjecucion,
  esActiva,
  hayQueRetomar,
  type EjecucionResumen,
} from "@/lib/cad/ejecuciones";
import { deEvento, type EventoChat } from "./chat-sse";

const esperar = (ms: number, senal: AbortSignal) =>
  new Promise<void>((listo) => {
    const t = setTimeout(listo, ms);
    senal.addEventListener("abort", () => (clearTimeout(t), listo()), { once: true });
  });

const oculto = () => typeof document !== "undefined" && document.hidden;

/** Pide el tramo siguiente de una ejecución pausada o sin señales (lo toma solo si le toca). */
export async function retomarEjecucion(id: string): Promise<void> {
  await fetch(`/api/disenos/ejecuciones/${id}/continuar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }).catch(() => {});
}

/** La ejecución viva de un diseño o de un proyecto, si hay. */
export async function buscarEjecucionActiva(destino: { disenoId?: string; proyectoId?: string }): Promise<EjecucionResumen | null> {
  const sb = clienteNavegador();
  let q = sb.from("cad_ejecuciones").select(CAMPOS_EJECUCION).in("estado", [...ESTADOS_ACTIVOS]);
  q = destino.proyectoId ? q.eq("proyecto_id", destino.proyectoId) : q.eq("diseno_id", destino.disenoId ?? "");
  const { data } = await q.order("creado_en", { ascending: false }).limit(1).maybeSingle();
  return data ? deEjecucion(data) : null;
}

/**
 * Sigue los eventos de la ejecución `id` hasta su `fin` (o hasta que se corte
 * `senal`). Con `ponerseAlDia`, los que ya estaban cuando se empezó a mirar
 * llegan marcados como `historico`.
 */
export async function observarEjecucion(
  id: string,
  opciones: {
    senal: AbortSignal;
    ponerseAlDia?: boolean;
    alEvento: (evento: EventoChat, historico: boolean) => void;
    alEstado?: (ejecucion: EjecucionResumen) => void;
  },
): Promise<void> {
  const sb = clienteNavegador();
  const { senal } = opciones;
  let ultimo = 0;
  let primera = true;
  let ultimoEstado = 0;
  let ultimoRetomo = 0;
  let terminada = false;

  while (!senal.aborted) {
    const { data, error } = await sb
      .from("cad_eventos_ejecucion")
      .select("id, evento")
      .eq("ejecucion_id", id)
      .gt("id", ultimo)
      .order("id", { ascending: true })
      .limit(500);
    if (senal.aborted) return;
    if (!error) {
      for (const f of data ?? []) {
        ultimo = f.id;
        const evento = deEvento(f.evento);
        if (!evento) continue;
        opciones.alEvento(evento, primera && !!opciones.ponerseAlDia);
        if (evento.tipo === "fin") return;
      }
      primera = false;
      // Terminó sin `fin` (el tramo murió al cerrar): no hay más que esperar.
      if (terminada && !(data ?? []).length) return;
    }

    if (Date.now() - ultimoEstado > 4000) {
      ultimoEstado = Date.now();
      const { data: fila } = await sb.from("cad_ejecuciones").select(CAMPOS_EJECUCION).eq("id", id).maybeSingle();
      if (fila) {
        const ejecucion = deEjecucion(fila);
        opciones.alEstado?.(ejecucion);
        if (!esActiva(ejecucion.estado)) terminada = true;
        else if (hayQueRetomar(ejecucion) && Date.now() - ultimoRetomo > 20_000) {
          ultimoRetomo = Date.now();
          void retomarEjecucion(id);
        }
      } else if (!error) return;
    }

    await esperar(terminada ? 300 : oculto() ? 2500 : 600, senal);
  }
}

/**
 * La última ejecución de cada diseño, al día (para el panel de un proyecto). Si
 * alguna quedó pausada o sin señales, la retoma.
 */
export function useEjecucionesDeDisenos(
  disenoIds: string[],
  /** Algún asistente terminó (pasó de vivo a listo, con error o detenido). */
  alTerminar?: () => void,
): Record<string, EjecucionResumen> {
  const [porDiseno, setPorDiseno] = useState<Record<string, EjecucionResumen>>({});
  const clave = [...disenoIds].sort().join(",");
  const retomadas = useRef(new Map<string, number>());
  const alTerminarRef = useRef(alTerminar);
  useEffect(() => {
    alTerminarRef.current = alTerminar;
  }, [alTerminar]);
  const antes = useRef<Record<string, EjecucionResumen["estado"]>>({});

  useEffect(() => {
    const ids = clave ? clave.split(",") : [];
    if (!ids.length) return;
    const control = new AbortController();
    const sb = clienteNavegador();
    void (async () => {
      while (!control.signal.aborted) {
        const { data } = await sb
          .from("cad_ejecuciones")
          .select(CAMPOS_EJECUCION)
          .in("diseno_id", ids)
          .order("creado_en", { ascending: false })
          .limit(ids.length * 5);
        if (control.signal.aborted) return;
        if (data) {
          const nuevo: Record<string, EjecucionResumen> = {};
          for (const f of data) if (f.diseno_id && !nuevo[f.diseno_id]) nuevo[f.diseno_id] = deEjecucion(f);
          setPorDiseno(nuevo);
          let termino = false;
          for (const [disenoId, e] of Object.entries(nuevo)) {
            const previo = antes.current[disenoId];
            if (previo && esActiva(previo) && !esActiva(e.estado)) termino = true;
            antes.current[disenoId] = e.estado;
          }
          if (termino) alTerminarRef.current?.();
          for (const e of Object.values(nuevo)) {
            if (hayQueRetomar(e) && Date.now() - (retomadas.current.get(e.id) ?? 0) > 30_000) {
              retomadas.current.set(e.id, Date.now());
              void retomarEjecucion(e.id);
            }
          }
        }
        await esperar(oculto() ? 8000 : 3000, control.signal);
      }
    })();
    return () => control.abort();
  }, [clave]);

  return porDiseno;
}
