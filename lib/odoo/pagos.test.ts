/**
 * Los abonos como pagos de la factura, contra el Odoo falso: el diario por el
 * número de la cuenta, que reintentar no duplique y que no se pague de más.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../../e2e/odoo-falso.mjs";
import { emitirFactura } from "./facturas";
import { diariosDeCobro, elegirDiario, registrarPagoDeFactura, type Diario } from "./pagos";
import { confirmarPedidoDeVenta, crearPedidoDeVenta } from "./pedidos-venta";
import { reiniciarCacheOdoo } from "./rpc";

describe("elegirDiario", () => {
  const diarios: Diario[] = [
    { id: 6, nombre: "1912401358040", tipo: "bank", digitos: ["1912401358040"] },
    { id: 7, nombre: "001101170100077724", tipo: "bank", digitos: ["001101170100077724"] },
    { id: 8, nombre: "Banco", tipo: "bank", digitos: ["1912411016106"] },
    { id: 9, nombre: "Efectivo", tipo: "cash", digitos: [] },
  ];

  it("reconoce el banco por el número de la cuenta, con o sin guiones", () => {
    expect(elegirDiario(diarios, { numeroCuenta: "191-2401358040" }).id).toBe(6);
    expect(elegirDiario(diarios, { numeroCuenta: "0011-0117-0100077724" }).id).toBe(7);
    // Por la cuenta bancaria del diario, aunque el nombre no la diga.
    expect(elegirDiario(diarios, { numeroCuenta: "191-2411016-1-06" }).id).toBe(8);
  });

  it("el efectivo va al diario de Efectivo", () => {
    expect(elegirDiario(diarios, { efectivo: true }).id).toBe(9);
  });

  it("dice qué falta si no hay diario para la cuenta", () => {
    expect(() => elegirDiario(diarios, { numeroCuenta: "0011-0112-0100054115" })).toThrow(
      /no tiene un diario de banco para la cuenta 0011-0112-0100054115/,
    );
  });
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

/** Una boleta publicada de S/ 236 (2 × 100 + IGV). */
async function boleta() {
  const v = await crearPedidoDeVenta({
    cotizacionId: "c-pagos",
    clienteId: 2,
    lineas: [{ productoId: 10, nombreProducto: "PLANCHA", codigo: null, cantidad: 2, precioUnitario: 100, descripcion: null }],
  });
  await confirmarPedidoDeVenta(v.orderId);
  const f = await emitirFactura({ orderId: v.orderId, tipo: "boleta", plazoDias: 0, banco: null, operacion: null });
  return f.id;
}

const pago = (facturaId: number, diarioId: number, monto: number, marca = "[app 1a2b3c4d]") => ({
  facturaId, diarioId, monto, fecha: "2026-12-02", memo: `Abono P-1 ${marca}`, marca,
});

describe("registrarPagoDeFactura", () => {
  it("registra el abono en el diario del banco y la factura queda pagada", async () => {
    const facturaId = await boleta();
    const diario = elegirDiario(await diariosDeCobro(), { numeroCuenta: "191-2401358040" });
    const r = await registrarPagoDeFactura(pago(facturaId, diario.id, 236));

    expect(r).toMatchObject({ monto: 236, yaEstaba: false });
    const [p] = odoo.estado().pagos;
    expect(p).toMatchObject({ id: r.pagoId, amount: 236, journal_id: [6, "1912401358040"], memo: "Abono P-1 [app 1a2b3c4d]" });
    expect(odoo.estado().facturas[0]).toMatchObject({ payment_state: "in_payment", amount_residual: 0 });
  });

  it("dos abonos, dos pagos; la factura pasa por parcial", async () => {
    const facturaId = await boleta();
    await registrarPagoDeFactura(pago(facturaId, 9, 100, "[app aaaa0001]"));
    expect(odoo.estado().facturas[0].payment_state).toBe("partial");
    await registrarPagoDeFactura(pago(facturaId, 9, 136, "[app aaaa0002]"));
    expect(odoo.estado().facturas[0].payment_state).toBe("paid");
    expect(odoo.estado().pagos).toHaveLength(2);
  });

  it("reintentar el mismo abono no lo registra dos veces", async () => {
    const facturaId = await boleta();
    const primero = await registrarPagoDeFactura(pago(facturaId, 9, 50));
    const segundo = await registrarPagoDeFactura(pago(facturaId, 9, 50));
    expect(segundo).toMatchObject({ pagoId: primero.pagoId, yaEstaba: true });
    expect(odoo.estado().pagos).toHaveLength(1);
  });

  it("no paga de más: registra lo que le falta a la factura", async () => {
    const facturaId = await boleta();
    const r = await registrarPagoDeFactura(pago(facturaId, 9, 300));
    expect(r.monto).toBe(236);
    // Ya pagada: el siguiente abono no se registra.
    const otro = await registrarPagoDeFactura(pago(facturaId, 9, 10, "[app bbbb0001]"));
    expect(otro).toMatchObject({ pagoId: null, monto: 0 });
    expect(odoo.estado().pagos).toHaveLength(1);
  });
});
