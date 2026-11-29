/**
 * Las herramientas del agente de un proyecto: no dibuja, organiza. Crea los
 * diseños del proyecto y le encarga trabajo al asistente de cada uno, que corre
 * en paralelo y en segundo plano (`lib/cad/ejecucion.ts`).
 *
 * Como `herramientas.ts`: todo lo de afuera entra por `DependenciasProyecto`, y
 * siempre se devuelve un resultado (los errores van dentro, para el modelo).
 */

import { z } from "zod";
import type { HerramientaLlm } from "@/lib/llm/inferhub";
import {
  argumentosInvalidos,
  crearDisenosEnProyectoHerramienta,
  exito,
  fallo,
  falloDe,
  type DependenciasCad,
  type ResultadoCrearDisenos,
  type ResultadoHerramienta,
} from "./herramientas";
import { HERRAMIENTA_PREGUNTAR } from "./pregunta";
import { MAX_DISENOS_POR_LLAMADA } from "./proyectos";

export type DisenoDelProyecto = {
  id: string;
  nombre: string;
  /** El estado del diseño en palabras ("sin generar", "de plantilla"…). */
  estado: string;
  version: number;
  /** Qué hace su asistente, si hizo algo: "Trabajando: …", "Listo", "Esperando tu respuesta". */
  agente: string | null;
  /** Si su asistente está trabajando o esperando: no se le puede encargar otra cosa. */
  ocupado: boolean;
};

export interface DependenciasProyecto {
  crearDisenos(entrada: {
    disenos: { nombre: string; descripcion: string }[];
    adjuntos?: string[];
  }): Promise<ResultadoCrearDisenos>;
  listarDisenos(): Promise<DisenoDelProyecto[]>;
  /** Lanza el asistente del diseño con la instrucción. Devuelve por qué no, si no se pudo. */
  asignarTarea(disenoId: string, instruccion: string): Promise<{ ok: true } | { ok: false; motivo: string }>;
  verResultado(disenoId: string): Promise<{
    nombre: string;
    version: number;
    estado: string;
    agente: string | null;
    ultimaRespuesta: string | null;
  } | null>;
}

export const NOMBRES_HERRAMIENTA_PROYECTO = [
  "listar_disenos_proyecto",
  "crear_disenos_en_proyecto",
  "asignar_tarea_diseno",
  "ver_resultado_diseno",
] as const;

const SIN_ARGUMENTOS = { type: "object", properties: {}, additionalProperties: false };

export const HERRAMIENTAS_PROYECTO: HerramientaLlm[] = [
  {
    nombre: "listar_disenos_proyecto",
    descripcion:
      "Lista los diseños del proyecto: id, nombre, en qué estado está cada uno (sin generar, de plantilla, personalizado en borrador o aprobado) " +
      "y qué está haciendo su asistente (trabajando, esperando una respuesta de la persona, listo…).",
    parametros: SIN_ARGUMENTOS,
  },
  {
    nombre: "crear_disenos_en_proyecto",
    descripcion:
      "Crea un diseño nuevo en este proyecto por cada elemento (por ejemplo cada letrero de un plano), les copia los archivos adjuntos de esta conversación " +
      "y les deja un mensaje inicial con su contexto. Úsala SOLO después de proponérselo a la persona y de que acepte, y no más de una vez por plano. " +
      "No genera geometría: para que se trabaje cada diseño, después encárgalo con asignar_tarea_diseno.",
    parametros: {
      type: "object",
      properties: {
        disenos: {
          type: "array",
          description: `Un elemento por cada diseño nuevo (de 1 a ${MAX_DISENOS_POR_LLAMADA}).`,
          minItems: 1,
          maxItems: MAX_DISENOS_POR_LLAMADA,
          items: {
            type: "object",
            properties: {
              nombre: { type: "string", description: "Nombre corto del diseño, como se llama en el plano (máx. 120 caracteres)." },
              descripcion: { type: "string", description: "Medidas, materiales, cantidad y construcción de este elemento (máx. 2000 caracteres)." },
            },
            required: ["nombre", "descripcion"],
            additionalProperties: false,
          },
        },
        adjuntos: {
          type: "array",
          description: "Nombres de los archivos adjuntos a copiar a cada diseño. Sin ella, se copian todos.",
          items: { type: "string" },
        },
      },
      required: ["disenos"],
      additionalProperties: false,
    },
  },
  {
    nombre: "asignar_tarea_diseno",
    descripcion:
      "Le encarga trabajo al asistente de UN diseño del proyecto: arranca en segundo plano y en paralelo con los demás. " +
      "La instrucción tiene que ser completa y autosuficiente (qué hacer, medidas, material, qué dejar listo). No esperes el resultado: " +
      "cuando termine, aparecerá en esta conversación. No se puede encargar a un diseño cuyo asistente ya está ocupado.",
    parametros: {
      type: "object",
      properties: {
        diseno_id: { type: "string", description: "El id del diseño (de listar_disenos_proyecto)." },
        instruccion: { type: "string", description: "Lo que tiene que hacer su asistente (máx. 4000 caracteres)." },
      },
      required: ["diseno_id", "instruccion"],
      additionalProperties: false,
    },
  },
  {
    nombre: "ver_resultado_diseno",
    descripcion: "Muestra cómo está un diseño: su versión, su estado, qué hace su asistente y lo último que respondió.",
    parametros: {
      type: "object",
      properties: { diseno_id: { type: "string", description: "El id del diseño." } },
      required: ["diseno_id"],
      additionalProperties: false,
    },
  },
];

