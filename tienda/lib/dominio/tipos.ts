/**
 * Modelo de dominio de la tienda.
 *
 * Estos tipos son el contrato entre la interfaz y las fuentes de datos
 * (`lib/servicios`). Hoy los llena el mock; en la Fase 1 los llenará la API del
 * sistema administrativo. La UI nunca debe depender de cómo se obtienen.
 *
 * Unidades: todas las longitudes en milímetros, todos los montos en soles (PEN)
 * con IGV incluido salvo que el nombre del campo diga lo contrario.
 */

export type MaterialFamilia =
  | "acrilico"
  | "policarbonato"
  | "petg"
  | "pvc"
  | "mdf";

export type Acabado = "transparente" | "translucido" | "opaco" | "espejo";

export interface Color {
  id: string;
  nombre: string;
  /** Color para pintar la muestra y el visor. */
  hex: string;
  acabado: Acabado;
  /** Espesores (mm) en que se vende este color. Vacío = todos los del material. */
  espesores?: number[];
}

export interface FormatoPlancha {
  id: string;
  anchoMm: number;
  largoMm: number;
}

export interface Material {
  id: string;
  nombre: string;
  familia: MaterialFamilia;
  descripcion: string;
  usos: string[];
  espesores: number[];
  colores: Color[];
  formatos: FormatoPlancha[];
  /**
   * Si el material puede procesarse en las máquinas de corte láser y en qué
   * espesores. Demo: en Fase 1 sale de la configuración real de máquinas.
   */
  laser: { compatible: boolean; espesores: number[]; nota?: string };
  /** Si puede usarse en productos terminados fabricados por pegado. */
  fabricable: boolean;
}

/** Una plancha concreta que se vende: material + color + espesor + formato. */
export interface VariantePlancha {
  sku: string;
  materialId: string;
  colorId: string;
  espesorMm: number;
  formatoId: string;
  precio: number;
  stock: number;
  /**
   * Con datos reales el sistema no dice cuántas planchas hay, solo si hay:
   * `stock` deja de ser una cantidad exacta y la UI muestra esto.
   */
  disponibilidad?: "stock" | "pocas" | "sin-stock" | "desconocida";
}

export type TipoProducto = "plancha" | "estandar" | "personalizable" | "servicio";

export type Disponibilidad = "stock" | "bajo-pedido" | "agotado";

/** Clave de una ilustración paramétrica (ver `components/catalogo/ilustracion`). */
export type IlustracionId =
  | "caja"
  | "caja-tapa"
  | "urna"
  | "organizador"
  | "anfora"
  | "display"
  | "porta-afiche"
  | "letras"
  | "alzador"
  | "tareco"
  | "letrero"
  | "atril"
  | "planchas"
  | "laser"
  | "separador"
  | "adhesivo"
  | "bisagra"
  | "cinta"
  | "tornillo"
  | "accesorios";

export interface Categoria {
  id: string;
  slug: string;
  nombre: string;
  descripcion: string;
  tipo: "materiales" | "terminados" | "servicios";
  ilustracion: IlustracionId;
}

export interface VarianteProducto {
  id: string;
  etiqueta: string;
  precio: number;
  stock: number;
}

export interface Producto {
  id: string;
  slug: string;
  nombre: string;
  tipo: TipoProducto;
  categoriaId: string;
  resumen: string;
  descripcion: string;
  caracteristicas: string[];
  ilustracion: IlustracionId;
  /** Color de la ilustración (hex). */
  tono?: string;
  /** Precio desde el que se ofrece (para listados). */
  precioDesde: number;
  /** Variantes con precio fijo (productos estándar). */
  variantes?: VarianteProducto[];
  /** Plantilla paramétrica (productos personalizables). */
  plantillaId?: string;
  /** Material (para el tipo plancha). */
  materialId?: string;
  disponibilidad: Disponibilidad;
  plazoDias: number;
  destacado?: boolean;
  etiquetas: string[];
}

// ─── Configuraciones ────────────────────────────────────────────────────────

export type ValorParametro = number | string | boolean;
export type Valores = Record<string, ValorParametro>;

/**
 * Lo que se guarda de una configuración: datos puros, con versión de esquema,
 * versión de la plantilla y de las reglas de precio que la valoraron, y unidades
 * explícitas. Es el formato que en el futuro recibirá el motor CAD (build123d).
 */
