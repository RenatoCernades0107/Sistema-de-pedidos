/**
 * Módulos visibles de la tienda. Se ocultan secciones sin borrar su código para
 * lanzar por etapas: primero corte láser, planchas y accesorios; los productos
 * terminados (configuradores 3D) se activan en la última fase con
 * NEXT_PUBLIC_TIENDA_TERMINADOS=1.
 */
export const MODULOS = {
  laser: true,
  planchas: true,
  accesorios: true,
  terminados: process.env.NEXT_PUBLIC_TIENDA_TERMINADOS === "1",
} as const;

/** Categorías del catálogo visibles según los módulos activos. */
export const CATEGORIAS_VISIBLES = new Set<string>([
  ...(MODULOS.planchas ? ["planchas"] : []),
  ...(MODULOS.accesorios ? ["accesorios"] : []),
  ...(MODULOS.laser ? ["corte-laser"] : []),
  ...(MODULOS.terminados ? ["cajas", "anforas", "displays", "porta-afiches", "letras", "alzadores", "tarecos", "letreros", "atriles"] : []),
]);
