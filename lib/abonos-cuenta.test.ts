/** A qué cuenta entró un abono: cuándo se pide y qué sale elegido. */

import { describe, expect, it } from "vitest";
import { cuentaPorDefecto, tituloCuentaCobro, type CuentaCobro } from "./cuentas-bancarias";
import { mensajeDeError } from "./errores";
import { esquemaAbono, esquemaFormAbono, esquemaRegistroPedido, pideCuenta } from "./esquemas";

const cuentas: CuentaCobro[] = [
  { id: "11111111-1111-4111-8111-111111111111", banco: "BCP", tipo: "corriente", moneda: "PEN", numero: "191-2401358040", recibeYapePlin: false, recibeTarjeta: false },
  { id: "22222222-2222-4222-8222-222222222222", banco: "BBVA", tipo: "corriente", moneda: "PEN", numero: "0011-0117-0100077724", recibeYapePlin: true, recibeTarjeta: true },
];

describe("cuenta del abono", () => {
  it("el efectivo y Yape / Plin no la piden; lo demás sí", () => {
    expect(pideCuenta("efectivo")).toBe(false);
    expect(pideCuenta("yape_plin")).toBe(false);
    expect(pideCuenta("transferencia")).toBe(true);
    expect(pideCuenta("tarjeta")).toBe(true);
  });

  it("Yape / Plin sale con la cuenta de Configuración", () => {
    expect(cuentaPorDefecto(cuentas, "yape_plin")).toBe(cuentas[1].id);
    expect(cuentaPorDefecto(cuentas, "transferencia")).toBeNull();
  });

  it("Tarjeta sale con la cuenta de tarjeta de Configuración", () => {
    expect(cuentaPorDefecto(cuentas, "tarjeta")).toBe(cuentas[1].id);
    expect(cuentaPorDefecto([cuentas[0]], "tarjeta")).toBeNull();
  });

  it("una transferencia sin cuenta no pasa", () => {
    const sin = esquemaFormAbono(100).safeParse({ monto: 50, metodo: "transferencia", cuentaId: null });
    expect(sin.success).toBe(false);
    const con = esquemaFormAbono(100).safeParse({ monto: 50, metodo: "transferencia", cuentaId: cuentas[0].id });
    expect(con.success).toBe(true);
    expect(esquemaAbono.safeParse({ codigo: "P2026-001", monto: 50, metodo: "efectivo", pagadoVisto: 0 }).success).toBe(true);
    expect(esquemaAbono.safeParse({ codigo: "P2026-001", monto: 50, metodo: "transferencia", pagadoVisto: 0 }).success).toBe(false);
  });

  it("el número de operación es texto libre y opcional (solo transferencia lo guarda)", () => {
    const base = { codigo: "P2026-001", monto: 50, metodo: "transferencia" as const, cuentaId: cuentas[0].id, pagadoVisto: 0 };
    expect(esquemaAbono.parse(base).operacion).toBeNull();
    expect(esquemaAbono.parse({ ...base, operacion: "  BBVA  " }).operacion).toBe("BBVA");
    expect(esquemaAbono.parse({ ...base, operacion: "12-AB 34" }).operacion).toBe("12-AB 34");
    expect(esquemaAbono.safeParse({ ...base, operacion: "x".repeat(41) }).success).toBe(false);
    expect(esquemaFormAbono(100).safeParse({ monto: 50, metodo: "transferencia", cuentaId: cuentas[0].id, operacion: "BBVA" }).success).toBe(true);
  });

  it("sin decir cuánto se veía pagado, el abono no pasa", () => {
    const abono = { codigo: "P2026-001", monto: 50, metodo: "efectivo" as const };
    expect(esquemaAbono.safeParse(abono).success).toBe(false);
    expect(esquemaAbono.safeParse({ ...abono, pagadoVisto: -1 }).success).toBe(false);
    expect(esquemaAbono.parse({ ...abono, pagadoVisto: 120.5 }).pagadoVisto).toBe(120.5);
  });

  it("el sobrepago se explica: Postgres llama `pedidos_check3` a esa regla", () => {
    const error = { code: "23514", message: 'new row for relation "pedidos" violates check constraint "pedidos_check3"', details: "" };
    expect(mensajeDeError(error as Parameters<typeof mensajeDeError>[0])).toBe("El abono supera el total del pedido.");
  });

  it("se muestra con banco, moneda y número", () => {
    expect(tituloCuentaCobro(cuentas[0])).toBe("BCP · Soles · 191-2401358040");
  });
});

