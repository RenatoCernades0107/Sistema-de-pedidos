/**
 * Lógica pura de las campañas de marketing: quién es elegible, el resumen de
 * envíos y los componentes de la plantilla (creación y envío). Sin servidor: se
 * prueba en `campanas.test.ts`.
 */

import {
  DIAS_ENTRE_CAMPANAS,
  ESTADOS_ENVIO,
  type EntradaPlantilla,
  type EstadoEnvio,
  type HeaderPlantilla,
  type PlantillaMarketing,
  type ResumenCampana,
  type Resultado,
} from "./tipos";

/* ── Plantillas ────────────────────────────────────────────────────────────── */

export const PATRON_NOMBRE_PLANTILLA = /^[a-z0-9_]{1,512}$/;
export const MAX_CUERPO_PLANTILLA = 1024;
export const MAX_PIE_PLANTILLA = 60;

/** Valida y normaliza lo que se guarda como borrador. */
export function validarPlantilla(e: EntradaPlantilla): Resultado<EntradaPlantilla> {
  const nombre = (e.nombre ?? "").trim();
  const cuerpo = (e.cuerpo ?? "").trim();
  const pie = e.pie?.trim() || null;
  const mediaPath = e.mediaPath?.trim() || null;
  if (!PATRON_NOMBRE_PLANTILLA.test(nombre)) {
    return { ok: false, error: "El nombre solo puede tener minúsculas, números y guion bajo (p. ej. liquidacion_pc)." };
  }
  if (!cuerpo) return { ok: false, error: "Escribe el texto del mensaje." };
  if (!cuerpo.includes("{{nombre}}")) return { ok: false, error: "El texto debe incluir {{nombre}}." };
  if (cuerpo.length > MAX_CUERPO_PLANTILLA) {
    return { ok: false, error: `El texto no puede pasar de ${MAX_CUERPO_PLANTILLA} caracteres.` };
  }
  if (pie && pie.length > MAX_PIE_PLANTILLA) {
    return { ok: false, error: `El pie no puede pasar de ${MAX_PIE_PLANTILLA} caracteres.` };
  }
  if (!["NONE", "IMAGE", "VIDEO"].includes(e.headerTipo)) return { ok: false, error: "Cabecera inválida." };
  if (e.headerTipo !== "NONE" && !mediaPath) {
    return { ok: false, error: e.headerTipo === "VIDEO" ? "Sube el video de la cabecera." : "Sube la imagen de la cabecera." };
  }
  return {
    ok: true,
    data: { nombre, cuerpo, pie, headerTipo: e.headerTipo, mediaPath: e.headerTipo === "NONE" ? null : mediaPath },
  };
}

/** Componentes para crear la plantilla en Meta (parámetros con nombre). */
export function componentesPlantilla(
  p: Pick<PlantillaMarketing, "cuerpo" | "pie" | "headerTipo">,
  headerHandle: string | null,
): Record<string, unknown>[] {
  const componentes: Record<string, unknown>[] = [];
  if (p.headerTipo !== "NONE" && headerHandle) {
    componentes.push({ type: "HEADER", format: p.headerTipo, example: { header_handle: [headerHandle] } });
  }
  componentes.push({
    type: "BODY",
    text: p.cuerpo,
    example: { body_text_named_params: [{ param_name: "nombre", example: "Juan" }] },
  });
  if (p.pie) componentes.push({ type: "FOOTER", text: p.pie });
  return componentes;
}

/** El primer nombre, para saludar ("JUAN PÉREZ SAC" → "Juan"). Nunca vacío. */
export function nombreParaSaludo(nombre: string | null | undefined): string {
  const primero = (nombre ?? "").trim().split(/\s+/)[0] ?? "";
  if (!primero || /\d/.test(primero)) return "cliente";
  return primero.charAt(0).toLocaleUpperCase("es") + primero.slice(1).toLocaleLowerCase("es");
}

