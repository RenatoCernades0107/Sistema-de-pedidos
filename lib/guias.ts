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
  readonly?: boolean;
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
  | "fechaEntregaTransportista"
  | "modalidad"
  | "programada"
  | "pesoBruto"
  | "vehiculoM1"
  | "modoTransporte"
  | "referencias"
  | "direccionLlegada"
  | "ubigeoLlegada"
  | "contactoLlegada"
  // Transporte público: la empresa de transporte.
  | "transportistaRuc"
  | "transportistaRazon"
  | "registroMtc"
  | "transportista"
  // Transporte privado: quién maneja y en qué vehículo.
  | "conductorDoc"
  | "conductorTipoDoc"
  | "conductorNombres"
  | "conductorApellidos"
  | "licencia"
  | "conductor"
  | "placa"
  | "vehiculo";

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
  // SUNAT la pide aparte de la de traslado: «Fecha de entrega de bienes al transportista».
  fechaEntregaTransportista: { etiqueta: /fecha.*entrega.*(bienes|transportista)/, tipos: ["date", "datetime"] },
  modalidad: { etiqueta: /modalidad|motivo (del )?traslado/, tipos: ["selection", "many2one", "char"] },
  programada: { etiqueta: /transferencia programada|traslado programado/, tipos: ["boolean"] },
  pesoBruto: { etiqueta: /peso bruto/, tipos: ["float", "monetary", "integer"] },
  vehiculoM1: { etiqueta: /m1/, tipos: ["boolean"] },
  modoTransporte: { etiqueta: /modo (de )?transporte|modalidad (de )?transporte/, tipos: ["selection", "many2one", "char"] },
  referencias: { etiqueta: /documento.*referencia|referencia/, tipos: ["one2many", "many2many"] },
  direccionLlegada: { etiqueta: /^(direccion|punto) (del? )?(punto de )?(llegada|destino)$/, tipos: ["char", "text"] },
  ubigeoLlegada: { etiqueta: /^ubigeo (del? )?(punto de )?(llegada|destino)$/, tipos: ["char", "many2one"] },
  contactoLlegada: { etiqueta: /^(direccion|punto) (del? )?(punto de )?(llegada|destino)$/, tipos: ["many2one"] },
  // Los de texto antes que los many2one genéricos: "RUC transportista" no es el transportista.
  transportistaRuc: { etiqueta: /(ruc|documento|nro|numero).*(transportista|empresa de transporte)|transportista.*(ruc|documento)/, tipos: ["char"] },
  transportistaRazon: { etiqueta: /(razon social|nombre|denominacion).*(transportista|empresa de transporte)|transportista.*(razon social|nombre)/, tipos: ["char"] },
  registroMtc: { etiqueta: /mtc/, tipos: ["char"] },
  transportista: { etiqueta: /transportista|empresa de transporte/, tipos: ["many2one"] },
  conductorTipoDoc: { etiqueta: /tipo.*documento.*(conductor|chofer)/, tipos: ["selection", "many2one"] },
  conductorDoc: { etiqueta: /(dni|documento|nro|numero).*(conductor|chofer)|(conductor|chofer).*(dni|documento)/, tipos: ["char"] },
  conductorNombres: { etiqueta: /nombres?.*(conductor|chofer)|(conductor|chofer).*nombres?/, tipos: ["char"] },
  conductorApellidos: { etiqueta: /apellidos?/, tipos: ["char"] },
  licencia: { etiqueta: /licencia/, tipos: ["char"] },
  conductor: { etiqueta: /conductor|chofer/, tipos: ["many2one"] },
  placa: { etiqueta: /placa/, tipos: ["char"] },
  vehiculo: { etiqueta: /vehiculo/, tipos: ["many2one"] },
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

/* ── El peso por material ─────────────────────────────────────────────────── */

/** g/cm³ por material ("Acrílico ECO" → 1.19). */
export type Densidades = Record<string, number>;

export interface PesoDeLinea {
  /** "Acrílico ECO · 3 mm · 10 piezas (60×80 cm)". */
  descripcion: string;
  kg: number;
  /** De dónde salió: por medidas y densidad, o del peso del producto en Odoo. */
  origen: "medidas" | "odoo";
}

