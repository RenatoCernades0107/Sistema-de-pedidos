import { describe, expect, it } from "vitest";
import {
  calcularIndicadores,
  diasDelPeriodo,
  mesDeLima,
  mesesEntre,
  ordenarFilas,
  reconstruirStock,
  resumir,
  resumirMovimientos,
  sumarMeses,
  type FilaMes,
  type ProductoRotacion,
} from "./rotacion";

const producto = (codigo: string, extra: Partial<ProductoRotacion> = {}): ProductoRotacion => ({
  codigo,
  nombre: codigo,
  tipo: "plancha",
  unidad: null,
  costo: 1,
  stockActual: 0,
  ...extra,
});
/** Un mes: si hay ventas y no se dice otra cosa, fueron una sola salida. */
const fila = (mes: string, stockFin: number, f: Partial<FilaMes> = {}): FilaMes => ({
  mes,
  ventas: 0,
  produccion: 0,
  ajustes: 0,
  compras: 0,
  ventasN: (f.ventas ?? 0) > 0 ? 1 : 0,
  ventasMax: f.ventas ?? 0,
  stockFin,
  ...f,
});

describe("meses", () => {
  it("el mes es el de Lima, cinco horas detrás de UTC", () => {
    expect(mesDeLima("2026-11-01 04:30:00")).toBe("2026-10-01");
    expect(mesDeLima("2026-11-01 05:00:00")).toBe("2026-11-01");
    expect(mesDeLima("2026-01-01 03:00:00")).toBe("2025-12-01");
  });
  it("suma meses cruzando el año y lista un rango", () => {
    expect(sumarMeses("2026-11-01", 3)).toBe("2027-02-01");
    expect(sumarMeses("2026-01-01", -1)).toBe("2025-12-01");
    expect(mesesEntre("2026-10-01", "2027-01-01")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01", "2027-01-01"]);
  });
});

describe("resumirMovimientos", () => {
  const m = (cantidad: number, desde: string, hacia: string, fecha = "2026-11-10 15:00:00") => ({ productoId: 1, fecha, cantidad, desde, hacia });

  it("separa ventas, producción, ajustes y compras, y descuenta lo devuelto", () => {
    const r = resumirMovimientos([
      m(10, "internal", "customer"),
      m(3, "customer", "internal"), // reembolso
      m(5, "internal", "production"),
      m(2, "internal", "inventory"), // baja
      m(20, "supplier", "internal"),
      m(4, "internal", "supplier"), // devolución a proveedor
    ]);
    // Las devoluciones restan de las ventas, pero no son una salida ni cuentan como la mayor.
    expect(r.get(1)!.get("2026-11-01")).toEqual({ ventas: 7, produccion: 5, ajustes: 2, compras: 16, ventasN: 1, ventasMax: 10 });
  });

  it("cuenta las salidas a clientes y guarda la mayor de cada mes", () => {
    const r = resumirMovimientos([m(2, "internal", "customer"), m(40, "internal", "customer"), m(5, "internal", "customer"), m(1, "customer", "internal"), m(9, "internal", "production")]);
    expect(r.get(1)!.get("2026-11-01")).toMatchObject({ ventas: 46, ventasN: 3, ventasMax: 40, produccion: 9 });
  });

  it("ignora lo que no cruza el borde de la empresa y reparte por mes de Lima", () => {
    const r = resumirMovimientos([
      m(9, "internal", "internal"),
      m(9, "internal", "transit"),
      m(1, "internal", "customer", "2026-12-01 04:59:59"), // 23:59 del 30/11 en Lima
      m(1, "internal", "customer", "2026-12-01 05:00:00"),
    ]);
    expect(r.get(1)!.get("2026-11-01")!.ventas).toBe(1);
    expect(r.get(1)!.get("2026-12-01")!.ventas).toBe(1);
  });
});

describe("reconstruirStock", () => {
  it("rehace el stock de cada cierre hacia atrás desde el de hoy, llenando los meses sin movimiento", () => {
    const flujo = { ventas: 0, produccion: 0, ajustes: 0, compras: 0, ventasN: 0, ventasMax: 0 };
    const r = reconstruirStock(
      [
        { ...flujo, mes: "2026-09-01", compras: 10, ventas: 4 }, // +6
        { ...flujo, mes: "2026-11-01", ventas: 2 }, // -2
      ],
      20,
      "2026-11-01",
    );
    expect(r.map((f) => [f.mes, f.stockFin])).toEqual([
      ["2026-09-01", 22], // octubre no se movió: cierra igual que él
      ["2026-10-01", 22], // 20 + 2 vendidos en noviembre
      ["2026-11-01", 20],
    ]);
  });
});

describe("calcularIndicadores", () => {
  const hoy = "2026-11-30";
  const mensual = (filas: FilaMes[]) => new Map([["P", filas]]);

  it("rotación, días de inventario y valor, con el stock promedio de apertura y cierres", () => {
    const [p] = calcularIndicadores(
      [producto("P", { stockActual: 20, costo: 5 })],
      mensual([fila("2026-08-01", 30), fila("2026-09-01", 26, { ventas: 6 }), fila("2026-10-01", 22, { ventas: 4, produccion: 2 }), fila("2026-11-01", 20)]),
      { meses: 3, cobertura: 2, hoy },
    );
    expect(diasDelPeriodo(hoy, 3)).toBe(91);
    expect(p.salidas).toBe(12);
    expect(p.stockPromedio).toBe(24.5); // (30 + 26 + 22 + 20) / 4
    expect(p.rotacion).toBeCloseTo(12 / 24.5);
    expect(p.rotacionAnual).toBeCloseTo((12 / 24.5) * (365 / 91));
    // Sobre la mediana de los meses completos (6 y 6), no sobre el promedio del período.
    expect(p.medianaMensual).toBe(6);
    expect(p.diasDeInventario).toBeCloseTo(20 / (6 / 30.4375));
    expect(p.valorStock).toBe(100);
    expect(p.reponer).toBe(0); // al ritmo de ~4 por mes, 20 alcanzan para 2 meses de sobra
    expect(p.sinMovimiento).toBe(false);
  });

  it("repone lo que falta para la cobertura pedida", () => {
    const [p] = calcularIndicadores(
      [producto("P", { stockActual: 1 })],
      mensual([fila("2026-11-01", 1, { ventas: 30 })]),
      { meses: 1, cobertura: 2, hoy },
    );
    // 30 en 30 días → ~30.4 por mes; para 2 meses ≈ 60.9 - 1 en mano.
    expect(p.reponer).toBe(Math.ceil((30 / 30) * 30.4375 * 2 - 1));
  });

  it("sin salidas no hay días de inventario, y con stock y 3 meses quieto está sin movimiento", () => {
    const [p] = calcularIndicadores(
      [producto("P", { stockActual: 8 })],
      mensual([fila("2026-07-01", 8, { ventas: 1 }), fila("2026-08-01", 8), fila("2026-09-01", 8), fila("2026-10-01", 8), fila("2026-11-01", 8)]),
      { meses: 3, cobertura: 1, hoy },
    );
    expect(p.salidas).toBe(0);
    expect(p.diasDeInventario).toBeNull();
    expect(p.mesesSinSalida).toBe(4);
    expect(p.sinMovimiento).toBe(true);
    expect(p.abc).toBeNull();
  });

  it("salió antes pero ya no: tiene salidas en el período, queda sin movimiento y no se repone", () => {
    const [p] = calcularIndicadores(
      [producto("P", { stockActual: 0.5 })],
      mensual([fila("2026-03-01", 20, { ventas: 51.5 }), fila("2026-04-01", 5), fila("2026-05-01", 3), fila("2026-06-01", 1), fila("2026-07-01", 0.5), fila("2026-08-01", 0.5), fila("2026-09-01", 0.5), fila("2026-10-01", 0.5), fila("2026-11-01", 0.5)]),
      { meses: 12, cobertura: 2, hoy },
    );
    expect(p.salidas).toBe(51.5);
    expect(p.mesesSinSalida).toBe(8);
    expect(p.sinMovimiento).toBe(true);
    expect(p.reponer).toBe(0);
  });

  it("un costo en 0 es un costo sin cargar: sin valor, sin ABC y cuenta como sin costo", () => {
    const filas = calcularIndicadores(
      [producto("P", { stockActual: 5, costo: 0 }), producto("Q", { stockActual: 5, costo: 2 })],
      new Map([
        ["P", [fila("2026-11-01", 5, { ventas: 10 })]],
        ["Q", [fila("2026-11-01", 5, { ventas: 10 })]],
      ]),
      { meses: 1, cobertura: 1, hoy },
    );
    const [p, q] = filas;
    expect(p.costo).toBeNull();
    expect(p.valorStock).toBeNull();
    expect(p.abc).toBeNull();
    expect(q.abc).toBe("A");
    expect(resumir(filas, 30).productosSinCosto).toBe(1);
  });

  describe("demanda sesgada por ventas grandes", () => {
    // Seis meses, de junio a noviembre; noviembre es el mes en curso y está a medias.
    const periodo = { meses: 6, cobertura: 2, hoy };
    const serie = (valores: number[], detalle: { n?: number[]; max?: number[] } = {}) =>
      mensual(
        ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"].map((mes, i) =>
          fila(mes, 5, { ventas: valores[i] ?? 0, ventasN: detalle.n?.[i] ?? ((valores[i] ?? 0) > 0 ? 1 : 0), ventasMax: detalle.max?.[i] ?? (valores[i] ?? 0) }),
        ),
      );

    it("un mes de ventas grandes sube el promedio pero no la mediana: se repone con la mediana", () => {
      const [p] = calcularIndicadores([producto("P", { stockActual: 2 })], serie([2, 3, 2, 60, 3], { n: [2, 3, 2, 1, 3], max: [1, 1, 1, 60, 1] }), periodo);
      expect(p.medianaMensual).toBe(3);
      expect(p.ritmoMensual).toBeCloseTo((70 / 183) * 30.4375);
      expect(p.ritmoRobusto).toBe(3);
      expect(p.reponer).toBe(4); // 3 por mes × 2 meses − 2 en mano (con el promedio serían 23)
      expect(p.diasDeInventario).toBeCloseTo(2 / (3 / 30.4375));
      expect(p.mayorSalida).toBe(60);
      expect(p.salidasN).toBe(11);
      expect(p.concentracion).toBeCloseTo(60 / 70);
      expect(p.regularidad).toBe("concentrada");
    });

    it("una sola venta grande no es demanda: sin ritmo, sin días de inventario y sin reponer", () => {
      const [p] = calcularIndicadores([producto("P", { stockActual: 3 })], serie([0, 0, 50]), periodo);
      expect(p.salidas).toBe(50);
      expect(p.concentracion).toBe(1);
      expect(p.regularidad).toBe("concentrada");
      expect(p.ritmoRobusto).toBe(0);
      expect(p.diasDeInventario).toBeNull();
      expect(p.reponer).toBe(0);
    });

    it("50 salidas de 1 y una sola de 50 salen igual en total pero no en regularidad", () => {
      const frecuente = calcularIndicadores([producto("P", { stockActual: 3 })], serie([10, 10, 10, 10, 10], { n: [10, 10, 10, 10, 10], max: [1, 1, 1, 1, 1] }), periodo)[0];
      const una = calcularIndicadores([producto("P", { stockActual: 3 })], serie([0, 0, 50]), periodo)[0];
      expect(frecuente.salidas).toBe(una.salidas);
      expect(frecuente.regularidad).toBe("regular");
      expect(frecuente.concentracion).toBeCloseTo(1 / 50);
      expect(una.regularidad).toBe("concentrada");
    });

    it("sale en menos de la mitad de los meses: esporádico, y el ritmo es el promedio sin la mayor salida", () => {
      const [p] = calcularIndicadores([producto("P", { stockActual: 3 })], serie([0, 0, 5, 0, 5], { n: [0, 0, 5, 0, 5], max: [0, 0, 1, 0, 1] }), periodo);
      expect(p.regularidad).toBe("esporadica");
      expect(p.medianaMensual).toBe(0);
      expect(p.ritmoRobusto).toBeCloseTo((9 / 183) * 30.4375);
    });

    it("sale seguido pero muy desparejo: irregular", () => {
      const [p] = calcularIndicadores([producto("P", { stockActual: 3 })], serie([0, 0, 10, 10, 40], { n: [0, 0, 10, 10, 40], max: [0, 0, 1, 1, 1] }), periodo);
      expect(p.regularidad).toBe("irregular");
    });

    it("dos salidas iguales no son «una venta que manda»", () => {
      const [p] = calcularIndicadores([producto("P")], serie([0, 0, 10, 10]), periodo);
      expect(p.salidasN).toBe(2);
      expect(p.concentracion).toBe(0.5);
      expect(p.regularidad).not.toBe("concentrada");
    });

    it("si el período es solo este mes no hay meses completos: se usa el promedio", () => {
      const [p] = calcularIndicadores([producto("P", { stockActual: 1 })], serie([0, 0, 0, 0, 0, 30]), { meses: 1, cobertura: 2, hoy });
      expect(p.medianaMensual).toBeCloseTo(p.ritmoMensual);
      expect(p.ritmoRobusto).toBeCloseTo(p.ritmoMensual);
    });

    it("los meses guardados antes de existir el detalle no inventan una concentración", () => {
      const viejos = mensual([fila("2026-10-01", 5, { ventas: 30, ventasN: 0, ventasMax: 0 }), fila("2026-11-01", 5)]);
      const [p] = calcularIndicadores([producto("P", { stockActual: 3 })], viejos, periodo);
      expect(p.concentracion).toBeNull();
      expect(p.regularidad).not.toBe("concentrada");
    });
  });

  it("un producto sin stock nunca está 'sin movimiento' ni tiene rotación", () => {
    const [p] = calcularIndicadores([producto("P", { stockActual: 0 })], new Map(), { meses: 3, cobertura: 1, hoy });
    expect(p.rotacion).toBeNull();
    expect(p.sinMovimiento).toBe(false);
    expect(p.mesesSinSalida).toBeNull();
  });

  it("ABC por valor de lo que salió: el que más pesa es A aunque pase del 80 %", () => {
    const productos = ["A", "B", "C"].map((c) => producto(c));
    const m = new Map([
      ["A", [fila("2026-11-01", 5, { ventas: 80 })]],
      ["B", [fila("2026-11-01", 5, { ventas: 15 })]],
      ["C", [fila("2026-11-01", 5, { ventas: 5 })]],
    ]);
    const r = calcularIndicadores(productos, m, { meses: 1, cobertura: 1, hoy });
    expect(r.map((p) => p.abc)).toEqual(["A", "B", "C"]);
  });

  it("ABC pesa por costo, no por unidades", () => {
    const productos = [producto("A", { costo: 1 }), producto("B", { costo: 100 })];
    const m = new Map([
      ["A", [fila("2026-11-01", 5, { ventas: 50 })]],
      ["B", [fila("2026-11-01", 5, { ventas: 5 })]],
    ]);
    const [a, b] = calcularIndicadores(productos, m, { meses: 1, cobertura: 1, hoy });
    expect(b.abc).toBe("A"); // 500 contra 50
    expect(a.abc).toBe("B");
  });

  it("el resumen suma valores y cuenta lo parado", () => {
    const filas = calcularIndicadores(
      [producto("P", { stockActual: 10, costo: 2 }), producto("Q", { stockActual: 5, costo: null })],
      new Map([["P", [fila("2026-11-01", 10, { ventas: 10 })]]]),
      { meses: 1, cobertura: 1, hoy },
    );
    const r = resumir(filas, diasDelPeriodo(hoy, 1));
    expect(r.valorStock).toBe(20);
    expect(r.costoSalidas).toBe(20);
    expect(r.productosSinCosto).toBe(1);
    expect(r.sinMovimiento).toBe(1); // Q: tiene stock y nunca salió
  });
});

