/**
 * Un Odoo de mentira, en memoria, para las pruebas.
 *
 * Habla la misma JSON-RPC que `lib/odoo/rpc.ts` (`POST /jsonrpc`, servicios
 * `common` y `object`) y entiende lo justo de los modelos que la app usa:
 * `res.partner`, `product.product`, `sale.order`, `sale.order.line`,
 * `stock.picking`, `stock.move`, `stock.lot`, `stock.quant`, `stock.warehouse`,
 * `stock.location`, `stock.move.line`, `mrp.production`, `purchase.order`,
 * `purchase.order.line`, `res.currency`, `stock.backorder.confirmation`, `uom.uom`, `ir.model`,
 * `ir.model.fields`, `res.country`, `stock.picking.type` y
 * `l10n_latam.identification.type`; para facturar, `account.move`, `account.payment.term`
 * (con sus líneas), `l10n_latam.document.type` y el asistente `sale.advance.payment.inv`. El stock de cada producto se lleva por
 * ubicación (`__stock`), y `qty_available` responde a `context.location` como en
 * Odoo; crear un almacén crea su ubicación y sus operaciones. Los campos que la app crea en un modelo
 * (`x_largo` en el lote) existen desde ese momento, como en Odoo. Las entregas son como las de la 17: la
 * cantidad hecha de un movimiento es `quantity`, y `picked` la marca. Con eso las pruebas
 * recorren el camino real —el cliente de Odoo de la app, los route handlers, el
 * formulario— sin tocar el Odoo de la empresa.
 *
 * Además expone tres rutas para que las pruebas lo manejen:
 *   GET  /__estado     lo que hay y lo que le pidieron
 *   POST /__modo       { "modo": "caido" | "perder-respuesta" | null }
 *   POST /__reiniciar  vuelve a los datos sembrados
 *
 * Solo sintaxis de TypeScript que se puede borrar: Node lo corre tal cual
 * (`node e2e/odoo-falso.mts`) y Vitest lo importa.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";

export const BASE = "e2e-odoo-falso";
export const USUARIO = "e2e@plexiacril.test";
export const CLAVE = "clave-del-odoo-falso";
const UID = 7;

type Registro = Record<string, unknown> & { id: number };

/**
 * `caido`: crear, confirmar o cancelar una venta, o validar su entrega, falla
 * con un error de Odoo.
 * `perder-respuesta`: la cotización SÍ se crea, pero la respuesta llega como
 * error — lo que pasa cuando se corta la red justo después. Es el caso que
 * obliga a que reintentar no duplique.
 * `sin-admin`: el usuario no puede crear campos (`ir.model.fields`).
 * `sin-ir-model`: el usuario no puede leer `ir.model` (solo un administrador lo ve).
 * `sin-partner-ref`: `stock.picking` no tiene `partner_ref` (hay Odoo que no lo trae).
 * `nada-que-facturar`: el asistente de facturar responde como Odoo cuando los
 * productos se facturan por lo entregado y todavía no salió nada.
 * `compra-por-aprobar`: confirmar una orden de compra la deja "to approve", sin
 * recepción (Odoo con doble validación de compras).
 */
export type Modo = "perder-respuesta-pos" | "caido" | "perder-respuesta" | "nada-que-facturar" | "sin-admin" | "sin-ir-model" | "sin-partner-ref" | "compra-por-aprobar" | "exige-direccion" | "solo-api-key" | null;

interface Llamada {
  modelo: string;
  metodo: string;
  args: unknown[];
  kwargs: Record<string, unknown>;
}

type EntregaFalsa = Registro & { movimientos: Registro[] };

const ahora = () => new Date().toISOString().replace("T", " ").slice(0, 19);

/* ── Datos sembrados ───────────────────────────────────────────────────────── */

function sembrar() {
  const t = "2026-11-01 10:00:00";
  const partners: Registro[] = [
    {
      id: 1, name: "E2E José Pérez Quispe", vat: "45678912", phone: "987 654 321",
      email: false, city: "Lima", is_company: false, parent_id: false, active: true, write_date: t,
    },
    {
      id: 2, name: "E2E Corporación Andina SAC", vat: "20123456786", phone: "01 555 1234",
      email: "compras@andina.test", city: "Lima", is_company: true, parent_id: false, active: true, write_date: t,
    },
    {
      id: 3, name: "E2E Ñuñez Talleres EIRL", vat: "20601234565", phone: false,
      email: false, city: "Arequipa", is_company: true, parent_id: false, active: true, write_date: t,
    },
    {
      id: 4, name: "E2E Archivado", vat: "11111111", phone: false, email: false, city: false,
      is_company: false, parent_id: false, active: false, write_date: t,
    },
    {
      id: 5, name: "Cliente Varios", vat: "00000000", phone: false, email: false, city: "Lima",
      is_company: false, parent_id: false, active: true, write_date: t,
    },
  ];

  const producto = (
    id: number, codigo: string | false, nombre: string, precio: number,
    extra: Partial<Registro> = {},
  ): Registro => ({
    id,
    name: nombre,
    display_name: codigo ? `[${codigo}] ${nombre}` : nombre,
    default_code: codigo,
    barcode: false,
    lst_price: precio,
    uom_id: [1, "Unidades"],
    categ_id: [1, "Acrílicos"],
    active: true,
    sale_ok: true,
    write_date: t,
    product_tmpl_id: [id, nombre],
    taxes_id: [1],
    type: codigo && codigo.startsWith("SRV") ? "service" : "consu",
    tracking: "none",
    standard_price: Math.round(precio * 0.6 * 100) / 100,
    ...extra,
    // El stock por ubicación: lo sembrado está en WH/Stock.
    ...("qty_available" in extra ? { __stock: { 8: Number(extra.qty_available) } } : {}),
  });

  const products: Registro[] = [
    producto(10, "AC-003", "ACRILICO F8 CRISTAL 3MM", 120, { barcode: "7750000000031" }),
    producto(11, "AC-005", "ACRILICO F8 CRISTAL 5MM", 190),
    producto(12, "AC-103", "ACRILICO BRONCE 3MM", 135),
    producto(13, "PVC-010", "PVC ESPUMADO BLANCO 10MM", 95, { categ_id: [2, "PVC"] }),
    producto(14, "SRV-CL", "SERVICIO CORTE LASER", 1.5, { uom_id: [2, "Minutos"], categ_id: [3, "Servicios"] }),
    // Planchas del catálogo (`formatos_plancha`), con su stock, y los servicios de corte.
    producto(20, "F7E024", "ACRILICO ECO CRISTAL 3MM 1.22X1.83", 200, { qty_available: 10, free_qty: 10 }),
    producto(21, "F9.5E015", "ACRILICO ECO CRISTAL 3MM 1.22X2.44", 265, { qty_available: 2, free_qty: 1 }),
    producto(22, "F15E004", "ACRILICO ECO CRISTAL 3MM 1.50X3.00", 400, { qty_available: 0, free_qty: 0 }),
    producto(23, "F20E004", "ACRILICO ECO CRISTAL 3MM 2.05X3.05", 560, { qty_available: 5, free_qty: 5 }),
    producto(24, "F7E029", "ACRILICO ECO COLORES 3MM 1.22X1.83", 230, { qty_available: 7, free_qty: 7 }),
    producto(30, "SRV001", "SERVICIO DE CORTE MANUAL", 1, { uom_id: [1, "Unidades"], categ_id: [3, "Servicios"] }),
    producto(31, "SRV002", "SERVICIO DE CORTE LASER", 1, { uom_id: [1, "Unidades"], categ_id: [3, "Servicios"] }),
    // Solo existe aquí: la prueba e2e lo busca para saber que la app habla con este Odoo.
    producto(15, "E2E-ZZ9", "E2E PRODUCTO SOLO EN EL ODOO FALSO", 1),
    producto(16, "NO-VENTA", "INSUMO INTERNO", 10, { sale_ok: false }),
  ];

  return {
    "res.partner": partners,
    "product.product": products,
    "product.category": [
      { id: 1, name: "Acrílicos" }, { id: 2, name: "PVC" }, { id: 3, name: "Servicios" },
    ] as Registro[],
    "pos.config": [
      { id: 1, name: "Caja Andahuaylas", company_id: [1, "Plexiacril"], currency_id: [1, "PEN"], payment_method_ids: [1, 2], pricelist_id: false, default_fiscal_position_id: false },
    ] as Registro[],
    "pos.session": [] as Registro[],
    "pos.order": [] as Registro[],
    "pos.payment": [] as Registro[],
    "pos.payment.method": [
      { id: 1, name: "Efectivo", type: "cash", is_cash_count: true },
      { id: 2, name: "Yape / Plin", type: "bank", is_cash_count: false },
    ] as Registro[],
    "account.tax": [{ id: 1, name: "IGV", company_id: [1, "Plexiacril"] }] as Registro[],
    "sale.order": [] as Registro[],
    "sale.order.line": [] as Registro[],
    "stock.picking": [] as Registro[],
    "stock.move": [] as Registro[],
    "purchase.order": [] as Registro[],
    "purchase.order.line": [] as Registro[],
    // El dólar a 3.75 soles: `inverse_rate` es soles por dólar (la moneda de la empresa es el sol).
    "res.currency": [
      { id: 1, name: "PEN", active: true, rate: 1, inverse_rate: 1 },
      { id: 2, name: "USD", active: true, rate: 0.266667, inverse_rate: 3.75 },
    ] as Registro[],
    "stock.backorder.confirmation": [] as Registro[],
    "account.move": [] as Registro[],
    "sale.advance.payment.inv": [] as Registro[],
    // Los PDF de los comprobantes, y el asistente de "Enviar e imprimir" (18+) que los genera.
    "ir.attachment": [] as Registro[],
    "x.sunat.cpe": [] as Registro[],
    "account.move.send.wizard": [] as Registro[],
    // Los reportes del menú «Imprimir» de la factura: el A4 y el ticket angosto de la localización.
    "ir.actions.report": [
      { id: 1, name: "Facturas", model: "account.move", report_name: "account.report_invoice", report_type: "qweb-pdf" },
      { id: 2, name: "Ticket", model: "account.move", report_name: "l10n_pe_ticket.report_ticket", report_type: "qweb-pdf" },
      { id: 3, name: "Ticket de caja", model: "pos.order", report_name: "point_of_sale.report_saledetails", report_type: "qweb-pdf" },
    ] as Registro[],
    // Los diarios de cobro, como en el Odoo de la empresa: los bancos se llaman como su número de cuenta.
    "account.journal": [
      { id: 6, name: "1912401358040", type: "bank", code: "BNK1", bank_acc_number: false },
      { id: 7, name: "001101170100077724", type: "bank", code: "BNK2", bank_acc_number: false },
      { id: 8, name: "Banco", type: "bank", code: "BNK3", bank_acc_number: "191-2411016-1-06" },
      { id: 9, name: "Efectivo", type: "cash", code: "CSH1", bank_acc_number: false },
      { id: 10, name: "Ventas", type: "sale", code: "INV", bank_acc_number: false },
    ] as Registro[],
    "account.payment.register": [] as Registro[],
    "account.payment": [] as Registro[],
    // Como en Odoo: un plazo es una o varias líneas, cada una a tantos días.
    "account.payment.term": [
      { id: 1, name: "Pago inmediato", line_ids: [1] },
      { id: 2, name: "7 días", line_ids: [2] },
      { id: 3, name: "30% ahora, saldo a 60 días", line_ids: [3, 4] },
      { id: 4, name: "30 días", line_ids: [5] },
    ] as Registro[],
    "account.payment.term.line": [
      { id: 1, nb_days: 0 }, { id: 2, nb_days: 7 }, { id: 3, nb_days: 0 }, { id: 4, nb_days: 60 }, { id: 5, nb_days: 30 },
    ] as Registro[],
    "l10n_latam.document.type": [
      { id: 1, code: "01", name: "Factura" },
      { id: 2, code: "03", name: "Boleta" },
      { id: 3, code: "07", name: "Nota de crédito" },
      // Con este la caja emite la nota de venta (NV01-…), que no va a SUNAT.
      { id: 16, code: "00", name: "Otros" },
    ] as Registro[],
    "res.country": [{ id: 173, code: "PE", name: "Perú" }] as Registro[],
    "res.city": [{ id: 8, name: "Huaraz", state_id: [1150, "Áncash"], country_id: [173, "Perú"] }] as Registro[],
    "l10n_pe.res.city.district": [{ id: 85, code: "020101", city_id: [8, "Huaraz"] }] as Registro[],
    "l10n_latam.identification.type": [
      { id: 4, name: "RUC", l10n_pe_vat_code: "6" },
      { id: 5, name: "DNI", l10n_pe_vat_code: "1" },
      { id: 6, name: "Pasaporte", l10n_pe_vat_code: "7" },
    ] as Registro[],
    "ir.model": [
      { id: 1, model: "res.partner" },
      { id: 2, model: "product.product" },
      { id: 3, model: "sale.order" },
      { id: 4, model: "l10n_latam.identification.type" },
      { id: 5, model: "stock.lot" },
      { id: 6, model: "purchase.order" },
      { id: 7, model: "l10n_latam.document.type" },
      { id: 8, model: "account.move" },
      { id: 9, model: "account.move.send.wizard" },
    ] as Registro[],
    "ir.model.fields": [] as Registro[],
    "stock.lot": [] as Registro[],
    "stock.quant": [] as Registro[],
    "stock.warehouse": [
      {
        id: 1, name: "WH", code: "WH", lot_stock_id: [8, "WH/Stock"], in_type_id: [1, "WH: Recepciones"],
        int_type_id: [2, "WH: Transferencias internas"], manu_type_id: [3, "WH: Fabricación"], out_type_id: [4, "WH: Entregas"],
      },
    ] as Registro[],
    "stock.picking.type": [
      { id: 1, name: "Recepciones", code: "incoming", warehouse_id: [1, "WH"] },
      { id: 2, name: "Transferencias internas", code: "internal", warehouse_id: [1, "WH"] },
      { id: 3, name: "Fabricación", code: "mrp_operation", warehouse_id: [1, "WH"] },
      { id: 4, name: "Entregas", code: "outgoing", warehouse_id: [1, "WH"] },
    ] as Registro[],
    "stock.location": [
      { id: 8, name: "WH/Stock", usage: "internal" },
      { id: 9, name: "Partners/Customers", usage: "customer" },
      { id: 10, name: "Virtual Locations/Production", usage: "production" },
      { id: 11, name: "Partners/Vendors", usage: "supplier" },
      { id: 12, name: "Virtual Locations/Inventory adjustment", usage: "inventory" },
    ] as Registro[],
    "stock.scrap": [] as Registro[],
    "stock.move.line": [] as Registro[],
    "mrp.production": [] as Registro[],
    "uom.uom": [
      { id: 1, name: "Unidades" },
      { id: 2, name: "Minutos" },
      { id: 3, name: "m²" },
    ] as Registro[],
  };
}

