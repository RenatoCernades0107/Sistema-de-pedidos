import { describe, expect, it } from "vitest";
import { valoresIniciales } from "@/lib/configurador/motor";
import { piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { MATERIALES } from "@/lib/servicios/mock/datos/materiales";
import { aConfiguracionLote, nombrePieza, precioDeLote, problemasLote, sinComunes, soloComunes, validarLoteEstricto } from "./lote";

const ctx = { materiales: MATERIALES };
const base = valoresIniciales(piezaLaser, ctx);
const comun = soloComunes(base);
const pieza = (v: Record<string, number | string | boolean>, id: string) => ({ id, valores: sinComunes(valoresIniciales(piezaLaser, ctx, v)) });
const lista = [pieza({ figura: "circulo", diametro: 150, cantidad: 5 }, "a"), pieza({ figura: "rectangulo", ancho: 80, alto: 100, radioEsquinas: 0, cantidad: 5 }, "b")];

describe("lista de corte láser", () => {
  it("nombra las piezas en cm o mm", () => {
    expect(nombrePieza({ ...base, figura: "circulo", diametro: 150 }, "cm")).toBe("Círculo Ø 15 cm");
    expect(nombrePieza({ ...base, figura: "rectangulo", ancho: 80, alto: 100, radioEsquinas: 0 }, "cm")).toBe("Rectángulo 8 × 10 cm");
  });
  it("cobra la preparación una sola vez y suma por pieza", () => {
    const r = precioDeLote(lista, comun, ctx);
    expect(r.totalPiezas).toBe(10);
    expect(r.piezas).toHaveLength(2);
    const suma = r.piezas.reduce((s, p) => s + p.subtotal, 0);
    expect(r.total).toBeCloseTo(suma - r.descuento + r.preparacion + r.ajusteMinimo, 2);
    expect(r.descuentoPct).toBe(0.08); // 10 piezas
  });
  it("valida en el servidor y rechaza piezas manipuladas", () => {
    const conf = aConfiguracionLote(lista, comun, ctx);
    expect(conf.piezas).toHaveLength(2);
    expect(conf.piezas![0].valores.material).toBeUndefined();
    expect(validarLoteEstricto(conf, ctx).ok).toBe(true);
    const mala = { ...conf, piezas: [{ id: "x", valores: { ...conf.piezas![0].valores, diametro: 99999 } }] };
    expect(validarLoteEstricto(mala, ctx).ok).toBe(false);
  });
  it("marca la pieza con error sin afectar a las demás", () => {
    const mal = pieza({ figura: "rectangulo", ancho: 40, alto: 30, perforaciones: true, patron: "esquinas-4", diametroPerforacion: 10, margenPerforacion: 4 }, "c");
    const { porPieza } = problemasLote([...lista, mal], comun, ctx);
    expect(porPieza.a.some((p) => p.nivel === "error")).toBe(false);
    expect(porPieza.c.some((p) => p.nivel === "error")).toBe(true);
  });
});
