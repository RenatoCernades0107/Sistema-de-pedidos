import { describe, expect, it } from "vitest";
import { desplazar, formaEnPanel, geometriaForma, nombreForma, piezaDeForma, problemaForma, puntoApaisado, type Pt } from "./figuras";
import { filaDePieza, piezaDeFila } from "./filas-piezas";
import { lineasDePlancha } from "./dxf";
import { calcularCorte } from "./calcular";
import { CONFIG_CORTES_DEFECTO } from "./config";

describe("geometría de las figuras", () => {
  it("un círculo ocupa su cuadrado y se corta por su circunferencia", () => {
    const g = geometriaForma({ figura: "circulo", ancho: 15 });
    expect(g.anchoMm).toBeCloseTo(150, 0);
    expect(g.altoMm).toBeCloseTo(150, 0);
    expect(g.perimetroMm).toBeCloseTo(Math.PI * 150, -1);
    expect(g.inicios).toBe(1);
  });

  it("un anillo corta dos contornos", () => {
    const g = geometriaForma({ figura: "anillo", ancho: 20, interior: 12 });
    expect(g.inicios).toBe(2);
    expect(g.perimetroMm).toBeCloseTo(Math.PI * (200 + 120), -1);
  });

  it("los orificios suman contornos y largo de corte", () => {
    const g = geometriaForma({
      figura: "rectangulo",
      ancho: 30,
      alto: 20,
      perforaciones: { patron: "esquinas-4", diametro: 0.5, margen: 1.2 },
    });
    expect(g.inicios).toBe(5);
    expect(g.perimetroMm).toBeCloseTo(1000 + 4 * Math.PI * 5, -1);
  });

  it("el contorno queda dentro de su caja, con el origen arriba a la izquierda", () => {
    const g = geometriaForma({ figura: "triangulo", ancho: 30, alto: 20, tipoTriangulo: "rectangulo" });
    for (const [x, y] of g.contorno) {
      expect(x).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(x).toBeLessThanOrEqual(300 + 1e-9);
      expect(y).toBeLessThanOrEqual(200 + 1e-9);
    }
  });
});

describe("problemas de una figura", () => {
  it("un anillo necesita pared", () => {
    expect(problemaForma({ figura: "anillo", ancho: 10, interior: 9.5 })).toMatch(/pared/);
    expect(problemaForma({ figura: "anillo", ancho: 10, interior: 8 })).toBeNull();
  });
  it("un polígono va de 5 a 12 lados", () => {
    expect(problemaForma({ figura: "poligono", ancho: 10, lados: 4 })).toMatch(/lados/);
    expect(problemaForma({ figura: "poligono", ancho: 10, lados: 8 })).toBeNull();
  });
  it("orificios fuera de la pieza o encimados", () => {
    expect(
      problemaForma({ figura: "rectangulo", ancho: 3, alto: 3, perforaciones: { patron: "esquinas-4", diametro: 1, margen: 0.3 } }),
    ).toMatch(/borde/);
  });
  it("el radio de las esquinas no pasa de la mitad del lado corto", () => {
    expect(problemaForma({ figura: "rectangulo", ancho: 10, alto: 4, radioEsquinas: 3 })).toMatch(/radio/);
  });
});

describe("de la fila a la pieza", () => {
  it("un rectángulo simple es la pieza de siempre, sin forma", () => {
    expect(piezaDeFila({ ancho: "60", alto: "80", cantidad: "3" })).toEqual({ ancho: 60, alto: 80, cantidad: 3 });
  });

  it("un círculo lleva su forma, su caja y su contorno", () => {
    const p = piezaDeFila({ figura: "circulo", ancho: "15", alto: "", cantidad: "4" })!;
    expect(p.ancho).toBeCloseTo(15, 2);
    expect(p.alto).toBeCloseTo(15, 2);
    expect(p.cantidad).toBe(4);
    expect(p.forma).toEqual({ figura: "circulo", ancho: 15 });
    expect(p.perimetroMm).toBeGreaterThan(470);
  });

  it("le faltan números: todavía no es una pieza", () => {
    expect(piezaDeFila({ figura: "anillo", ancho: "20", alto: "", cantidad: "2" })).toBeNull();
    expect(piezaDeFila({ figura: "circulo", ancho: "20", alto: "", cantidad: "" })).toBeNull();
  });

  it("ida y vuelta: la pieza guardada vuelve a la misma fila", () => {
    const fila = {
      figura: "rectangulo" as const,
      ancho: "30",
      alto: "20",
      cantidad: "5",
      radio: "1",
      perforar: true,
      patron: "superior-2" as const,
      diametroOrificio: "0.6",
      margenOrificio: "1.5",
    };
    const p = piezaDeFila(fila)!;
    expect(piezaDeFila(filaDePieza(p))).toEqual(p);
    expect(nombreForma(p.forma!)).toBe("Rectángulo 30×20 cm · esquinas R 1 · 2 orificios Ø 0.6");
  });
});

