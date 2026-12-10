import { describe, expect, it } from "vitest";
import { calcularCorte } from "../cortes/calcular";
import { CONFIG_CORTES_DEFECTO } from "../cortes/config";
import type { GrupoPlancha } from "../cortes/catalogo";
import { aAccesorioPublico, aCotizacionPublica, aMaterialPublico, disponibilidadDe } from "./publico";

const grupo: GrupoPlancha = {
  id: "g1",
  material: "Acrílico ECO",
  variante: "Cristal",
  detalle: "",
  espesorMm: 3,
  rotable: true,
  sobrantesActivo: true,
  laser: true,
  publicarEnTienda: true,
  formatos: [
    { id: "f1", codigo: "F7E024", anchoCm: 122, largoCm: 183, porVerificar: false, nota: "interna", activo: true },
    { id: "f2", codigo: "F9.5E015", anchoCm: 122, largoCm: 244, porVerificar: false, nota: null, activo: true },
    { id: "f3", codigo: "SIN-PRECIO", anchoCm: 150, largoCm: 300, porVerificar: false, nota: null, activo: true },
    { id: "f4", codigo: "INACTIVO", anchoCm: 205, largoCm: 305, porVerificar: false, nota: null, activo: false },
  ],
};
const precios = new Map([
  ["F7E024", { precio: 200, productoId: 20 }],
  ["F9.5E015", { precio: 265, productoId: 21 }],
  ["INACTIVO", { precio: 999, productoId: 99 }],
]);

/** Todas las claves de un objeto anidado. */
const claves = (o: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(o)) o.forEach((x) => claves(x, out));
  else if (o && typeof o === "object") {
    for (const [k, v] of Object.entries(o)) {
      out.add(k);
      claves(v, out);
    }
  }
  return out;
};

describe("lo que el sistema entrega a la tienda", () => {
  it("material: solo formatos activos con precio, y ningún campo interno", () => {
    const m = aMaterialPublico(grupo, precios, new Map([[20, 12], [21, 2]]))!;
    expect(m.formatos.map((f) => f.id)).toEqual(["f1", "f2"]);
    expect(m.formatos.map((f) => f.disponibilidad)).toEqual(["stock", "pocas"]);
    expect(m.color).toBe("Cristal");
    const k = claves(m);
    for (const interno of ["codigo", "nota", "porVerificar", "productoId", "sobrantesActivo", "publicarEnTienda", "variante", "detalle"]) {
      expect(k.has(interno), interno).toBe(false);
    }
  });

  it("un grupo sin formatos vendibles no se publica", () => {
    expect(aMaterialPublico(grupo, new Map(), new Map())).toBeNull();
  });

  it("accesorio: nombre y precio de Odoo, sin código ni id de producto", () => {
    const productos = new Map([
      ["ACC003", { id: 30, nombre: "[ACC003] Bisagra 25mm x 33mm", precio: 4.5, unidad: "Unidades" }],
      ["ACC004", { id: 31, nombre: "Bisagra 30mm x 33mm", precio: 0, unidad: null }],
    ]);
    const a = aAccesorioPublico({ id: "a1", codigo: "ACC003", activo: true, categoria: "Bisagras" }, productos, new Map([[30, 40]]))!;
    expect(a).toEqual({ id: "a1", categoria: "Bisagras", nombre: "Bisagra 25mm x 33mm", precio: 4.5, unidad: "Unidades", disponibilidad: "stock" });
    const k = claves(a);
    for (const interno of ["codigo", "productoId", "activo"]) expect(k.has(interno), interno).toBe(false);
    // Sin precio, inactivo o sin producto en Odoo: no se publica.
    expect(aAccesorioPublico({ id: "a2", codigo: "ACC004", activo: true, categoria: "Bisagras" }, productos, new Map())).toBeNull();
    expect(aAccesorioPublico({ id: "a1", codigo: "ACC003", activo: false, categoria: "Bisagras" }, productos, new Map())).toBeNull();
    expect(aAccesorioPublico({ id: "a3", codigo: "NO-EXISTE", activo: true, categoria: "Bisagras" }, productos, new Map())).toBeNull();
  });

  it("disponibilidad", () => {
    expect([disponibilidadDe(undefined), disponibilidadDe(0), disponibilidadDe(2), disponibilidadDe(10)]).toEqual(["desconocida", "sin-stock", "pocas", "stock"]);
  });

  it("cotización: el cálculo real del sistema, sin desglose ni tarifas", () => {
    const c = calcularCorte(
      { piezas: [{ ancho: 15, alto: 15, cantidad: 5, perimetroMm: Math.PI * 150 }, { ancho: 8, alto: 10, cantidad: 5 }], espesorMm: 3, modalidad: "laser", rotable: true },
      { codigo: "F7E024", ancho: 122, alto: 183, precio: 200 },
      CONFIG_CORTES_DEFECTO,
    );
    expect(c.problema).toBeNull();
    const p = aCotizacionPublica(c);
    expect(p.total).toBe(c.total);
    expect(p.planchas.length).toBeGreaterThan(0);
    // Cada pieza dice de qué fila del pedido es.
    const filas = new Set(p.planchas.flatMap((x) => x.paneles.filter((y) => !y.libre).map((y) => y.fila)));
    expect([...filas].sort()).toEqual([1, 2]);
    const k = claves(p);
    for (const interno of ["desglose", "minutosLaser", "metrosManual", "codigo", "precio", "recargoPct", "monto", "nota", "origen", "piezaId", "desperdicioPct"]) {
      expect(k.has(interno), interno).toBe(false);
    }
  });
});
