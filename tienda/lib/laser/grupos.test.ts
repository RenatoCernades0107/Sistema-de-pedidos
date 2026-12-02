import { describe, expect, it } from "vitest";
import { valoresIniciales } from "@/lib/configurador/motor";
import { piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { MATERIALES } from "@/lib/servicios/mock/datos/materiales";
import { agrupar, aplanar, type Grupo } from "./grupos";
import { aConfiguracionLote, precioDeLote, problemasOptimizacion, soloComunes } from "./lote";

const ctx = { materiales: MATERIALES };
const comun = soloComunes(valoresIniciales(piezaLaser, ctx));
const grupos: Grupo[] = [
  { id: "g1", figura: "rectangulo", opciones: { radioEsquinas: 0, perforaciones: false }, conExtras: false, filas: [
    { id: "a", cantidad: 5, medidas: { ancho: 500, alto: 600 } },
    { id: "b", cantidad: 10, medidas: { ancho: 800, alto: 900 } },
  ] },
  { id: "g2", figura: "circulo", opciones: { perforaciones: true, patron: "centro-1", diametroPerforacion: 6 }, conExtras: true, filas: [{ id: "c", cantidad: 4, medidas: { diametro: 150 } }] },
];

describe("formas con varias medidas", () => {
  it("aplana cada fila en una pieza con su cantidad", () => {
    const ps = aplanar(grupos);
    expect(ps.map((p) => [p.id, p.valores.figura, p.valores.cantidad])).toEqual([["a", "rectangulo", 5], ["b", "rectangulo", 10], ["c", "circulo", 4]]);
    expect(ps[0].valores.perforaciones).toBe(false);
    expect(ps[2].valores.perforaciones).toBe(true);
  });
  it("vuelve a agrupar lo guardado (editar desde el carrito)", () => {
    const conf = aConfiguracionLote(aplanar(grupos), comun, ctx);
    const gs = agrupar(conf.piezas!);
    expect(gs.map((g) => [g.figura, g.filas.length, g.conExtras])).toEqual([["rectangulo", 2, false], ["circulo", 1, true]]);
    expect(gs[0].filas[1].medidas).toEqual({ ancho: 800, alto: 900 });
  });
  it("el optimizador acomoda en planchas y cobra el material según el acomodo", () => {
    const r = precioDeLote(aplanar(grupos), comun, ctx);
    const o = r.optimizacion!;
    expect(o.noCaben).toEqual([]);
    // 10 piezas de 80×90 cm no entran en menos de 10 planchas de 122×183 sin… al menos 4.
    expect(o.planchas.length).toBeGreaterThanOrEqual(4);
    expect(o.m2Cobrados).toBeGreaterThanOrEqual(o.m2Piezas - 1e-9);
    const colocadas = o.planchas.reduce((s, p) => s + p.piezas, 0);
    expect(colocadas).toBe(19);
  });
  it("marca la pieza que no entra en la plancha", () => {
    const g: Grupo[] = [{ id: "g", figura: "rectangulo", opciones: {}, conExtras: false, filas: [{ id: "x", cantidad: 1, medidas: { ancho: 1200, alto: 850 } }] }];
    const r = precioDeLote(aplanar(g), comun, ctx);
    expect(Object.keys(problemasOptimizacion(r.optimizacion))).toEqual(r.optimizacion!.noCaben);
  });
});
