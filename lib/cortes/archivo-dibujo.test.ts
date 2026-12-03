import { describe, expect, it } from "vitest";
import { dibujoDeTrazos, leerDxf, simplificar, unirTramos } from "./archivo-dibujo";
import { geometriaForma, piezaDeForma, problemaForma, type Pt } from "./figuras";

/** Un DXF ASCII mínimo con las entidades dadas (pares código/valor). */
function dxf(entidades: (string | number)[][], insunits?: number) {
  const pares: (string | number)[] = [];
  if (insunits !== undefined) pares.push(0, "SECTION", 2, "HEADER", 9, "$INSUNITS", 70, insunits, 0, "ENDSEC");
  pares.push(0, "SECTION", 2, "ENTITIES");
  for (const e of entidades) pares.push(...e);
  pares.push(0, "ENDSEC", 0, "EOF");
  return pares.join("\n");
}

const rectanguloDeLineas = (w: number, h: number) => [
  [0, "LINE", 10, 0, 20, 0, 11, w, 21, 0],
  [0, "LINE", 10, w, 20, 0, 11, w, 21, h],
  [0, "LINE", 10, 0, 20, h, 11, w, 21, h], // al revés: igual se une
  [0, "LINE", 10, 0, 20, h, 11, 0, 21, 0],
];

describe("leer un DXF", () => {
  it("cuatro LINE sueltas forman un contorno cerrado", () => {
    const r = leerDxf(dxf(rectanguloDeLineas(100, 50), 4));
    expect(r.unidad).toBe("mm");
    expect(r.unidadDeclarada).toBe(true);
    expect(r.trazos).toHaveLength(1);
    expect(r.trazos[0].cerrado).toBe(true);
    expect(r.trazos[0].puntos).toHaveLength(4);
  });

  it("un círculo y la unidad en cm", () => {
    const r = leerDxf(dxf([[0, "CIRCLE", 10, 5, 20, 5, 40, 5]], 5));
    expect(r.unidad).toBe("cm");
    const { dibujo } = dibujoDeTrazos(r, 10, { ruta: "", nombre: "c.dxf", formato: "dxf" });
    expect(dibujo.anchoBase).toBeCloseTo(100, 0);
    expect(dibujo.altoBase).toBeCloseTo(100, 0);
  });

  it("una LWPOLYLINE con abombado hace un arco", () => {
    // Un "estadio": dos rectas y dos semicírculos (bulge 1).
    const r = leerDxf(
      dxf([[0, "LWPOLYLINE", 90, 4, 70, 1, 10, 0, 20, 0, 10, 100, 20, 0, 42, 1, 10, 100, 20, 40, 10, 0, 20, 40, 42, 1]]),
    );
    expect(r.trazos[0].cerrado).toBe(true);
    const { dibujo } = dibujoDeTrazos(r, 1, { ruta: "", nombre: "e.dxf", formato: "dxf" });
    expect(dibujo.anchoBase).toBeCloseTo(140, 0);
    expect(dibujo.altoBase).toBeCloseTo(40, 0);
    const g = geometriaForma({ figura: "archivo", ancho: 14, alto: 4, dibujo });
    expect(g.perimetroMm).toBeCloseTo(200 + Math.PI * 40, -1);
  });

  it("sin unidad avisa, y lo abierto no se corta", () => {
    const r = leerDxf(dxf([[0, "LINE", 10, 0, 20, 0, 11, 10, 21, 0], [0, "CIRCLE", 10, 0, 20, 0, 40, 3]]));
    expect(r.unidadDeclarada).toBe(false);
    expect(r.avisos.join(" ")).toMatch(/unidad/);
    expect(r.avisos.join(" ")).toMatch(/abierto/);
    const { abiertos } = dibujoDeTrazos(r, 1, { ruta: "", nombre: "x.dxf", formato: "dxf" });
    expect(abiertos).toBe(1);
  });

  it("sin contornos cerrados no hay dibujo", () => {
    const r = leerDxf(dxf([[0, "LINE", 10, 0, 20, 0, 11, 10, 21, 0]]));
    expect(() => dibujoDeTrazos(r, 1, { ruta: "", nombre: "x.dxf", formato: "dxf" })).toThrow(/cerrados/);
  });

  it("un archivo sin entidades es un error claro", () => {
    expect(() => leerDxf("0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF")).toThrow(/entidades/);
  });
});

describe("limpieza de trazos", () => {
  it("une tramos por cualquiera de sus puntas", () => {
    const t = unirTramos(
      [
        [[0, 0], [1, 0]],
        [[1, 1], [1, 0]],
        [[0, 1], [1, 1]],
        [[0, 0], [0, 1]],
      ],
      1e-6,
    );
    expect(t).toHaveLength(1);
    expect(t[0].cerrado).toBe(true);
  });

  it("simplificar quita los puntos alineados", () => {
    const p: Pt[] = [[0, 0], [5, 0], [10, 0], [10, 5], [10, 10], [5, 10], [0, 10], [0, 5]];
    expect(simplificar(p, 0.01)).toHaveLength(4);
  });
});

describe("la figura archivo", () => {
  const dibujo = dibujoDeTrazos(leerDxf(dxf(rectanguloDeLineas(100, 50), 4)), 1, { ruta: "", nombre: "r.dxf", formato: "dxf" }).dibujo;

  it("se estira a la medida pedida, proporcional o no", () => {
    const igual = geometriaForma({ figura: "archivo", ancho: 20, alto: 10, dibujo });
    expect(igual.anchoMm).toBeCloseTo(200, 3);
    expect(igual.altoMm).toBeCloseTo(100, 3);
    expect(igual.perimetroMm).toBeCloseTo(600, 3);
    const estirada = geometriaForma({ figura: "archivo", ancho: 20, alto: 30, dibujo });
    expect(estirada.altoMm).toBeCloseTo(300, 3);
    expect(estirada.perimetroMm).toBeCloseTo(1000, 3);
    for (const [x, y] of estirada.contorno) {
      expect(x).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it("es una pieza con su caja y su contorno", () => {
    const p = piezaDeForma({ figura: "archivo", ancho: 20, alto: 10, dibujo }, 3);
    expect(p).toMatchObject({ ancho: 20, alto: 10, cantidad: 3, perimetroMm: 600, inicios: 1 });
    expect(p.forma?.dibujo?.nombre).toBe("r.dxf");
  });

  it("sin dibujo o sin medidas tiene un problema", () => {
    expect(problemaForma({ figura: "archivo", ancho: 20, alto: 10 })).toMatch(/contornos/);
    expect(problemaForma({ figura: "archivo", ancho: 20, alto: NaN, dibujo })).toMatch(/alto/);
    expect(problemaForma({ figura: "archivo", ancho: 20, alto: 10, dibujo })).toBeNull();
  });
});
