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

/** Un accesorio del Almacén del sistema (`GET /accesorios`). */
export interface AccesorioApi {
  id: string;
  /** Categoría del Almacén: Bisagras, Tornillos, Adhesivos… */
  categoria: string;
  nombre: string;
  /** Precio de venta (con IGV) por unidad. */
  precio: number;
  unidad: string | null;
  disponibilidad: DisponibilidadApi;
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

/* ── Fase 2: lo que la tienda registra en el sistema ─────────────────────────── */

export type LineaEnvioApi =
  | { tipo: "plancha"; grupoId: string; anchoCm: number; largoCm: number; cantidad: number; precioUnitario: number }
  | { tipo: "corte"; grupoId: string; piezas: PiezaCorteApi[]; total: number; descripcion: string; revision: boolean }
  | { tipo: "accesorio"; accesorioId: string; cantidad: number; precioUnitario: number };

export interface ClienteEnvioApi {
  nombre: string;
  email: string;
  telefono: string;
  tipoDocumento: "DNI" | "RUC" | "CE";
  numeroDocumento: string;
  razonSocial?: string;
}

export interface CotizacionEnvioApi {
  claveIdempotencia: string;
  cliente: ClienteEnvioApi;
  lineas: LineaEnvioApi[];
  notas?: string;
}

export interface PedidoEnvioApi extends CotizacionEnvioApi {
  comprobante: "boleta" | "factura";
  entrega: { tipo: "recojo" } | { tipo: "envio"; direccion: string; distrito: string; provincia: string; referencia?: string };
  plazoDias: number;
}

export interface RespuestaEnvioApi {
  tipo: "cotizacion" | "pedido";
  referencia: string;
  pedido: string | null;
  tokenSeguimiento: string | null;
  total: number;
}