describe("pedido que se cobra después", () => {
  const base = {
    tipoDocumentoVenta: "boleta_factura",
    cotizacionId: "33333333-3333-4333-8333-333333333333",
    clienteId: null,
    lineas: null,
    esProvincia: false,
    entrega: "tienda",
    direccion: null,
    envio: null,
    fechaPrometida: "2099-01-01",
    tipoPago: "contado",
    plazoCredito: null,
    abonoInicial: 0,
    metodoPago: "transferencia",
    responsableId: null,
    ubicacion: "tienda",
    notasEntrega: null,
    indicacionesLineas: [],
    observaciones: null,
  };

  it("al contado con transferencia pide la cuenta, salvo que se cobre después", () => {
    expect(esquemaRegistroPedido.safeParse(base).success).toBe(false);
    expect(esquemaRegistroPedido.safeParse({ ...base, cobrarDespues: true }).success).toBe(true);
  });

  it("a cuenta puede cobrarse después, pero no con un abono al registrar", () => {
    const aCuenta = { ...base, tipoPago: "a_cuenta", cobrarDespues: true };
    expect(esquemaRegistroPedido.safeParse(aCuenta).success).toBe(true);
    expect(esquemaRegistroPedido.safeParse({ ...aCuenta, abonoInicial: 50 }).success).toBe(false);
  });

  it("la nota de venta se cobra en Caja, Zarela o Clever según el método", () => {
    const nota = { ...base, tipoDocumentoVenta: "nota_venta", solicitudPos: "c31a7759-2cf1-4704-842c-a6828e72b484" };
    const efectivo = { ...nota, metodoPago: "efectivo" };
    const yape = { ...nota, metodoPago: "yape_plin" };
    expect(esquemaRegistroPedido.safeParse(efectivo).success).toBe(true);
    expect(esquemaRegistroPedido.safeParse({ ...efectivo, destinoCobroNota: "clever" }).success).toBe(false);
    expect(esquemaRegistroPedido.safeParse(yape).success).toBe(false);
    expect(esquemaRegistroPedido.safeParse({ ...yape, destinoCobroNota: "caja" }).success).toBe(false);
    expect(esquemaRegistroPedido.safeParse({ ...yape, destinoCobroNota: "clever" }).success).toBe(true);
    expect(esquemaRegistroPedido.safeParse({ ...yape, destinoCobroNota: "zarela" }).success).toBe(true);
    expect(esquemaRegistroPedido.safeParse({ ...nota, cuentaAbono: cuentas[0].id }).success).toBe(false);
  });

  it("la nota de venta admite entrega local y exige cobrar al registrar", () => {
    const nota = { ...base, tipoDocumentoVenta: "nota_venta", solicitudPos: "c31a7759-2cf1-4704-842c-a6828e72b484", metodoPago: "efectivo" };
    for (const invalido of [
      { tipoPago: "credito", plazoCredito: 30 },
      { tipoPago: "a_cuenta" },
      { cobrarDespues: true },
      { ordenCompra: "OC-123" },
    ]) {
      expect(esquemaRegistroPedido.safeParse({ ...nota, ...invalido }).success).toBe(false);
    }
    const resultado = esquemaRegistroPedido.safeParse({ ...nota, esProvincia: true, entrega: "agencia" });
    expect(resultado.error?.issues).toContainEqual(expect.objectContaining({
      path: ["entrega"],
      message: "La nota de venta solo admite entregas en Lima.",
    }));
  });

  it("al crédito no aplica", () => {
    const credito = { ...base, tipoPago: "credito", plazoCredito: 30, cobrarDespues: true };
    expect(esquemaRegistroPedido.safeParse(credito).success).toBe(false);
    expect(esquemaRegistroPedido.safeParse({ ...credito, cobrarDespues: false }).success).toBe(true);
  });
});