/** Los campos que "existen" en cada modelo. `res.partner` sin `mobile`, como en las versiones nuevas. */
const CAMPOS: Record<string, string[]> = {
  "res.partner": [
    "name", "vat", "phone", "email", "street", "city", "is_company", "parent_id", "write_date", "active",
    "country_id", "l10n_latam_identification_type_id", "customer_rank", "type", "function", "property_account_position_id",
    "city_id", "state_id", "l10n_pe_district", "zip",
  ],
  "res.city": ["name", "state_id", "country_id"],
  "l10n_pe.res.city.district": ["code", "city_id"],
  "product.product": [
    "name", "display_name", "default_code", "barcode", "lst_price", "uom_id", "categ_id",
    "write_date", "active", "sale_ok", "product_tmpl_id", "qty_available", "free_qty", "standard_price",
    "taxes_id", "type", "tracking",
  ],
  "product.template": [
    "name", "default_code", "list_price", "sale_ok", "categ_id", "uom_id", "active", "write_date",
  ],
  "product.category": ["name"],
  "pos.order": [
    "uuid", "general_note", "name", "pos_reference", "state", "amount_total", "amount_paid", "picking_ids", "failed_pickings",
    "partner_id", "config_id", "company_id", "account_move", "l10n_latam_document_type_id",
  ],
  "sale.order": [
    "name", "partner_id", "origin", "order_line", "amount_untaxed", "amount_tax", "amount_total", "state", "warehouse_id",
    "invoice_ids",
  ],
  "account.move": [
    "name", "state", "move_type", "partner_id", "invoice_origin", "amount_total", "invoice_date", "invoice_date_due",
    "invoice_payment_term_id", "payment_state", "ref", "narration", "l10n_latam_document_type_id", "l10n_pe_edi_status",
    "invoice_pdf_report_id", "amount_residual", "x_sunat_cpe_id",
  ],
  // El «SUNAT CPE» de la pestaña «Personalización Peruana»: nombres técnicos inventados a propósito.
  "x.sunat.cpe": ["name", "x_pdf", "x_pdf_nombre", "x_xml"],
  "account.journal": ["name", "type", "code", "bank_acc_number"],
  "account.payment.register": ["journal_id", "amount", "payment_date", "communication"],
  "account.payment": ["name", "journal_id", "amount", "date", "memo", "state", "move_id"],
  "ir.attachment": ["name", "datas", "mimetype", "res_model", "res_id", "res_field"],
  "account.move.send.wizard": ["move_id", "sending_methods"],
  "ir.actions.report": ["name", "model", "report_name", "report_type"],
  "account.payment.term": ["name", "line_ids"],
  "account.payment.term.line": ["nb_days"],
  "l10n_latam.document.type": ["code", "name"],
  "sale.advance.payment.inv": ["advance_payment_method", "sale_order_ids"],
  "sale.order.line": ["order_id", "product_id", "name", "product_uom_qty", "price_unit", "display_type", "sequence"],
  "stock.picking": [
    "name", "sale_id", "picking_type_code", "state", "move_ids", "picking_type_id", "partner_id", "origin",
    "location_id", "location_dest_id", "partner_ref", "purchase_id", "date_done",
  ],
  "purchase.order": [
    "name", "partner_id", "origin", "partner_ref", "picking_type_id", "order_line", "state", "picking_ids", "date_order",
    "currency_id", "date_planned", "date_approve",
  ],
  "res.currency": ["name", "active", "rate", "inverse_rate"],
  "stock.backorder.confirmation": ["pick_ids"],
  "purchase.order.line": ["order_id", "product_id", "name", "product_qty", "price_unit", "product_uom", "qty_received"],
  "stock.picking.type": ["name", "code", "warehouse_id"],
  "stock.lot": ["name", "product_id", "note", "ref"],
  "stock.quant": ["product_id", "location_id", "lot_id", "quantity", "inventory_quantity"],
  "stock.warehouse": ["name", "code", "lot_stock_id", "in_type_id", "int_type_id", "manu_type_id", "out_type_id"],
  "stock.location": ["name", "usage"],
  "stock.move": [
    "picking_id", "product_id", "product_uom_qty", "quantity", "picked", "state", "sale_line_id",
    "name", "product_uom", "location_id", "location_dest_id", "raw_material_production_id", "production_id",
    "cost_share", "price_unit", "origin", "scrapped", "is_inventory", "reference", "date", "purchase_line_id",
  ],
  "stock.move.line": [
    "move_id", "product_id", "lot_id", "location_id", "location_dest_id", "quantity", "picked", "state", "date", "reference",
  ],
  "stock.scrap": ["product_id", "scrap_qty", "product_uom_id", "location_id", "lot_id", "origin", "state", "name"],
  "mrp.production": [
    "name", "product_id", "product_qty", "product_uom_id", "origin", "state", "qty_producing",
    "location_src_id", "location_dest_id", "move_raw_ids", "move_byproduct_ids", "move_finished_ids", "picking_type_id",
  ],
  "uom.uom": ["name"],
  "l10n_latam.identification.type": ["name", "l10n_pe_vat_code", "country_id"],
};

/** Tipo, etiqueta y destino de los campos que no son de texto, como los da `fields_get`. */
const META_CAMPOS: Record<string, Record<string, { type: string; string: string; relation?: string }>> = {
  "account.move": { x_sunat_cpe_id: { type: "many2one", string: "SUNAT CPE", relation: "x.sunat.cpe" } },
  "x.sunat.cpe": {
    x_pdf: { type: "binary", string: "PDF" },
    x_pdf_nombre: { type: "char", string: "Nombre del PDF" },
    x_xml: { type: "binary", string: "XML" },
  },
};

/* ── Dominios ──────────────────────────────────────────────────────────────── */

type Predicado = (r: Registro) => boolean;

/** El uso de cada ubicación. Crear un almacén agrega la suya; reiniciar la quita. */
const USO_SEMBRADO: Record<number, string> = { 8: "internal", 9: "customer", 10: "production", 11: "supplier", 12: "inventory" };
const USO_UBICACION: Record<number, string> = { ...USO_SEMBRADO };
function reiniciarUbicaciones() {
  for (const k of Object.keys(USO_UBICACION)) delete USO_UBICACION[Number(k)];
  Object.assign(USO_UBICACION, USO_SEMBRADO);
}

function valorDe(r: Registro, campo: string): unknown {
  // `product_tmpl_id.write_date`: aquí la plantilla y la variante son lo mismo.
  if (campo === "product_tmpl_id.write_date") return r.write_date;
  if (campo === "location_id.usage") return USO_UBICACION[valorDe(r, "location_id") as number];
  if (campo === "location_dest_id.usage") return USO_UBICACION[valorDe(r, "location_dest_id") as number];
  const v = r[campo];
  return Array.isArray(v) ? v[0] : v;
}

function termino([campo, op, valor]: [string, string, unknown]): Predicado {
  return (r) => {
    const v = valorDe(r, campo);
    switch (op) {
      case "=":
        return v === valor || (valor === false && (v === undefined || v === null));
      case "!=":
        return v !== valor;
      case "in":
      case "parent_of":
      case "child_of": // Aquí las ubicaciones no tienen hijas.
        return (Array.isArray(valor) ? valor : [valor]).includes(v);
      case "not in":
        return !(valor as unknown[]).includes(v);
      case "ilike":
        return typeof v === "string" && v.toLowerCase().includes(String(valor).toLowerCase());
      case "=like": {
        const patron = String(valor).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
        return typeof v === "string" && new RegExp(`^${patron}$`).test(v);
      }
      case "=ilike":
        return typeof v === "string" && v.toLowerCase() === String(valor).toLowerCase();
      case ">=":
        return typeof v === "string" && v >= String(valor);
      case ">":
        return typeof valor === "number" ? Number(v) > valor : typeof v === "string" && v > String(valor);
      case "<":
        return typeof valor === "number" ? Number(v) < valor : typeof v === "string" && v < String(valor);
      default:
        throw new Error(`Operador no soportado por el Odoo falso: ${op}`);
    }
  };
}

