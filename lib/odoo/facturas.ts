/**
 * La factura de una venta en Odoo (`account.move`): emitirla desde la app.
 *
 * Es lo que antes se hacía en Odoo → Ventas → "Crear factura": se factura la
 * orden de venta, se le pone el plazo de pago (7 días, 30 días…), el banco y el
 * número de operación, y se publica. Al publicarla, la localización peruana de
 * Odoo la manda a SUNAT; eso no se hace desde aquí.
 *
 * La factura se crea con el asistente de la venta (`sale.advance.payment.inv`),
 * igual que el botón de Odoo: `sale.order._create_invoices` es privado y la API
 * externa no deja llamarlo.
 *
 * Se puede repetir: si la venta ya tiene una factura publicada, se devuelve esa;
 * si tiene una en borrador (un intento anterior que no llegó a publicarse), se
 * completa esa en vez de crear otra.
 */

import { comprobanteDeOdoo } from "./facturas-texto";
import {
  camposExistentes,
  descargarReporte,
  ejecutar,
  ErrorOdoo,
  idDe,
  modeloExiste,
  registrarReinicio,
  texto,
} from "./rpc";

export { comprobanteDeOdoo };

type Fila = Record<string, unknown>;

export type TipoComprobanteOdoo = "factura" | "boleta";

/** El código SUNAT del tipo de documento: 01 factura, 03 boleta. */
export const CODIGO_SUNAT: Record<TipoComprobanteOdoo, string> = { factura: "01", boleta: "03" };

export interface DatosFactura {
  orderId: number;
  tipo: TipoComprobanteOdoo;
  /** Días de crédito. 0 (o null): pago inmediato. */
  plazoDias: number | null;
  /**
   * La orden de compra del cliente, si mandó una: va sola en la Referencia, que
   * es la columna «ORDEN COMPRA / PEDIDO» del PDF.
   */
  ordenCompra?: string | null;
  /**
   * Las Notas, que son las «Observaciones» del PDF: cómo se pagó
   * (`textoPagosFactura`). Va antes de publicar porque el PDF de SUNAT se arma
   * al publicar.
   */
  observaciones?: string | null;
}

export interface FacturaOdoo {
  id: number;
  nombre: string;
  total: number | null;
  /** AAAA-MM-DD. */
  vence: string | null;
  /** `not_paid`, `partial`, `paid`… tal como lo dice Odoo. */
  estadoPago: string | null;
  /** Cómo va el envío a SUNAT, si este Odoo lo dice (`to_send`, `sent`…). */
  estadoSunat: string | null;
}

export type ResultadoFactura = FacturaOdoo & {
  /** Ya estaba publicada: no se tocó. */
  yaEstaba: boolean;
  /** El cliente no tenía dirección y se le puso {@link DIRECCION_DE_RELLENO} para poder emitir la boleta. */
  direccionRellenada?: boolean;
};

/**
 * La dirección que se le pone a un cliente que no tiene ninguna para emitirle
 * una boleta. SUNAT no pide la dirección en una boleta, pero la facturación
 * electrónica de Odoo no publica un comprobante si el cliente no la tiene. A
 * una persona natural (DNI) la app la crea sin dirección: RENIEC no la da.
 */
export const DIRECCION_DE_RELLENO = "-";

/**
 * Dónde sale cada cosa en el PDF de SUNAT (lo arma la localización, visto en
 * F010-00038755): la Referencia (`ref`) es la columna «ORDEN COMPRA / PEDIDO»,
 * y las Notas (`narration`), las «Observaciones».
 */
const CAMPO_ORDEN_COMPRA = "ref";
const CAMPO_OBSERVACIONES = "narration";

/** Lo que se escribe en la factura: la orden de compra sola y los pagos. */
async function valoresDeObservaciones(
  ordenCompra: string | null | undefined,
  observaciones: string | null | undefined,
): Promise<Record<string, unknown>> {
  const existentes = await camposExistentes("account.move", [CAMPO_ORDEN_COMPRA, CAMPO_OBSERVACIONES]);
  const valores: Record<string, unknown> = {};
  if (existentes.includes(CAMPO_ORDEN_COMPRA)) valores[CAMPO_ORDEN_COMPRA] = ordenCompra?.trim() || false;
  if (existentes.includes(CAMPO_OBSERVACIONES)) valores[CAMPO_OBSERVACIONES] = observaciones?.trim() || false;
  return valores;
}

