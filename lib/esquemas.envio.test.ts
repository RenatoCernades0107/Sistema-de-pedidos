import { describe, expect, it } from "vitest";
import { esquemaEnvio } from "./esquemas";

const base = {
  departamentoId: 15,
  provinciaId: 128,
  agencia: "Shalom",
  personaQueRecoge: null,
  tipoDocumento: "DNI" as const,
  numeroDocumento: null,
  telefono: null,
  montoFlete: 0,
  fletePagado: false,
  observacionesEnvio: null,
};

describe("esquemaEnvio: distrito opcional", () => {
  it("acepta el envío sin distrito (como los pedidos de antes)", () => {
    expect(esquemaEnvio.safeParse(base).success).toBe(true);
  });

  it("acepta un distrito con su provincia", () => {
    expect(esquemaEnvio.safeParse({ ...base, distritoId: 1300 }).success).toBe(true);
  });

  it("rechaza un distrito sin provincia", () => {
    const r = esquemaEnvio.safeParse({ ...base, provinciaId: null, distritoId: 1300 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["distritoId"]);
  });
});
