/**
 * Qué modelos usa cada asistente, ajustable en `/configuracion` (pestaña
 * Modelos de IA). Vive en la fila `modelos_llm` de `configuracion`.
 *
 * Con el modelo principal vacío no se cambia nada: valen las variables de
 * entorno del servidor (INFERHUB_MODELO / AGENTE_WA_MODELO y sus respaldos) y,
 * a falta de ellas, los modelos por defecto del código.
 */

import { z } from "zod";

export const CLAVE_CONFIG_MODELOS = "modelos_llm";
export const MAX_RESPALDOS = 5;

const nombreDeModelo = z
  .string()
  .trim()
  .max(120, "El nombre de un modelo es demasiado largo")
  .regex(/^[\w.\-:/@+]*$/, "Un modelo se escribe como proveedor/nombre, sin espacios (ej. ag/claude-sonnet-4-6)");

const esquemaAsistente = z.object({
  /** Vacío = usar los modelos del servidor. */
  modelo: nombreDeModelo,
  respaldo: z
    .array(nombreDeModelo.min(1, "Hay un modelo de respaldo vacío"))
    .max(MAX_RESPALDOS, `Como mucho ${MAX_RESPALDOS} modelos de respaldo`),
});

export const esquemaConfigModelos = z.object({
  diseno: esquemaAsistente,
  whatsapp: esquemaAsistente,
  /**
   * El modelo barato y veloz de los subagentes del chat de diseños (resolver la
   * plancha en paralelo, el título). Vacío = `INFERHUB_MODELO_RAPIDO` o, sin
   * ella, el del asistente de diseños sin razonamiento.
   */
  rapido: esquemaAsistente,
});

export type ModelosAsistente = z.infer<typeof esquemaAsistente>;
export type ConfigModelos = z.infer<typeof esquemaConfigModelos>;

export const MODELOS_POR_DEFECTO: ConfigModelos = {
  diseno: { modelo: "", respaldo: [] },
  whatsapp: { modelo: "", respaldo: [] },
  rapido: { modelo: "", respaldo: [] },
};

function leerAsistente(json: unknown): ModelosAsistente {
  const f = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const modelo = nombreDeModelo.safeParse(f.modelo);
  const respaldo = Array.isArray(f.respaldo)
    ? f.respaldo.flatMap((m) => {
        const r = nombreDeModelo.min(1).safeParse(m);
        return r.success ? [r.data] : [];
      })
    : [];
  return { modelo: modelo.success ? modelo.data : "", respaldo: [...new Set(respaldo)].slice(0, MAX_RESPALDOS) };
}

/** Lo guardado, o vacío (= modelos del servidor) en lo que falte o no se entienda. */
export function leerConfigModelos(json: unknown): ConfigModelos {
  const f = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  return { diseno: leerAsistente(f.diseno), whatsapp: leerAsistente(f.whatsapp), rapido: leerAsistente(f.rapido) };
}