/** Notación polaca de Odoo, con AND implícito entre expresiones seguidas. */
export function evaluarDominio(dominio: unknown[]): Predicado {
  let i = 0;
  const expresion = (): Predicado => {
    const t = dominio[i++];
    if (t === "&" || t === "|") {
      const a = expresion();
      const b = expresion();
      return t === "&" ? (r) => a(r) && b(r) : (r) => a(r) || b(r);
    }
    if (t === "!") {
      const a = expresion();
      return (r) => !a(r);
    }
    return termino(t as [string, string, unknown]);
  };
  const todas: Predicado[] = [];
  while (i < dominio.length) todas.push(expresion());
  return (r) => todas.every((p) => p(r));
}

/** Sin `active` en el dominio, Odoo esconde los archivados. */
function conActivos(modelo: string, dominio: unknown[]): Predicado {
  const p = evaluarDominio(dominio);
  const mencionaActive = JSON.stringify(dominio).includes('"active"');
  const tieneActive = (CAMPOS[modelo] ?? []).includes("active");
  // Como Odoo: el adjunto de un campo (`res_field`) no sale si el dominio no nombra `res_field`.
  const escondeDeCampo = modelo === "ir.attachment" && !JSON.stringify(dominio).includes('"res_field"');
  return (r) =>
    p(r) && (mencionaActive || !tieneActive || r.active !== false) && !(escondeDeCampo && r.res_field);
}

/* ── El servidor ───────────────────────────────────────────────────────────── */

class ErrorRpc extends Error {
  tipo: string;
  constructor(tipo: string, mensaje: string) {
    super(mensaje);
    this.tipo = tipo;
  }
}

