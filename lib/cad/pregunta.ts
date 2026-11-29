/**
 * `preguntar_usuario`: la herramienta con la que el asistente (de un diseño o
 * del proyecto) le pregunta algo a la persona y espera. La ejecución queda en
 * `esperando_respuesta`; la pantalla muestra las opciones como botones, más un
 * campo para escribir otra respuesta, y lo que se conteste vuelve al modelo
 * como el resultado de la herramienta (`lib/cad/ejecucion.ts`).
 *
 * Sin dependencias de servidor: los tipos los usa también el navegador.
 */

import { z } from "zod";
import type { HerramientaLlm } from "@/lib/llm/inferhub";

export const NOMBRE_PREGUNTAR = "preguntar_usuario";

export type OpcionPregunta = { etiqueta: string; descripcion?: string };

export type PreguntaAgente = {
  pregunta: string;
  opciones: OpcionPregunta[];
  /** Si se pueden elegir varias. */
  multiple: boolean;
};

export const HERRAMIENTA_PREGUNTAR: HerramientaLlm = {
  nombre: NOMBRE_PREGUNTAR,
  descripcion:
    "Le hace UNA pregunta a la persona y espera su respuesta: se le muestran las opciones como botones y siempre puede escribir otra cosa. " +
    "Úsala cuando necesites un dato o una decisión que cambia el resultado, en vez de terminar tu respuesta con una pregunta. " +
    "La respuesta llega como resultado de esta herramienta.",
  parametros: {
    type: "object",
    properties: {
      pregunta: { type: "string", description: "La pregunta, clara y que se entienda sola (máx. 300 caracteres)." },
      opciones: {
        type: "array",
        description: "De 2 a 4 opciones concretas. La recomendada primero, con «(recomendado)» al final de la etiqueta.",
        minItems: 2,
        maxItems: 4,
        items: {
          type: "object",
          properties: {
            etiqueta: { type: "string", description: "Lo que dice el botón (1 a 8 palabras)." },
            descripcion: { type: "string", description: "Una línea que explica qué implica elegirla (opcional)." },
          },
          required: ["etiqueta"],
          additionalProperties: false,
        },
      },
      multiple: { type: "boolean", description: "true si se pueden elegir varias opciones a la vez." },
    },
    required: ["pregunta", "opciones"],
    additionalProperties: false,
  },
};

const esquemaPregunta = z.object({
  pregunta: z.string().trim().min(1).max(600),
  opciones: z
    .array(z.object({ etiqueta: z.string().trim().min(1).max(120), descripcion: z.string().trim().max(300).optional() }))
    .min(1)
    .max(6),
  multiple: z.boolean().optional(),
});

/** Los argumentos del modelo como pregunta, o `null` si no se entienden. */
export function leerPregunta(argumentos: unknown): PreguntaAgente | null {
  const r = esquemaPregunta.safeParse(argumentos);
  if (!r.success) return null;
  return { pregunta: r.data.pregunta, opciones: r.data.opciones, multiple: r.data.multiple ?? false };
}

/** La pregunta guardada en la ejecución (`cad_ejecuciones.pregunta`), si se entiende. */
export function dePregunta(valor: unknown): PreguntaAgente | null {
  return leerPregunta(valor);
}