/** Componentes del envío de la plantilla. */
export function componentesEnvio(
  headerTipo: HeaderPlantilla,
  nombreContacto: string,
  mediaLink: string | null,
): Record<string, unknown>[] {
  const componentes: Record<string, unknown>[] = [];
  if (headerTipo !== "NONE") {
    if (!mediaLink) throw new Error("Falta el enlace del archivo de la cabecera.");
    const tipo = headerTipo === "VIDEO" ? "video" : "image";
    componentes.push({ type: "header", parameters: [{ type: tipo, [tipo]: { link: mediaLink } }] });
  }
  componentes.push({
    type: "body",
    parameters: [{ type: "text", parameter_name: "nombre", text: nombreParaSaludo(nombreContacto) }],
  });
  return componentes;
}

/* ── Audiencia ─────────────────────────────────────────────────────────────── */

export type CandidatoAudiencia = {
  id: string;
  telefono: string | null;
  noContactar: boolean;
};

export type ConteoAudiencia = {
  elegibles: number;
  sinTelefono: number;
  noContactar: number;
  recientes: number;
  /** De los tipos elegidos, cuántos se quedan fuera por no tener el segmento confirmado. */
  sinConfirmar: number;
};

export type CandidatoSegmento = { segmento: string | null; clasificacionEstado: string };

/**
 * Sin segmentos elegidos, todos pasan. Con segmentos, solo los contactos de esos
 * segmentos con la clasificación confirmada; los demás se cuentan en `sinConfirmar`
 * si su segmento sugerido es uno de los elegidos o si nadie los revisó todavía.
 */
export function filtrarPorSegmento<T extends CandidatoSegmento>(
  contactos: T[],
  segmentos: readonly string[],
): { dentro: T[]; sinConfirmar: number } {
  if (segmentos.length === 0) return { dentro: contactos, sinConfirmar: 0 };
  const elegidos = new Set(segmentos);
  const dentro: T[] = [];
  let sinConfirmar = 0;
  for (const c of contactos) {
    if (c.clasificacionEstado === "confirmado") {
      if (c.segmento && elegidos.has(c.segmento)) dentro.push(c);
    } else if (!c.segmento || elegidos.has(c.segmento)) {
      sinConfirmar++;
    }
  }
  return { dentro, sinConfirmar };
}

/** Desde cuándo un envío de otra campaña cuenta como "reciente". */
export function desdeRecientes(ahora = new Date(), dias = DIAS_ENTRE_CAMPANAS): string {
  return new Date(ahora.getTime() - dias * 86_400_000).toISOString();
}

/**
 * Separa la audiencia: sin teléfono, no contactar, ya recibió otra campaña hace
 * poco (`telefonosRecientes`/`contactosRecientes`), y los elegibles. Cada
 * contacto cae en una sola categoría (en ese orden). Un teléfono repetido solo se
 * cuenta una vez como elegible.
 */
export function filtrarElegibles<T extends CandidatoAudiencia>(
  contactos: T[],
  recientes: { contactos?: Iterable<string>; telefonos?: Iterable<string> } = {},
): { elegibles: T[]; conteo: ConteoAudiencia } {
  const idsRecientes = new Set(recientes.contactos ?? []);
  const telRecientes = new Set(recientes.telefonos ?? []);
  const vistos = new Set<string>();
  const elegibles: T[] = [];
  const conteo: ConteoAudiencia = { elegibles: 0, sinTelefono: 0, noContactar: 0, recientes: 0, sinConfirmar: 0 };
  for (const c of contactos) {
    const tel = c.telefono?.trim();
    if (!tel) conteo.sinTelefono++;
    else if (c.noContactar) conteo.noContactar++;
    else if (idsRecientes.has(c.id) || telRecientes.has(tel)) conteo.recientes++;
    else if (!vistos.has(tel)) {
      vistos.add(tel);
      elegibles.push(c);
    }
  }
  conteo.elegibles = elegibles.length;
  return { elegibles, conteo };
}

/* ── Resumen ───────────────────────────────────────────────────────────────── */

export function resumenDeEstados(estados: Iterable<string>): ResumenCampana {
  const resumen = Object.fromEntries(ESTADOS_ENVIO.map((e) => [e, 0])) as ResumenCampana;
  resumen.total = 0;
  for (const e of estados) {
    resumen.total++;
    if ((ESTADOS_ENVIO as readonly string[]).includes(e)) resumen[e as EstadoEnvio]++;
  }
  return resumen;
}
