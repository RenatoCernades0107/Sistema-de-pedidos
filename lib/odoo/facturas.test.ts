/**
 * Emitir la factura de una venta contra el Odoo falso: el plazo, el tipo de
 * documento y las observaciones con las operaciones, y que reintentar no duplique.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../../e2e/odoo-falso.mjs";
import { cancelarPedidoDeVenta } from "./entregas";
import {
  comprobanteDeOdoo,
  DIRECCION_DE_RELLENO,
  actualizarObservacionesFactura,
  emitirFactura,
  elegirReporteTicket,
  pdfDeFactura,
  pdfTicketDeFactura,
  hoyEnLima,
  sumarDias,
} from "./facturas";
import { confirmarPedidoDeVenta, crearPedidoDeVenta } from "./pedidos-venta";
import { reiniciarCacheOdoo } from "./rpc";

describe("comprobanteDeOdoo", () => {
  it("saca la serie y el correlativo del número de Odoo", () => {
    expect(comprobanteDeOdoo("F001-00000123")).toBe("F001-00000123");
    expect(comprobanteDeOdoo("FAC F001-00000123")).toBe("F001-00000123");
    expect(comprobanteDeOdoo("BOL B002-00000045")).toBe("B002-00000045");
  });

  it("no inventa un comprobante de un número con otra forma", () => {
    expect(comprobanteDeOdoo("INV/2026/00012")).toBeNull();
    expect(comprobanteDeOdoo("F001-123456789")).toBeNull();
    expect(comprobanteDeOdoo(null)).toBeNull();
  });
});

it("sumarDias cruza meses y años", () => {
  expect(sumarDias("2026-12-28", 7)).toBe("2027-01-04");
});

let odoo: Awaited<ReturnType<typeof crearOdooFalso>>;

beforeAll(async () => {
  odoo = await crearOdooFalso();
  vi.stubEnv("ODOO_URL", odoo.url);
  vi.stubEnv("ODOO_DB", BASE);
  vi.stubEnv("ODOO_USERNAME", USUARIO);
  vi.stubEnv("ODOO_PASSWORD", CLAVE);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await odoo.cerrar();
});

beforeEach(() => {
  odoo.reiniciar();
  reiniciarCacheOdoo();
});

async function venta(confirmar = true) {
  const v = await crearPedidoDeVenta({
    cotizacionId: "c-facturas",
    clienteId: 2,
    lineas: [{ productoId: 10, nombreProducto: "PLANCHA", codigo: null, cantidad: 2, precioUnitario: 100, descripcion: null }],
  });
  if (confirmar) await confirmarPedidoDeVenta(v.orderId);
  return v.orderId;
}

const datos = { tipo: "factura" as const, plazoDias: 7 };

describe("emitirFactura", () => {
  it("crea la factura, le pone plazo y tipo, y la publica", async () => {
    const orderId = await venta();
    const r = await emitirFactura({ orderId, ...datos });

    expect(r).toMatchObject({ nombre: "FAC F001-00000001", total: 236, yaEstaba: false, estadoSunat: "to_send" });
    expect(r.vence).toBe(sumarDias(hoyEnLima(), 7));

    const [factura] = odoo.estado().facturas;
    expect(factura).toMatchObject({
      state: "posted",
      ref: false,
      invoice_payment_term_id: [2, ""],
      l10n_latam_document_type_id: [1, ""],
      invoice_date: hoyEnLima(),
    });
  });

  it("dos clics, una factura", async () => {
    const orderId = await venta();
    const primera = await emitirFactura({ orderId, ...datos });
    const segunda = await emitirFactura({ orderId, ...datos });

    expect(segunda).toMatchObject({ id: primera.id, nombre: primera.nombre, yaEstaba: true });
    expect(odoo.estado().facturas).toHaveLength(1);
  });

  it("si Odoo falla, no queda nada a medias y el reintento factura", async () => {
    const orderId = await venta();
    odoo.fijarModo("caido");
    await expect(emitirFactura({ orderId, ...datos })).rejects.toThrow(/caído/);
    expect(odoo.estado().facturas).toHaveLength(0);

    odoo.fijarModo(null);
    await emitirFactura({ orderId, ...datos });
    expect(odoo.estado().facturas).toHaveLength(1);
  });

  it("reusa el borrador que ya tenga la venta", async () => {
    const orderId = await venta();
    await emitirFactura({ orderId, ...datos });
    const [f] = odoo.estado().facturas;
    // Como si la hubieran devuelto a borrador en Odoo.
    f.state = "draft";
    const r = await emitirFactura({ orderId, ...datos });
    expect(r.id).toBe(f.id);
    expect(odoo.estado().facturas).toHaveLength(1);
  });

  it("una boleta lleva el tipo 03", async () => {
    const orderId = await venta();
    const r = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    expect(comprobanteDeOdoo(r.nombre)).toBe("B001-00000001");
    expect(odoo.estado().facturas[0].l10n_latam_document_type_id).toEqual([2, ""]);
  });

  it("a un cliente sin dirección le pone '-' para emitirle la boleta", async () => {
    const orderId = await venta();
    odoo.fijarModo("exige-direccion");
    const r = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    expect(r).toMatchObject({ direccionRellenada: true, yaEstaba: false });
    expect(odoo.estado().partners.find((p) => p.id === 2)?.street).toBe(DIRECCION_DE_RELLENO);
  });

  it("no toca la dirección que el cliente ya tiene", async () => {
    const orderId = await venta();
    odoo.fijarModo("exige-direccion");
    const cliente = odoo.estado().partners.find((p) => p.id === 2)!;
    cliente.street = "Av. Arequipa 123";
    const r = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    expect(r.direccionRellenada).toBe(false);
    expect(cliente.street).toBe("Av. Arequipa 123");
  });

  it("en una factura no inventa la dirección: deja que Odoo lo diga", async () => {
    const orderId = await venta();
    odoo.fijarModo("exige-direccion");
    await expect(emitirFactura({ orderId, ...datos })).rejects.toThrow(/debe de tener una dirección/);
    expect(odoo.estado().partners.find((p) => p.id === 2)?.street).toBeUndefined();
  });

  it("al contado lleva el pago inmediato", async () => {
    const orderId = await venta();
    const r = await emitirFactura({ orderId, ...datos, plazoDias: 0 });
    expect(odoo.estado().facturas[0].invoice_payment_term_id).toEqual([1, ""]);
    expect(r.vence).toBe(hoyEnLima());
  });

  it("sin un plazo de esos días en Odoo, pone el vencimiento a mano", async () => {
    const orderId = await venta();
    const r = await emitirFactura({ orderId, ...datos, plazoDias: 15 });
    expect(odoo.estado().facturas[0].invoice_payment_term_id).toBe(false);
    expect(r.vence).toBe(sumarDias(hoyEnLima(), 15));
  });

  it("sin orden de compra ni pagos, la referencia y las notas quedan vacías", async () => {
    const orderId = await venta();
    await emitirFactura({ orderId, ...datos });
    expect(odoo.estado().facturas[0]).toMatchObject({ ref: false, narration: false });
  });

  it("con orden de compra, pone solo el número en la referencia (columna «ORDEN COMPRA / PEDIDO»)", async () => {
    const orderId = await venta();
    await emitirFactura({ orderId, ...datos, ordenCompra: " OC-4500012345 " });
    expect(odoo.estado().facturas[0]).toMatchObject({
      state: "posted",
      ref: "OC-4500012345",
      narration: false,
    });
  });

  it("pone la orden de compra sola en la referencia y los pagos en las notas, antes de publicar", async () => {
    const orderId = await venta();
    await emitirFactura({ orderId, ...datos, ordenCompra: "OC-1", observaciones: "Efectivo S/ 10.00 | BCP Op. 123456 S/ 20.00" });
    expect(odoo.estado().facturas[0]).toMatchObject({
      state: "posted",
      ref: "OC-1",
      narration: "Efectivo S/ 10.00 | BCP Op. 123456 S/ 20.00",
    });
  });

  it("explica cuando Odoo no tiene nada que facturar", async () => {
    const orderId = await venta();
    odoo.fijarModo("nada-que-facturar");
    await expect(emitirFactura({ orderId, ...datos })).rejects.toThrow(/validar la entrega/);
  });

  it("no factura una venta cancelada", async () => {
    const orderId = await venta();
    await cancelarPedidoDeVenta(orderId);
    await expect(emitirFactura({ orderId, ...datos })).rejects.toThrow(/cancelada/);
  });
});

describe("actualizarObservacionesFactura", () => {
  it("reescribe la orden de compra y los pagos, también con la factura ya publicada", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos, ordenCompra: "OC-1" });
    await actualizarObservacionesFactura(f.id, { ordenCompra: "OC-1", observaciones: "BCP Op. 123456 S/ 20.00" });
    expect(odoo.estado().facturas[0]).toMatchObject({ state: "posted", ref: "OC-1", narration: "BCP Op. 123456 S/ 20.00" });

    await actualizarObservacionesFactura(f.id, { ordenCompra: null, observaciones: "BCP Op. 123456 S/ 20.00 | Efectivo S/ 5.00" });
    expect(odoo.estado().facturas[0]).toMatchObject({ ref: false, narration: "BCP Op. 123456 S/ 20.00 | Efectivo S/ 5.00" });
  });
});

describe("pdfDeFactura", () => {
  const texto = (pdf: Uint8Array) => Buffer.from(pdf).toString();
  const sinAsistente = () => {
    const modelos = odoo.estado().modelos;
    modelos.splice(modelos.findIndex((m) => m.model === "account.move.send.wizard"), 1);
  };

  it("lo imprime como el botón de Odoo, sin guardar ni enviar nada", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    const r = await pdfDeFactura(f.id);
    expect(r.nombre).toBe(f.nombre);
    expect(texto(r.pdf)).toBe(`%PDF-1.4 impreso ${f.nombre}`);
    expect(odoo.estado().adjuntos).toHaveLength(0);
    expect(odoo.estado().correos).toEqual([]);
  });

  it("con una API key, lo genera con Enviar e imprimir en modo Descargar, sin mandar correo", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    odoo.fijarModo("solo-api-key");
    const r = await pdfDeFactura(f.id);
    expect(texto(r.pdf)).toBe(`%PDF-1.4 falso ${f.nombre}`);
    expect(odoo.estado().correos).toEqual([]);
  });

  it("usa el que Odoo ya tiene guardado, sin generar otro", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.fijarModo("solo-api-key");
    await pdfDeFactura(f.id);
    const r = await pdfDeFactura(f.id);
    expect(texto(r.pdf)).toContain(f.nombre);
    expect(odoo.estado().adjuntos).toHaveLength(1);
  });

  it("encuentra el PDF ligado a la factura aunque ella no lo apunte", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    // Como el `invoice_pdf_report_file` de la 17+: Odoo lo esconde de una búsqueda normal.
    odoo.estado().adjuntos.push({
      id: 50, name: "otro.pdf", mimetype: "application/pdf", res_model: "account.move", res_id: f.id,
      res_field: "invoice_pdf_report_file", datas: Buffer.from("%PDF-1.7 guardado").toString("base64"),
    });
    expect(texto((await pdfDeFactura(f.id)).pdf)).toBe("%PDF-1.7 guardado");
  });

  it("prefiere el PDF de SUNAT (pestaña Personalización Peruana) al que arma Odoo", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.estado().cpes.push({
      id: 7, name: "F001-00000001", x_pdf: Buffer.from("%PDF-1.7 de SUNAT").toString("base64"),
      x_pdf_nombre: "20537795906-01-F001-00000001.pdf", x_xml: Buffer.from("<xml/>").toString("base64"),
    });
    odoo.estado().facturas[0].x_sunat_cpe_id = [7, "F001-00000001"];
    const r = await pdfDeFactura(f.id);
    expect(texto(r.pdf)).toBe("%PDF-1.7 de SUNAT");
    expect(r.nombre).toBe(f.nombre);
  });

  it("si el SUNAT CPE aún no tiene PDF, sigue con el de Odoo", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.estado().cpes.push({ id: 7, name: "F001-00000001", x_pdf: false });
    odoo.estado().facturas[0].x_sunat_cpe_id = [7, "F001-00000001"];
    expect(texto((await pdfDeFactura(f.id)).pdf)).toBe(`%PDF-1.4 impreso ${f.nombre}`);
  });

  it("no da el PDF de un comprobante sin publicar", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.estado().facturas[0].state = "draft";
    await expect(pdfDeFactura(f.id)).rejects.toThrow(/no está publicado/);
  });

  it("si nada sirve, dice qué pasó en cada paso", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.fijarModo("solo-api-key");
    sinAsistente();
    const error = await pdfDeFactura(f.id).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/contraseña del usuario de Odoo, no una API key/);
    expect((error as Error).message).toMatch(/no tiene el asistente/);
  });
});

describe("elegirReporteTicket", () => {
  it("toma el reporte que dice ticket y deja los demás", () => {
    expect(
      elegirReporteTicket([
        { name: "Facturas", report_name: "account.report_invoice", report_type: "qweb-pdf" },
        { name: "Ticket", report_name: "l10n_pe_ticket.report_ticket", report_type: "qweb-pdf" },
      ]),
    ).toEqual({ nombre: "Ticket", tecnico: "l10n_pe_ticket.report_ticket" });
  });

  it("no confunde el ticket de caja ni los que no son PDF", () => {
    expect(
      elegirReporteTicket([
        { name: "Ticket de caja", report_name: "point_of_sale.ticket", report_type: "qweb-pdf" },
        { name: "Ticket térmico", report_name: "x.ticket_html", report_type: "qweb-html" },
        { name: "Facturas", report_name: "account.report_invoice", report_type: "qweb-pdf" },
      ])?.tecnico,
    ).toBe("point_of_sale.ticket");
    expect(elegirReporteTicket([{ name: "Facturas", report_name: "account.report_invoice", report_type: "qweb-pdf" }])).toBeNull();
  });
});

describe("pdfTicketDeFactura", () => {
  const texto = (pdf: Uint8Array) => Buffer.from(pdf).toString();

  it("pide el ticket que Odoo tiene en «Imprimir», no la factura A4", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    const r = await pdfTicketDeFactura(f.id);
    expect(r?.nombre).toBe(f.nombre);
    expect(texto(r!.pdf)).toBe(`%PDF-1.4 ticket ${f.nombre}`);
  });

  it("con ODOO_REPORTE_TICKET usa ese reporte sin buscar", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    vi.stubEnv("ODOO_REPORTE_TICKET", "account.report_invoice");
    try {
      expect(texto((await pdfTicketDeFactura(f.id))!.pdf)).toBe(`%PDF-1.4 impreso ${f.nombre}`);
    } finally {
      vi.stubEnv("ODOO_REPORTE_TICKET", "");
    }
  });

  it("sin ese reporte en Odoo, null: la app arma el suyo", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    const reportes = odoo.estado().reportes;
    reportes.splice(0, reportes.length, ...reportes.filter((r) => r.report_name === "account.report_invoice"));
    expect(await pdfTicketDeFactura(f.id)).toBeNull();
  });

  it("con una API key no se puede entrar al reporte: null", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.fijarModo("solo-api-key");
    expect(await pdfTicketDeFactura(f.id)).toBeNull();
  });

  it("de un comprobante sin publicar, null", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.estado().facturas[0].state = "draft";
    expect(await pdfTicketDeFactura(f.id)).toBeNull();
  });
});
