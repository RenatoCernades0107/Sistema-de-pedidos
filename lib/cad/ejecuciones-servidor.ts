/**
 * Las ejecuciones del asistente de diseños, del lado del servidor (migración
 * 20261227000100). Con la sesión de quien pide, y la RLS manda.
 */

import { clienteServidor } from "@/lib/supabase-servidor";
import { mensajeDeError } from "@/lib/errores";
import type { Json } from "@/lib/supabase-tipos";
import type { EventoChat } from "@/components/disenos/chat-sse";
import {
  CAMPOS_EJECUCION,
  ESTADOS_ACTIVOS,
  SEGUNDOS_LATIDO_VIEJO,
  deEjecucion,
  type EjecucionResumen,
  type EstadoEjecucion,
} from "./ejecuciones";
import type { PreguntaAgente } from "./pregunta";

/** Ya hay una ejecución viva en ese diseño o proyecto. */
export class EjecucionOcupada extends Error {
  constructor(readonly ejecucionId: string | null) {
    super("El asistente ya está trabajando aquí. Espera a que termine o detenlo.");
  }
}

/** La ejecución viva de un diseño o de un proyecto, si hay. */
export async function ejecucionActiva(de: { disenoId?: string; proyectoId?: string }): Promise<EjecucionResumen | null> {
  const supabase = await clienteServidor();
  let consulta = supabase.from("cad_ejecuciones").select(CAMPOS_EJECUCION).in("estado", [...ESTADOS_ACTIVOS]);
  consulta = de.proyectoId ? consulta.eq("proyecto_id", de.proyectoId) : consulta.eq("diseno_id", de.disenoId ?? "");
  const { data, error } = await consulta.order("creado_en", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`No se pudo leer el asistente: ${error.message}`);
  return data ? deEjecucion(data) : null;
}

/** La última ejecución de cada diseño (viva o no), para el panel del proyecto. */
export async function ultimasEjecucionesDe(disenoIds: string[]): Promise<Record<string, EjecucionResumen>> {
  if (!disenoIds.length) return {};
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_ejecuciones")
    .select(CAMPOS_EJECUCION)
    .in("diseno_id", disenoIds)
    .order("creado_en", { ascending: false })
    .limit(disenoIds.length * 5);
  if (error) throw new Error(`No se pudo leer el estado de los asistentes: ${error.message}`);
  const salida: Record<string, EjecucionResumen> = {};
  for (const f of data ?? []) {
    if (f.diseno_id && !salida[f.diseno_id]) salida[f.diseno_id] = deEjecucion(f);
  }
  return salida;
}

export async function crearEjecucion(entrada: {
  disenoId?: string;
  proyectoId?: string;
  padreId?: string | null;
  contexto: unknown;
  resumen?: string;
}): Promise<string> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_ejecuciones")
    .insert({
      diseno_id: entrada.disenoId ?? null,
      proyecto_id: entrada.proyectoId ?? null,
      padre_id: entrada.padreId ?? null,
      contexto: entrada.contexto as Json,
      resumen: entrada.resumen ?? "Empezando…",
      estado: "corriendo",
      tramo: 0,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      const viva = await ejecucionActiva(entrada).catch(() => null);
      throw new EjecucionOcupada(viva?.id ?? null);
    }
    throw new Error(mensajeDeError(error));
  }
  return data.id;
}

/** Toma el tramo siguiente a `tramo` (ver `cad_tomar_ejecucion`). `null` si no le toca. */
export async function tomarEjecucion(id: string, tramo: number): Promise<number | null> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.rpc("cad_tomar_ejecucion", {
    p_id: id,
    p_tramo: tramo,
    p_viejo_segundos: SEGUNDOS_LATIDO_VIEJO,
  });
  if (error) throw new Error(mensajeDeError(error));
  return typeof data === "number" ? data : null;
}

export type FilaEjecucionCompleta = {
  id: string;
  disenoId: string | null;
  proyectoId: string | null;
  padreId: string | null;
  estado: EstadoEjecucion;
  tramo: number;
  vueltas: number;
  contexto: unknown;
};

export async function leerEjecucion(id: string): Promise<FilaEjecucionCompleta | null> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_ejecuciones")
    .select("id, diseno_id, proyecto_id, padre_id, estado, tramo, vueltas, contexto")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el asistente: ${error.message}`);
  if (!data) return null;
  return {
    id: data.id,
    disenoId: data.diseno_id,
    proyectoId: data.proyecto_id,
    padreId: data.padre_id,
    estado: data.estado as EstadoEjecucion,
    tramo: data.tramo,
    vueltas: data.vueltas,
    contexto: data.contexto,
  };
}

/**
 * Actualiza la ejecución mientras su tramo es el que corre (`tramo` y estado
 * `corriendo`). Devuelve `false` si ya no: la detuvieron o la tomó otro tramo.
 */
export async function actualizarEjecucion(
  id: string,
  tramo: number,
  cambios: {
    contexto?: unknown;
    vueltas?: number;
    resumen?: string | null;
    estado?: EstadoEjecucion;
    pregunta?: PreguntaAgente | null;
    error?: string | null;
    latido?: boolean;
  },
): Promise<boolean> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_ejecuciones")
    .update({
      ...(cambios.contexto !== undefined ? { contexto: cambios.contexto as Json } : {}),
      ...(cambios.vueltas !== undefined ? { vueltas: cambios.vueltas } : {}),
      ...(cambios.resumen !== undefined ? { resumen: cambios.resumen } : {}),
      ...(cambios.estado ? { estado: cambios.estado } : {}),
      ...(cambios.pregunta !== undefined ? { pregunta: cambios.pregunta as unknown as Json } : {}),
      ...(cambios.error !== undefined ? { error: cambios.error } : {}),
      latido_en: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("tramo", tramo)
    .eq("estado", "corriendo")
    .select("id");
  if (error) throw new Error(mensajeDeError(error));
  return (data?.length ?? 0) > 0;
}

/** Cierra una ejecución que ya no corre (detenida): solo el contexto, sin tocar el estado. */
export async function limpiarContexto(id: string): Promise<void> {
  const supabase = await clienteServidor();
  await supabase.from("cad_ejecuciones").update({ contexto: {} }).eq("id", id);
}

export async function insertarEventos(id: string, eventos: EventoChat[]): Promise<void> {
  if (!eventos.length) return;
  const supabase = await clienteServidor();
  const { error } = await supabase
    .from("cad_eventos_ejecucion")
    .insert(eventos.map((evento) => ({ ejecucion_id: id, evento: evento as unknown as Json })));
  if (error) throw new Error(mensajeDeError(error));
}

export async function detenerEjecucion(id: string): Promise<boolean> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.rpc("cad_detener_ejecucion", { p_id: id });
  if (error) throw new Error(mensajeDeError(error));
  return data === true;
}

export async function responderEjecucion(id: string, respuesta: string): Promise<boolean> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.rpc("cad_responder_ejecucion", { p_id: id, p_respuesta: respuesta });
  if (error) throw new Error(mensajeDeError(error));
  return data === true;
}
