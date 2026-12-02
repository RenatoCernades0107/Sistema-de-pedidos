import { describe, expect, it } from "vitest";
import { valoresIniciales } from "@/lib/configurador/motor";
import { cajaAcrilico } from "@/lib/configurador/plantillas/caja-acrilico";
import { piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { MATERIALES } from "@/lib/servicios/mock/datos/materiales";
import { precioConfiguracion } from ".";

const ctx = { materiales: MATERIALES };

describe("precios simulados", () => {
  it("una caja más grande cuesta más", () => {
    const a = precioConfiguracion(cajaAcrilico, valoresIniciales(cajaAcrilico, ctx, { ancho: 200 }), ctx);
    const b = precioConfiguracion(cajaAcrilico, valoresIniciales(cajaAcrilico, ctx, { ancho: 400 }), ctx);
    expect(b.unitario).toBeGreaterThan(a.unitario);
  });

  it("aplica descuento por volumen e IGV coherente", () => {
    const r = precioConfiguracion(cajaAcrilico, valoresIniciales(cajaAcrilico, ctx, { cantidad: 10 }), ctx);
    expect(r.descuentoPct).toBe(0.08);
    expect(r.unitario).toBeLessThan(r.unitarioLista);
    expect(Math.abs(r.baseImponible + r.igv - r.total)).toBeLessThan(0.011);
  });

  it("el corte láser tiene cargo mínimo", () => {
    const r = precioConfiguracion(piezaLaser, valoresIniciales(piezaLaser, ctx, { figura: "circulo", diametro: 10, cantidad: 1 }), ctx);
    expect(r.total).toBeGreaterThanOrEqual(20);
  });

  it("geometría: área y perímetro del rectángulo y del anillo", () => {
    const g = geometriaPieza({ figura: "rectangulo", ancho: 100, alto: 50, radioEsquinas: 0 });
    expect(g.areaMm2).toBeCloseTo(5000, 0);
    expect(g.perimetroMm).toBeCloseTo(300, 0);
    const a = geometriaPieza({ figura: "anillo", diametroExterior: 100, diametroInterior: 50 });
    expect(a.inicios).toBe(2);
    expect(a.areaMm2).toBeCloseTo(Math.PI * (50 ** 2 - 25 ** 2), -1);
  });
});
