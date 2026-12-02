/**
 * ⚠️  Precio DEMO de corte láser.
 *
 * Material (área del rectángulo envolvente × aprovechamiento) + longitud de
 * corte × tarifa por espesor + inicios de corte + preparación del trabajo
 * prorrateada, con cargo mínimo. Las variables son las propuestas en el brief;
 * sus valores son inventados.
 */

import type { Valores } from "@/lib/dominio/tipos";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { precioM2 } from "@/lib/servicios/mock/datos/materiales";
import type { ResultadoPrecio } from "../tipos";
import { aPrecio, armarResultado, descuentoVolumen, redondear, tarifaCorteM } from "./comun";
import { IGV } from "../tipos";
import type { Optimizacion } from "@/lib/laser/optimizacion";

export const REGLAS_LASER = "demo-laser-1";

const PREPARACION = 12;
const CARGO_MINIMO_LINEA = 20;
const POR_INICIO = 0.2;

export interface MedidasCorte {
  anchoMm: number;
  altoMm: number;
  areaMm2: number;
  perimetroMm: number;
  inicios: number;
}

/** Costo de una unidad de pieza, sin preparación ni cargo mínimo (demo). */
export function valorUnitarioPieza(m: MedidasCorte, material: { id: string; espesor: number; color: string }, materialUnitario?: number) {
  const envolvente = (m.anchoMm * m.altoMm) / 1e6;
  const costoMaterial = materialUnitario ?? envolvente * 1.15 * precioM2(material.id, material.espesor, material.color);
  const corte = (m.perimetroMm / 1000) * tarifaCorteM(material.espesor);
  return (costoMaterial + corte + m.inicios * POR_INICIO) * 1.2;
}

export interface ResultadoLote {
  reglasVersion: string;
  piezas: { id: string; cantidad: number; unitario: number; subtotal: number }[];
  totalPiezas: number;
  /** Preparación de archivo y máquina: una sola vez por lista. */
  preparacion: number;
  descuentoPct: number;
  descuento: number;
  /** Ajuste por cargo mínimo de servicio (0 si no aplica). */
  ajusteMinimo: number;
  /** Total de un juego de piezas, con IGV. */
  total: number;
  baseImponible: number;
  igv: number;
  plazoDias: number;
  /** Acomodo en planchas que justifica el material cobrado. */
  optimizacion?: Optimizacion;
}

/**
 * Precio DEMO de una lista de piezas del mismo material: cada pieza a su valor
 * unitario, descuento por volumen según el total de piezas, preparación una sola
 * vez y cargo mínimo por lista. `juegos` multiplica la lista completa.
 */
export function precioLote(
  piezas: { id: string; medidas: MedidasCorte; cantidad: number }[],
  material: { id: string; espesor: number; color: string },
  juegos = 1,
  /** Material por unidad de cada pieza (sale del optimizador); si falta, se estima por envolvente. */
  materialUnitario?: Record<string, number>,
): ResultadoLote {
  const k = Math.max(1, juegos);
  const totalPiezas = piezas.reduce((s, p) => s + p.cantidad, 0) * k;
  const descuentoPct = descuentoVolumen(totalPiezas);
  const lineas = piezas.map((p) => {
    const unitario = aPrecio(valorUnitarioPieza(p.medidas, material, materialUnitario?.[p.id]));
    return { id: p.id, cantidad: p.cantidad, unitario, subtotal: redondear(unitario * p.cantidad) };
  });
  const bruto = lineas.reduce((s, l) => s + l.subtotal, 0) * k;
  const descuento = redondear(bruto * descuentoPct);
  let total = redondear(bruto - descuento + PREPARACION);
  const ajusteMinimo = total < CARGO_MINIMO_LINEA ? redondear(CARGO_MINIMO_LINEA - total) : 0;
  total = redondear(total + ajusteMinimo);
  const baseImponible = redondear(total / (1 + IGV));
  return {
    reglasVersion: REGLAS_LASER,
    piezas: lineas,
    totalPiezas,
    preparacion: PREPARACION,
    descuentoPct,
    descuento,
    ajusteMinimo,
    total,
    baseImponible,
    igv: redondear(total - baseImponible),
    plazoDias: 2 + (totalPiezas > 100 ? 2 : 0) + (piezas.length > 5 ? 1 : 0),
  };
}

export function precioCorte(
  m: MedidasCorte,
  material: { id: string; espesor: number; color: string },
  cantidad: number,
  opts: { estimado?: boolean; plazoDias?: number } = {},
): ResultadoPrecio {
  const envolvente = (m.anchoMm * m.altoMm) / 1e6;
  const costoMaterial = envolvente * 1.15 * precioM2(material.id, material.espesor, material.color);
  const corte = (m.perimetroMm / 1000) * tarifaCorteM(material.espesor);
  const inicios = m.inicios * POR_INICIO;
  const q = Math.max(1, cantidad);
  let unitario = (costoMaterial + corte + inicios) * 1.2 + PREPARACION / q;
  if (unitario * q < CARGO_MINIMO_LINEA) unitario = CARGO_MINIMO_LINEA / q;
  return armarResultado({
    reglasVersion: REGLAS_LASER,
    unitarioLista: unitario,
    cantidad: q,
    plazoDias: (opts.plazoDias ?? 2) + (q > 100 ? 2 : 0),
    incluye: ["Material", "Corte láser", "Retiro de film protector bajo pedido"],
    estimado: opts.estimado,
  });
}

export function precioPiezaLaser(v: Valores): ResultadoPrecio {
  const g = geometriaPieza(v);
  return precioCorte(
    { anchoMm: g.ancho, altoMm: g.alto, areaMm2: g.areaMm2, perimetroMm: g.perimetroMm, inicios: g.inicios },
    { id: String(v.material), espesor: Number(v.espesor), color: String(v.color) },
    Number(v.cantidad) || 1,
  );
}
