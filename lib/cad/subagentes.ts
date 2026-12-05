/**
 * Los subagentes del asistente de diseños: trabajo que corre EN PARALELO con el
 * agente principal para que una cotización tarde menos.
 *
 * - Material: en cuanto empieza el turno, un modelo rápido (sin razonamiento,
 *   `perfilRapido`) lee el pedido y lo traduce a una plancha del catálogo,
 *   mientras el agente principal piensa y genera el diseño. Lo que devuelve se
 *   comprueba contra el catálogo (`resolverGrupo`): el modelo rápido solo
 *   propone, no inventa planchas. El principal lo usa con `elegir_material` sin
 *   argumentos o `generar_diseno` con `material_sugerido` (el punto de
 *   encuentro: si todavía no terminó, lo espera), o lo lee en la nota que se le
 *   agrega al resultado de la herramienta siguiente.
 *
 * Nada de esto es imprescindible: si el subagente falla o se pasa de tiempo, el
 * principal sigue como siempre (pregunta el material o lo elige él).
 */

import { colorDe, type GrupoPlancha } from "@/lib/cortes/catalogo";
import { transmitirChat, type EventoLlm, type PeticionChat, type PerfilLlm } from "@/lib/llm/inferhub";
import { z } from "zod";
import { resolverGrupo, type MaterialSugerido } from "./herramientas";

/** Cuánto se le espera al subagente de material como mucho. */
export const TOPE_SUBAGENTE_MS = Number(process.env.CAD_SUBAGENTE_MS) || 25_000;

/** Hasta cuántos caracteres del catálogo resumido se le pasan a un modelo. */
export const MAX_CATALOGO = 12_000;

/** Lo que hizo un subagente, para la ficha del chat y para el modelo principal. */
export type ResultadoSubagenteMaterial = {
  sugerido: MaterialSugerido;
  /** Una línea para la ficha del chat. */
  resumen: string;
  duracionMs: number;
};

/* ── El catálogo, en pocas líneas ──────────────────────────────────────────── */

const formatoEspesor = (mm: number) => `${+mm.toFixed(2)}`;

/**
 * El catálogo resumido: una línea por material y color con sus espesores. Es lo
 * que necesita un modelo para nombrar una plancha que exista. Si no cabe en
 * `max`, se corta (y lo dice).
 */
export function catalogoResumido(catalogo: readonly GrupoPlancha[], max = MAX_CATALOGO): string {
  const lineas = new Map<string, number[]>();
  for (const g of catalogo) {
    if (g.formatos.length === 0) continue;
    const clave = `${g.material.trim()} · ${colorDe(g)}`;
    const espesores = lineas.get(clave) ?? [];
    if (!espesores.includes(g.espesorMm)) espesores.push(g.espesorMm);
    lineas.set(clave, espesores);
  }
  let salida = "";
  for (const [clave, espesores] of lineas) {
    const linea = `- ${clave}: ${espesores.sort((a, b) => a - b).map(formatoEspesor).join(", ")} mm\n`;
    if (salida.length + linea.length > max) return `${salida}- …(hay más; búscalos con buscar_planchas)\n`;
    salida += linea;
  }
  return salida;
}

/* ── ¿Vale la pena lanzarlo? ───────────────────────────────────────────────── */

const PALABRAS_MATERIAL =
  /\b(acr[ií]lic|mdf|pvc|policarbonat|eco\b|cristal|transparente|espejo|lechos|opal|negro|blanco|rojo|azul|verde|amarill|dorad|platead|color|espesor|plancha|material|\d+(?:[.,]\d+)?\s*mm\b|cot[ií]z|costo|precio|cu[aá]nto)/i;

/** Si el texto habla de material, color, espesor o de cotizar: entonces hay algo que resolver. */
export function hablaDeMaterial(texto: string): boolean {
  return PALABRAS_MATERIAL.test(texto);
}

/* ── El subagente de material ──────────────────────────────────────────────── */

const SISTEMA_MATERIAL = `Eres un subagente de un taller de acrílico. Tu único trabajo: leer el pedido de la persona (y la conversación anterior, si la hay) y decir en qué plancha del catálogo se quiere cortar.

Devuelve SOLO un objeto JSON, sin explicar nada:
- Si el pedido dice (o la conversación ya dejó claro) material y espesor: {"material": "<material como en el catálogo>", "color": "<color como en el catálogo>", "espesor_mm": <número>}. Omite "color" si no se dijo y el material tiene varios.
- Si no dice material o espesor: {"no_indicado": true, "motivo": "<qué falta, en pocas palabras>"}.

Reglas:
- Usa los nombres del catálogo. "Transparente" es "cristal". Si dicen "acrílico" sin más, es el acrílico más común del catálogo.
- No supongas un espesor que nadie dijo.
- Si el pedido pide un material que no está en el catálogo (MDF, por ejemplo), devuelve {"no_indicado": true, "motivo": "<material> no está en el catálogo de planchas"}.`;

