/**
 * La rotación de inventario de planchas y accesorios (Métricas > Productos).
 *
 * Aquí está toda la aritmética, sin Odoo ni base: reciben los movimientos o el
 * resumen mensual ya guardado y devuelven números que se pueden rehacer a mano.
 *
 * Qué se guarda (por producto y mes, en cantidades y ya neteado):
 *   ventas      salió a clientes − lo que devolvieron
 *   produccion  salió a fabricación − lo que volvió
 *   ajustes     bajas, mermas y ajustes de inventario (negativo si sobró)
 *   compras     entró de proveedores − lo devuelto
 *   stock_fin   lo que había al cerrar el mes
 *
 * "Salida" es todo lo que sacó stock del almacén: ventas + producción + ajustes.
 * Las transferencias entre almacenes no cuentan: el stock no sale de la empresa.
 *
 * Los meses son de Lima (UTC−5, sin horario de verano), igual que el resto de la app.
 */

export const OFFSET_LIMA_H = 5;
const DIA_MS = 86_400_000;

/** Los usos de ubicación de Odoo (`stock.location.usage`) que importan. */
export type UsoUbicacion = "internal" | "customer" | "supplier" | "production" | "inventory" | "transit" | string;

export interface MovimientoCrudo {
  productoId: number;
  /** "AAAA-MM-DD HH:MM:SS" en UTC, como lo guarda Odoo. */
  fecha: string;
  cantidad: number;
  desde: UsoUbicacion;
  hacia: UsoUbicacion;
}

export interface FlujoMes {
  ventas: number;
  produccion: number;
  ajustes: number;
  compras: number;
}

export const flujoVacio = (): FlujoMes => ({ ventas: 0, produccion: 0, ajustes: 0, compras: 0 });

const redondear = (n: number) => Math.round(n * 1e4) / 1e4;

/* ── Meses ── */

/** `2026-11-29` → `2026-11-01`. */
export const primerDiaDeMes = (iso: string) => `${iso.slice(0, 7)}-01`;

/** Suma (o resta) meses a un `AAAA-MM-01`. */
export function sumarMeses(mes: string, n: number): string {
  const a = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7)) - 1 + n;
  const fecha = new Date(Date.UTC(a, m, 1));
  return fecha.toISOString().slice(0, 10);
}

/** Los meses de `desde` a `hasta`, ambos incluidos. */
export function mesesEntre(desde: string, hasta: string): string[] {
  const meses: string[] = [];
  for (let m = desde; m <= hasta; m = sumarMeses(m, 1)) meses.push(m);
  return meses;
}

/** El mes de Lima al que pertenece un instante UTC de Odoo. */
export function mesDeLima(fechaUtc: string): string {
  const [f, h = "00:00:00"] = fechaUtc.split(" ");
  const [a, m, d] = f.split("-").map(Number);
  const [hh, mm, ss] = h.split(":").map(Number);
  const lima = new Date(Date.UTC(a, m - 1, d, hh, mm, ss || 0) - OFFSET_LIMA_H * 3_600_000);
  return lima.toISOString().slice(0, 7) + "-01";
}

/** Cuándo empieza un mes de Lima, en el formato de fechas de Odoo (UTC). */
export const inicioDeMesEnOdoo = (mes: string) => `${mes} 0${OFFSET_LIMA_H}:00:00`;

const dias = (desde: string, hasta: string) =>
  Math.round((Date.UTC(+hasta.slice(0, 4), +hasta.slice(5, 7) - 1, +hasta.slice(8, 10)) - Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10))) / DIA_MS);

/* ── De movimientos de Odoo a resumen mensual ── */

/**
 * Suma los movimientos hechos por producto y mes. Solo cuentan los que cruzan el
 * borde de la empresa (clientes, fabricación, ajustes, proveedores): lo que se
 * mueve entre ubicaciones internas o por tránsito no cambia el stock total.
 */
export function resumirMovimientos(movs: MovimientoCrudo[]): Map<number, Map<string, FlujoMes>> {
  const resultado = new Map<number, Map<string, FlujoMes>>();
  const aplicar = (m: MovimientoCrudo): [keyof FlujoMes, 1 | -1] | null => {
    const { desde, hacia } = m;
    if (desde === "internal") {
      if (hacia === "customer") return ["ventas", 1];
      if (hacia === "production") return ["produccion", 1];
      if (hacia === "inventory") return ["ajustes", 1];
      if (hacia === "supplier") return ["compras", -1];
    } else if (hacia === "internal") {
      if (desde === "customer") return ["ventas", -1];
      if (desde === "production") return ["produccion", -1];
      if (desde === "inventory") return ["ajustes", -1];
      if (desde === "supplier") return ["compras", 1];
    }
    return null;
  };
  for (const m of movs) {
    const a = aplicar(m);
    if (!a) continue;
    const meses = resultado.get(m.productoId) ?? new Map<string, FlujoMes>();
    resultado.set(m.productoId, meses);
    const mes = mesDeLima(m.fecha);
    const flujo = meses.get(mes) ?? flujoVacio();
    meses.set(mes, flujo);
    flujo[a[0]] = redondear(flujo[a[0]] + a[1] * m.cantidad);
  }
  return resultado;
}