/** Las que ve el agente del proyecto, con la de preguntar. */
export const herramientasDeProyecto = (): HerramientaLlm[] => [...HERRAMIENTAS_PROYECTO, HERRAMIENTA_PREGUNTAR];

const esquemaAsignar = z.object({ diseno_id: z.uuid(), instruccion: z.string().trim().min(1).max(4000) });
const esquemaVer = z.object({ diseno_id: z.uuid() });

export async function ejecutarHerramientaProyecto(
  nombre: string,
  argumentos: unknown,
  deps: DependenciasProyecto,
): Promise<ResultadoHerramienta> {
  try {
    switch (nombre) {
      case "listar_disenos_proyecto": {
        const disenos = await deps.listarDisenos();
        return exito({ disenos }, disenos.length === 1 ? "1 diseño" : `${disenos.length} diseños`);
      }
      case "crear_disenos_en_proyecto": {
        const r = await crearDisenosEnProyectoHerramienta(argumentos, {
          crearDisenosEnProyecto: (e) => deps.crearDisenos(e),
        } as DependenciasCad);
        if (!r.ok) return r;
        const datos = JSON.parse(r.contenido) as Record<string, unknown>;
        return {
          ...r,
          contenido: JSON.stringify({
            ...datos,
            disenos: (await deps.listarDisenos()).filter((d) =>
              ((datos.disenos as { nombre: string }[] | undefined) ?? []).some((n) => n.nombre === d.nombre),
            ),
            nota:
              "No se generó geometría. Si la persona quiere que se avance, encarga cada diseño a su asistente con asignar_tarea_diseno " +
              "(puedes encargar varios a la vez); si no, dile cuántos se crearon.",
          }),
        };
      }
      case "asignar_tarea_diseno": {
        const a = esquemaAsignar.safeParse(argumentos);
        if (!a.success) return argumentosInvalidos(a.error);
        const disenos = await deps.listarDisenos();
        const diseno = disenos.find((d) => d.id === a.data.diseno_id);
        if (!diseno) {
          return fallo({ codigo: "diseno_desconocido", mensaje: "Ese diseño no es de este proyecto. Usa listar_disenos_proyecto." });
        }
        if (diseno.ocupado) {
          return fallo(
            { codigo: "asistente_ocupado", mensaje: `El asistente de «${diseno.nombre}» ya está ocupado (${diseno.agente}). Espera a que termine.` },
            `«${diseno.nombre}» ocupado`,
          );
        }
        const r = await deps.asignarTarea(diseno.id, a.data.instruccion);
        if (!r.ok) return fallo({ codigo: "no_se_pudo_asignar", mensaje: r.motivo }, `«${diseno.nombre}»: ${r.motivo}`);
        return exito(
          { diseno: diseno.nombre, nota: "Su asistente ya empezó, en segundo plano. Cuando termine, su resultado llegará a esta conversación." },
          `Encargado a «${diseno.nombre}»`,
        );
      }
      case "ver_resultado_diseno": {
        const a = esquemaVer.safeParse(argumentos);
        if (!a.success) return argumentosInvalidos(a.error);
        const r = await deps.verResultado(a.data.diseno_id);
        if (!r) return fallo({ codigo: "diseno_desconocido", mensaje: "Ese diseño no es de este proyecto." });
        return exito(r, `«${r.nombre}» · ${r.estado}`);
      }
      default:
        return fallo(
          {
            codigo: "herramienta_desconocida",
            mensaje: `No existe la herramienta "${nombre}". Las disponibles: ${[...NOMBRES_HERRAMIENTA_PROYECTO, HERRAMIENTA_PREGUNTAR.nombre].join(", ")}.`,
          },
          "Herramienta desconocida",
        );
    }
  } catch (e) {
    return falloDe(e, nombre);
  }
}
