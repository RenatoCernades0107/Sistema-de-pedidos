/**
 * Resultado de una valoración, tal como puede verlo el cliente: precio, descuento
 * por volumen e impuestos. Nunca incluye costos internos, márgenes ni tarifas.
 */
export interface ResultadoPrecio {
  /** Versión de las reglas que calcularon el precio (se guarda con el pedido). */
  reglasVersion: string;
  cantidad: number;
  /** Precio unitario de lista, con IGV. */
  unitarioLista: number;
  descuentoPct: number;
  /** Precio unitario final, con IGV. */
  unitario: number;
  total: number;
  baseImponible: number;
  igv: number;
  plazoDias: number;
  /** Qué incluye el precio (texto para el cliente). */
  incluye: string[];
  /** true si es una estimación sujeta a revisión técnica. */
  estimado: boolean;
}

export const IGV = 0.18;
