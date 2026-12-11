import { describe, expect, it } from "vitest";
import { filaVacia, pagosParaEnviar, problemaFilas, sumaFilas, type FilaPago } from "./pagos-varios";

const fila = (cambios: Partial<FilaPago>): FilaPago => ({ ...filaVacia(), ...cambios });
const CUENTA = "8f9c2a4e-1b2c-4d5e-8f90-123456789abc";

describe("filas de pago", () => {
  it("suma los montos a dos decimales", () => {
    expect(sumaFilas([fila({ monto: "100.10" }), fila({ monto: "58.2" }), fila({ monto: "" })])).toBe(158.3);
  });

  it("pide monto, cuenta donde hace falta y como mucho 2 decimales", () => {
    expect(problemaFilas([fila({ monto: "" })])).toMatch(/monto/);
    expect(problemaFilas([fila({ monto: "0" })])).toMatch(/monto/);
    expect(problemaFilas([fila({ monto: "1.234" })])).toMatch(/decimales/);
    expect(problemaFilas([fila({ monto: "50", metodo: "transferencia" })])).toMatch(/cuenta/);
    expect(problemaFilas([fila({ monto: "50", metodo: "yape_plin" })])).toBeNull();
    expect(problemaFilas([fila({ monto: "50", metodo: "transferencia", cuentaId: CUENTA })])).toBeNull();
  });

  it("manda cuenta solo si no es efectivo y operación solo en transferencias", () => {
    expect(
      pagosParaEnviar([
        fila({ monto: "200", cuentaId: CUENTA, operacion: "x" }),
        fila({ monto: "158", metodo: "transferencia", cuentaId: CUENTA, operacion: " 04759085 " }),
        fila({ monto: "10", metodo: "yape_plin", cuentaId: CUENTA, operacion: "no va" }),
      ]),
    ).toEqual([
      { monto: 200, metodo: "efectivo", cuentaId: null, operacion: null },
      { monto: 158, metodo: "transferencia", cuentaId: CUENTA, operacion: "04759085" },
      { monto: 10, metodo: "yape_plin", cuentaId: CUENTA, operacion: null },
    ]);
  });
});