describe("ordenarFilas", () => {
  type F = { n: string; a: number | null; b: string | null };
  const filas: F[] = [
    { n: "1", a: 5, b: "B" },
    { n: "2", a: 9, b: "A" },
    { n: "3", a: 5, b: "A" },
    { n: "4", a: null, b: "A" },
    { n: "5", a: 9, b: null },
  ];
  const por = (clave: keyof F, asc: boolean) => ({ clave: (f: F) => f[clave] as number | string | null, asc });
  const ids = (xs: F[]) => xs.map((f) => f.n).join("");

  it("ordena por el primer criterio y desempata con el segundo", () => {
    expect(ids(ordenarFilas(filas, [por("a", false), por("b", true)]))).toBe("25" + "31" + "4");
  });

  it("lo que no tiene valor va al final, suba o baje el criterio", () => {
    expect(ids(ordenarFilas(filas, [por("a", true)]))).toBe("13" + "25" + "4");
    expect(ids(ordenarFilas(filas, [por("a", false)]))).toBe("25" + "13" + "4");
    // El segundo criterio también deja los vacíos al final (la fila 5 no tiene «b»).
    expect(ids(ordenarFilas(filas, [por("a", false), por("b", false)]))).toBe("2" + "5" + "1" + "3" + "4");
  });

  it("es estable y no toca la lista original", () => {
    const copia = [...filas];
    expect(ids(ordenarFilas(filas, []))).toBe("12345");
    expect(ids(ordenarFilas(filas, [por("a", true)]))).toBe("13" + "25" + "4");
    expect(filas).toEqual(copia);
  });

  it("ordena texto en español, sin separar las vocales con tilde", () => {
    const nombres = [{ x: "Zinc" }, { x: "Ácido" }, { x: "Bronce" }];
    expect(ordenarFilas(nombres, [{ clave: (f) => f.x, asc: true }]).map((f) => f.x)).toEqual(["Ácido", "Bronce", "Zinc"]);
  });
});
