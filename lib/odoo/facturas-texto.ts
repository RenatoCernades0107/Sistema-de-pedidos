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

/** "Orden de compra: OC-4500012345", o `null` si el pedido no tiene una. */
export function textoOrdenCompra(ordenCompra: string | null | undefined): string | null {
  const oc = ordenCompra?.trim();
  return oc ? `Orden de compra: ${oc}` : null;
}

/**
 * Lo que va en las observaciones de la factura (Referencia y Notas): la orden
 * de compra del cliente, si hay, y las operaciones de los abonos.
 * "Orden de compra: OC-123 | BCP · 123456". `null` si no hay nada.
 */
export function textoObservacionesFactura(
  ordenCompra: string | null | undefined,
  abonos: readonly AbonoConOperacion[],
): string | null {
  const partes = [textoOrdenCompra(ordenCompra), textoOperaciones(abonos)].filter((t): t is string => !!t);
  return partes.length ? partes.join(" | ") : null;
}