const esquemaRespuesta = z.union([
  z.object({
    material: z.string().trim().min(1).max(80),
    color: z.string().trim().max(80).nullish(),
    espesor_mm: z.coerce.number().positive(),
  }),
  z.object({ no_indicado: z.literal(true), motivo: z.string().max(300).nullish() }),
]);

/** El primer objeto JSON de un texto (el modelo a veces lo envuelve en ```json). */
export function primerJson(texto: string): unknown {
  const inicio = texto.indexOf("{");
  const fin = texto.lastIndexOf("}");
  if (inicio < 0 || fin <= inicio) return null;
  try {
    return JSON.parse(texto.slice(inicio, fin + 1));
  } catch {
    return null;
  }
}

/** Lo que contestó el modelo rápido, ya comprobado contra el catálogo. */
export function interpretarMaterial(texto: string, catalogo: GrupoPlancha[]): MaterialSugerido {
  const r = esquemaRespuesta.safeParse(primerJson(texto));
  if (!r.success) return { no_indicado: true, motivo: "no se entendió el material" };
  if ("no_indicado" in r.data) return { no_indicado: true, ...(r.data.motivo ? { motivo: r.data.motivo } : {}) };
  const pedido = { material: r.data.material, espesor_mm: r.data.espesor_mm, ...(r.data.color ? { color: r.data.color } : {}) };
  const resuelto = resolverGrupo(catalogo, pedido);
  // Ambiguo también vale: elegir_material devolverá las opciones para preguntar.
  if ("grupo" in resuelto || resuelto.candidatos.length > 0) return pedido;
  return { no_indicado: true, motivo: `${pedido.material}${pedido.color ? ` ${pedido.color}` : ""} de ${pedido.espesor_mm} mm no está en el catálogo` };
}

export function resumenDeMaterial(s: MaterialSugerido): string {
  if ("no_indicado" in s) return `Material no indicado${s.motivo ? `: ${s.motivo}` : ""}`;
  return `${s.material}${s.color ? ` · ${s.color}` : ""} · ${formatoEspesor(s.espesor_mm)} mm`;
}

/**
 * Corre el subagente de material. Nunca lanza: si el modelo falla o se pasa de
 * `topeMs`, devuelve `no_indicado` (y el principal sigue por su cuenta).
 */
export async function resolverMaterial(entrada: {
  /** El pedido de este turno. */
  mensaje: string;
  /** Lo último de la conversación, en texto, para entender "ahora en 5 mm". */
  anteriores?: string;
  catalogo: GrupoPlancha[];
  perfil?: PerfilLlm;
  senal?: AbortSignal;
  topeMs?: number;
  /** Para las pruebas: por defecto, el modelo de verdad. */
  transmitir?: (p: PeticionChat) => AsyncIterable<EventoLlm>;
}): Promise<ResultadoSubagenteMaterial> {
  const comienzo = Date.now();
  const transmitir = entrada.transmitir ?? transmitirChat;
  const tope = AbortSignal.timeout(entrada.topeMs ?? TOPE_SUBAGENTE_MS);
  const senal = entrada.senal ? AbortSignal.any([entrada.senal, tope]) : tope;
  const contenido = [
    "# Catálogo de planchas (material · color: espesores)",
    catalogoResumido(entrada.catalogo),
    ...(entrada.anteriores?.trim() ? ["# Conversación anterior", entrada.anteriores.trim(), ""] : []),
    "# Pedido",
    entrada.mensaje,
  ].join("\n");

  let sugerido: MaterialSugerido;
  try {
    let texto = "";
    for await (const e of transmitir({ sistema: SISTEMA_MATERIAL, mensajes: [{ rol: "usuario", contenido }], perfil: entrada.perfil, senal })) {
      if (e.tipo === "texto") texto += e.delta;
    }
    sugerido = interpretarMaterial(texto, entrada.catalogo);
  } catch (e) {
    sugerido = { no_indicado: true, motivo: tope.aborted ? "el subagente tardó demasiado" : "el subagente falló" };
    if (!entrada.senal?.aborted) console.error("[cad] subagente de material", e instanceof Error ? e.message : e);
  }
  return { sugerido, resumen: resumenDeMaterial(sugerido), duracionMs: Date.now() - comienzo };
}

/** La nota que se le agrega al modelo principal cuando el subagente termina. */
export function notaDeMaterial(r: ResultadoSubagenteMaterial): string {
  if ("no_indicado" in r.sugerido) {
    return (
      `[Subagente de material: el pedido no nombra una plancha${r.sugerido.motivo ? ` (${r.sugerido.motivo})` : ""}. ` +
      "Si el diseño ya tiene material, sigue con ese; si no y hace falta, pregúntalo.]"
    );
  }
  return (
    `[Subagente de material: entendió ${resumenDeMaterial(r.sugerido)} (comprobado en el catálogo). ` +
    "Para usarla: `material_sugerido: true` en generar_diseno, o elegir_material sin argumentos.]"
  );
}
