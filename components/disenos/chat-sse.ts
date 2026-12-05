/**
 * Lo que va haciendo el asistente en un turno: los eventos que el motor
 * (`lib/cad/ejecucion.ts`) guarda en `cad_eventos_ejecucion` y la pantalla lee
 * (`use-ejecucion.ts`). Sin dependencias de servidor ni de React: los tipos los
 * comparten los dos lados.
 *
 * Todavía se pueden serializar como SSE (`data: {json}\n\n`) y leer con
 * `leerEventos`, por si un turno se transmite directo.
 */

import type { AdjuntoCad } from "@/lib/cad/adjuntos";
import type { ReferenciaCara } from "@/lib/cad/caras";
import type { MaterialesPorCopia } from "@/lib/cad/materiales";
import type { PreguntaAgente } from "@/lib/cad/pregunta";
import type { MaterialDiseno, ParametrosCad } from "@/lib/cad/tipos";

export type EventoChat =
  /** Empezó el turno: el mensaje de la persona (o el encargo del agente del proyecto). */
  | { tipo: "inicio"; mensaje: string; referencias?: ReferenciaCara[]; adjuntos?: AdjuntoCad[]; encargo?: boolean }
  /** Un trozo más del razonamiento del modelo (lo que "piensa" antes de contestar). */
  | { tipo: "razonamiento"; delta: string }
  /** Un trozo más del texto de la respuesta. */
  | { tipo: "texto"; delta: string }
  /** El asistente empezó o terminó de usar una herramienta. */
  | { tipo: "herramienta"; nombre: string; estado: "inicio" }
  | {
      tipo: "herramienta";
      nombre: string;
      estado: "fin";
      ok: boolean;
      resumen?: string;
      /** Una imagen para la ficha (ruta en `cad_adjuntos`): el contorno extraído sobre el plano. */
      imagen?: string;
      /** Algo que mirar aunque saliera bien: la ficha va en ámbar. */
      aviso?: string;
      /** Cuánto tardó (para medir; la pantalla no lo muestra). */
      duracionMs?: number;
    }
  /** `generar_diseno` salió bien y ya está guardado: el visor tiene que mostrarlo. */
  | {
      tipo: "diseno";
      plantilla: string;
      parametros: ParametrosCad;
      material?: MaterialDiseno;
      /** El material propio de cada copia, si la herramienta lo cambió. */
      materiales?: MaterialesPorCopia;
    }
  /** El diseño recibió su nombre automático (primer turno). */
  | { tipo: "nombre"; nombre: string }
  /** El asistente le preguntó algo a la persona y espera. */
  | { tipo: "pregunta"; pregunta: PreguntaAgente }
  /** Lo que la persona contestó a la pregunta. */
  | { tipo: "respuesta"; texto: string }
  /** La ejecución se pausó (la sesión estaba por vencer) o se retomó. */
  | { tipo: "estado"; estado: "pausada" | "corriendo" }
  | { tipo: "error"; mensaje: string }
  | { tipo: "fin" };

const TIPOS: ReadonlySet<string> = new Set([
  "inicio",
  "razonamiento",
  "texto",
  "herramienta",
  "diseno",
  "nombre",
  "pregunta",
  "respuesta",
  "estado",
  "error",
  "fin",
]);

/** Un evento guardado, si se entiende. */
export function deEvento(valor: unknown): EventoChat | null {
  if (valor && typeof valor === "object" && TIPOS.has((valor as { tipo?: string }).tipo ?? "")) return valor as EventoChat;
  return null;
}

/** Un evento, como va por el cable. */
export const serializarEvento = (evento: EventoChat): string => `data: ${JSON.stringify(evento)}\n\n`;

function deLinea(linea: string): EventoChat | null {
  if (!linea.startsWith("data:")) return null;
  try {
    const leido: unknown = JSON.parse(linea.slice(5));
    if (leido && typeof leido === "object" && TIPOS.has((leido as { tipo?: string }).tipo ?? "")) {
      return leido as EventoChat;
    }
  } catch {
    // Una línea que no se entiende se salta: mejor perder un trozo que el turno.
  }
  return null;
}

/**
 * Los eventos de la respuesta, uno por uno. La red corta por donde quiere —a
 * media línea, a medio carácter—, así que se decodifica en modo `stream` y solo
 * se entregan líneas completas.
 */
export async function* leerEventos(cuerpo: ReadableStream<Uint8Array>): AsyncGenerator<EventoChat> {
  const lector = cuerpo.getReader();
  const decodificador = new TextDecoder();
  let pendiente = "";

  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      pendiente += decodificador.decode(value, { stream: true });

      let salto: number;
      while ((salto = pendiente.indexOf("\n")) !== -1) {
        const evento = deLinea(pendiente.slice(0, salto).replace(/\r$/, ""));
        pendiente = pendiente.slice(salto + 1);
        if (evento) yield evento;
      }
    }
    const evento = deLinea((pendiente + decodificador.decode()).replace(/\r$/, ""));
    if (evento) yield evento;
  } finally {
    await lector.cancel().catch(() => {});
  }
}
