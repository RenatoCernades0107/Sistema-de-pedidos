"use client";

/**
 * Carrito de la tienda. Persistido en el navegador (versión en la clave para
 * poder migrar el formato). Agregar al carrito NO reserva ni descuenta
 * inventario: la disponibilidad se revalida en el servidor al confirmar.
 */

import type { LineaCarrito, Pedido, SolicitudCotizacion } from "@/lib/dominio/tipos";
import { crearAlmacen } from "./almacen-local";

const carrito = crearAlmacen<LineaCarrito[]>("plexiacril-tienda:carrito:v1", []);

export const useCarrito = carrito.useValor;
export const useCarritoListo = carrito.useListo;
export const leerCarrito = carrito.leer;

export function nuevoId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function agregarLinea(l: LineaCarrito) {
  carrito.escribir((ls) => [...ls, l]);
}

export function reemplazarLinea(id: string, l: LineaCarrito) {
  carrito.escribir((ls) => ls.map((x) => (x.id === id ? { ...l, id } : x)));
}

export function actualizarLinea(id: string, cambios: Partial<LineaCarrito>) {
  carrito.escribir((ls) => ls.map((x) => (x.id === id ? { ...x, ...cambios } : x)));
}

export function quitarLinea(id: string) {
  carrito.escribir((ls) => ls.filter((x) => x.id !== id));
}

export function quitarLineas(ids: string[]) {
  carrito.escribir((ls) => ls.filter((x) => !ids.includes(x.id)));
}

export function vaciarCarrito() {
  carrito.escribir(() => []);
}

export function totalLineas(ls: LineaCarrito[]) {
  return ls.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0);
}

// ─── Historial de demostración (lo que en producción vendría de la cuenta) ───

type Historial = { pedidos: Pedido[]; cotizaciones: SolicitudCotizacion[] };
const historial = crearAlmacen<Historial>("plexiacril-tienda:historial:v1", { pedidos: [], cotizaciones: [] });

export const useHistorial = historial.useValor;
export const useHistorialListo = historial.useListo;

export function guardarPedido(p: Pedido) {
  historial.escribir((h) => ({ ...h, pedidos: [p, ...h.pedidos.filter((x) => x.codigo !== p.codigo)] }));
}

export function guardarCotizacion(c: SolicitudCotizacion) {
  historial.escribir((h) => ({ ...h, cotizaciones: [c, ...h.cotizaciones.filter((x) => x.codigo !== c.codigo)] }));
}

export function borrarHistorial() {
  historial.escribir(() => ({ pedidos: [], cotizaciones: [] }));
}

// ─── Borrador de cotización (líneas que el cliente quiere cotizar) ─────────────

const borrador = crearAlmacen<LineaCarrito[]>("plexiacril-tienda:cotizacion:v1", []);
export const useBorradorCotizacion = borrador.useValor;
export function fijarBorradorCotizacion(ls: LineaCarrito[]) {
  borrador.escribir(() => ls);
}
