import type { Guia } from "../tipos";
import { PROCESOS } from "../procesos";
import { CREAR_COTIZACION } from "./crear-cotizacion";
import { CREAR_PEDIDO } from "./crear-pedido";
import { EMITIR_COMPROBANTE } from "./emitir-comprobante";
import { GUIA_REMISION } from "./guia-remision";

/**
 * Las guías de uso de la app, una por archivo. Para agregar una: escribe su
 * archivo, súmala aquí, pon sus capturas en `public/guias/<slug>/` y cítala con
 * `guia: "<slug>"` en los pasos del procedimiento que se hacen con ella.
 */
export const GUIAS: Guia[] = [CREAR_COTIZACION, CREAR_PEDIDO, EMITIR_COMPROBANTE, GUIA_REMISION];

export const guiaPorSlug = (slug: string) => GUIAS.find((g) => g.slug === slug);

/** El proceso y el subproceso de los que cuelga una guía. */
export function ubicacionDeGuia(guia: Guia) {
  const codigoProceso = guia.subproceso.split(".")[0];
  const proceso = PROCESOS.find((p) => p.codigo === codigoProceso);
  const subproceso = proceso?.detalle?.subprocesos.find((s) => s.codigo === guia.subproceso);
  return { proceso, subproceso };
}

/** La ruta de una captura de la guía. */
export const rutaCaptura = (guia: Guia, archivo: string) => `/guias/${guia.slug}/${archivo}`;
