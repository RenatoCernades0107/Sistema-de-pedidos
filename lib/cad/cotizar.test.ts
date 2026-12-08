import { describe, expect, it } from "vitest";
import { lineaDeDiseno } from "./cotizar";

const id = "0f8a3c1e-2b4d-4e6f-8a9b-1c2d3e4f5a6b";

describe("lineaDeDiseno", () => {
  it("arma un personalizado con el área de las piezas y la referencia al diseño", () => {
    const l = lineaDeDiseno({
      disenoId: id,
      nombre: " Caja regalo ",
      version: 4,
      versionId: "11111111-2222-4333-8444-555555555555",
      areaPiezasMm2: 130_000,
      grupo: null,
      color: null,
    });
    expect(l).toMatchObject({
      productoCodigo: null,
      nombre: "Caja regalo",
      geometria: "manual",
      areaManualM2: 0.13,
      cantidad: 1,
    });
    expect(l.disenoVersionId).toBe("11111111-2222-4333-8444-555555555555");
    expect(l.notas).toBe("");
  });

  it("lleva a la línea las unidades compradas de todo el lote con su precio de Odoo", () => {
    const accesorio = { codigo: "BIS", nombre: "Bisagra", cantidad: 2, precio: 1.25, unidad: "Unidad", productoId: 3 };
    const l = lineaDeDiseno({
      disenoId: id, nombre: "Vitrina", version: 1, versionId: id, areaPiezasMm2: 1000,
      grupo: null, color: null, accesorios: [accesorio],
    }, { cantidad: 3, precioUnitario: 75 });
    expect(l.accesorios).toEqual([{ ...accesorio, cantidad: 6 }]);
    expect(l.calculo.costoMaterial).toBe(7.5);
    expect(l.precioUnitario).toBe(75);
  });

  it("sin acomodo guardado, el área queda para escribirla a mano", () => {
    const l = lineaDeDiseno({
      disenoId: id,
      nombre: "",
      version: 1,
      versionId: "11111111-2222-4333-8444-555555555555",
      areaPiezasMm2: null,
      grupo: null,
      color: null,
    });
    expect(l.areaManualM2).toBeNull();
    expect(l.nombre).toBe("Diseño CAD");
  });
});
