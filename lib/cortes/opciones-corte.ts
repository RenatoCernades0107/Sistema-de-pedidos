/**
 * Todo lo que el editor de corte a medida calcula con cada cambio de piezas:
 * la sugerencia (con sobrantes y mezclas de formatos), cada formato solo con
 * planchas nuevas y cada sobrante del almacén primero.
 *
 * Es el trabajo pesado del editor. Corre en un Web Worker
 * (`calculo.worker.ts`) para que escribir las medidas no se trabe; la misma
 * función sirve de respaldo en el hilo principal donde no hay workers.
 */

import { calcularConSobrante, compararFormatos, type CalculoCorte, type EntradaCorte, type FormatoCorte } from "./calcular";
import type { ConfigCortes } from "./config";
import type { Contenedor } from "./optimizador";

export interface PedidoOpcionesCorte {
  entrada: EntradaCorte;
  formatos: FormatoCorte[];
  config: ConfigCortes;
  /** Los sobrantes del almacén donde se corta, ya como contenedores. */
  sobrantes: Contenedor[];
}

export interface OpcionesCorte {
  /** La sugerencia según la política de Configuración, con los sobrantes primero. */
  calculos: CalculoCorte[];
  /** Cada formato, solo con planchas nuevas: lo que pasa si se elige ese. */
  porFormato: CalculoCorte[];
  /** Por cada sobrante (en el orden recibido), él primero y lo demás de la plancha más chica que sirva. */
  porSobrante: (CalculoCorte | null)[];
}

export const SIN_OPCIONES: OpcionesCorte = { calculos: [], porFormato: [], porSobrante: [] };

export function calcularOpcionesCorte({ entrada, formatos, config, sobrantes }: PedidoOpcionesCorte): OpcionesCorte {
  if (entrada.piezas.length === 0) return { ...SIN_OPCIONES, porSobrante: sobrantes.map(() => null) };
  const calculos = compararFormatos(entrada, formatos, config, sobrantes, undefined, true);
  const porFormato = compararFormatos(entrada, formatos, config, []);
  const base = porFormato[0];
  const porSobrante = sobrantes.map((s) => (base ? calcularConSobrante(entrada, base.formato, config, s) : null));
  return { calculos, porFormato, porSobrante };
}
