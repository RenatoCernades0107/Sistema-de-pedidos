/**
 * Módulos visibles de la tienda. Se ocultan secciones sin borrar su código para
 * lanzar por etapas. Corte láser, planchas, accesorios y subida de archivos están
 * activos (se pueden apagar con NEXT_PUBLIC_TIENDA_ACCESORIOS=0 o
 * NEXT_PUBLIC_TIENDA_ARCHIVOS=0); los productos terminados (configuradores 3D) se
 * activan con NEXT_PUBLIC_TIENDA_TERMINADOS=1.
 */
export const MODULOS = {
  laser: true,
  planchas: true,
  accesorios: process.env.NEXT_PUBLIC_TIENDA_ACCESORIOS !== "0",
  terminados: process.env.NEXT_PUBLIC_TIENDA_TERMINADOS === "1",
  /** Subir diseños (DXF/SVG/PDF) y proyectos especiales con archivos. Se apaga con NEXT_PUBLIC_TIENDA_ARCHIVOS=0. */
  archivos: process.env.NEXT_PUBLIC_TIENDA_ARCHIVOS !== "0",
} as const;

/** Categorías del catálogo visibles según los módulos activos. */
export const CATEGORIAS_VISIBLES = new Set<string>([
  ...(MODULOS.planchas ? ["planchas"] : []),
  ...(MODULOS.accesorios ? ["accesorios"] : []),
  ...(MODULOS.laser ? ["corte-laser"] : []),
  ...(MODULOS.terminados ? ["cajas", "anforas", "displays", "porta-afiches", "letras", "alzadores", "tarecos", "letreros", "atriles"] : []),
]);

/**
 * Pedidos y cotizaciones reales (Fase 2): con NEXT_PUBLIC_PEDIDOS_REALES=1 y la
 * fuente de datos `api`, el checkout y el formulario de cotización registran en
 * el sistema administrativo (que además debe tener TIENDA_ESCRITURA=1). Sin
 * ella, todo sigue siendo de demostración.
 */
export const PEDIDOS_REALES = process.env.NEXT_PUBLIC_PEDIDOS_REALES === "1";
