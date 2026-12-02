/**
 * Contratos de las fuentes de datos de la tienda.
 *
 * La UI solo conoce estas interfaces. Hoy las implementa `mock/` (datos de
 * demostración en memoria); en la Fase 1 se agregará `api/`, que llamará a una
 * API segura del sistema administrativo. El navegador nunca habla con la base de
 * datos directamente.
 */

import type {
  Categoria,
  DatosCliente,
  Comprobante,
  Entrega,
  LineaCarrito,
  Material,
  MetodoPago,
  Pedido,
  Producto,
  SolicitudCotizacion,
  ArchivoReferencia,
  TipoProducto,
  VariantePlancha,
} from "@/lib/dominio/tipos";
import type { PiezaCorteApi, RespuestaCotizarApi } from "./api/contrato";

export interface FiltroProductos {
  q?: string;
  categoria?: string;
  tipo?: TipoProducto | "todos";
  material?: string;
  orden?: "relevancia" | "precio-asc" | "precio-desc" | "nombre";
}

export interface ServicioCatalogo {
  categorias(): Promise<Categoria[]>;
  categoria(slug: string): Promise<Categoria | null>;
  productos(filtro?: FiltroProductos): Promise<Producto[]>;
  producto(slug: string): Promise<Producto | null>;
  productoPorId(id: string): Promise<Producto | null>;
  destacados(): Promise<Producto[]>;
}

export interface ServicioMateriales {
  materiales(): Promise<Material[]>;
  material(id: string): Promise<Material | null>;
  variantesPlancha(materialId: string): Promise<VariantePlancha[]>;
}

export interface LineaRevalidada {
  id: string;
  valida: boolean;
  precioUnitario: number;
  precioAnterior: number;
  requiereRevision: boolean;
  problemas: string[];
}

export interface ServicioPrecios {
  /** Recalcula y valida en el servidor: es la autoridad, nunca el navegador. */
  revalidar(lineas: LineaCarrito[]): Promise<LineaRevalidada[]>;
}

export interface SolicitudPedido {
  claveIdempotencia: string;
  cliente: DatosCliente;
  comprobante: Comprobante;
  entrega: Entrega;
  pago: MetodoPago;
  lineas: LineaCarrito[];
  notas?: string;
}

export interface SolicitudNuevaCotizacion {
  claveIdempotencia: string;
  cliente: SolicitudCotizacion["cliente"];
  descripcion: string;
  lineas: LineaCarrito[];
  adjuntos: ArchivoReferencia[];
}

export type Resultado<T> = { ok: true; dato: T } | { ok: false; error: string; detalles?: string[] };

export interface ServicioPedidos {
  crear(s: SolicitudPedido): Promise<Resultado<Pedido>>;
}

export interface ServicioCotizaciones {
  crear(s: SolicitudNuevaCotizacion): Promise<Resultado<SolicitudCotizacion>>;
}

export interface SolicitudCorte {
  /** Ids de la tienda (los del `Material` y su `Color`). */
  material: string;
  espesor: number;
  color: string;
  piezas: PiezaCorteApi[];
}

export interface ServicioCortes {
  /** Cotiza con el cálculo del sistema (acomodo, fracción cobrada, tarifa del láser). */
  cotizar(s: SolicitudCorte): Promise<RespuestaCotizarApi>;
}

export interface Servicios {
  catalogo: ServicioCatalogo;
  materiales: ServicioMateriales;
  precios: ServicioPrecios;
  pedidos: ServicioPedidos;
  cotizaciones: ServicioCotizaciones;
  /** `null` con datos de demostración: el editor calcula en el navegador. */
  cortes: ServicioCortes | null;
}
