/**
 * Lo que se dice de un comprobante de Odoo, sin hablar con Odoo: se usa en el
 * servidor y en el navegador.
 */

import { EMPRESA } from "../compartir";

/**
 * El comprobante, sacado del número de Odoo. Odoo puede ponerle un prefijo
 * ("F F001-00000123"); de ahí se toma la serie y el correlativo, que es lo que
 * la app guarda. `null` si no tiene esa forma.
 */
export function comprobanteDeOdoo(nombre: string | null | undefined): string | null {
  return nombre?.match(/((?:[FB]|NV)\d{3}-\d{1,8})(?!\d)/)?.[1] ?? null;
}

/** El nombre del archivo: "B001-00000045.pdf", o el número de Odoo sin caracteres raros. */
export function nombreArchivoComprobante(nombre: string): string {
  const base = comprobanteDeOdoo(nombre) ?? nombre.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "");
  return `${base || "comprobante"}.pdf`;
}

/** "Boleta B001-00000045" o "Factura F001-00000123". */
export function tituloComprobante(nombre: string): string {
  const numero = comprobanteDeOdoo(nombre) ?? nombre;
  if (numero.startsWith("B")) return `Boleta ${numero}`;
  if (numero.startsWith("F")) return `Factura ${numero}`;
  return `Comprobante ${numero}`;
}

/** El mensaje que acompaña al PDF. */
export function mensajeComprobante(nombre: string, codigo: string): string {
  const titulo = tituloComprobante(nombre);
  return `Hola, te enviamos tu ${titulo[0].toLowerCase()}${titulo.slice(1)} del pedido ${codigo}. Gracias por tu compra en ${EMPRESA}.`;
}

/** Lo que hace falta de un abono para escribirlo en las observaciones de la factura. */
export interface AbonoConOperacion {
  /** La cuenta como la arma `pagos_pedido`: "BCP · Soles · 1941234567". */
  cuenta: string | null;
  /** Número de operación o referencia, texto libre. */
  operacion: string | null;
}

/**
 * Las operaciones de los abonos, para las observaciones de la factura:
 * "BCP · 123456 | BBVA". Solo entran los abonos que tienen texto. El banco sale
 * de la cuenta donde entró el dinero; si el texto ya lo nombra (BBVA no da
 * número, y ahí solo escriben "BBVA"), no se repite. `null` si no hay nada.
 */
export function textoOperaciones(abonos: readonly AbonoConOperacion[]): string | null {
  const partes: string[] = [];
  for (const a of abonos) {
    const texto = a.operacion?.trim();
    if (!texto) continue;
    const banco = a.cuenta?.split(" · ")[0]?.trim();
    const parte = banco && !texto.toLowerCase().includes(banco.toLowerCase()) ? `${banco} · ${texto}` : texto;
    if (!partes.includes(parte)) partes.push(parte);
  }
  return partes.length ? partes.join(" | ") : null;
}

/** Un abono como sale en las observaciones de la factura. */
export interface AbonoParaFactura extends AbonoConOperacion {
  metodo: string | null;
  monto: number | string | null;
}

const NOMBRE_METODO: Record<string, string> = {
  efectivo: "Efectivo",
  yape_plin: "Yape/Plin",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

/** "BCP Op. 04759085", "BBVA", "Efectivo"… lo que dice cómo entró un abono. */
function comoEntro(a: AbonoParaFactura): string {
  const banco = a.cuenta?.split(" · ")[0]?.trim() || null;
  const operacion = a.operacion?.trim() || null;
  if (a.metodo === "transferencia") {
    if (!operacion) return banco ?? NOMBRE_METODO.transferencia;
    // BBVA no da número: ahí escriben solo el banco, y no se repite.
    if (banco && operacion.toLowerCase().includes(banco.toLowerCase())) return operacion;
    return banco ? `${banco} Op. ${operacion}` : `Op. ${operacion}`;
  }
  return (a.metodo && NOMBRE_METODO[a.metodo]) || a.metodo || banco || "Pago";
}

/**
 * Las observaciones de la factura: cómo se pagó, abono por abono y en el orden
 * en que entraron. "Efectivo S/ 200.00 | BCP Op. 04759085 S/ 158.00". `null` si
 * no hay abonos. La orden de compra no va aquí: tiene su propia columna.
 */
export function textoPagosFactura(abonos: readonly AbonoParaFactura[]): string | null {
  const partes = abonos
    .filter((a) => Number(a.monto) > 0)
    .map((a) => `${comoEntro(a)} S/ ${Number(a.monto).toFixed(2)}`);
  return partes.length ? partes.join(" | ") : null;
}