/** Lo que cambió el stock en un mes. */
export const netoDelMes = (f: FlujoMes) => redondear(f.compras - f.ventas - f.produccion - f.ajustes);

/** Lo que salió del almacén en un mes (nunca negativo). */
export const salidasDelMes = (f: FlujoMes) => Math.max(0, redondear(f.ventas + f.produccion + f.ajustes));

export interface FilaMes extends FlujoMes {
  mes: string;
  stockFin: number;
}

/**
 * El stock al cerrar cada mes, hacia atrás desde el de hoy: el mes en curso cierra
 * con `stockHoy`, y el anterior con eso menos lo que cambió el stock en el mes en
 * curso. `filas` puede venir en cualquier orden y tener huecos (un mes sin
 * movimientos es solo un mes que no cambió); devuelve todos los meses de la primera
 * a `mesActual`.
 */
export function reconstruirStock(filas: (FlujoMes & { mes: string })[], stockHoy: number, mesActual: string): FilaMes[] {
  if (filas.length === 0) return [{ ...flujoVacio(), mes: mesActual, stockFin: redondear(stockHoy) }];
  const porMes = new Map(filas.map((f) => [f.mes, f]));
  const primero = filas.reduce((m, f) => (f.mes < m ? f.mes : m), mesActual);
  const salida: FilaMes[] = [];
  let stock = stockHoy;
  for (const mes of mesesEntre(primero, mesActual).reverse()) {
    const f = porMes.get(mes) ?? { ...flujoVacio(), mes };
    salida.push({ ventas: f.ventas, produccion: f.produccion, ajustes: f.ajustes, compras: f.compras, mes, stockFin: redondear(stock) });
    stock -= netoDelMes(f);
  }
  return salida.reverse();
}

/* ── Indicadores ── */

export interface ProductoRotacion {
  codigo: string;
  nombre: string;
  tipo: "plancha" | "accesorio";
  unidad: string | null;
  /** `standard_price` de Odoo. Null o 0: no está cargado. */
  costo: number | null;
  stockActual: number;
  /**
   * Lo que dice el catálogo del almacén de una plancha, para filtrar. Un accesorio
   * no lo tiene: no es de un material, color ni espesor.
   */
  material?: string;
  color?: string;
  espesorMm?: number;
  /** "122×183". */
  formato?: string;
}

export type ClaseAbc = "A" | "B" | "C";

export interface IndicadoresProducto extends ProductoRotacion {
  /** Lo que salió en el período. */
  salidas: number;
  ventas: number;
  produccion: number;
  ajustes: number;
  compras: number;
  /** Stock promedio del período. */
  stockPromedio: number;
  /** Veces que se renovó el stock en el período (salidas ÷ stock promedio). Null si no hubo stock. */
  rotacion: number | null;
  /** La misma rotación llevada a un año, para comparar períodos distintos. */
  rotacionAnual: number | null;
  /** Cuántos días alcanza el stock de hoy al ritmo del período. Null si no salió nada. */
  diasDeInventario: number | null;
  /** Stock de hoy × costo. Null si no hay costo. */
  valorStock: number | null;
  /** Lo que salió, valorizado a costo (o en unidades si ningún producto tiene costo). */
  valorSalidas: number;
  abc: ClaseAbc | null;
  /** Meses desde la última salida (0 = este mes). Null si no hay ninguna en el historial. */
  mesesSinSalida: number | null;
  /** Hay stock y lleva `MESES_SIN_MOVIMIENTO` o más sin salir. */
  sinMovimiento: boolean;
  /** Lo que sale por mes, al ritmo del período. */
  ritmoMensual: number;
  /** Cuánto reponer para tener `cobertura` meses al ritmo actual. */
  reponer: number;
}

export const MESES_SIN_MOVIMIENTO = 3;
/** El corte del Pareto: A es el 80 % de lo que sale, B hasta el 95 %, C el resto. */
export const CORTE_A = 0.8;
export const CORTE_B = 0.95;

export interface OpcionesIndicadores {
  /** Meses del período, contando el mes en curso. */
  meses: number;
  /** Meses de stock que se quiere tener al reponer. */
  cobertura: number;
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
}

/**
 * Los indicadores de cada producto en el período: los `meses` más recientes, el
 * actual (hasta hoy) incluido.
 */
