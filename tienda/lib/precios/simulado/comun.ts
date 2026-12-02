/**
 * ⚠️  REGLAS DE PRECIO DE DEMOSTRACIÓN — NO SON LAS REGLAS COMERCIALES DE PLEXIACRIL.
 *
 * Existen para que el mockup reaccione de forma creíble a los cambios. En la
 * Fase 2 se reemplazan por el motor de costos y precios del sistema
 * administrativo, que será la única autoridad sobre el precio.
 */

import { IGV, type ResultadoPrecio } from "../tipos";

export const redondear = (x: number) => Math.round(x * 100) / 100;
/** Precio comercial: redondeado a 0,10. */
export const aPrecio = (x: number) => Math.round(x * 10) / 10;

/** Descuento por volumen (demo). */
export function descuentoVolumen(cantidad: number): number {
  if (cantidad >= 50) return 0.15;
  if (cantidad >= 25) return 0.12;
  if (cantidad >= 10) return 0.08;
  if (cantidad >= 5) return 0.05;
  return 0;
}

export function armarResultado(opts: {
  reglasVersion: string;
  unitarioLista: number;
  cantidad: number;
  plazoDias: number;
  incluye: string[];
  estimado?: boolean;
  sinDescuento?: boolean;
}): ResultadoPrecio {
  const descuentoPct = opts.sinDescuento ? 0 : descuentoVolumen(opts.cantidad);
  const unitarioLista = aPrecio(opts.unitarioLista);
  const unitario = aPrecio(unitarioLista * (1 - descuentoPct));
  const total = redondear(unitario * opts.cantidad);
  const baseImponible = redondear(total / (1 + IGV));
  return {
    reglasVersion: opts.reglasVersion,
    cantidad: opts.cantidad,
    unitarioLista,
    descuentoPct,
    unitario,
    total,
    baseImponible,
    igv: redondear(total - baseImponible),
    plazoDias: opts.plazoDias,
    incluye: opts.incluye,
    estimado: opts.estimado ?? false,
  };
}

/** Tarifa de corte láser por metro lineal según espesor (demo). */
export const tarifaCorteM = (espesorMm: number) => 1.2 + 0.45 * espesorMm;
