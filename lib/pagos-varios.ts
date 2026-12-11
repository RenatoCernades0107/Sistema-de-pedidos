/**
 * Varios métodos de pago en un mismo cobro: una parte en efectivo y otra por
 * transferencia, por ejemplo. El primer método es el de siempre del formulario;
 * estas son las filas de los demás. Cada una termina siendo un abono propio.
 */

import type { MetodoPago } from "./dominio";
import { decimalesDe, pideCuenta } from "./esquemas";

/** Una fila tal como la llena el formulario: el monto es texto mientras se escribe. */
export interface FilaPago {
  monto: string;
  metodo: MetodoPago;
  cuentaId: string | null;
  operacion: string;
}

/** Lo que viaja al servidor por cada fila. */
export interface PagoAdicional {
  monto: number;
  metodo: MetodoPago;
  cuentaId: string | null;
  operacion: string | null;
}

/** Una fila nueva: efectivo y sin monto. */
export const filaVacia = (): FilaPago => ({ monto: "", metodo: "efectivo", cuentaId: null, operacion: "" });

const montoDe = (f: FilaPago) => Number(f.monto) || 0;

/** Lo que suman las filas, a dos decimales. */
export const sumaFilas = (filas: readonly FilaPago[]) =>
  Math.round(filas.reduce((s, f) => s + montoDe(f), 0) * 100) / 100;

/** Lo que le falta a una fila para poder guardarse, o `null`. */
export function problemaFila(f: FilaPago): string | null {
  const monto = Number(f.monto);
  if (!f.monto.trim() || !Number.isFinite(monto) || monto <= 0) return "Pon el monto de cada método de pago.";
  if (decimalesDe(monto) > 2) return "Los montos van con 2 decimales como máximo.";
  if (pideCuenta(f.metodo) && !f.cuentaId) return "Elige la cuenta donde entró cada pago.";
  if (f.operacion.trim().length > 40) return "El número de operación es muy largo (máximo 40 caracteres).";
  return null;
}

/** El primer problema de las filas, o `null` si todas están bien. */
export const problemaFilas = (filas: readonly FilaPago[]) => filas.map(problemaFila).find((p) => p) ?? null;

/** Las filas como las recibe el servidor. */
export const pagosParaEnviar = (filas: readonly FilaPago[]): PagoAdicional[] =>
  filas.map((f) => ({
    monto: montoDe(f),
    metodo: f.metodo,
    cuentaId: f.metodo === "efectivo" ? null : f.cuentaId,
    operacion: f.metodo === "transferencia" ? f.operacion.trim() || null : null,
  }));
