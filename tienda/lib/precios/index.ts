/**
 * Punto único de cálculo de precios para configuraciones.
 *
 * Hoy delega en las reglas simuladas. En la Fase 2, el navegador pedirá el
 * precio al backend (con debounce) y el backend usará el motor de costos real;
 * la firma de esta función es la que deberá respetar ese cliente.
 */

import type { Valores } from "@/lib/dominio/tipos";
import type { Contexto, Plantilla } from "@/lib/configurador/tipos";
import { precioPiezaLaser, REGLAS_LASER } from "./simulado/laser";
import { precioTerminado, REGLAS_TERMINADOS } from "./simulado/terminados";
import type { ResultadoPrecio } from "./tipos";

export function precioConfiguracion(plantilla: Plantilla, v: Valores, ctx: Contexto): ResultadoPrecio {
  if (plantilla.id === "pieza-laser") return precioPiezaLaser(v);
  return precioTerminado(plantilla, v, ctx);
}

export function reglasDe(plantilla: Plantilla) {
  return plantilla.id === "pieza-laser" ? REGLAS_LASER : REGLAS_TERMINADOS;
}

export type { ResultadoPrecio } from "./tipos";
