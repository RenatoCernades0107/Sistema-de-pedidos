/**
 * La guía de remisión electrónica de un pedido a provincia: lo que no habla con
 * Odoo (armar la nota, leer el número del comprobante, reconocer los campos y
 * botones de la localización peruana por su etiqueta). Puro, para probarlo.
 *
 * La guía vive en la entrega de Odoo (`stock.picking`), en la pestaña
 * «Personalización Peruana» que pone un módulo de la localización. Sus nombres
 * técnicos cambian según el módulo, así que se buscan por lo que dicen en
 * pantalla (`Es Guía Electrónica`, `Peso bruto`…). Si un Odoo los llama distinto,
 * `ODOO_GUIA_CAMPOS` y `ODOO_GUIA_BOTONES` (JSON) fijan el nombre técnico; los
 * lista `npm run odoo:guia`.
 */

import type { EnvioProvincia } from "./dominio";

/** Sin tildes, en minúsculas y con un espacio entre palabras: para comparar etiquetas. */
export const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/* ── Campos de la entrega ─────────────────────────────────────────────────── */

export interface MetaCampo {
  type?: string;
  string?: string;
  relation?: string;
  selection?: [string, string][];
}

export type ClaveCampoGuia =
  | "esGuia"
  | "guia"
  | "estadoSunat"
  | "respuesta"
  | "codigoError"
  | "notaSunat"
  | "fechaEmision"
  | "fechaTraslado"
  | "modalidad"
  | "programada"
  | "pesoBruto"
  | "vehiculoM1"
  | "modoTransporte"
  | "referencias";

/** Cómo se reconoce cada campo: su etiqueta y, si hace falta, su tipo. */
const RECONOCER: Record<ClaveCampoGuia, { etiqueta: RegExp; tipos?: string[]; noTipos?: string[] }> = {
  esGuia: { etiqueta: /^(es )?guia (de remision )?electronica$/, tipos: ["boolean"] },
  guia: { etiqueta: /^guia (de remision )?electronica$/, noTipos: ["boolean"] },
  estadoSunat: { etiqueta: /estado.*(guia|sunat)/ },
  respuesta: { etiqueta: /^respuesta/ },
  codigoError: { etiqueta: /codigo (de )?error/ },
  notaSunat: { etiqueta: /sunat nota|nota sunat/ },
  fechaEmision: { etiqueta: /fecha (de )?emision/, tipos: ["date", "datetime"] },
  fechaTraslado: { etiqueta: /fecha (de )?(inicio (de )?)?traslado/, tipos: ["date", "datetime"] },
  modalidad: { etiqueta: /modalidad|motivo (del )?traslado/, tipos: ["selection", "many2one", "char"] },
  programada: { etiqueta: /transferencia programada|traslado programado/, tipos: ["boolean"] },
  pesoBruto: { etiqueta: /peso bruto/, tipos: ["float", "monetary", "integer"] },
  vehiculoM1: { etiqueta: /m1/, tipos: ["boolean"] },
  modoTransporte: { etiqueta: /modo (de )?transporte|modalidad (de )?transporte/, tipos: ["selection", "many2one", "char"] },
  referencias: { etiqueta: /documento.*referencia|referencia/, tipos: ["one2many", "many2many"] },
};

/**
 * El nombre técnico de cada campo de la guía en este Odoo. Primero lo que diga
 * la configuración; si no, el primer campo cuya etiqueta y tipo encajan.
 * Prefiere los que no son de Odoo base (`x_`, `l10n_`, `sunat`…) cuando hay dos.
 */
export function camposDeGuia(
  meta: Record<string, MetaCampo>,
  fijados: Partial<Record<ClaveCampoGuia, string>> = {},
): Partial<Record<ClaveCampoGuia, string>> {
  const salida: Partial<Record<ClaveCampoGuia, string>> = {};
  const usados = new Set<string>();
  // El booleano primero: "Es Guía Electrónica" y "Guía electrónica" se parecen.
  const orden: ClaveCampoGuia[] = ["esGuia", ...(Object.keys(RECONOCER) as ClaveCampoGuia[]).filter((c) => c !== "esGuia")];
  for (const clave of orden) {
    const fijo = fijados[clave];
    if (fijo && meta[fijo]) {
      salida[clave] = fijo;
      usados.add(fijo);
      continue;
    }
    const r = RECONOCER[clave];
    const candidatos = Object.entries(meta)
      .filter(([nombre]) => !usados.has(nombre))
      .filter(([, c]) => r.etiqueta.test(normalizar(c.string ?? "")))
      .filter(([, c]) => !r.tipos || r.tipos.includes(c.type ?? ""))
      .filter(([, c]) => !r.noTipos || !r.noTipos.includes(c.type ?? ""))
      .sort(([a], [b]) => Number(/^(x_|l10n|sunat|pe_)/.test(b)) - Number(/^(x_|l10n|sunat|pe_)/.test(a)));
    if (candidatos[0]) {
      salida[clave] = candidatos[0][0];
      usados.add(candidatos[0][0]);
    }
  }
  return salida;
}

/** En una línea de "Documento de Referencia": el tipo (FACTURA) y el número (F010-00038699). */
export function camposDeReferencia(meta: Record<string, MetaCampo>): { tipo: string | null; numero: string | null } {
  const entradas = Object.entries(meta).filter(([n]) => !["id", "display_name", "create_uid", "write_uid"].includes(n));
  const tipo = entradas.find(([, c]) => /tipo/.test(normalizar(c.string ?? "")) && ["selection", "many2one", "char"].includes(c.type ?? ""));
  const numero = entradas.find(
    ([n, c]) => n !== tipo?.[0] && c.type === "char" && /^(documento|numero|nro|serie)/.test(normalizar(c.string ?? "")),
  );
  return { tipo: tipo?.[0] ?? null, numero: numero?.[0] ?? null };
}

