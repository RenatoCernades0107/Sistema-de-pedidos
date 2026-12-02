/**
 * Emitir la factura de una venta contra el Odoo falso: el plazo, el tipo de
 * documento, el banco y la operación, y que reintentar no duplique.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../../e2e/odoo-falso.mjs";
import { cancelarPedidoDeVenta } from "./entregas";
import {
  comprobanteDeOdoo,
  DIRECCION_DE_RELLENO,
  emitirFactura,
  pdfDeFactura,
  hoyEnLima,
  sumarDias,
  textoOperacion,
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

describe("textoOperacion", () => {
  it("junta el banco y la operación", () => {
    expect(textoOperacion("BCP", "123456")).toBe("BCP · Op. 123456");
    expect(textoOperacion(" ", "99")).toBe("Op. 99");
    expect(textoOperacion(null, null)).toBeNull();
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

const datos = { tipo: "factura" as const, plazoDias: 7, banco: "BCP", operacion: "123456" };

describe("emitirFactura", () => {
  it("crea la factura, le pone plazo, tipo y operación, y la publica", async () => {
    const orderId = await venta();
    const r = await emitirFactura({ orderId, ...datos });

    expect(r).toMatchObject({ nombre: "FAC F001-00000001", total: 236, yaEstaba: false, estadoSunat: "to_send" });
    expect(r.vence).toBe(sumarDias(hoyEnLima(), 7));

    const [factura] = odoo.estado().facturas;
    expect(factura).toMatchObject({
      state: "posted",
      ref: "BCP · Op. 123456",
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
    const r = await emitirFactura({ orderId, ...datos, operacion: "999" });
    expect(r.id).toBe(f.id);
    expect(odoo.estado().facturas).toHaveLength(1);
    expect(odoo.estado().facturas[0].ref).toBe("BCP · Op. 999");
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

  it("sin banco ni operación no toca la referencia", async () => {
    const orderId = await venta();
    await emitirFactura({ orderId, ...datos, banco: null, operacion: null });
    expect(odoo.estado().facturas[0].ref).toBe(false);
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

describe("pdfDeFactura", () => {
  const texto = (pdf: Uint8Array) => Buffer.from(pdf).toString();

  it("si Odoo no lo tiene, lo genera sin mandarle un correo al cliente", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos, tipo: "boleta" });
    const r = await pdfDeFactura(f.id);
    expect(r.nombre).toBe(f.nombre);
    expect(texto(r.pdf)).toBe(`%PDF-1.4 falso ${f.nombre}`);
    expect(odoo.estado().correos).toEqual([]);
  });

  it("usa el que Odoo ya tiene guardado, sin generar otro", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    await pdfDeFactura(f.id);
    const r = await pdfDeFactura(f.id);
    expect(texto(r.pdf)).toContain(f.nombre);
    expect(odoo.estado().adjuntos).toHaveLength(1);
  });

  it("encuentra el PDF adjunto aunque la factura no lo apunte", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.estado().adjuntos.push({
      id: 50, name: "otro.pdf", mimetype: "application/pdf", res_model: "account.move", res_id: f.id,
      datas: Buffer.from("%PDF impreso a mano").toString("base64"),
    });
    expect(texto((await pdfDeFactura(f.id)).pdf)).toBe("%PDF impreso a mano");
    expect(odoo.estado().adjuntos).toHaveLength(1);
  });

  it("no da el PDF de un comprobante sin publicar", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    odoo.estado().facturas[0].state = "draft";
    await expect(pdfDeFactura(f.id)).rejects.toThrow(/no está publicado/);
  });

  it("dice qué hacer si Odoo no sabe generarlo", async () => {
    const orderId = await venta();
    const f = await emitirFactura({ orderId, ...datos });
    // Un Odoo sin el asistente de "Enviar e imprimir".
    const modelos = odoo.estado().modelos;
    modelos.splice(modelos.findIndex((m) => m.model === "account.move.send.wizard"), 1);
    await expect(pdfDeFactura(f.id)).rejects.toThrow(/Ábrelo en Odoo y descárgalo una vez/);
  });
});
