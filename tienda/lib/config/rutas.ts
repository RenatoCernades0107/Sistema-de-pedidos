import { MODULOS } from "./modulos";

/**
 * Destino de los enlaces «Diseñar a medida». Mientras el módulo de productos
 * terminados esté apagado, /personalizar no existe (404), así que se lleva al
 * cliente al corte láser, que sí permite diseñar piezas a medida.
 */
export const RUTA_A_MEDIDA = MODULOS.terminados ? "/personalizar" : "/corte-laser";
