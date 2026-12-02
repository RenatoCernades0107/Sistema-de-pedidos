/** A qué cuenta entró un abono: cuándo se pide y qué sale elegido. */

import { describe, expect, it } from "vitest";
import { cuentaPorDefecto, tituloCuentaCobro, type CuentaCobro } from "./cuentas-bancarias";
import { esquemaAbono, esquemaFormAbono, pideCuenta } from "./esquemas";

const cuentas: CuentaCobro[] = [
  { id: "11111111-1111-4111-8111-111111111111", banco: "BCP", tipo: "corriente", moneda: "PEN", numero: "191-2401358040", recibeYapePlin: false },
  { id: "22222222-2222-4222-8222-222222222222", banco: "BBVA", tipo: "corriente", moneda: "PEN", numero: "0011-0117-0100077724", recibeYapePlin: true },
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

  it("una transferencia sin cuenta no pasa", () => {
    const sin = esquemaFormAbono(100).safeParse({ monto: 50, metodo: "transferencia", cuentaId: null });
    expect(sin.success).toBe(false);
    const con = esquemaFormAbono(100).safeParse({ monto: 50, metodo: "transferencia", cuentaId: cuentas[0].id });
    expect(con.success).toBe(true);
    expect(esquemaAbono.safeParse({ codigo: "P2026-001", monto: 50, metodo: "efectivo" }).success).toBe(true);
    expect(esquemaAbono.safeParse({ codigo: "P2026-001", monto: 50, metodo: "transferencia" }).success).toBe(false);
  });

  it("se muestra con banco, moneda y número", () => {
    expect(tituloCuentaCobro(cuentas[0])).toBe("BCP · Soles · 191-2401358040");
  });
});