export function calcularIndicadores(
  productos: ProductoRotacion[],
  mensual: Map<string, FilaMes[]>,
  { meses, cobertura, hoy }: OpcionesIndicadores,
): IndicadoresProducto[] {
  const mesActual = primerDiaDeMes(hoy);
  const inicio = sumarMeses(mesActual, -(meses - 1));
  const diasPeriodo = Math.max(1, dias(inicio, hoy) + 1);

  const base = productos.map((p) => {
    const filas = mensual.get(p.codigo) ?? [];
    const enPeriodo = filas.filter((f) => f.mes >= inicio && f.mes <= mesActual);
    const suma = (campo: keyof FlujoMes) => redondear(enPeriodo.reduce((t, f) => t + f[campo], 0));
    const ventas = suma("ventas");
    const produccion = suma("produccion");
    const ajustes = suma("ajustes");
    const compras = suma("compras");
    const salidas = Math.max(0, redondear(ventas + produccion + ajustes));

    // El stock con el que abrió el período es el cierre del mes anterior; si no se
    // conoce (historial más corto que el período), se parte del primer mes que haya.
    const stockPorMes = new Map(filas.map((f) => [f.mes, f.stockFin]));
    stockPorMes.set(mesActual, p.stockActual);
    const mesesDelPeriodo = mesesEntre(inicio, mesActual);
    const apertura = stockPorMes.get(sumarMeses(inicio, -1));
    const puntos = [
      ...(apertura !== undefined ? [apertura] : []),
      ...mesesDelPeriodo.flatMap((m) => stockPorMes.get(m) ?? []),
    ];
    const stockPromedio = puntos.length ? redondear(puntos.reduce((t, x) => t + x, 0) / puntos.length) : p.stockActual;

    // Un costo de 0 en Odoo es un costo que nadie cargó: no vale ni como valor ni para el ABC.
    const costo = p.costo !== null && p.costo > 0 ? p.costo : null;
    const rotacion = stockPromedio > 0 ? salidas / stockPromedio : null;
    const ritmoDiario = salidas / diasPeriodo;
    const ultima = [...filas].reverse().find((f) => salidasDelMes(f) > 0);
    const mesesSinSalida = ultima ? mesesEntre(ultima.mes, mesActual).length - 1 : null;
    const ritmoMensual = ritmoDiario * 30.4375;

    const sinMovimiento = p.stockActual > 0 && (mesesSinSalida === null || mesesSinSalida >= MESES_SIN_MOVIMIENTO);

    return {
      ...p,
      costo,
      salidas,
      ventas,
      produccion,
      ajustes,
      compras,
      stockPromedio,
      rotacion,
      rotacionAnual: rotacion === null ? null : (rotacion * 365) / diasPeriodo,
      diasDeInventario: salidas > 0 ? p.stockActual / ritmoDiario : null,
      valorStock: costo === null ? null : redondear(p.stockActual * costo),
      valorSalidas: salidas * (costo ?? 0),
      abc: null as ClaseAbc | null,
      mesesSinSalida,
      sinMovimiento,
      ritmoMensual,
      // Lo que dejó de salir no se repone: el ritmo del período ya no es el de hoy.
      reponer: sinMovimiento ? 0 : Math.max(0, Math.ceil(ritmoMensual * cobertura - p.stockActual)),
    };
  });

  // ABC: por valor de lo que salió; si ningún producto tiene costo, por unidades.
  const hayCostos = base.some((p) => p.valorSalidas > 0);
  const peso = (p: (typeof base)[number]) => (hayCostos ? p.valorSalidas : p.salidas);
  const total = base.reduce((t, p) => t + peso(p), 0);
  let acumulado = 0;
  for (const p of [...base].filter((x) => peso(x) > 0).sort((a, b) => peso(b) - peso(a))) {
    // Se clasifica por lo acumulado ANTES de sumarlo: el mayor siempre es A.
    p.abc = acumulado / total < CORTE_A ? "A" : acumulado / total < CORTE_B ? "B" : "C";
    acumulado += peso(p);
  }
  return base;
}

export interface ResumenRotacion {
  valorStock: number;
  /** Lo que valen las salidas del período a costo. */
  costoSalidas: number;
  /** Rotación del conjunto: costo de lo que salió ÷ valor del stock promedio, anualizada. */
  rotacionAnual: number | null;
  /** Productos con stock que no han salido en `MESES_SIN_MOVIMIENTO` meses. */
  sinMovimiento: number;
  valorSinMovimiento: number;
  productosSinCosto: number;
}

export function resumir(filas: IndicadoresProducto[], diasPeriodo: number): ResumenRotacion {
  const valorStock = filas.reduce((t, p) => t + (p.valorStock ?? 0), 0);
  const costoSalidas = filas.reduce((t, p) => t + p.valorSalidas, 0);
  const valorPromedio = filas.reduce((t, p) => t + p.stockPromedio * (p.costo ?? 0), 0);
  const sin = filas.filter((p) => p.sinMovimiento);
  return {
    valorStock,
    costoSalidas,
    rotacionAnual: valorPromedio > 0 && diasPeriodo > 0 ? ((costoSalidas / valorPromedio) * 365) / diasPeriodo : null,
    sinMovimiento: sin.length,
    valorSinMovimiento: sin.reduce((t, p) => t + (p.valorStock ?? 0), 0),
    productosSinCosto: filas.filter((p) => p.costo === null).length,
  };
}

/** Días del período que usa `calcularIndicadores`, para pasárselos a `resumir`. */
export function diasDelPeriodo(hoy: string, meses: number): number {
  return Math.max(1, dias(sumarMeses(primerDiaDeMes(hoy), -(meses - 1)), hoy) + 1);
}