describe("en el cálculo", () => {
  it("un círculo cobra menos láser que su cuadrado, y se acomoda igual", () => {
    const formato = { codigo: "X", ancho: 122, alto: 244, precio: 300 };
    const entrada = (p: ReturnType<typeof piezaDeForma>) => ({ piezas: [p], espesorMm: 3, modalidad: "laser" as const, rotable: true });
    const cuadrado = calcularCorte(entrada(piezaDeForma({ figura: "cuadrado", ancho: 30 }, 10)), formato, CONFIG_CORTES_DEFECTO);
    const circulo = calcularCorte(entrada(piezaDeForma({ figura: "circulo", ancho: 30 }, 10)), formato, CONFIG_CORTES_DEFECTO);
    expect(circulo.planchas.length).toBe(cuadrado.planchas.length);
    expect(circulo.material).toBe(cuadrado.material);
    expect(circulo.servicio).toBeLessThan(cuadrado.servicio);
  });
});

describe("en la plancha y en el DXF", () => {
  it("una pieza girada pone su figura girada", () => {
    const forma = { figura: "triangulo" as const, ancho: 30, alto: 10, tipoTriangulo: "isosceles" as const };
    const f = formaEnPanel(forma, { x1: 0, y1: 0, x2: 10, y2: 30, rotada: true });
    const xs = f.contorno.map((p) => p[0]);
    const ys = f.contorno.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10, 5);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(30, 5);
  });

  it("desplazar agranda hacia afuera y achica hacia adentro", () => {
    const cuadrado: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const afuera = desplazar(cuadrado, 1);
    expect(afuera[0][0]).toBeCloseTo(-1);
    expect(afuera[0][1]).toBeCloseTo(-1);
    const adentro = desplazar([...cuadrado].reverse(), -1);
    expect(Math.min(...adentro.map((p) => p[0]))).toBeCloseTo(1);
  });

  it("una pieza con figura se corta por su contorno, no por su rectángulo", () => {
    const plancha = {
      ancho: 100,
      alto: 100,
      cobro: { factor: 1, ancho: 100, alto: 100 },
      paneles: [
        { x1: 10, y1: 10, x2: 30, y2: 30, libre: false, piezaId: "f1#1" },
        { x1: 40, y1: 10, x2: 60, y2: 30, libre: false, piezaId: "f2#1" },
      ],
    };
    const formas = [{ figura: "circulo" as const, ancho: 20 }, undefined];
    const corte = lineasDePlancha(plancha, 0, formas).filter((l) => l.capa === "CORTE");
    // El rectángulo de la segunda pieza: 4 líneas. El círculo: muchos tramos cortos.
    const rectas = corte.filter((l) => (l.x1 === l.x2 || l.y1 === l.y2) && Math.hypot(l.x2 - l.x1, l.y2 - l.y1) >= 200_000);
    expect(rectas.length).toBe(4);
    expect(corte.length).toBeGreaterThan(50);
    // Ningún tramo del círculo se sale de su caja.
    for (const l of corte.filter((x) => x.x1 < 300_000)) {
      expect(Math.hypot(l.x1 - 200_000, l.y1 - 200_000)).toBeLessThanOrEqual(100_001);
    }
  });
});

describe("la plancha apaisada", () => {
  // Área con signo: cambia de signo si la figura se refleja, no si se gira.
  const giro = (p: Pt[]) => p.reduce((s, [x, y], i) => s + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0);
  // Un triángulo rectángulo: el ángulo recto abajo a la izquierda. Si se refleja, se nota.
  const forma = { figura: "triangulo", tipoTriangulo: "rectangulo", ancho: 30, alto: 10 } as const;

  it("gira la figura dentro de su caja en vez de reflejarla", () => {
    const panel = { x1: 5, y1: 20, x2: 15, y2: 50, rotada: true };
    const { contorno } = formaEnPanel(forma, panel);
    const vista = contorno.map((q) => puntoApaisado(panel, q));
    expect(Math.sign(giro(vista))).toBe(Math.sign(giro(contorno)));
    // Queda en la caja de la pieza con x e y cambiadas: x de y1 a y2, y de x1 a x2.
    for (const [x, y] of vista) {
      expect(x).toBeGreaterThanOrEqual(panel.y1 - 1e-9);
      expect(x).toBeLessThanOrEqual(panel.y2 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(panel.x1 - 1e-9);
      expect(y).toBeLessThanOrEqual(panel.x2 + 1e-9);
    }
  });

  it("una pieza puesta girada en la plancha parada se ve derecha en el plano apaisado", () => {
    const panel = { x1: 0, y1: 0, x2: 10, y2: 30, rotada: true };
    const derecha = geometriaForma(forma).contorno.map(([x, y]): Pt => [x / 10, y / 10]);
    const vista = formaEnPanel(forma, panel).contorno.map((q) => puntoApaisado(panel, q));
    expect(vista.length).toBe(derecha.length);
    vista.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(derecha[i][0], 6);
      expect(y).toBeCloseTo(derecha[i][1], 6);
    });
  });
});