/** Hoy en Lima, AAAA-MM-DD: la fecha de la factura. */
export const hoyEnLima = (ahora = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(ahora);

/** `fecha` + `dias`, AAAA-MM-DD. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/* ── Plazos de pago ────────────────────────────────────────────────────────── */

let plazos: Promise<Map<number, number>> | null = null;
registrarReinicio(() => {
  plazos = null;
});

/**
 * Los plazos de pago de un solo tramo, por días: 7 → id de "7 días". Uno con
 * varios tramos (30% hoy, 70% a 30 días) no se elige solo. Los días están en
 * `nb_days` desde la 17 y en `days` antes.
 */
async function leerPlazos(): Promise<Map<number, number>> {
  const terminos = await ejecutar<Fila[]>("account.payment.term", "search_read", [[]], {
    fields: ["name", "line_ids"],
    order: "id",
  });
  const lineas = terminos.flatMap((t) => (Array.isArray(t.line_ids) ? (t.line_ids as number[]) : []));
  if (!lineas.length) return new Map();
  const [campoDias] = await camposExistentes("account.payment.term.line", ["nb_days", "days"]);
  if (!campoDias) return new Map();
  const filas = await ejecutar<Fila[]>("account.payment.term.line", "read", [lineas], { fields: [campoDias] });
  const diasDe = new Map(filas.map((f) => [f.id as number, Number(f[campoDias]) || 0]));

  const salida = new Map<number, number>();
  for (const t of terminos) {
    const ids = (t.line_ids as number[]) ?? [];
    if (ids.length !== 1) continue;
    const dias = diasDe.get(ids[0]);
    if (dias !== undefined && !salida.has(dias)) salida.set(dias, t.id as number);
  }
  return salida;
}

/** El plazo de pago de Odoo para tantos días, o `null` si no hay uno. */
export async function plazoDePago(dias: number): Promise<number | null> {
  if (!plazos) {
    plazos = leerPlazos();
    plazos.catch(() => {
      plazos = null;
    });
  }
  return (await plazos).get(dias) ?? null;
}

/* ── Tipo de documento ─────────────────────────────────────────────────────── */

/** El tipo de documento (`l10n_latam.document.type`) de una factura o boleta, si la localización está. */
async function tipoDeDocumento(tipo: TipoComprobanteOdoo): Promise<number | null> {
  if (!(await modeloExiste("l10n_latam.document.type"))) return null;
  const dominio: unknown[] = [["code", "=", CODIGO_SUNAT[tipo]]];
  const conPais = await camposExistentes("l10n_latam.document.type", ["country_id"]);
  if (conPais.length) dominio.push(["country_id.code", "=", "PE"]);
  const ids = await ejecutar<number[]>("l10n_latam.document.type", "search", [dominio], { limit: 1 });
  return ids[0] ?? null;
}

/* ── La factura ────────────────────────────────────────────────────────────── */

const CAMPOS_FACTURA = ["name", "state", "move_type", "amount_total", "invoice_date_due", "payment_state"];
const CAMPOS_SUNAT = ["l10n_pe_edi_status", "edi_state"];

async function leerFacturas(ids: number[]): Promise<Fila[]> {
  if (!ids.length) return [];
  const sunat = await camposExistentes("account.move", CAMPOS_SUNAT);
  return ejecutar<Fila[]>("account.move", "read", [ids], { fields: [...CAMPOS_FACTURA, ...sunat] });
}

function deFila(f: Fila): FacturaOdoo {
  return {
    id: f.id as number,
    nombre: texto(f.name) ?? `#${f.id}`,
    total: typeof f.amount_total === "number" ? f.amount_total : null,
    vence: texto(f.invoice_date_due),
    estadoPago: texto(f.payment_state),
    estadoSunat: texto(f.l10n_pe_edi_status) ?? texto(f.edi_state),
  };
}

export async function leerFactura(facturaId: number): Promise<FacturaOdoo | null> {
  const [f] = await leerFacturas([facturaId]);
  return f ? deFila(f) : null;
}

/** Las facturas de cliente de la venta que no están canceladas. */
async function facturasDeVenta(orderId: number): Promise<Fila[]> {
  const ordenes = await ejecutar<Fila[]>("sale.order", "read", [[orderId]], { fields: ["state", "invoice_ids"] });
  const orden = ordenes[0];
  if (!orden) throw new ErrorOdoo("La orden de venta ya no existe en Odoo.");
  if (orden.state === "cancel") throw new ErrorOdoo("La orden de venta está cancelada en Odoo.");
  const ids = Array.isArray(orden.invoice_ids) ? (orden.invoice_ids as number[]) : [];
  return (await leerFacturas(ids)).filter((f) => f.move_type === "out_invoice" && f.state !== "cancel");
}

const contextoVenta = (orderId: number) => ({
  active_model: "sale.order",
  active_ids: [orderId],
  active_id: orderId,
});

/** Crea la factura en borrador con el asistente de la venta. Devuelve su id. */
async function crearBorrador(orderId: number): Promise<number> {
  const contexto = contextoVenta(orderId);
  const valores: Record<string, unknown> = { advance_payment_method: "delivered" };
  // Desde la 17 el asistente dice a qué ventas va; antes lo sacaba solo del contexto.
  if ((await camposExistentes("sale.advance.payment.inv", ["sale_order_ids"])).length) {
    valores.sale_order_ids = [[6, 0, [orderId]]];
  }
  try {
    const asistente = await ejecutar<number>("sale.advance.payment.inv", "create", [valores], { context: contexto });
    await ejecutar("sale.advance.payment.inv", "create_invoices", [[asistente]], { context: contexto });
  } catch (e) {
    if (e instanceof ErrorOdoo && /invoiceable|facturable|nada que facturar/i.test(e.message)) {
      throw new ErrorOdoo(
        "Odoo dice que no hay nada que facturar. Si los productos se facturan por lo entregado, primero hay que validar la entrega (pasar el pedido a Listo).",
        e.tipo,
      );
    }
    throw e;
  }

  const borrador = (await facturasDeVenta(orderId)).find((f) => f.state === "draft");
  if (!borrador) throw new ErrorOdoo("Odoo no creó la factura. Revísala en la orden de venta.");
  return borrador.id as number;
}

/**
 * Si el cliente del comprobante no tiene dirección, le pone
 * {@link DIRECCION_DE_RELLENO}. Devuelve si la puso. Una dirección que ya tenga
 * no se toca.
 */
async function rellenarDireccion(facturaId: number): Promise<boolean> {
  if (!(await camposExistentes("res.partner", ["street"])).length) return false;
  const [factura] = await ejecutar<Fila[]>("account.move", "read", [[facturaId]], { fields: ["partner_id"] });
  const clienteId = Array.isArray(factura?.partner_id) ? (factura.partner_id[0] as number) : null;
  if (!clienteId) return false;
  const [cliente] = await ejecutar<Fila[]>("res.partner", "read", [[clienteId]], { fields: ["street"] });
  if (!cliente || texto(cliente.street)?.trim()) return false;
  await ejecutar("res.partner", "write", [[clienteId], { street: DIRECCION_DE_RELLENO }]);
  return true;
}

/**
 * La facturación electrónica de Odoo lee el RUC o DNI del cliente (`vat`) y,
 * si está vacío, se cae con un error de Python ("expected string or
 * bytes-like object") en vez de decir qué falta. Se revisa antes de publicar.
 */
async function exigirDocumentoDelCliente(facturaId: number, tipo: TipoComprobanteOdoo): Promise<void> {
  if (!(await camposExistentes("res.partner", ["vat"])).length) return;
  const [factura] = await ejecutar<Fila[]>("account.move", "read", [[facturaId]], { fields: ["partner_id"] });
  const cliente = Array.isArray(factura?.partner_id) ? factura.partner_id : null;
  if (!cliente) throw new ErrorOdoo("La factura no tiene cliente en Odoo.");
  const [fila] = await ejecutar<Fila[]>("res.partner", "read", [[cliente[0] as number]], { fields: ["vat"] });
  if (texto(fila?.vat)?.trim()) return;
  throw new ErrorOdoo(
    `El cliente ${texto(cliente[1]) ?? `#${cliente[0]}`} no tiene ${tipo === "factura" ? "RUC" : "DNI o RUC"} en Odoo. Ponle el número de documento y vuelve a emitir.`,
  );
}

/**
 * Pone la orden de compra del cliente en la venta (`client_order_ref`, la
 * "Referencia del cliente" de Odoo), si este Odoo tiene el campo. Una venta
 * confirmada lo deja editar.
 */
async function ponerOrdenCompraEnVenta(orderId: number, ordenCompra: string): Promise<void> {
  if (!(await camposExistentes("sale.order", ["client_order_ref"])).length) return;
  await ejecutar("sale.order", "write", [[orderId], { client_order_ref: ordenCompra }]);
}

/**
 * Emite la factura (o boleta) de una venta: la crea si no hay, le pone el tipo,
 * la fecha, el plazo y la orden de compra del cliente (si hay), y la publica.
 * Los abonos que lleguen después se escriben aparte
 * (`actualizarObservacionesFactura`): pueden llegar después.
 */
export async function emitirFactura(datos: DatosFactura): Promise<ResultadoFactura> {
  const facturas = await facturasDeVenta(datos.orderId);
  const publicada = facturas.find((f) => f.state === "posted");
  if (publicada) return { ...deFila(publicada), yaEstaba: true };

  const ordenCompra = datos.ordenCompra?.trim() || null;
  if (ordenCompra) await ponerOrdenCompraEnVenta(datos.orderId, ordenCompra);

  const facturaId = (facturas.find((f) => f.state === "draft")?.id as number | undefined) ?? (await crearBorrador(datos.orderId));

  const hoy = hoyEnLima();
  const valores: Record<string, unknown> = { invoice_date: hoy };

  const dias = Math.max(0, Math.round(datos.plazoDias ?? 0));
  const plazo = await plazoDePago(dias);
  // Sin un plazo de esos días en Odoo, se pone el vencimiento a mano: es lo mismo para cobrar.
  if (plazo) valores.invoice_payment_term_id = plazo;
  else {
    valores.invoice_payment_term_id = false;
    valores.invoice_date_due = sumarDias(hoy, dias);
  }

  const documento = await tipoDeDocumento(datos.tipo);
  if (documento && (await camposExistentes("account.move", ["l10n_latam_document_type_id"])).length) {
    valores.l10n_latam_document_type_id = documento;
  }

  /* La orden de compra (en su columna) y los pagos (en Observaciones) van antes
     de publicar: así salen en el PDF que arma la localización al mandarla a
     SUNAT. Los abonos que lleguen después reescriben las Notas. */
  Object.assign(valores, await valoresDeObservaciones(ordenCompra, datos.observaciones));

  await ejecutar("account.move", "write", [[facturaId], valores]);
  await exigirDocumentoDelCliente(facturaId, datos.tipo);
  const direccionRellenada = datos.tipo === "boleta" && (await rellenarDireccion(facturaId));
  await ejecutar("account.move", "action_post", [[facturaId]]);

  const [fila] = await leerFacturas([facturaId]);
  if (!fila) throw new ErrorOdoo("La factura ya no existe en Odoo.");
  if (fila.state !== "posted") throw new ErrorOdoo("Odoo no publicó la factura. Revísala en Odoo.");
  return { ...deFila(fila), yaEstaba: false, direccionRellenada };
}


/**
 * Pone en la factura la orden de compra (Referencia) y los pagos (Notas). Sirve
 * también con la factura ya publicada: esos campos se pueden editar.
 */
export async function actualizarObservacionesFactura(
  facturaId: number,
  datos: { ordenCompra: string | null | undefined; observaciones: string | null | undefined },
): Promise<void> {
  const valores = await valoresDeObservaciones(datos.ordenCompra, datos.observaciones);
  if (!(CAMPO_OBSERVACIONES in valores)) throw new ErrorOdoo("La factura de Odoo no tiene el campo de Notas (narration).");
  await ejecutar("account.move", "write", [[facturaId], valores]);
}

/* ── El PDF del comprobante ───────────────────────────────────────────────── */

export interface PdfFactura {
  /** El número del comprobante en Odoo ("BOL B001-00000045"). */
  nombre: string;
  pdf: Uint8Array;
}

export const esPdf = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";

/** El PDF de un adjunto de Odoo, o `null` si no es un PDF o está vacío. */
async function leerAdjuntoPdf(adjuntoId: number): Promise<Uint8Array | null> {
  const [adjunto] = await ejecutar<Fila[]>("ir.attachment", "read", [[adjuntoId]], { fields: ["datas"] });
  if (typeof adjunto?.datas !== "string" || !adjunto.datas) return null;
  const bytes = new Uint8Array(Buffer.from(adjunto.datas, "base64"));
  return esPdf(bytes) ? bytes : null;
}

/* ── El PDF de la pestaña «Personalización Peruana» ──────────────────────── */

interface MetaCampo { type?: string; string?: string; relation?: string }

const metaPorModelo = new Map<string, Promise<Record<string, MetaCampo>>>();
registrarReinicio(() => metaPorModelo.clear());

/** Los campos de un modelo con su tipo, su etiqueta y, si apuntan a otro, a cuál. */
function metaDe(modelo: string): Promise<Record<string, MetaCampo>> {
  let meta = metaPorModelo.get(modelo);
  if (!meta) {
    meta = ejecutar<Record<string, MetaCampo>>(modelo, "fields_get", [], { attributes: ["type", "string", "relation"] });
    metaPorModelo.set(modelo, meta);
    meta.catch(() => metaPorModelo.delete(modelo));
  }
  return meta;
}

/** Un binario que es "el PDF": se llama o se rotula así, y no es el XML, el CDR ni un zip. */
const esCampoPdf = (nombre: string, c: MetaCampo) =>
  c.type === "binary" && /pdf/i.test(`${nombre} ${c.string ?? ""}`) && !/xml|cdr|zip/i.test(`${nombre} ${c.string ?? ""}`);

/** El PDF de un registro: de sus campos binarios de PDF y, si no, de sus adjuntos. */
export async function pdfDeRegistro(modelo: string, id: number, excluir: string[] = []): Promise<Uint8Array | null> {
  const campos = Object.entries(await metaDe(modelo))
    .filter(([nombre, c]) => esCampoPdf(nombre, c) && !excluir.includes(nombre))
    .map(([nombre]) => nombre);
  if (campos.length) {
    const [fila] = await ejecutar<Fila[]>(modelo, "read", [[id]], { fields: campos });
    for (const campo of campos) {
      const valor = fila?.[campo];
      if (typeof valor !== "string" || !valor) continue;
      const bytes = new Uint8Array(Buffer.from(valor, "base64"));
      if (esPdf(bytes)) return bytes;
    }
  }
  const adjuntos = await ejecutar<number[]>(
    "ir.attachment",
    "search",
    [[
      ["res_model", "=", modelo],
      ["res_id", "=", id],
      ["mimetype", "=", "application/pdf"],
      "|", ["res_field", "=", false], ["res_field", "!=", false],
    ]],
    { order: "id desc", limit: 1 },
  );
  return adjuntos[0] ? leerAdjuntoPdf(adjuntos[0]) : null;
}

/**
 * El PDF del comprobante que la localización peruana deja en la pestaña
 * «Personalización Peruana» de la factura: el del campo «PDF» del «SUNAT CPE»
 * (`20537795906-01-F010-00038694.pdf`), el que sale de SUNAT con su QR. Los
 * nombres técnicos de esos campos cambian según el módulo que los ponga, así
 * que se buscan por lo que son: un many2one «SUNAT CPE» y, en él, el binario
 * «PDF». Si no hay (aún no lo aceptó SUNAT, o este Odoo no lo tiene), `null`.
 */
async function pdfSunat(facturaId: number): Promise<Uint8Array | null> {
  const factura = await metaDe("account.move");
  const cpe = Object.entries(factura)
    .filter(([, c]) => c.type === "many2one" && c.relation && (/sunat\s*cpe/i.test(c.string ?? "") || /cpe/i.test(c.relation)))
    .sort(([, a], [, b]) => Number(/sunat\s*cpe/i.test(b.string ?? "")) - Number(/sunat\s*cpe/i.test(a.string ?? "")));

  if (cpe.length) {
    const [fila] = await ejecutar<Fila[]>("account.move", "read", [[facturaId]], { fields: cpe.map(([n]) => n) });
    for (const [nombre, c] of cpe) {
      const id = idDe(fila?.[nombre]);
      const pdf = id && c.relation ? await pdfDeRegistro(c.relation, id) : null;
      if (pdf) return pdf;
    }
  }
  // Algunas localizaciones lo ponen directo en la factura.
  return pdfDeRegistro("account.move", facturaId, ["invoice_pdf_report_file"]);
}

/** El PDF que Odoo ya tiene guardado del comprobante, si tiene uno. */
async function pdfGuardado(facturaId: number): Promise<Uint8Array | null> {
  const campos = await camposExistentes("account.move", ["invoice_pdf_report_id", "message_main_attachment_id"]);
  if (campos.length) {
    const [fila] = await ejecutar<Fila[]>("account.move", "read", [[facturaId]], { fields: campos });
    for (const campo of campos) {
      const id = idDe(fila?.[campo]);
      const pdf = id ? await leerAdjuntoPdf(id) : null;
      if (pdf) return pdf;
    }
  }
  /* El más reciente de sus adjuntos PDF: lo que dejó "Imprimir" o "Enviar e
     imprimir". Desde la 17 el PDF de la factura es el adjunto de un campo
     (`res_field`), y Odoo esconde esos de toda búsqueda que no nombre
     `res_field`: el `|` de abajo es para que entren los dos. */
  const ids = await ejecutar<number[]>(
    "ir.attachment",
    "search",
    [[
      ["res_model", "=", "account.move"],
      ["res_id", "=", facturaId],
      ["mimetype", "=", "application/pdf"],
      "|", ["res_field", "=", false], ["res_field", "!=", false],
    ]],
    { order: "id desc", limit: 1 },
  );
  return ids[0] ? leerAdjuntoPdf(ids[0]) : null;
}

/**
 * Le pide a Odoo que genere el PDF del comprobante y lo guarde en la factura,
 * con el asistente de "Enviar e imprimir" en modo **Descargar**: sin correo ni
 * otro envío. Desde la 18 el asistente es `account.move.send.wizard` (con el
 * método `manual`, que es "Descargar"); en la 17, `account.move.send` (con el
 * correo apagado). Devuelve si encontró un asistente.
 */
async function generarConAsistente(facturaId: number): Promise<boolean> {
  const contexto = { active_model: "account.move", active_ids: [facturaId], active_id: facturaId };
  if (await modeloExiste("account.move.send.wizard")) {
    const valores: Record<string, unknown> = { move_id: facturaId };
    if ((await camposExistentes("account.move.send.wizard", ["sending_methods"])).length) {
      valores.sending_methods = ["manual"];
    }
    const id = await ejecutar<number>("account.move.send.wizard", "create", [valores], { context: contexto });
    await ejecutar("account.move.send.wizard", "action_send_and_print", [[id]], { context: contexto });
    return true;
  }
  if (await modeloExiste("account.move.send")) {
    const campos = await camposExistentes("account.move.send", ["checkbox_send_mail", "checkbox_download"]);
    const valores: Record<string, unknown> = {};
    if (campos.includes("checkbox_send_mail")) valores.checkbox_send_mail = false;
    if (campos.includes("checkbox_download")) valores.checkbox_download = true;
    const id = await ejecutar<number>("account.move.send", "create", [valores], { context: contexto });
    await ejecutar("account.move.send", "action_send_and_print", [[id]], { context: contexto });
    return true;
  }
  return false;
}

/* ── El ticket (80 mm) ───────────────────────────────────────────────────── */

interface ReporteOdoo {
  nombre: string;
  /** El nombre técnico que va en `/report/pdf/<reporte>/<id>`. */
  tecnico: string;
}

/**
 * Cuál reporte de la factura es el ticket. La empresa lo tiene en el menú
 * «Imprimir» de la factura (el angosto, con QR, de la localización). Su nombre
 * técnico depende del módulo, así que:
 *
 *   - `ODOO_REPORTE_TICKET` lo fija a mano (`npm run odoo:ticket` lista los candidatos);
 *   - si no, se busca entre los reportes de la factura el que diga «ticket».
 */
export function elegirReporteTicket(
  reportes: { name?: unknown; report_name?: unknown; report_type?: unknown }[],
): ReporteOdoo | null {
  const candidatos = reportes
    .map((r) => ({
      nombre: String(r.name ?? ""),
      tecnico: String(r.report_name ?? ""),
      pdf: !r.report_type || r.report_type === "qweb-pdf",
    }))
    .filter((r) => r.pdf && r.tecnico && /ticket|tiquet/i.test(`${r.nombre} ${r.tecnico}`));
  // El nombre que ve la persona pesa más que el técnico; y un ticket «de pago» o de caja no es este.
  const puntos = (r: { nombre: string; tecnico: string }) =>
    (/ticket|tiquet/i.test(r.nombre) ? 2 : 0) + (/ticket|tiquet/i.test(r.tecnico) ? 1 : 0) - (/pos|caja|pago|payment/i.test(`${r.nombre} ${r.tecnico}`) ? 3 : 0);
  const [mejor] = candidatos.sort((a, b) => puntos(b) - puntos(a));
  return mejor ? { nombre: mejor.nombre, tecnico: mejor.tecnico } : null;
}

let reporteTicket: Promise<ReporteOdoo | null> | null = null;
registrarReinicio(() => (reporteTicket = null));

async function buscarReporteTicket(): Promise<ReporteOdoo | null> {
  const fijo = process.env.ODOO_REPORTE_TICKET?.trim();
  if (fijo) return { nombre: fijo, tecnico: fijo };
  const reportes = await ejecutar<Fila[]>("ir.actions.report", "search_read", [[["model", "=", "account.move"]]], {
    fields: ["name", "report_name", "report_type"],
  });
  return elegirReporteTicket(reportes);
}

/**
 * El ticket del comprobante tal como lo imprime Odoo (el angosto, con el QR de
 * SUNAT): el mismo botón «Imprimir» → ticket de la factura. `null` si este Odoo
 * no tiene ese reporte o no deja pedirlo (con una API key no se puede entrar al
 * reporte); quien llama arma entonces el ticket de la app.
 */
export async function pdfTicketDeFactura(facturaId: number): Promise<PdfFactura | null> {
  const [fila] = await leerFacturas([facturaId]);
  if (!fila || fila.state !== "posted") return null;

  reporteTicket ??= buscarReporteTicket();
  let reporte: ReporteOdoo | null;
  try {
    reporte = await reporteTicket;
  } catch (e) {
    reporteTicket = null;
    throw e;
  }
  if (!reporte) return null;

  const pdf = await descargarReporte(reporte.tecnico, facturaId);
  if (!pdf || !esPdf(pdf)) return null;
  return { nombre: texto(fila.name) ?? `#${facturaId}`, pdf };
}

/** El reporte de la factura de Odoo: el de "Imprimir". La localización lo hereda, con su QR. */
const REPORTE_FACTURA = "account.report_invoice";

const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * El PDF del comprobante publicado, tal como lo arma Odoo (con el QR y los datos
 * de SUNAT). Se prueba, en orden:
 *
 *   0. el de la pestaña «Personalización Peruana» (el «PDF» del «SUNAT CPE»);
 *   1. el que Odoo ya tiene guardado;
 *   2. "Imprimir": el reporte de la factura, entrando como el usuario de la
 *      integración (solo con su contraseña, no con una API key);
 *   3. "Enviar e imprimir" en modo Descargar, que lo genera y lo guarda.
 *
 * Si nada sirve, el error dice qué pasó en cada paso.
 */
export async function pdfDeFactura(facturaId: number): Promise<PdfFactura> {
  const [fila] = await leerFacturas([facturaId]);
  if (!fila) throw new ErrorOdoo("El comprobante ya no existe en Odoo.");
  if (fila.state !== "posted") throw new ErrorOdoo("El comprobante no está publicado en Odoo.");
  const nombre = texto(fila.name) ?? `#${facturaId}`;

  const fallos: string[] = [];

  try {
    const sunat = await pdfSunat(facturaId);
    if (sunat) return { nombre, pdf: sunat };
  } catch (e) {
    fallos.push(`SUNAT CPE: ${motivo(e)}`);
  }

  const guardado = await pdfGuardado(facturaId);
  if (guardado) return { nombre, pdf: guardado };

  try {
    const impreso = await descargarReporte(REPORTE_FACTURA, facturaId);
    if (impreso && esPdf(impreso)) return { nombre, pdf: impreso };
    fallos.push(impreso ? "Imprimir no devolvió un PDF" : "Imprimir necesita la contraseña del usuario de Odoo, no una API key");
  } catch (e) {
    fallos.push(`Imprimir: ${motivo(e)}`);
  }

  try {
    if (await generarConAsistente(facturaId)) {
      const generado = await pdfGuardado(facturaId);
      if (generado) return { nombre, pdf: generado };
      fallos.push("Enviar e imprimir terminó sin dejar el PDF en la factura");
    } else {
      fallos.push("este Odoo no tiene el asistente de Enviar e imprimir");
    }
  } catch (e) {
    fallos.push(`Enviar e imprimir: ${motivo(e)}`);
  }

  console.error(`[odoo] PDF del comprobante ${facturaId}:`, fallos.join(" | "));
  throw new ErrorOdoo(`Odoo no generó el PDF de ${nombre}. ${fallos.join(". ")}.`);
}