/**
 * La opción de una selección que corresponde a un texto ("VENTA", "Transporte
 * privado"): por su clave o por su etiqueta, primero exacta y luego que la contenga.
 */
export function opcionDeSeleccion(opciones: [string, string][] | undefined, buscado: string): string | null {
  if (!opciones?.length) return null;
  const b = normalizar(buscado);
  const exacta = opciones.find(([k, e]) => normalizar(k) === b || normalizar(e) === b);
  if (exacta) return exacta[0];
  const parcial = opciones.find(([k, e]) => normalizar(e).includes(b) || b.includes(normalizar(e)) || normalizar(k).includes(b));
  return parcial?.[0] ?? null;
}

/* ── Botones del formulario ───────────────────────────────────────────────── */

export interface BotonOdoo {
  nombre: string;
  etiqueta: string;
  tipo: string;
}

/** Los botones de un formulario de Odoo (su `arch`): nombre del método, texto y tipo. */
export function botonesDeArch(arch: string): BotonOdoo[] {
  const salida: BotonOdoo[] = [];
  for (const m of arch.matchAll(/<button\b([^>]*)>/g)) {
    const atributos = new Map<string, string>();
    for (const a of m[1].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) atributos.set(a[1], a[2]);
    const nombre = atributos.get("name");
    if (!nombre) continue;
    salida.push({ nombre, etiqueta: atributos.get("string") ?? "", tipo: atributos.get("type") ?? "" });
  }
  return salida;
}

export type ClaveBotonGuia = "generar" | "enviar" | "pdf";

const BOTONES: Record<ClaveBotonGuia, RegExp> = {
  generar: /generar guia/,
  enviar: /enviar.*sunat|enviar guia/,
  pdf: /generar pdf/,
};

/** El método de cada botón de la guía (solo los `type="object"`: los que se llaman por la API). */
export function botonesDeGuia(
  botones: BotonOdoo[],
  fijados: Partial<Record<ClaveBotonGuia, string>> = {},
): Partial<Record<ClaveBotonGuia, string>> {
  const salida: Partial<Record<ClaveBotonGuia, string>> = {};
  const deObjeto = botones.filter((b) => b.tipo === "object" || b.tipo === "");
  for (const clave of Object.keys(BOTONES) as ClaveBotonGuia[]) {
    if (fijados[clave]) {
      salida[clave] = fijados[clave];
      continue;
    }
    const b = deObjeto.find((x) => BOTONES[clave].test(normalizar(x.etiqueta)));
    if (b) salida[clave] = b.nombre;
  }
  return salida;
}

/* ── Los datos que se llenan ──────────────────────────────────────────────── */

/** "FAC F010-00038699" → { FACTURA, F010-00038699 }. `null` si no parece un comprobante. */
export function referenciaDeComprobante(nombre: string | null | undefined): { tipo: "FACTURA" | "BOLETA"; numero: string } | null {
  const m = (nombre ?? "").toUpperCase().match(/\b([FB][A-Z0-9]{3})-0*(\d{1,8})\b/);
  if (!m) return null;
  return { tipo: m[1].startsWith("F") ? "FACTURA" : "BOLETA", numero: `${m[1]}-${m[2].padStart(8, "0")}` };
}

/** "AGENCIA SELVA - Destino : PICHANAQUI Recoge mismo Titular": lo que ya escriben a mano en la nota. */
export function notaDeGuia(envio: Pick<
  EnvioProvincia,
  "agencia" | "departamento" | "provincia" | "distrito" | "personaQueRecoge" | "tipoDocumento" | "numeroDocumento" | "telefono"
>): string {
  const destino = [envio.distrito, envio.provincia, envio.departamento]
    .filter((x, i, a): x is string => !!x && a.findIndex((y) => y && normalizar(y) === normalizar(x)) === i)
    .join(" / ");
  const partes = [
    envio.agencia ? `AGENCIA ${envio.agencia.toUpperCase()}` : null,
    destino ? `Destino : ${destino.toUpperCase()}` : null,
  ].filter(Boolean);
  const recoge = envio.personaQueRecoge
    ? `Recoge ${envio.personaQueRecoge}${envio.numeroDocumento ? ` ${envio.tipoDocumento} ${envio.numeroDocumento}` : ""}${envio.telefono ? ` Tel. ${envio.telefono}` : ""}`
    : null;
  return [partes.join(" - "), recoge].filter(Boolean).join(" ");
}

/** El peso bruto sugerido, en kg con dos decimales. */
export function pesoBruto(movimientos: { cantidad: number; pesoUnitario: number }[]): number {
  const total = movimientos.reduce((t, m) => t + Math.max(0, m.cantidad) * Math.max(0, m.pesoUnitario), 0);
  return Math.round(total * 100) / 100;
}

/** Los estados de la guía en SUNAT, como se muestran. */
export type EstadoSunat = "sin_guia" | "pendiente" | "aceptada" | "rechazada" | "desconocido";

/** El estado por lo que diga Odoo ("Aceptado", "accepted", "Rechazado", "Por enviar"…). */
export function estadoSunatDe(valor: string | null | undefined, hayGuia: boolean): EstadoSunat {
  if (!hayGuia) return "sin_guia";
  const v = normalizar(valor ?? "");
  if (!v) return "pendiente";
  if (/acept|accept|valid/.test(v)) return "aceptada";
  if (/rechaz|reject|error|anulad|baja|cancel/.test(v)) return "rechazada";
  if (/pend|enviar|borrador|draft|proceso|to send|sent/.test(v)) return "pendiente";
  return "desconocido";
}