export interface ConfiguracionGuardada {
  esquema: "plexiacril.configuracion";
  schemaVersion: 1;
  plantillaId: string;
  plantillaVersion: string;
  reglasPrecioVersion: string;
  unidades: "mm";
  /** Valores del producto; en una lista de corte, los comunes (material, espesor, color). */
  valores: Valores;
  /**
   * Lista de piezas (corte láser con varias medidas): cada una con sus propios
   * valores de la plantilla (figura, medidas, perforaciones, cantidad).
   */
  piezas?: { id: string; valores: Valores }[];
}

// ─── Carrito ────────────────────────────────────────────────────────────────

export type TipoLinea =
  | "plancha"
  | "estandar"
  | "personalizado"
  | "laser-figura"
  | "laser-lote"
  | "laser-archivo";

export type Proceso = "stock" | "fabricacion" | "corte-laser" | "revision-tecnica";

export interface ArchivoReferencia {
  nombre: string;
  tamanoBytes: number;
  formato: "dxf" | "svg" | "ai" | "pdf" | "imagen" | "otro";
  /** En el mock el archivo no sale del navegador: no hay URL real. */
  referencia: string;
}

export interface LineaCarrito {
  id: string;
  tipo: TipoLinea;
  productoId: string;
  nombre: string;
  /** Líneas legibles: "300 × 200 × 150 mm", "Acrílico 3 mm transparente"... */
  resumen: string[];
  configuracion?: ConfiguracionGuardada;
  archivo?: ArchivoReferencia;
  /** Para variantes de producto estándar o planchas. */
  varianteId?: string;
  proceso: Proceso;
  cantidad: number;
  /** Precio unitario con IGV, tal como se mostró al cliente. */
  precioUnitario: number;
  /** Si es null, el precio no puede determinarse y la línea va a cotización. */
  precioEstimado: boolean;
  requiereRevision: boolean;
  motivoRevision?: string;
  plazoDias: number;
  /** Color de la miniatura. */
  tono?: string;
  ilustracion: IlustracionId;
  /** Ruta para volver a editar la configuración. */
  rutaEdicion?: string;
  creadaEn: string;
}

// ─── Pedidos y cotizaciones ─────────────────────────────────────────────────

export interface DatosCliente {
  nombre: string;
  email: string;
  telefono: string;
  tipoDocumento: "DNI" | "RUC" | "CE";
  numeroDocumento: string;
  razonSocial?: string;
}

export type Comprobante = "boleta" | "factura";

export type Entrega =
  | { tipo: "recojo"; tienda: string }
  | {
      tipo: "envio";
      direccion: string;
      distrito: string;
      provincia: string;
      referencia?: string;
    };

export type MetodoPago = "transferencia" | "pasarela";

export interface Totales {
  /** Suma de líneas con IGV. */
  total: number;
  /** Valor de venta (sin IGV). */
  baseImponible: number;
  igv: number;
  envio: number;
}

export type EstadoPedido =
  | "recibido"
  | "pago-pendiente"
  | "pago-confirmado"
  | "en-fabricacion"
  | "listo"
  | "en-camino"
  | "entregado";

export interface EventoSeguimiento {
  estado: EstadoPedido | EstadoCotizacion;
  fecha: string;
  nota?: string;
}

export interface Pedido {
  codigo: string;
  canal: "e-commerce";
  /** `false`: está registrado en el sistema (Fase 2). */
  demo: boolean;
  /** La cotización en Odoo (S00123), si es real. */
  referencia?: string;
  /** Enlace público de seguimiento del sistema, si es real. */
  seguimientoUrl?: string;
  creadoEn: string;
  cliente: DatosCliente;
  comprobante: Comprobante;
  entrega: Entrega;
  pago: MetodoPago;
  lineas: LineaCarrito[];
  totales: Totales;
  estado: EstadoPedido;
  seguimiento: EventoSeguimiento[];
}

export type EstadoCotizacion = "solicitada" | "en-revision" | "cotizada" | "aceptada";

export interface SolicitudCotizacion {
  codigo: string;
  canal: "e-commerce";
  /** `false`: está registrada en el sistema (Fase 2). */
  demo: boolean;
  creadaEn: string;
  cliente: Pick<DatosCliente, "nombre" | "email" | "telefono"> &
    Partial<Pick<DatosCliente, "tipoDocumento" | "numeroDocumento" | "razonSocial">> & {
      empresa?: string;
    };
  descripcion: string;
  lineas: LineaCarrito[];
  adjuntos: ArchivoReferencia[];
  estado: EstadoCotizacion;
  seguimiento: EventoSeguimiento[];
}
