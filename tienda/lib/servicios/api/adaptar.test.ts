import { describe, expect, it } from "vitest";
import { adaptarAccesorios, adaptarCatalogo, claveGrupo, productosDePlanchas, tonoDe } from "./adaptar";
import type { AccesorioApi, MaterialApi } from "./contrato";
import { aOptimizacion, piezasParaCotizar } from "@/lib/laser/cotizar";

const g = (id: string, material: string, color: string, espesorMm: number, laser = true): MaterialApi => ({
  id,
  material,
  color,
  espesorMm,
  laser,
  rotable: true,
  formatos: [{ id: `f-${id}`, anchoCm: 122, largoCm: 183, precio: 100 + espesorMm, disponibilidad: espesorMm > 3 ? "pocas" : "stock" }],
});

describe("adaptarAccesorios", () => {
  const a = (id: string, categoria: string, nombre: string, precio: number, disponibilidad: AccesorioApi["disponibilidad"] = "stock"): AccesorioApi => ({
    id,
    categoria,
    nombre,
    precio,
    unidad: "Unidades",
    disponibilidad,
  });
  const ps = adaptarAccesorios([
    a("b1", "Bisagras", "Bisagra 25mm x 33mm", 4.5),
    a("b2", "Bisagras", "Bisagra 45mm x 35mm", 6, "sin-stock"),
    a("p1", "Adhesivos", "Adhesivo UV 30 ml", 25, "desconocida"),
    a("x1", "Herramientas", "Sin precio", 0),
  ]);

  it("un producto estándar por categoría, con cada accesorio como presentación", () => {
    expect(ps.map((p) => [p.id, p.slug, p.categoriaId, p.tipo])).toEqual([
      ["accesorios-bisagras", "accesorios-bisagras", "accesorios", "estandar"],
      ["accesorios-adhesivos", "accesorios-adhesivos", "accesorios", "estandar"],
    ]);
    const bis = ps[0];
    expect(bis.variantes).toEqual([
      { id: "b1", etiqueta: "Bisagra 25mm x 33mm", precio: 4.5, stock: 99 },
      { id: "b2", etiqueta: "Bisagra 45mm x 35mm", precio: 6, stock: 0 },
    ]);
    expect(bis.precioDesde).toBe(4.5);
    expect(bis.disponibilidad).toBe("stock");
    expect(bis.ilustracion).toBe("bisagra");
  });

  it("sin stock conocido queda bajo pedido; sin precio no se vende", () => {
    expect(ps[1].disponibilidad).toBe("bajo-pedido");
    expect(ps[1].ilustracion).toBe("adhesivo");
    expect(ps.some((p) => p.nombre === "Herramientas")).toBe(false);
  });
});

describe("productosDePlanchas", () => {
  it("una plancha por material, con el menor precio real", () => {
    const c = adaptarCatalogo([g("a", "Acrílico ECO", "Cristal", 3), g("b", "Acrílico ECO", "Cristal", 6)]);
    const [p] = productosDePlanchas(c);
    expect(p).toMatchObject({ id: "plancha-acrilico-eco", tipo: "plancha", categoriaId: "planchas", materialId: "acrilico-eco", precioDesde: 103 });
  });
});

describe("adaptarCatalogo", () => {
  const c = adaptarCatalogo([
    g("a", "Acrílico ECO", "Cristal", 3),
    g("b", "Acrílico ECO", "Cristal", 6),
    g("c", "Acrílico ECO", "Colores negro", 3, false),
    g("d", "Policarbonato sólido NAC", "Cristal", 4, false),
  ]);

  it("agrupa por material, con espesores, colores y formatos", () => {
    expect(c.materiales.map((m) => m.id)).toEqual(["acrilico-eco", "policarbonato-solido-nac"]);
    const eco = c.materiales[0];
    expect(eco.espesores).toEqual([3, 6]);
    expect(eco.colores.map((x) => [x.id, x.espesores])).toEqual([
      ["cristal", undefined],
      ["colores-negro", [3]],
    ]);
    expect(eco.formatos).toEqual([{ id: "122x183", anchoMm: 1220, largoMm: 1830 }]);
    expect(c.materiales[1].familia).toBe("policarbonato");
  });

  it("láser solo en los espesores de grupos marcados", () => {
    expect(c.materiales[0].laser).toEqual({ compatible: true, espesores: [3, 6] });
    expect(c.materiales[1].laser.compatible).toBe(false);
  });

  it("recuerda el grupo del sistema de cada combinación", () => {
    expect(c.grupos.get(claveGrupo("acrilico-eco", "6", "cristal"))).toEqual({ id: "b", laser: true });
    expect(c.grupos.get(claveGrupo("acrilico-eco", 3, "colores-negro"))).toEqual({ id: "c", laser: false });
  });

  it("variantes sin cantidades exactas de stock", () => {
    const v = c.variantes.find((x) => x.sku === "b|f-b")!;
    expect(v).toMatchObject({ materialId: "acrilico-eco", colorId: "cristal", espesorMm: 6, formatoId: "122x183", precio: 106, disponibilidad: "pocas" });
  });

  it("muestras de color por nombre", () => {
    expect(tonoDe("Espejo Dorado").acabado).toBe("espejo");
    expect(tonoDe("Espejo Azul").acabado).toBe("espejo");
    expect(tonoDe("Cristal").acabado).toBe("transparente");
    expect(tonoDe("Blanco opalino").acabado).toBe("translucido");
  });
});

describe("cotización con el sistema", () => {
  it("manda las piezas en cm con su contorno real y su lugar en la lista", () => {
    const { piezas, ids } = piezasParaCotizar(
      [
        { id: "a1", valores: { figura: "circulo", diametro: 150, cantidad: 5 } },
        { id: "a2", valores: { figura: "rectangulo", ancho: 80, alto: 50, cantidad: 0 } },
        { id: "b1", valores: { figura: "rectangulo", ancho: 80, alto: 100, cantidad: 5 } },
      ],
      { material: "acrilico-eco", espesor: 3, color: "cristal" },
      2,
    );
    expect(ids).toEqual(["a1", "b1"]);
    expect(piezas[0]).toMatchObject({ ancho: 15, alto: 15, cantidad: 10, inicios: 1 });
    expect(piezas[0].perimetroMm).toBeGreaterThan(460);
    expect(piezas[0].perimetroMm).toBeLessThan(480);
    expect(piezas[1]).toMatchObject({ ancho: 8, alto: 10, cantidad: 10 });
  });

  it("dibuja el acomodo del sistema con las filas del editor", () => {
    const o = aOptimizacion(
      {
        formato: { anchoCm: 122, largoCm: 183 },
        piezas: 1,
        planchas: [
          {
            ancho: 183,
            alto: 122,
            cobro: { nombre: "1/4", ancho: 91.5, alto: 61 },
            piezas: 1,
            usoPct: 10,
            paneles: [
              { x1: 0, y1: 0, x2: 15, y2: 15, libre: false, fila: 2 },
              { x1: 91.5, y1: 0, x2: 183, y2: 122, libre: true, sobrante: true },
            ],
          },
        ],
        material: 55,
        servicio: 5,
        total: 60,
      },
      ["a1", "b1"],
    );
    expect(o.plancha).toEqual({ ancho: 183, alto: 122 });
    expect(o.planchas[0].paneles[0].piezaId?.split("#")[0]).toBe("b1");
    expect(o.planchas[0].paneles[1]).toMatchObject({ sobrante: true });
    expect(o.planchas[0].cobro.nombre).toBe("1/4");
  });
});
