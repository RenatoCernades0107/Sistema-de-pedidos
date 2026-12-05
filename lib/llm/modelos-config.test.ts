import { describe, expect, it } from "vitest";
import { MODELOS_POR_DEFECTO, esquemaConfigModelos, leerConfigModelos } from "./modelos-config";

describe("modelos de IA", () => {
  it("lee el modelo rápido de los subagentes", () => {
    const c = leerConfigModelos({ diseno: { modelo: "ag/opus", respaldo: [] }, rapido: { modelo: "ag/haiku", respaldo: ["ag/flash", "ag/flash"] } });
    expect(c.rapido).toEqual({ modelo: "ag/haiku", respaldo: ["ag/flash"] });
    expect(c.whatsapp).toEqual({ modelo: "", respaldo: [] });
  });

  it("lo guardado antes del modelo rápido sigue leyéndose (rápido vacío)", () => {
    const c = leerConfigModelos({ diseno: { modelo: "ag/opus", respaldo: [] }, whatsapp: { modelo: "", respaldo: [] } });
    expect(c.rapido).toEqual(MODELOS_POR_DEFECTO.rapido);
  });

  it("el formulario tiene que mandar el modelo rápido", () => {
    expect(esquemaConfigModelos.safeParse(MODELOS_POR_DEFECTO).success).toBe(true);
    expect(esquemaConfigModelos.safeParse({ diseno: MODELOS_POR_DEFECTO.diseno, whatsapp: MODELOS_POR_DEFECTO.whatsapp }).success).toBe(false);
  });
});
