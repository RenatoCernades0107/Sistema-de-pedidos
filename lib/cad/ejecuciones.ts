/**
 * Las ejecuciones del asistente de diseños (migración 20261227000100): un turno
 * que corre en el servidor, en segundo plano, por tramos. Lo que comparten el
 * navegador y el servidor: los estados y cómo se leen.
 */

import type { MensajeLlm } from "@/lib/llm/inferhub";
import { dePregunta, type PreguntaAgente } from "./pregunta";

export type EstadoEjecucion = "corriendo" | "esperando_respuesta" | "pausada" | "completada" | "error" | "cancelada";

/** Las que siguen vivas: hay una sola por diseño y por proyecto. */
export const ESTADOS_ACTIVOS: readonly EstadoEjecucion[] = ["corriendo", "esperando_respuesta", "pausada"];

export const esActiva = (e: EstadoEjecucion) => ESTADOS_ACTIVOS.includes(e);

export const ESTADOS_EJECUCION: Record<EstadoEjecucion, string> = {
  corriendo: "Trabajando",
  esperando_respuesta: "Esperando tu respuesta",
  pausada: "Pausado",
  completada: "Listo",
  error: "Con error",
  cancelada: "Detenido",
};

/**
 * Si un tramo lleva este tiempo sin dar señales, se da por muerto y quien esté
 * mirando lo retoma. Más que lo que tarda la vuelta más larga entre latidos.
 */
export const SEGUNDOS_LATIDO_VIEJO = 150;

export type EjecucionResumen = {
  id: string;
  disenoId: string | null;
  proyectoId: string | null;
  estado: EstadoEjecucion;
  pregunta: PreguntaAgente | null;
  resumen: string | null;
  error: string | null;
  latidoEn: string;
  creadoEn: string;
  actualizadoEn: string;
};

const ESTADOS = new Set<string>(["corriendo", "esperando_respuesta", "pausada", "completada", "error", "cancelada"]);

export type FilaEjecucion = {
  id: string;
  diseno_id: string | null;
  proyecto_id: string | null;
  estado: string;
  pregunta: unknown;
  resumen: string | null;
  error: string | null;
  latido_en: string;
  creado_en: string;
  actualizado_en: string;
};

export const CAMPOS_EJECUCION = "id, diseno_id, proyecto_id, estado, pregunta, resumen, error, latido_en, creado_en, actualizado_en";

export function deEjecucion(f: FilaEjecucion): EjecucionResumen {
  return {
    id: f.id,
    disenoId: f.diseno_id,
    proyectoId: f.proyecto_id,
    estado: (ESTADOS.has(f.estado) ? f.estado : "error") as EstadoEjecucion,
    pregunta: f.pregunta ? dePregunta(f.pregunta) : null,
    resumen: f.resumen,
    error: f.error,
    latidoEn: f.latido_en,
    creadoEn: f.creado_en,
    actualizadoEn: f.actualizado_en,
  };
}

/** Si quien mira debería retomarla: pausada, o corriendo sin latido hace rato. */
export function hayQueRetomar(e: Pick<EjecucionResumen, "estado" | "latidoEn">, ahora = Date.now()): boolean {
  if (e.estado === "pausada") return true;
  return e.estado === "corriendo" && ahora - new Date(e.latidoEn).getTime() > SEGUNDOS_LATIDO_VIEJO * 1000;
}

/**
 * Cuántos resultados de herramienta conservan sus imágenes en lo que se guarda
 * del turno. Pesan (un contorno sobre el plano, un render), pero sin ellas el
 * tramo siguiente lee «la imagen que sigue…» y no ve nada: se quedan las
 * últimas, que son las que el modelo está revisando.
 */
export const IMAGENES_CONSERVADAS = 2;

/** El turno con imágenes solo en los últimos `IMAGENES_CONSERVADAS` resultados que las traen. */
export function recortarImagenes(turno: MensajeLlm[], conservar = IMAGENES_CONSERVADAS): MensajeLlm[] {
  let quedan = conservar;
  const salida = [...turno];
  for (let i = salida.length - 1; i >= 0; i--) {
    const m = salida[i];
    if (m.rol !== "herramienta" || !m.imagenes?.length) continue;
    if (quedan > 0) quedan--;
    else
      salida[i] = {
        rol: "herramienta",
        idLlamada: m.idLlamada,
        contenido: `${m.contenido}
[Sus imágenes ya no se conservan: si hace falta volver a mirarlas, vuelve a llamar a la herramienta.]`,
      };
  }
  return salida;
}