export async function crearOdooFalso(
  opciones: {
    puerto?: number;
    /**
     * Desde qué id numera las órdenes de venta. Las e2e corren contra una base
     * con `supabase/seeds/cotizaciones.sql`, que trae cotizaciones con las órdenes
     * 1, 2, 3… de este mismo Odoo: empezar más arriba evita que una prueba cree
     * una orden con un id que la base ya tiene registrado.
     */
    primeraOrden?: number;
  } = {},
) {
  let datos = sembrar();
  let modo: Modo = null;
  let llamadas: Llamada[] = [];
  /** Las facturas que el asistente de "Enviar e imprimir" habría mandado por correo. */
  let correos: number[] = [];
  /** El `context` de la llamada en curso: `stock.quant` lo mira al crear. */
  let contextoActual: Record<string, unknown> | null = null;
  /** Los campos creados por `ir.model.fields`, por modelo. Se olvidan al reiniciar. */
  let extras: Record<string, string[]> = {};
  const camposDe = (modelo: string) =>
    [...(CAMPOS[modelo] ?? []), ...(extras[modelo] ?? [])].filter(
      (c) => !(modo === "sin-partner-ref" && modelo === "stock.picking" && c === "partner_ref"),
    );

  const tabla = (modelo: string) => {
    // Aquí plantilla y variante son el mismo registro (lo usa scripts/seed-odoo.mjs).
    if (modelo === "product.template") modelo = "product.product";
    const t = (datos as Record<string, Registro[]>)[modelo];
    if (!t) throw new ErrorRpc("builtins.KeyError", `Modelo desconocido: ${modelo}`);
    return t;
  };

  const elegir = (r: Registro, campos?: unknown) => {
    if (!Array.isArray(campos) || campos.length === 0) return { ...r };
    const salida: Registro = { id: r.id };
    for (const c of campos as string[]) {
      const conocidos = CAMPOS[r.__modelo as string] ? camposDe(r.__modelo as string) : Object.keys(r);
      if (!conocidos.includes(c) && !(c in r)) {
        throw new ErrorRpc("ValueError", `Invalid field '${c}'`);
      }
      salida[c] = c in r ? r[c] : false;
    }
    return salida;
  };

  const siguienteId = (t: Registro[]) => t.reduce((m, r) => Math.max(m, r.id), 0) + 1;

  /**
   * Mueve stock de un producto en una ubicación. `qty_available` (sin contexto)
   * es la suma de las ubicaciones internas, como en Odoo. Un producto sin
   * `qty_available` no es almacenable: no lleva stock.
   */
  const moverStock = (productoId: unknown, ubicacion: unknown, delta: number) => {
    const p = tabla("product.product").find((x) => x.id === productoId);
    if (!p || !("qty_available" in p)) return;
    const loc = Number(ubicacion ?? 8);
    const porUbicacion = (p.__stock ??= {}) as Record<number, number>;
    porUbicacion[loc] = Number(porUbicacion[loc] ?? 0) + delta;
    if (USO_UBICACION[loc] === "internal") {
      p.qty_available = Number(p.qty_available) + delta;
      p.free_qty = Number(p.free_qty ?? 0) + delta;
    }
  };
  const stockEn = (p: Registro, ubicacion: number) =>
    Number(((p.__stock ?? {}) as Record<number, number>)[ubicacion] ?? 0);

  /**
   * Lo que queda en el historial de Odoo de un movimiento hecho: una línea de
   * movimiento `done` (y su movimiento, si no lo trae). Es lo que lee el kárdex.
   */
  const huella = (h: {
    producto: unknown; desde: unknown; hacia: unknown; cantidad: number; referencia: string;
    origen?: unknown; lote?: unknown; moveId?: number; extra?: Record<string, unknown>;
  }) => {
    const movs = tabla("stock.move");
    let moveId = h.moveId;
    if (!moveId) {
      moveId = siguienteId(movs);
      movs.push({ id: moveId, product_id: [h.producto, ""], location_id: [h.desde, ""], location_dest_id: [h.hacia, ""],
        product_uom_qty: h.cantidad, quantity: h.cantidad, picked: true, state: "done", picking_id: false,
        origin: h.origen ?? false, reference: h.referencia, date: ahora(), ...(h.extra ?? {}) });
    }
    const lineas = tabla("stock.move.line");
    lineas.push({ id: siguienteId(lineas), move_id: [moveId, ""], product_id: [h.producto, ""],
      lot_id: h.lote ? [h.lote, ""] : false, location_id: [h.desde, ""], location_dest_id: [h.hacia, ""],
      quantity: h.cantidad, picked: true, state: "done", date: ahora(), reference: h.referencia });
  };

  /** Los movimientos que una orden de fabricación crea con comandos `[0, 0, valores]`. */
  function movimientosDeOrden(orden: Registro, campo: "move_raw_ids" | "move_byproduct_ids", comandos: unknown) {
    const enlace = campo === "move_raw_ids" ? "raw_material_production_id" : "production_id";
    for (const comando of (comandos as unknown[][] | undefined) ?? []) {
      const [c, , v] = comando as [number, number, Record<string, unknown>];
      if (c !== 0) throw new ErrorRpc("ValueError", "El Odoo falso solo entiende el comando 0.");
      for (const k of Object.keys(v)) {
        if (!camposDe("stock.move").includes(k)) throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'stock.move'`);
      }
      const movs = tabla("stock.move");
      const idMov = siguienteId(movs);
      movs.push({ ...v, id: idMov, product_id: [v.product_id, ""], location_id: [v.location_id, ""],
        location_dest_id: [v.location_dest_id, ""], [enlace]: [orden.id, ""], quantity: 0, picked: false,
        state: orden.state === "draft" ? "draft" : "confirmed" });
      (orden[campo] as number[]).push(idMov);
    }
  }

  function crear(modelo: string, vals: Record<string, unknown>): number {
    const t = tabla(modelo);
    const id = siguienteId(t);

    if (modelo === "res.partner") {
      const tipo = vals.l10n_latam_identification_type_id;
      const vat = String(vals.vat ?? "");
      if (tipo === 4 && vat.length !== 11) {
        throw new ErrorRpc("odoo.exceptions.ValidationError", `El RUC ${vat} no es válido.`);
      }
      if (tipo === 5 && vat.length !== 8) {
        throw new ErrorRpc("odoo.exceptions.ValidationError", `El DNI ${vat} no es válido.`);
      }
      t.push({
        id, name: vals.name, vat: vals.vat ?? false, phone: vals.phone ?? false, email: vals.email ?? false,
        street: vals.street ?? false, zip: vals.zip ?? false, city: vals.city ?? false,
        city_id: vals.city_id ?? false, state_id: vals.state_id ?? false, l10n_pe_district: vals.l10n_pe_district ?? false,
        is_company: vals.is_company ?? false, active: true,
        // Un contacto es hijo de su empresa; sin `type`, Odoo lo toma como "contact".
        parent_id: vals.parent_id ? [vals.parent_id, String(t.find((p) => p.id === vals.parent_id)?.name ?? "")] : false,
        type: vals.type ?? "contact", function: vals.function ?? false,
        country_id: vals.country_id ?? false, l10n_latam_identification_type_id: tipo ?? false,
        write_date: ahora(),
      });
      return id;
    }

    if (modelo === "sale.order") {
      // El id, no menos que `primeraOrden`; el nombre sale de él.
      const id = Math.max(siguienteId(t), opciones.primeraOrden ?? 1);
      if (modo === "caido") {
        throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
      }
      const partner = tabla("res.partner").find((p) => p.id === vals.partner_id);
      if (!partner) throw new ErrorRpc("odoo.exceptions.MissingError", "El cliente no existe.");

      const lineas = tabla("sale.order.line");
      const idsLineas: number[] = [];
      let base = 0;
      for (const [n, comando] of (vals.order_line as unknown[][]).entries()) {
        const [codigo, , v] = comando as [number, number, Record<string, unknown>];
        if (codigo !== 0) throw new ErrorRpc("ValueError", "El Odoo falso solo entiende el comando 0.");
        const producto = tabla("product.product").find((p) => p.id === v.product_id);
        if (!producto) throw new ErrorRpc("odoo.exceptions.MissingError", "El producto no existe.");
        const idLinea = siguienteId(lineas);
        const qty = Number(v.product_uom_qty ?? 1);
        const precio = Number(v.price_unit ?? producto.lst_price);
        base += qty * precio;
        lineas.push({
          id: idLinea, order_id: [id, ""], product_id: [producto.id, producto.display_name],
          name: v.name ?? producto.display_name, product_uom_qty: qty, price_unit: precio,
          display_type: false, sequence: 10 + n,
        });
        idsLineas.push(idLinea);
      }
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const nombre = `S${String(id).padStart(5, "0")}`;
      t.push({
        id, name: nombre, partner_id: [partner.id, partner.name], origin: vals.origin ?? false,
        order_line: idsLineas, amount_untaxed: r2(base), amount_tax: r2(base * 0.18),
        amount_total: r2(base * 1.18), state: "draft",
        warehouse_id: vals.warehouse_id ? [vals.warehouse_id, ""] : [1, "WH"], invoice_ids: [],
      });
      if (modo === "perder-respuesta") {
        throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: se creó, pero la respuesta se perdió.");
      }
      return id;
    }

    if (modelo === "ir.model.fields") {
      if (modo === "sin-admin") {
        throw new ErrorRpc("odoo.exceptions.AccessError", "You are not allowed to create 'Fields' (ir.model.fields) records.");
      }
      const destino = tabla("ir.model").find((m) => m.id === vals.model_id)?.model as string | undefined;
      if (!destino) throw new ErrorRpc("odoo.exceptions.MissingError", "El modelo no existe.");
      if (!String(vals.name).startsWith("x_")) {
        throw new ErrorRpc("odoo.exceptions.ValidationError", "Custom fields must have a name that starts with 'x_'!");
      }
      extras[destino] = [...(extras[destino] ?? []), String(vals.name)];
      t.push({ id, ...vals });
      return id;
    }

    if (modelo === "stock.lot") {
      if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
      for (const c of Object.keys(vals)) {
        if (!camposDe(modelo).includes(c)) throw new ErrorRpc("ValueError", `Invalid field '${c}' on model 'stock.lot'`);
      }
      const producto = tabla("product.product").find((p) => p.id === vals.product_id);
      if (!producto) throw new ErrorRpc("odoo.exceptions.MissingError", "El producto no existe.");
      if (t.some((l) => l.name === vals.name && valorDe(l, "product_id") === producto.id)) {
        throw new ErrorRpc("odoo.exceptions.ValidationError", "The combination of serial number and product must be unique.");
      }
      t.push({ ...vals, id, product_id: [producto.id, producto.display_name] });
      return id;
    }

    if (modelo === "stock.quant") {
      const contexto = (contextoActual ?? {}) as Record<string, unknown>;
      if (!contexto.inventory_mode) {
        throw new ErrorRpc("odoo.exceptions.UserError", "Quant's creation is restricted, you can't do this operation.");
      }
      t.push({
        id, product_id: [vals.product_id, ""], location_id: [vals.location_id, ""],
        lot_id: vals.lot_id ? [vals.lot_id, ""] : false, quantity: 0, inventory_quantity: vals.inventory_quantity ?? 0,
      });
      return id;
    }

    if (modelo === "mrp.production") {
      if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
      const producto = tabla("product.product").find((p) => p.id === vals.product_id);
      if (!producto) throw new ErrorRpc("odoo.exceptions.MissingError", "El producto no existe.");
      const orden: Registro = {
        id, name: `WH/MO/${String(id).padStart(5, "0")}`, product_id: [producto.id, producto.display_name],
        product_qty: vals.product_qty, product_uom_id: [vals.product_uom_id, ""], origin: vals.origin ?? false,
        state: "draft", qty_producing: 0, location_src_id: [vals.location_src_id, ""],
        location_dest_id: [vals.location_dest_id, ""], move_raw_ids: [], move_byproduct_ids: [], move_finished_ids: [],
        picking_type_id: vals.picking_type_id ? [vals.picking_type_id, ""] : [3, ""],
      };
      t.push(orden);
      movimientosDeOrden(orden, "move_raw_ids", vals.move_raw_ids);
      movimientosDeOrden(orden, "move_byproduct_ids", vals.move_byproduct_ids);
      return id;
    }

    if (modelo === "stock.move.line") {
      for (const k of Object.keys(vals)) {
        if (!camposDe(modelo).includes(k)) throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'stock.move.line'`);
      }
      t.push({ ...vals, id, move_id: [vals.move_id, ""], product_id: [vals.product_id, ""],
        lot_id: vals.lot_id ? [vals.lot_id, ""] : false });
      return id;
    }

    if (modelo === "product.category") {
      t.push({ id, name: vals.name });
      return id;
    }

    if (modelo === "stock.warehouse") {
      const codigo = String(vals.code ?? "");
      if (!codigo || codigo.length > 5) throw new ErrorRpc("odoo.exceptions.ValidationError", "El código corto es obligatorio (5 letras).");
      if (t.some((w) => w.code === codigo)) {
        throw new ErrorRpc("odoo.exceptions.ValidationError", "The short name of the warehouse must be unique per company!");
      }
      const ubicaciones = tabla("stock.location");
      const loc = siguienteId(ubicaciones);
      ubicaciones.push({ id: loc, name: `${codigo}/Stock`, usage: "internal" });
      USO_UBICACION[loc] = "internal";
      const tipos = tabla("stock.picking.type");
      const tipo = (code: string, nombre: string): [number, string] => {
        const idTipo = siguienteId(tipos);
        tipos.push({ id: idTipo, name: nombre, code, warehouse_id: [id, vals.name] });
        return [idTipo, `${codigo}: ${nombre}`];
      };
      t.push({
        id, name: vals.name, code: codigo, lot_stock_id: [loc, `${codigo}/Stock`],
        in_type_id: tipo("incoming", "Recepciones"), int_type_id: tipo("internal", "Transferencias internas"),
        manu_type_id: tipo("mrp_operation", "Fabricación"), out_type_id: tipo("outgoing", "Entregas"),
      });
      return id;
    }

    if (modelo === "purchase.order") {
      if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
      for (const k of Object.keys(vals)) {
        if (!camposDe(modelo).includes(k)) throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'purchase.order'`);
      }
      const proveedor = tabla("res.partner").find((x) => x.id === vals.partner_id);
      if (!proveedor) throw new ErrorRpc("odoo.exceptions.MissingError", "El proveedor no existe.");
      const tipo = tabla("stock.picking.type").find((x) => x.id === vals.picking_type_id);
      const lineas = tabla("purchase.order.line");
      const idsLineas: number[] = [];
      for (const comando of (vals.order_line as unknown[][] | undefined) ?? []) {
        const [c, , v] = comando as [number, number, Record<string, unknown>];
        if (c !== 0) throw new ErrorRpc("ValueError", "El Odoo falso solo entiende el comando 0.");
        for (const k of Object.keys(v)) {
          if (!camposDe("purchase.order.line").includes(k)) {
            throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'purchase.order.line'`);
          }
        }
        const producto = tabla("product.product").find((x) => x.id === v.product_id);
        if (!producto) throw new ErrorRpc("odoo.exceptions.MissingError", "El producto no existe.");
        if (!v.name) throw new ErrorRpc("odoo.exceptions.ValidationError", "Field 'name' is mandatory (purchase.order.line).");
        const idLinea = siguienteId(lineas);
        lineas.push({
          id: idLinea, order_id: [id, ""], product_id: [producto.id, producto.display_name], name: v.name,
          product_qty: Number(v.product_qty ?? 1), price_unit: Number(v.price_unit ?? producto.standard_price ?? 0),
          product_uom: [v.product_uom ?? 1, ""],
        });
        idsLineas.push(idLinea);
      }
      t.push({
        id, name: `P${String(id).padStart(5, "0")}`, partner_id: [proveedor.id, proveedor.name], origin: vals.origin ?? false,
        partner_ref: vals.partner_ref ?? false, picking_type_id: tipo ? [tipo.id, tipo.name] : [1, ""],
        order_line: idsLineas, state: "draft", picking_ids: [], date_order: ahora(),
        currency_id: vals.currency_id ? [vals.currency_id, ""] : [1, "PEN"], date_planned: vals.date_planned ?? false,
      });
      return id;
    }

    if (modelo === "stock.backorder.confirmation") {
      const ids = (vals.pick_ids as [number, number, number[]][] | undefined)?.[0]?.[2] ?? [];
      t.push({ id, pick_ids: ids });
      return id;
    }

    if (modelo === "stock.picking") {
      if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
      const tipo = tabla("stock.picking.type").find((x) => x.id === vals.picking_type_id);
      if (!tipo) throw new ErrorRpc("odoo.exceptions.MissingError", "El tipo de operación no existe.");
      for (const k of Object.keys(vals)) {
        if (!camposDe(modelo).includes(k)) throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'stock.picking'`);
      }
      const prefijo = ({ incoming: "IN", internal: "INT", outgoing: "OUT" } as Record<string, string>)[tipo.code as string] ?? "OP";
      t.push({
        id, name: `${prefijo}/${String(id).padStart(5, "0")}`, sale_id: false, picking_type_id: [tipo.id, tipo.name],
        picking_type_code: tipo.code, state: "draft", move_ids: [], partner_id: vals.partner_id ? [vals.partner_id, ""] : false,
        origin: vals.origin ?? false, location_id: [vals.location_id, ""], location_dest_id: [vals.location_dest_id, ""],
        partner_ref: vals.partner_ref ?? false,
      });
      return id;
    }

    if (modelo === "stock.move") {
      for (const k of Object.keys(vals)) {
        if (!camposDe(modelo).includes(k)) throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'stock.move'`);
      }
      const picking = tabla("stock.picking").find((x) => x.id === vals.picking_id);
      t.push({
        ...vals, id, picking_id: vals.picking_id ? [vals.picking_id, ""] : false, product_id: [vals.product_id, ""],
        location_id: [vals.location_id, ""], location_dest_id: [vals.location_dest_id, ""], quantity: 0, picked: false,
        state: "draft",
      });
      if (picking) (picking.move_ids as number[]).push(id);
      return id;
    }

    if (modelo === "product.template") {
      const codigo = (vals.default_code as string) ?? false;
      const uom = tabla("uom.uom").find((u) => u.id === (vals.uom_id ?? 1)) ?? { id: 1, name: "Unidades" };
      const almacenable = vals.type === "product" || vals.is_storable === true || vals.detailed_type === "product";
      t.push({
        id, name: vals.name, display_name: codigo ? `[${codigo}] ${vals.name}` : vals.name,
        default_code: codigo, barcode: false, lst_price: vals.list_price ?? 0,
        uom_id: [uom.id, uom.name], categ_id: [vals.categ_id, ""], active: true,
        sale_ok: vals.sale_ok ?? true, write_date: ahora(), product_tmpl_id: [id, vals.name], standard_price: 0,
        // Almacenable es lo que tiene existencias: así lo reconoce el resto del falso.
        ...(almacenable ? { qty_available: 0, free_qty: 0, tracking: vals.tracking ?? "none" } : {}),
      });
      return id;
    }

    if (modelo === "stock.scrap") {
      for (const k of Object.keys(vals)) {
        if (!camposDe(modelo).includes(k)) throw new ErrorRpc("ValueError", `Invalid field '${k}' on model 'stock.scrap'`);
      }
      // Como el Odoo real: la unidad de medida es obligatoria.
      if (!vals.product_uom_id) {
        throw new ErrorRpc(
          "odoo.exceptions.ValidationError",
          "The operation cannot be completed:\n- Create/update: a mandatory field is not set.\n\nModel: Scrap (stock.scrap), Field: Unit of Measure (product_uom_id)",
        );
      }
      t.push({ ...vals, id, name: `SP/${String(id).padStart(5, "0")}`, state: "draft", product_id: [vals.product_id, ""],
        location_id: [vals.location_id, ""], lot_id: vals.lot_id ? [vals.lot_id, ""] : false, origin: vals.origin ?? false });
      return id;
    }

    if (modelo === "sale.advance.payment.inv") {
      // Como en Odoo: a qué ventas va lo dice `sale_order_ids` o, si no, el contexto.
      const comando = (vals.sale_order_ids as unknown[][] | undefined)?.[0];
      const ventas = comando ? (comando[2] as number[]) : (((contextoActual ?? {}).active_ids as number[]) ?? []);
      t.push({ id, advance_payment_method: vals.advance_payment_method ?? "delivered", sale_order_ids: ventas });
      return id;
    }

    if (modelo === "account.payment.register") {
      const factura = ((contextoActual ?? {}).active_ids as number[])?.[0];
      if (!tabla("account.journal").some((j) => j.id === vals.journal_id)) {
        throw new ErrorRpc("odoo.exceptions.MissingError", "El diario no existe.");
      }
      t.push({ id, factura, ...vals });
      return id;
    }

    if (modelo === "account.move.send.wizard") {
      const factura = (vals.move_id as number | undefined) ?? ((contextoActual ?? {}).active_ids as number[])?.[0];
      t.push({ id, move_id: [factura, ""], sending_methods: vals.sending_methods ?? ["email"] });
      return id;
    }

    if (modelo === "stock.location") {
      const uso = String(vals.usage ?? "internal");
      t.push({ id, name: vals.name, usage: uso });
      USO_UBICACION[id] = uso;
      return id;
    }

    throw new ErrorRpc("odoo.exceptions.AccessError", `El Odoo falso no crea ${modelo}.`);
  }

  /**
   * La entrega que nace al confirmar una venta: un movimiento por cada línea de
   * un producto almacenable. Aquí, almacenable es el que tiene `qty_available`.
   */
  function crearEntrega(orden: Registro) {
    const lineas = tabla("sale.order.line").filter((l) => (orden.order_line as number[]).includes(l.id));
    const productos = tabla("product.product");
    const almacenables = lineas.filter((l) => {
      const p = productos.find((x) => x.id === valorDe(l, "product_id"));
      return p && "qty_available" in p;
    });
    if (almacenables.length === 0) return;

    const entregas = tabla("stock.picking");
    const movimientos = tabla("stock.move");
    const id = siguienteId(entregas);
    const ids: number[] = [];
    const almacen = tabla("stock.warehouse").find((w) => w.id === (valorDe(orden, "warehouse_id") || 1));
    const desde = almacen ? valorDe(almacen, "lot_stock_id") : 8;
    for (const l of almacenables) {
      const idMov = siguienteId(movimientos);
      movimientos.push({
        id: idMov, picking_id: [id, ""], product_id: l.product_id, product_uom_qty: l.product_uom_qty,
        quantity: 0, picked: false, state: "assigned", sale_line_id: [l.id, ""], location_id: [desde, ""],
        location_dest_id: [9, ""],
      });
      ids.push(idMov);
    }
    entregas.push({
      id, name: `WH/OUT/${String(id).padStart(5, "0")}`, sale_id: [orden.id, orden.name],
      picking_type_code: "outgoing", state: "assigned", move_ids: ids, location_id: [desde, ""], origin: orden.name,
    });
  }

  /** Una orden de compra confirmada: queda en "purchase" y Odoo le arma su recepción. */
  function recibirOrden(po: Registro) {
    const pickings = tabla("stock.picking");
    const movs = tabla("stock.move");
    po.state = "purchase";
    po.date_approve = ahora();
    const tipo = tabla("stock.picking.type").find((x) => x.id === valorDe(po, "picking_type_id")) ?? tabla("stock.picking.type")[0];
    const almacen = tabla("stock.warehouse").find((w) => valorDe(w, "in_type_id") === tipo.id);
    const destino = almacen ? valorDe(almacen, "lot_stock_id") : 8;
    const idPicking = siguienteId(pickings);
    const idsMov: number[] = [];
    pickings.push({
      id: idPicking, name: `IN/${String(idPicking).padStart(5, "0")}`, sale_id: false, picking_type_id: [tipo.id, tipo.name],
      picking_type_code: "incoming", state: "assigned", move_ids: idsMov, partner_id: po.partner_id, origin: po.name,
      location_id: [11, ""], location_dest_id: [destino, ""], partner_ref: false, purchase_id: [po.id, po.name],
    });
    for (const l of tabla("purchase.order.line").filter((x) => (po.order_line as number[]).includes(x.id))) {
      const idMov = siguienteId(movs);
      movs.push({
        id: idMov, picking_id: [idPicking, ""], product_id: l.product_id, product_uom_qty: l.product_qty, quantity: 0,
        picked: false, state: "assigned", purchase_line_id: [l.id, ""], location_id: [11, ""], location_dest_id: [destino, ""],
        price_unit: l.price_unit, product_uom: l.product_uom, name: l.name,
      });
      idsMov.push(idMov);
    }
    po.picking_ids = [idPicking];
  }

  function ejecutar(modelo: string, metodo: string, args: unknown[], kwargs: Record<string, unknown>) {
    llamadas.push({ modelo, metodo, args, kwargs });
    if (modelo === "ir.model" && modo === "sin-ir-model") {
      throw new ErrorRpc("odoo.exceptions.AccessError", "You are not allowed to access 'Models' (ir.model) records.");
    }
    contextoActual = (kwargs.context as Record<string, unknown>) ?? null;
    const deModelo = () =>
      tabla(modelo).map((r) => ({
        ...r,
        __modelo: modelo,
        // Como en Odoo, lo recibido de una línea de compra son sus movimientos hechos.
        ...(modelo === "purchase.order.line"
          ? {
              qty_received: recibidoDe(r),
            }
          : {}),
      }));
    const ubicacionContexto = Number((contextoActual ?? {}).location ?? 0) || null;
    const limpiar = (r: Registro) => {
      const resto: Record<string, unknown> = { ...r };
      // Con una ubicación en el contexto, las cantidades son las de esa ubicación.
      if (modelo === "product.product" && ubicacionContexto) {
        const original = tabla("product.product").find((p) => p.id === r.id);
        if (original && "qty_available" in resto) resto.qty_available = stockEn(original, ubicacionContexto);
        if (original && "free_qty" in resto) resto.free_qty = stockEn(original, ubicacionContexto);
      }
      delete resto.__modelo;
      delete resto.__stock;
      return resto;
    };

    if (modelo === "pos.config" && metodo === "open_ui") {
      if (!datos["pos.session"].some((s) => s.state !== "closed")) {
        datos["pos.session"].push({
          id: 1, config_id: (args[0] as number[])[0], state: "opening_control",
          cash_register_balance_start: 40, update_stock_at_closing: false, rescue: false,
        });
      }
      return true;
    }
    if (modelo === "pos.session" && metodo === "set_opening_control") {
      const sesion = datos["pos.session"].find((s) => s.id === (args[0] as number[])[0])!;
      sesion.state = "opened";
      sesion.cash_register_balance_start = args[1];
      return true;
    }
    const redondear = (n: number) => Math.round(n * 100) / 100;
    if (modelo === "pos.order.line" && metodo === "onchange") {
      const l = args[1] as Record<string, unknown>;
      const neto = redondear(Number(l.qty) * Number(l.price_unit));
      return { value: { price_subtotal: neto, price_subtotal_incl: redondear(neto * 1.18) } };
    }
    if (modelo === "pos.order" && metodo === "onchange") {
      const v = args[1] as { lines: [number, number, Record<string, unknown>][] };
      const total = redondear(v.lines.reduce((s, [, , l]) => s + Number(l.price_subtotal_incl), 0));
      const neto = v.lines.reduce((s, [, , l]) => s + Number(l.price_subtotal), 0);
      return { value: { amount_tax: redondear(total - neto), amount_total: total } };
    }
    if (modelo === "pos.order" && metodo === "sync_from_ui") {
      const [orden] = args[0] as Record<string, unknown>[];
      const previa = datos["pos.order"].find((p) => p.uuid === orden.uuid);
      if (previa) return [previa.id];
      const id = datos["pos.order"].length + 1;
      const pagos = orden.payment_ids as [number, number, Record<string, unknown>][];
      const lineas = orden.lines as [number, number, Record<string, unknown>][];
      const productos = lineas.map(([, , l]) => ({ p: tabla("product.product").find((p) => p.id === l.product_id), l }));
      const tieneStock = productos.some(({ p }) => p && p.type !== "service");
      const picking = tieneStock ? datos["stock.picking"].length + 1 : null;
      if (picking) {
        datos["stock.picking"].push({ id: picking, state: "done", pos_order_id: id });
        for (const { p, l } of productos) {
          if (p && p.type !== "service") moverStock(p.id, 8, -Number(l.qty));
        }
      }
      for (const [, , pago] of pagos) datos["pos.payment"].push({ ...pago, pos_order_id: id, id: datos["pos.payment"].length + 1 });
      datos["pos.order"].push({
        ...orden, id, pos_reference: orden.name, failed_pickings: false, picking_ids: picking ? [picking] : [],
        amount_paid: pagos.reduce((s, [, , p]) => s + Number(p.amount), 0),
      });
      if (modo === "perder-respuesta-pos") throw new ErrorRpc("odoo.exceptions.UserError", "Se perdió la respuesta de caja.");
      return [id];
    }

    // Facturar una venta de caja: con el tipo «(00) Otros», la nota de venta NV01-…
    if (modelo === "pos.order" && metodo === "action_pos_order_invoice") {
      if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
      const facturas = tabla("account.move");
      for (const orden of tabla(modelo).filter((o) => (args[0] as number[]).includes(o.id))) {
        if (orden.account_move) continue;
        const tipo = valorDe(orden, "l10n_latam_document_type_id")
          || (contextoActual?.default_l10n_latam_document_type_id as number | undefined);
        if (tipo !== 16) throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: solo emite notas de venta.");
        const n = facturas.filter((x) => String(x.name).includes("NV01-")).length + 1;
        const id = siguienteId(facturas);
        const nombre = `N NV01-${String(n).padStart(8, "0")}`;
        facturas.push({
          id, name: nombre, state: "posted", move_type: "out_invoice", partner_id: orden.partner_id ?? false,
          invoice_origin: orden.name, amount_total: orden.amount_total, invoice_date: ahora().slice(0, 10),
          l10n_latam_document_type_id: [16, "Otros"], l10n_pe_edi_status: false, payment_state: "paid", amount_residual: 0,
        });
        orden.account_move = [id, nombre];
        orden.state = "invoiced";
      }
      return { type: "ir.actions.act_window", res_model: "account.move" };
    }

    switch (metodo) {
      case "fields_get":
        // Como Odoo: un modelo de una app que no está instalada no existe.
        if (modelo.startsWith("purchase.") && !datos["ir.model"].some((m) => m.model === "purchase.order")) {
          throw new ErrorRpc("builtins.KeyError", `Object ${modelo} doesn't exist`);
        }
        return Object.fromEntries(camposDe(modelo).map((c) => [c, META_CAMPOS[modelo]?.[c] ?? { type: "char" }]));
      case "search_read": {
        const dominio = (args[0] as unknown[]) ?? [];
        const offset = Number(kwargs.offset ?? 0);
        const limite = kwargs.limit ? Number(kwargs.limit) : undefined;
        const sentido = String(kwargs.order ?? "").trim() === "id desc" ? -1 : 1;
        const filtrados = deModelo().filter(conActivos(modelo, dominio)).sort((a, b) => sentido * (a.id - b.id));
        return filtrados
          .slice(offset, limite ? offset + limite : undefined)
          .map((r) => limpiar(elegir(r, kwargs.fields)));
      }
      case "search": {
        const sentido = String(kwargs.order ?? "").trim() === "id desc" ? -1 : 1;
        const ids = deModelo()
          .filter(conActivos(modelo, (args[0] as unknown[]) ?? []))
          .map((r) => r.id)
          .sort((a, b) => sentido * (a - b));
        return kwargs.limit ? ids.slice(0, Number(kwargs.limit)) : ids;
      }
      case "search_count":
        return deModelo().filter(conActivos(modelo, (args[0] as unknown[]) ?? [])).length;
      case "read": {
        const ids = args[0] as number[];
        return deModelo()
          .filter((r) => ids.includes(r.id))
          .map((r) => limpiar(elegir(r, kwargs.fields)));
      }
      case "create":
        return crear(modelo, args[0] as Record<string, unknown>);
      case "unlink": {
        if (modelo !== "stock.move.line") break;
        const ids = args[0] as number[];
        const filas = tabla(modelo);
        for (let i = filas.length - 1; i >= 0; i--) if (ids.includes(filas[i].id)) filas.splice(i, 1);
        return true;
      }
      case "write": {
        const [ids, vals] = args as [number[], Record<string, unknown>];
        if (modelo === "mrp.production") {
          for (const mo of tabla(modelo).filter((x) => ids.includes(x.id))) {
            const { move_raw_ids: crudos, move_byproduct_ids: subs, ...resto } = vals;
            movimientosDeOrden(mo, "move_raw_ids", crudos);
            movimientosDeOrden(mo, "move_byproduct_ids", subs);
            Object.assign(mo, resto);
          }
          return true;
        }
        if (modelo === "sale.order") {
          for (const orden of tabla(modelo).filter((x) => ids.includes(x.id))) {
            if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
            const { order_line: comandos, partner_id: clienteId, warehouse_id: almacenId, ...resto } = vals;
            if (clienteId !== undefined) {
              const cliente = tabla("res.partner").find((p) => p.id === clienteId);
              if (!cliente) throw new ErrorRpc("odoo.exceptions.MissingError", "El cliente no existe.");
              orden.partner_id = [cliente.id, cliente.name];
            }
            if (typeof almacenId === "number") orden.warehouse_id = [almacenId, ""];
            Object.assign(orden, resto);
            if (comandos) {
              // Comando 5: desvincular (y borrar) todas las líneas; 0: crear una.
              const lineas = tabla("sale.order.line");
              for (const comando of comandos as unknown[][]) {
                const [codigo, , v] = comando as [number, number, Record<string, unknown>];
                if (codigo === 5) {
                  for (let i = lineas.length - 1; i >= 0; i--) {
                    if ((orden.order_line as number[]).includes(lineas[i].id)) lineas.splice(i, 1);
                  }
                  orden.order_line = [];
                } else if (codigo === 0) {
                  const producto = tabla("product.product").find((p) => p.id === v.product_id);
                  if (!producto) throw new ErrorRpc("odoo.exceptions.MissingError", "El producto no existe.");
                  const idLinea = siguienteId(lineas);
                  lineas.push({
                    id: idLinea, order_id: [orden.id, ""], product_id: [producto.id, producto.display_name],
                    name: v.name ?? producto.display_name, product_uom_qty: Number(v.product_uom_qty ?? 1),
                    price_unit: Number(v.price_unit ?? producto.lst_price), display_type: false,
                    sequence: 10 + (orden.order_line as number[]).length,
                  });
                  (orden.order_line as number[]).push(idLinea);
                } else {
                  throw new ErrorRpc("ValueError", "El Odoo falso solo entiende los comandos 0 y 5 al escribir.");
                }
              }
              const r2 = (n: number) => Math.round(n * 100) / 100;
              const base = lineas
                .filter((l) => (orden.order_line as number[]).includes(l.id))
                .reduce((suma, l) => suma + Number(l.product_uom_qty) * Number(l.price_unit), 0);
              orden.amount_untaxed = r2(base);
              orden.amount_tax = r2(base * 0.18);
              orden.amount_total = r2(base * 1.18);
            }
          }
          return true;
        }
        if (modelo !== "product.template") {
          // Lo demás (los movimientos de una entrega) se escribe tal cual, campo por campo.
          for (const r of tabla(modelo).filter((x) => ids.includes(x.id))) {
            for (const c of Object.keys(vals)) {
              if (!camposDe(modelo).includes(c)) throw new ErrorRpc("ValueError", `Invalid field '${c}'`);
            }
            // Un many2one se escribe con el id y se lee como `[id, nombre]`, como en Odoo.
            const escritos = Object.fromEntries(
              Object.entries(vals).map(([c, v]) => [c, c.endsWith("_id") && typeof v === "number" ? [v, ""] : v]),
            );
            Object.assign(r, escritos);
          }
          return true;
        }
        for (const r of tabla(modelo).filter((r) => ids.includes(r.id))) {
          if ("name" in vals) r.name = vals.name;
          if ("list_price" in vals) r.lst_price = vals.list_price;
          if ("active" in vals) r.active = vals.active;
          if ("sale_ok" in vals) r.sale_ok = vals.sale_ok;
          if ("categ_id" in vals) r.categ_id = [vals.categ_id, ""];
          r.display_name = r.default_code ? `[${r.default_code}] ${r.name}` : r.name;
          r.write_date = ahora();
        }
        return true;
      }
      case "action_create_payments": {
        if (modelo !== "account.payment.register") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        const [w] = tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id));
        const factura = tabla("account.move").find((f) => f.id === w.factura);
        if (!factura || factura.state !== "posted") {
          throw new ErrorRpc("odoo.exceptions.UserError", "Solo se registran pagos de facturas publicadas.");
        }
        const pagos = tabla("account.payment");
        const idPago = siguienteId(pagos);
        const diario = tabla("account.journal").find((j) => j.id === w.journal_id)!;
        pagos.push({
          id: idPago, name: `P${idPago}`, journal_id: [diario.id, diario.name], amount: w.amount, date: w.payment_date,
          memo: w.communication ?? false, state: "posted", move_id: [factura.id, factura.name],
        });
        const r2 = (n: number) => Math.round(n * 100) / 100;
        factura.amount_residual = r2(Math.max(0, Number(factura.amount_residual) - Number(w.amount)));
        factura.payment_state = factura.amount_residual === 0 ? (diario.type === "bank" ? "in_payment" : "paid") : "partial";
        return { type: "ir.actions.act_window", res_model: "account.payment", res_id: idPago };
      }
      case "action_send_and_print": {
        if (modelo !== "account.move.send.wizard") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        for (const w of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          const factura = tabla("account.move").find((f) => f.id === valorDe(w, "move_id"));
          if (!factura) continue;
          // Lo que hay que vigilar: que la app no le mande un correo al cliente sin querer.
          if ((w.sending_methods as string[]).includes("email")) correos.push(factura.id);
          const adjuntos = tabla("ir.attachment");
          const idAdjunto = siguienteId(adjuntos);
          adjuntos.push({
            id: idAdjunto, name: `${factura.name}.pdf`, mimetype: "application/pdf", res_model: "account.move",
            res_id: factura.id, res_field: "invoice_pdf_report_file", datas: Buffer.from(`%PDF-1.4 falso ${factura.name}`).toString("base64"),
          });
          factura.invoice_pdf_report_id = [idAdjunto, `${factura.name}.pdf`];
        }
        return { type: "ir.actions.act_url" };
      }
      case "create_invoices": {
        if (modelo !== "sale.advance.payment.inv") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        for (const asistente of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          for (const orden of tabla("sale.order").filter((o) => (asistente.sale_order_ids as number[]).includes(o.id))) {
            if (orden.state !== "sale" || modo === "nada-que-facturar") {
              throw new ErrorRpc(
                "odoo.exceptions.UserError",
                "There is no invoiceable line. If a product has a Delivered quantities invoicing policy, please make sure that a quantity has been delivered.",
              );
            }
            const facturas = tabla("account.move");
            const idFactura = siguienteId(facturas);
            facturas.push({
              id: idFactura, name: "/", state: "draft", move_type: "out_invoice", partner_id: orden.partner_id,
              invoice_origin: orden.name, amount_total: orden.amount_total, amount_residual: orden.amount_total,
              invoice_date: false, invoice_date_due: false,
              invoice_payment_term_id: false, payment_state: "not_paid", ref: false, narration: false,
              l10n_latam_document_type_id: [1, "Factura"], l10n_pe_edi_status: false,
            });
            (orden.invoice_ids as number[]).push(idFactura);
          }
        }
        return { type: "ir.actions.act_window", res_model: "account.move" };
      }
      case "action_post": {
        if (modelo !== "account.move") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        const facturas = tabla(modelo);
        for (const f of facturas.filter((r) => (args[0] as number[]).includes(r.id))) {
          if (f.state !== "draft") continue;
          if (!f.invoice_date) throw new ErrorRpc("odoo.exceptions.UserError", "La factura necesita fecha.");
          // Como la facturación electrónica de algunos Odoo peruanos: sin dirección no publica.
          const cliente = tabla("res.partner").find((p) => p.id === valorDe(f, "partner_id"));
          if (modo === "exige-direccion" && !String(cliente?.street || "").trim()) {
            throw new ErrorRpc("odoo.exceptions.UserError", `El cliente ${cliente?.name} debe de tener una dirección.`);
          }
          // Como la localización peruana: el tipo de documento va delante de la serie.
          const boleta = valorDe(f, "l10n_latam_document_type_id") === 2;
          const serie = boleta ? "B001" : "F001";
          const n = facturas.filter((x) => x.state === "posted" && String(x.name).includes(serie)).length + 1;
          f.name = `${boleta ? "BOL" : "FAC"} ${serie}-${String(n).padStart(8, "0")}`;
          f.state = "posted";
          f.l10n_pe_edi_status = "to_send";
          const plazo = tabla("account.payment.term").find((p) => p.id === valorDe(f, "invoice_payment_term_id"));
          if (plazo) {
            const ultima = Math.max(...(plazo.line_ids as number[]).map((l) =>
              Number(tabla("account.payment.term.line").find((x) => x.id === l)?.nb_days ?? 0)));
            const d = new Date(`${f.invoice_date}T12:00:00Z`);
            d.setUTCDate(d.getUTCDate() + ultima);
            f.invoice_date_due = d.toISOString().slice(0, 10);
          } else if (!f.invoice_date_due) {
            f.invoice_date_due = f.invoice_date;
          }
        }
        return true;
      }
      case "action_confirm": {
        if (modelo === "mrp.production") {
          for (const mo of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
            if (mo.state !== "draft") continue;
            mo.state = "confirmed";
            const movs = tabla("stock.move");
            for (const m of movs.filter((x) => [...(mo.move_raw_ids as number[]), ...(mo.move_byproduct_ids as number[])].includes(x.id))) {
              m.state = "confirmed";
            }
            const idFin = siguienteId(movs);
            movs.push({ id: idFin, product_id: mo.product_id, product_uom_qty: mo.product_qty, quantity: 0,
              picked: false, state: "confirmed", production_id: [mo.id, ""] });
            (mo.move_finished_ids as number[]).push(idFin);
          }
          return true;
        }
        if (modelo === "stock.picking") {
          for (const p of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
            if (p.state !== "draft") continue;
            p.state = "assigned";
            for (const m of tabla("stock.move").filter((x) => valorDe(x, "picking_id") === p.id)) m.state = "assigned";
          }
          return true;
        }
        // Como Odoo: confirmar pasa la cotización a pedido de venta, y una que ya
        // no está en borrador no se vuelve a confirmar.
        if (modelo !== "sale.order") break;
        if (modo === "caido") {
          throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        }
        const ids = args[0] as number[];
        for (const orden of tabla(modelo).filter((r) => ids.includes(r.id))) {
          if (orden.state !== "draft" && orden.state !== "sent") {
            throw new ErrorRpc(
              "odoo.exceptions.UserError",
              "Some orders are not in a state requiring confirmation.",
            );
          }
          orden.state = "sale";
          crearEntrega(orden);
        }
        return true;
      }
      case "button_mark_done": {
        if (modelo !== "mrp.production") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        const contexto = (kwargs.context ?? {}) as Record<string, unknown>;
        const movs = tabla("stock.move");
        for (const mo of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          if (!(Number(mo.qty_producing) > 0)) {
            throw new ErrorRpc("odoo.exceptions.UserError", "The quantity to produce must be positive!");
          }
          const crudos = movs.filter((m) => (mo.move_raw_ids as number[]).includes(m.id));
          // Un componente con lotes se consume por sus líneas: la cantidad es su suma.
          const lineasDe = (m: Registro) => tabla("stock.move.line").filter((l) => valorDe(l, "move_id") === m.id);
          for (const m of crudos) {
            const lineas = lineasDe(m);
            if (lineas.length) m.quantity = lineas.reduce((t, l) => t + Number(l.quantity ?? 0), 0);
          }
          const distinto = crudos.some((m) => Number(m.quantity) !== Number(m.product_uom_qty));
          if (distinto && !contexto.skip_consumption) {
            return { type: "ir.actions.act_window", res_model: "mrp.consumption.warning" };
          }
          for (const m of crudos) {
            m.state = Number(m.quantity) > 0 ? "done" : "cancel";
            if (m.picked) moverStock(valorDe(m, "product_id"), valorDe(m, "location_id"), -Number(m.quantity));
            if (m.picked && Number(m.quantity) > 0 && !lineasDe(m).length) {
              huella({ producto: valorDe(m, "product_id"), desde: valorDe(m, "location_id"), hacia: 10,
                cantidad: Number(m.quantity), referencia: String(mo.name), moveId: m.id });
              m.reference = mo.name;
            }
            for (const l of lineasDe(m)) {
              const quant = tabla("stock.quant").find(
                (q) => valorDe(q, "lot_id") === valorDe(l, "lot_id") && valorDe(q, "location_id") === (valorDe(l, "location_id") ?? 8),
              );
              if (quant) quant.quantity = Number(quant.quantity) - Number(l.quantity ?? 0);
            }
          }
          for (const m of movs.filter((x) => (mo.move_byproduct_ids as number[]).includes(x.id))) {
            const lineas = tabla("stock.move.line").filter((l) => valorDe(l, "move_id") === m.id);
            for (const l of lineas) {
              const quants = tabla("stock.quant");
              const hacia = valorDe(l, "location_dest_id") ?? valorDe(m, "location_dest_id") ?? 8;
              quants.push({ id: siguienteId(quants), product_id: [valorDe(m, "product_id"), ""], location_id: [hacia, ""],
                lot_id: l.lot_id, quantity: Number(l.quantity ?? 0), inventory_quantity: 0 });
            }
            m.state = lineas.length ? "done" : "cancel";
          }
          for (const m of movs.filter((x) => (mo.move_finished_ids as number[]).includes(x.id))) {
            m.state = "done";
            m.quantity = Number(mo.qty_producing);
            moverStock(valorDe(mo, "product_id"), valorDe(mo, "location_dest_id"), Number(mo.qty_producing));
            huella({ producto: valorDe(mo, "product_id"), desde: 10, hacia: valorDe(mo, "location_dest_id"),
              cantidad: Number(mo.qty_producing), referencia: String(mo.name), moveId: m.id });
          }
          mo.state = "done";
          const suyos = [...(mo.move_raw_ids as number[]), ...(mo.move_byproduct_ids as number[])];
          for (const l of tabla("stock.move.line").filter((x) => suyos.includes(valorDe(x, "move_id") as number) && x.state !== "done")) {
            Object.assign(l, { state: "done", date: ahora(), reference: mo.name });
          }
        }
        return true;
      }
      case "action_apply_inventory": {
        if (modelo !== "stock.quant") break;
        for (const q of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          if (!valorDe(q, "lot_id")) {
            const producto = tabla("product.product").find((p) => p.id === valorDe(q, "product_id"));
            const antes = producto ? stockEn(producto, valorDe(q, "location_id") as number) : 0;
            const delta = Number(q.inventory_quantity ?? 0) - antes;
            moverStock(valorDe(q, "product_id"), valorDe(q, "location_id"), delta);
            if (delta !== 0) {
              const aqui = valorDe(q, "location_id");
              huella({ producto: valorDe(q, "product_id"), desde: delta > 0 ? 12 : aqui, hacia: delta > 0 ? aqui : 12,
                cantidad: Math.abs(delta), referencia: "Cantidad de producto actualizada", extra: { is_inventory: true } });
            }
          }
          q.quantity = Number(q.inventory_quantity ?? 0);
        }
        return true;
      }
      case "button_confirm": {
        if (modelo !== "purchase.order") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        for (const po of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          if (po.state !== "draft" && po.state !== "sent") {
            throw new ErrorRpc("odoo.exceptions.UserError", "Only draft orders can be confirmed.");
          }
          if (modo === "compra-por-aprobar") po.state = "to approve";
          else recibirOrden(po);
        }
        return true;
      }
      case "button_approve": {
        if (modelo !== "purchase.order") break;
        for (const po of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          if (po.state === "to approve") recibirOrden(po);
        }
        return true;
      }
      case "button_cancel": {
        if (modelo !== "purchase.order") break;
        for (const po of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          const recepciones = tabla("stock.picking").filter((p) => (po.picking_ids as number[]).includes(p.id));
          if (recepciones.some((p) => p.state === "done")) {
            throw new ErrorRpc("odoo.exceptions.UserError", "Unable to cancel purchase order as some receptions have already been done.");
          }
          for (const p of recepciones) {
            p.state = "cancel";
            for (const m of tabla("stock.move").filter((x) => valorDe(x, "picking_id") === p.id)) m.state = "cancel";
          }
          po.state = "cancel";
        }
        return true;
      }
      case "action_cancel": {
        if (modelo === "stock.picking") {
          for (const p of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
            if (p.state === "done") throw new ErrorRpc("odoo.exceptions.UserError", "You cannot cancel a transfer that is done.");
            p.state = "cancel";
            for (const m of tabla("stock.move").filter((x) => valorDe(x, "picking_id") === p.id)) m.state = "cancel";
          }
          return true;
        }
        if (modelo === "mrp.production") {
          for (const mo of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
            if (mo.state === "done") throw new ErrorRpc("odoo.exceptions.UserError", "No se puede cancelar una orden hecha.");
            mo.state = "cancel";
          }
          return true;
        }
        if (modelo !== "sale.order") break;
        if (modo === "caido") {
          throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        }
        const ids = args[0] as number[];
        const entregas = tabla("stock.picking").filter((p) => ids.includes(valorDe(p, "sale_id") as number));
        if (entregas.some((p) => p.state === "done")) {
          throw new ErrorRpc(
            "odoo.exceptions.UserError",
            "You can not cancel a sales order with delivered products.",
          );
        }
        for (const orden of tabla(modelo).filter((r) => ids.includes(r.id))) orden.state = "cancel";
        for (const p of entregas) {
          p.state = "cancel";
          for (const m of tabla("stock.move").filter((x) => valorDe(x, "picking_id") === p.id)) m.state = "cancel";
        }
        return true;
      }
      case "action_validate": {
        if (modelo !== "stock.scrap") break;
        if (modo === "caido") throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        for (const s of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          if (s.state === "done") continue;
          const producto = valorDe(s, "product_id");
          const desde = valorDe(s, "location_id");
          const cantidad = Number(s.scrap_qty);
          const lote = valorDe(s, "lot_id");
          if (lote) {
            const q = tabla("stock.quant").find((x) => valorDe(x, "lot_id") === lote && valorDe(x, "location_id") === desde);
            if (!q || Number(q.quantity) < cantidad) {
              return { type: "ir.actions.act_window", res_model: "stock.warn.insufficient.qty.scrap" };
            }
            q.quantity = Number(q.quantity) - cantidad;
          } else {
            const p = tabla("product.product").find((x) => x.id === producto);
            if (!p || stockEn(p, desde as number) < cantidad) {
              return { type: "ir.actions.act_window", res_model: "stock.warn.insufficient.qty.scrap" };
            }
            moverStock(producto, desde, -cantidad);
          }
          huella({ producto, desde, hacia: 12, cantidad, referencia: String(s.name), origen: s.origin, lote,
            extra: { scrapped: true } });
          s.state = "done";
        }
        return true;
      }
      case "process": {
        if (modelo !== "stock.backorder.confirmation") break;
        // Como Odoo: lo que falta de cada movimiento pasa a una recepción nueva
        // (el backorder) y esta se valida con lo que llegó.
        for (const asistente of tabla(modelo).filter((r) => (args[0] as number[]).includes(r.id))) {
          for (const pid of asistente.pick_ids as number[]) {
            const p = tabla("stock.picking").find((x) => x.id === pid);
            if (!p) continue;
            const pickings = tabla("stock.picking");
            const movs = tabla("stock.move");
            const idNuevo = siguienteId(pickings);
            const idsMov: number[] = [];
            for (const m of movs.filter((x) => valorDe(x, "picking_id") === pid && x.state !== "cancel")) {
              const hecho = m.picked ? Number(m.quantity) : 0;
              const falta = Number(m.product_uom_qty) - hecho;
              if (falta <= 0) continue;
              const idMov = siguienteId(movs);
              movs.push({ ...m, id: idMov, picking_id: [idNuevo, ""], product_uom_qty: falta, quantity: 0, picked: false,
                state: "assigned" });
              idsMov.push(idMov);
              m.product_uom_qty = hecho;
            }
            if (idsMov.length) {
              pickings.push({ ...p, id: idNuevo, name: `IN/${String(idNuevo).padStart(5, "0")}`, state: "assigned",
                move_ids: idsMov, backorder_id: [p.id, p.name], date_done: false });
              const compra = tabla("purchase.order").find((o) => valorDe(p, "purchase_id") === o.id);
              if (compra) (compra.picking_ids as number[]).push(idNuevo);
            }
            ejecutar("stock.picking", "button_validate", [[pid]], { context: { skip_backorder: true } });
          }
        }
        return true;
      }
      case "button_validate": {
        if (modelo !== "stock.picking") break;
        if (modo === "caido") {
          throw new ErrorRpc("odoo.exceptions.UserError", "Odoo falso: caído a propósito.");
        }
        const ids = args[0] as number[];
        const contexto = (kwargs.context ?? {}) as Record<string, unknown>;
        for (const p of tabla(modelo).filter((r) => ids.includes(r.id))) {
          const movs = tabla("stock.move").filter((m) => valorDe(m, "picking_id") === p.id && m.state !== "cancel");
          // Un movimiento con líneas (un lote) mueve lo de sus líneas.
          const lineasDe = (m: Registro) => tabla("stock.move.line").filter((l) => valorDe(l, "move_id") === m.id);
          for (const m of movs) {
            const lineas = lineasDe(m);
            if (lineas.length) m.quantity = lineas.reduce((s, l) => s + Number(l.quantity ?? 0), 0);
          }
          const hechos = movs.filter((m) => m.picked && Number(m.quantity) > 0);
          if (hechos.length === 0) {
            throw new ErrorRpc(
              "odoo.exceptions.UserError",
              "You cannot validate a transfer if no quantities are reserved nor done.",
            );
          }
          // Menos de lo pedido sin decir qué hacer con el resto: Odoo abre el asistente.
          const parcial = movs.some((m) => !m.picked || Number(m.quantity) < Number(m.product_uom_qty));
          if (parcial && !contexto.skip_backorder) {
            return {
              type: "ir.actions.act_window", res_model: "stock.backorder.confirmation",
              context: { default_pick_ids: [[4, p.id]], button_validate_picking_ids: [p.id] },
            };
          }
          for (const m of movs) {
            if (!m.picked || Number(m.quantity) <= 0) {
              m.state = "cancel";
              continue;
            }
            m.state = "done";
            const q = Number(m.quantity);
            const producto = valorDe(m, "product_id");
            const conLote = lineasDe(m).filter((l) => valorDe(l, "lot_id"));
            m.origin ??= p.origin;
            m.reference = p.name;
            m.date = ahora();
            for (const l of conLote) Object.assign(l, { state: "done", date: ahora(), reference: p.name });
            if (!conLote.length) {
              huella({ producto, desde: valorDe(m, "location_id") ?? 8, hacia: valorDe(m, "location_dest_id"), cantidad: q,
                referencia: String(p.name), moveId: m.id });
            }
            if (conLote.length) {
              const quants = tabla("stock.quant");
              for (const l of conLote) {
                const desde = valorDe(l, "location_id") ?? valorDe(m, "location_id");
                const hacia = valorDe(l, "location_dest_id") ?? valorDe(m, "location_dest_id");
                const origen = quants.find((x) => valorDe(x, "lot_id") === valorDe(l, "lot_id") && valorDe(x, "location_id") === desde);
                if (origen) origen.quantity = Number(origen.quantity) - Number(l.quantity ?? 0);
                const destino = quants.find((x) => valorDe(x, "lot_id") === valorDe(l, "lot_id") && valorDe(x, "location_id") === hacia);
                if (destino) destino.quantity = Number(destino.quantity) + Number(l.quantity ?? 0);
                else quants.push({ id: siguienteId(quants), product_id: [producto, ""], location_id: [hacia, ""],
                  lot_id: l.lot_id, quantity: Number(l.quantity ?? 0), inventory_quantity: 0 });
              }
              continue;
            }
            if (p.picking_type_code !== "incoming") moverStock(producto, valorDe(m, "location_id") ?? 8, -q);
            if (p.picking_type_code !== "outgoing") moverStock(producto, valorDe(m, "location_dest_id"), q);
          }
          p.state = "done";
          p.date_done = ahora();
        }
        return true;
      }
    }
    throw new ErrorRpc("AttributeError", `El Odoo falso no sabe hacer ${modelo}.${metodo}`);
  }

  function rpc(params: { service: string; method: string; args: unknown[] }) {
    const { service, method, args } = params;
    if (service === "common" && method === "authenticate") {
      const [db, login, clave] = args;
      return db === BASE && login === USUARIO && clave === CLAVE ? UID : false;
    }
    if (service === "common" && method === "version") return { server_version: "17.0-falso" };
    if (service === "object" && method === "execute_kw") {
      const [db, uid, clave, modelo, metodo, a = [], kw = {}] = args as [
        string, number, string, string, string, unknown[]?, Record<string, unknown>?,
      ];
      if (db !== BASE || uid !== UID || clave !== CLAVE) {
        throw new ErrorRpc("odoo.exceptions.AccessDenied", "Access Denied");
      }
      return ejecutar(modelo, metodo, a, kw);
    }
    throw new ErrorRpc("builtins.Exception", `Servicio desconocido: ${service}.${method}`);
  }

  /** Lo recibido de una línea de compra: la suma de sus movimientos hechos. */
  const recibidoDe = (linea: Registro) =>
    datos["stock.move"]
      .filter((m) => valorDe(m, "purchase_line_id") === linea.id && m.state === "done")
      .reduce((t, m) => t + Number(m.quantity ?? 0), 0);

  const estado = () => ({
    modo,
    partners: datos["res.partner"],
    productos: datos["product.product"],
    facturas: datos["account.move"],
    adjuntos: datos["ir.attachment"],
    cpes: datos["x.sunat.cpe"],
    pagos: datos["account.payment"],
    notasPos: datos["pos.order"],
    cobrosPos: datos["pos.payment"],
    sesionesPos: datos["pos.session"],
    correos,
    ordenes: datos["sale.order"].map((o): Registro & { lineas: Registro[]; entregas: EntregaFalsa[] } => ({
      ...o,
      lineas: datos["sale.order.line"].filter((l) => (o.order_line as number[]).includes(l.id)),
      entregas: datos["stock.picking"]
        .filter((p) => valorDe(p, "sale_id") === o.id)
        .map((p): EntregaFalsa => ({
          ...p,
          movimientos: datos["stock.move"].filter((m) => valorDe(m, "picking_id") === p.id),
        })),
    })),
    lotes: datos["stock.lot"].map((l): Registro & { cantidad: number } => ({
      ...l,
      cantidad: datos["stock.quant"]
        .filter((q) => valorDe(q, "lot_id") === l.id && USO_UBICACION[valorDe(q, "location_id") as number] === "internal")
        .reduce((s, q) => s + Number(q.quantity ?? 0), 0),
    })),
    producciones: datos["mrp.production"].map((mo): Registro & { movimientos: Registro[]; lineas: Registro[] } => {
      const ids = [...(mo.move_raw_ids as number[]), ...(mo.move_byproduct_ids as number[]), ...(mo.move_finished_ids as number[])];
      return {
        ...mo,
        movimientos: datos["stock.move"].filter((m) => ids.includes(m.id)),
        lineas: datos["stock.move.line"].filter((l) => ids.includes(valorDe(l, "move_id") as number)),
      };
    }),
    quants: datos["stock.quant"],
    modelos: datos["ir.model"],
    reportes: datos["ir.actions.report"],
    compras: datos["purchase.order"].map((o): Registro & { lineas: Registro[] } => ({
      ...o,
      lineas: datos["purchase.order.line"]
        .filter((l) => (o.order_line as number[]).includes(l.id))
        .map((l) => ({ ...l, qty_received: recibidoDe(l) })),
    })),
    almacenes: datos["stock.warehouse"],
    pickings: datos["stock.picking"].map((p): Registro & { movimientos: Registro[] } => ({
      ...p,
      movimientos: datos["stock.move"].filter((m) => valorDe(m, "picking_id") === p.id),
    })),
    tiposDocumento: datos["l10n_latam.document.type"],
    llamadas: llamadas.map(({ modelo, metodo, args, kwargs }) => ({ modelo, metodo, args, kwargs })),
  });

  const leer = (req: IncomingMessage) =>
    new Promise<string>((resolver) => {
      let cuerpo = "";
      req.on("data", (c) => (cuerpo += c));
      req.on("end", () => resolver(cuerpo));
    });

  const json = (res: ServerResponse, status: number, cuerpo: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(cuerpo));
  };

  const servidor = createServer(async (req, res) => {
    const cuerpo = await leer(req);
    try {
      if (req.url === "/__estado") return json(res, 200, estado());
      if (req.url === "/__modo" && req.method === "POST") {
        modo = (JSON.parse(cuerpo || "{}").modo ?? null) as Modo;
        return json(res, 200, { modo });
      }
      if (req.url === "/__reiniciar" && req.method === "POST") {
        datos = sembrar();
        reiniciarUbicaciones();
        modo = null;
        llamadas = [];
        correos = [];
        extras = {};
        return json(res, 200, { ok: true });
      }
      // "Imprimir": entrar como en el navegador y pedir el reporte. Con una API key no se entra.
      if (req.url === "/web/session/authenticate" && req.method === "POST") {
        const { params } = JSON.parse(cuerpo) as { params: { db: string; login: string; password: string } };
        const valida = params.db === BASE && params.login === USUARIO && params.password === CLAVE;
        if (!valida || modo === "solo-api-key") {
          return json(res, 200, { jsonrpc: "2.0", error: { code: 200, message: "Odoo Session Invalid", data: { name: "odoo.exceptions.AccessDenied", message: "Access Denied" } } });
        }
        res.setHeader("Set-Cookie", "session_id=sesion-falsa; Path=/; HttpOnly");
        return json(res, 200, { jsonrpc: "2.0", result: { uid: 2 } });
      }
      const reporte = req.url?.match(/^\/report\/pdf\/([\w.]+)\/(\d+)$/);
      if (reporte && req.method === "GET" && datos["ir.actions.report"].some((r) => r.report_name === reporte[1])) {
        if (!String(req.headers.cookie ?? "").includes("session_id=sesion-falsa")) {
          res.writeHead(303, { Location: "/web/login" });
          return res.end();
        }
        const factura = datos["account.move"].find((f) => f.id === Number(reporte[2]));
        if (!factura) return json(res, 404, { error: "No existe" });
        res.writeHead(200, { "Content-Type": "application/pdf" });
        return res.end(`%PDF-1.4 ${/ticket/.test(reporte[1]) ? "ticket" : "impreso"} ${factura.name}`);
      }
      if (req.url === "/jsonrpc" && req.method === "POST") {
        const peticion = JSON.parse(cuerpo) as { id: number; params: Parameters<typeof rpc>[0] };
        try {
          return json(res, 200, { jsonrpc: "2.0", id: peticion.id, result: rpc(peticion.params) });
        } catch (e) {
          const err = e instanceof ErrorRpc ? e : new ErrorRpc("builtins.Exception", String(e));
          return json(res, 200, {
            jsonrpc: "2.0",
            id: peticion.id,
            error: { code: 200, message: "Odoo Server Error", data: { name: err.tipo, message: err.message } },
          });
        }
      }
      json(res, 404, { error: "No existe" });
    } catch (e) {
      json(res, 500, { error: String(e) });
    }
  });

  await new Promise<void>((resolver) => servidor.listen(opciones.puerto ?? 0, "127.0.0.1", resolver));
  const direccion = servidor.address();
  const puerto = typeof direccion === "object" && direccion ? direccion.port : opciones.puerto;

  return {
    url: `http://127.0.0.1:${puerto}`,
    estado,
    fijarModo: (m: Modo) => {
      modo = m;
    },
    reiniciar: () => {
      datos = sembrar();
      reiniciarUbicaciones();
      modo = null;
      llamadas = [];
      correos = [];
      extras = {};
    },
    cerrar: () => new Promise<void>((resolver) => servidor.close(() => resolver())),
  };
}

/* Corrido directamente (Playwright lo levanta así): escucha en ODOO_FALSO_PUERTO o 8069. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const puerto = Number(process.env.ODOO_FALSO_PUERTO ?? 8069);
  const odoo = await crearOdooFalso({ puerto, primeraOrden: Number(process.env.ODOO_FALSO_PRIMERA_ORDEN ?? 1001) });
  console.log(`Odoo falso escuchando en ${odoo.url} (base ${BASE})`);
}
