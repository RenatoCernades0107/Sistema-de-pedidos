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
