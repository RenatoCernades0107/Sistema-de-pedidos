/**
 * Lo que responde la API de la tienda del sistema administrativo
 * (`/api/tienda/v1`, ver `lib/tienda/publico.ts` en la raíz del repo).
 *
 * Es una copia del contrato, no un import: la tienda es otra app y solo
 * conoce estas formas. Si el sistema agrega un campo, aquí no aparece hasta
 * que se agregue a propósito.
 */

export type DisponibilidadApi = "stock" | "pocas" | "sin-stock" | "desconocida";

export interface FormatoApi {
  id: string;
  anchoCm: number;
  largoCm: number;
  precio: number;
  disponibilidad: DisponibilidadApi;
}

export interface MaterialApi {
  /** Id del grupo de planchas del sistema (material + color + espesor). */
  id: string;
  material: string;
  color: string;
  espesorMm: number;
  laser: boolean;
  rotable: boolean;
  formatos: FormatoApi[];
}

export interface PanelApi {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  libre: boolean;
  /** Posición (desde 1) de la pieza en la lista enviada. */
  fila?: number;
  rotada?: boolean;
  sobrante?: boolean;
}

export interface PlanchaApi {
  ancho: number;
  alto: number;
  cobro: { nombre: string; ancho: number; alto: number };
  piezas: number;
  usoPct: number;
  paneles: PanelApi[];
}

export interface CotizacionCorteApi {
  formato: { anchoCm: number; largoCm: number };
  piezas: number;
  planchas: PlanchaApi[];
  material: number;
  servicio: number;
  total: number;
}

/** Una pieza para cotizar, en cm (como el sistema). */
export interface PiezaCorteApi {
  ancho: number;
  alto: number;
  cantidad: number;
  perimetroMm?: number;
  inicios?: number;
}

export type RespuestaCotizarApi = { ok: true; cotizacion: CotizacionCorteApi } | { ok: false; problema: string };