/** Lo que no se pudo calcular por medidas: se pesa con Odoo. */
export interface LineaSinMedidas {
  productoId: number;
  nombre: string;
  cantidad: number;
  /** Si es una plancha o un corte cuyo material no tiene densidad. */
  faltaDensidad?: string;
}

type LineaParaPeso = Pick<import("./pedido-lineas").LineaDePedido, "productoId" | "nombre" | "codigo" | "cantidad" | "corte" | "terminado">;
type GrupoParaPeso = Pick<import("./cortes/catalogo").GrupoPlancha, "material" | "espesorMm" | "formatos">;

const redondearKg = (x: number) => Math.round(x * 100) / 100;
const num = (x: number) => String(+x.toFixed(2));

/** espesor (mm → cm) × ancho × largo (cm) × densidad (g/cm³) = gramos; en kg. */
export const kgDePlancha = (espesorMm: number, anchoCm: number, largoCm: number, densidad: number) =>
  ((espesorMm / 10) * anchoCm * largoCm * densidad) / 1000;

const densidadDe = (densidades: Densidades, material: string) => {
  const exacta = densidades[material];
  if (exacta) return exacta;
  const clave = Object.keys(densidades).find((m) => normalizar(m) === normalizar(material));
  return clave ? densidades[clave] : null;
};

/**
 * El peso de lo que sale en el pedido: espesor × ancho × largo × densidad del
 * material. En un corte, de las piezas que se entregan (una pieza con forma se
 * pesa por la caja que la envuelve); en una plancha entera, por su formato. Lo
 * demás (accesorios, terminados) o un material sin densidad, se pesa en Odoo.
 */
export function pesoDeLineas(
  lineas: LineaParaPeso[],
  catalogo: GrupoParaPeso[],
  densidades: Densidades,
): { detalle: PesoDeLinea[]; sinMedidas: LineaSinMedidas[] } {
  const porCodigo = new Map<string, { grupo: GrupoParaPeso; anchoCm: number; largoCm: number }>();
  for (const g of catalogo) for (const f of g.formatos) porCodigo.set(f.codigo, { grupo: g, anchoCm: f.anchoCm, largoCm: f.largoCm });

  const detalle: PesoDeLinea[] = [];
  const sinMedidas: LineaSinMedidas[] = [];
  for (const l of lineas) {
    if (l.corte) {
      const c = l.corte;
      const densidad = densidadDe(densidades, c.material);
      const piezas = c.piezas.filter((p) => p.cantidad > 0);
      if (!densidad || piezas.length === 0) {
        sinMedidas.push({ productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad, faltaDensidad: densidad ? undefined : c.material });
        continue;
      }
      const kg = piezas.reduce((t, p) => t + Math.floor(p.cantidad) * kgDePlancha(c.espesorMm, p.ancho, p.alto, densidad), 0);
      const n = piezas.reduce((t, p) => t + Math.floor(p.cantidad), 0);
      detalle.push({
        descripcion: `${c.material} ${num(c.espesorMm)} mm · ${n} ${n === 1 ? "pieza" : "piezas"} cortadas`,
        kg: redondearKg(kg),
        origen: "medidas",
      });
      continue;
    }
    const plancha = !l.terminado && l.codigo ? porCodigo.get(l.codigo) : undefined;
    if (plancha) {
      const densidad = densidadDe(densidades, plancha.grupo.material);
      if (!densidad) {
        sinMedidas.push({ productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad, faltaDensidad: plancha.grupo.material });
        continue;
      }
      const kg = l.cantidad * kgDePlancha(plancha.grupo.espesorMm, plancha.anchoCm, plancha.largoCm, densidad);
      detalle.push({
        descripcion: `${plancha.grupo.material} ${num(plancha.grupo.espesorMm)} mm · ${num(l.cantidad)} × ${num(plancha.anchoCm)}×${num(plancha.largoCm)} cm`,
        kg: redondearKg(kg),
        origen: "medidas",
      });
      continue;
    }
    sinMedidas.push({ productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad });
  }
  return { detalle, sinMedidas };
}
