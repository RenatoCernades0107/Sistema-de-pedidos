/**
 * Modelo de dominio de Plexiacril.
 * Los tipos y las reglas viven aquí para que la UI no invente estados ni permisos.
 * Cuando entre Supabase (Fase 1), estos tipos son el contrato del cliente.
 */

import type { DestinoCobroNota, TipoDocumentoVenta } from "./nota-venta";

export type Rol = "administracion" | "logistica" | "operaciones" | "ventas";
export type TipoPedido = "CL" | "CM" | "SP" | "PT" | "AC";
export type ProductoTerminado =
  | "cajas"
  | "anforas"
  | "displays"
  | "porta_afiches"
  | "letras"
  | "letreros"
  | "alzadores"
  | "tarecos"
  | "atriles"
  | "bandejas"
  | "exhibidores"
  | "pivotante"
  | "otro";
export type Estado =
  | "registrado"
  | "en_proceso"
  | "observado"
  | "listo"
  | "en_transito"
  | "entregado"
  | "anulado";
export type LugarEntrega = "tienda" | "taller" | "domicilio" | "agencia";
export type Ubicacion = "tienda" | "taller" | "agencia";
export type TipoPago = "contado" | "a_cuenta" | "credito";
export type MetodoPago =
  | "efectivo"
  | "yape_plin"
  | "transferencia"
  | "tarjeta"
  | "otro";
export type TipoAdjunto = "diseno" | "factura" | "guia" | "foto_entrega";
/** Los filtros de la vista de pedidos: a qué parte del trabajo se mira. */
export type Alcance = "todos" | "mios" | "taller" | "tienda" | "logistica";
export type TipoDocumento = "DNI" | "CE";
/** Días de crédito que la empresa concede. No hay plazos a medida. */
export type PlazoCredito = 1 | 7 | 15 | 30 | 90;

export interface EnvioProvincia {
  departamento: string;
  provincia: string | null;
  /** Opcional: muchos envíos solo dicen la provincia. */
  distrito: string | null;
  /** Los ids del ubigeo. Se pinta el nombre, pero se escribe el id: la FK compuesta
   *  de `envios_provincia` exige que la provincia cuelgue de su departamento. */
  departamentoId: number | null;
  provinciaId: number | null;
  distritoId: number | null;
  agencia: string | null;
  /** Quien retira el pedido en la agencia de destino. */
  personaQueRecoge: string | null;
  tipoDocumento: TipoDocumento;
  numeroDocumento: string | null;
  telefono: string | null;
  montoFlete: number;
  fletePagado: boolean;
  /** Indicaciones para la agencia. Distinto de `Pedido.observaciones`. */
  observacionesEnvio?: string | null;
}

export interface Abono {
  id: string;
  fecha: string;
  monto: number;
  metodo: MetodoPago;
  usuario: string;
  /** Dónde entró, si no fue en efectivo: "BCP · Soles · 191-2401358040". */
  cuenta: string | null;
  /** Número de operación o referencia de la transferencia (texto libre). */
  operacion: string | null;
  /** Ya está en Odoo como pago de la factura. */
  enOdoo: boolean;
  /** Por qué no se pudo registrar en Odoo, hasta que se reintente. */
  errorOdoo: string | null;
}

export interface CambioEstado {
  estado: Estado;
  usuario: string;
  rol: Rol;
  fecha: string;
  motivo?: string | null;
}

export interface EntradaAuditoria {
  usuario: string;
  campo: string;
  anterior: string;
  nuevo: string;
  fecha: string;
}

export interface Adjunto {
  /** El uuid de la fila. Es lo que se manda para pedir la URL firmada o borrarlo:
   *  la ruta dentro del bucket no sale del servidor. */
  id: string;
  tipo: TipoAdjunto;
  nombre: string;
  peso: string;
  /** La línea del pedido a la que se refiere un diseño. `null`: es del pedido entero. */
  lineaPosicion?: number | null;
}

/** De qué es una línea del pedido: un producto de Odoo tal cual, un corte o algo que fabrica el taller. */
export type ClaseItem = "producto" | "corte" | "terminado";

/**
 * Una línea del pedido, resumida para la lista: qué es y cuánto. El detalle
 * completo (piezas, ficha, planchas usadas) lo lee el detalle del pedido.
 */
export interface ItemPedido {
  posicion: number;
  clase: ClaseItem;
  /** "Corte láser · Acrílico ECO · Cristal · 3 mm", "Caja para rifas y sorteos", "SOPORTES DE ACRILICO…". */
  nombre: string;
  /** En un corte, cuántas piezas; en lo demás, cuántas unidades. */
  cantidad: number;
}

export interface Pedido {
  codigo: string;
  cliente: string;
  /** Contacto para coordinar la entrega. Dato personal: no lo ve el taller. */
  telefonoCliente: string | null;
  /** Lo que lleva el pedido: sus líneas, en orden. Vacío si el pedido no tiene cotización. */
  items: ItemPedido[];
  /** Un pedido puede combinar trabajos: corte láser más accesorios, por ejemplo. */
  tipos: TipoPedido[];
  producto: ProductoTerminado | null;
  cantidad: number;
  estado: Estado;
  motivo?: string | null;
  ubicacion: Ubicacion;
  entrega: LugarEntrega;
  direccion?: string | null;
  fechaPrometida: string;
  fechaCreacion: string;
  fechaEntrega?: string | null;
  /** Se escribe al anular. Junto a `fechaEntrega` da la fecha de cierre del pedido. */
  fechaAnulacion?: string | null;
  tipoPago: TipoPago;
  /** Solo tiene sentido con `tipoPago === "credito"`. */
  plazoCredito: PlazoCredito | null;
  montoTotal: number;
  montoPagado: number;
  /** El nombre, para pintarlo. Para escribirlo hace falta `responsableId`. */
  responsable: string | null;
  responsableId: string | null;
  detalle: string;
  /** Notas e incidencias del pedido. La especificación del trabajo va en `detalle`. */
  observaciones: string | null;
  /** Quién entrega el pedido y cómo. */
  notasEntrega?: string | null;
  /** La orden de compra del cliente. Si está, sale en la factura. */
  ordenCompra?: string | null;
  tipoDocumentoVenta?: TipoDocumentoVenta | null;
  destinoCobroNota?: DestinoCobroNota | null;
  numeroComprobante: string | null;
  /** Si el pedido ya tiene comprobante. Lo ven los tres roles; el número, solo Admin:
   *  sin esto el taller no puede saber si le dejarán entregar hasta que falle. */
  tieneComprobante: boolean;
  esProvincia: boolean;
  envio?: EnvioProvincia;
  adjuntos: Adjunto[];
  abonos: Abono[];
  historial: CambioEstado[];
  auditoria: EntradaAuditoria[];
  /** Si lo registró quien tiene la sesión abierta. No es un dato del pedido sino de
   *  quien lo mira: lo resuelve el servidor comparando `creado_por` con la sesión. */
  creadoPorMi: boolean;
}

/* ── Etiquetas ── */

export const CLASES_ITEM: Record<ClaseItem, string> = {
  producto: "Producto",
  corte: "Corte",
  terminado: "Producto terminado",
};

/** Para filtrar la lista: los pedidos que llevan al menos un ítem de esa clase. */
export const FILTRO_CLASE_ITEM: Record<ClaseItem, string> = {
  producto: "Con productos",
  corte: "Con cortes",
  terminado: "Con terminados",
};

const cantidadItem = (n: number) => String(+n.toFixed(2));

/** Una línea en una frase, la cantidad delante: "12 pzs · Corte láser · Acrílico ECO…" o "48 × SOPORTES…". */
export const textoItem = (i: ItemPedido) =>
  i.clase === "corte"
    ? `${cantidadItem(i.cantidad)} ${i.cantidad === 1 ? "pza" : "pzs"} · ${i.nombre}`
    : `${cantidadItem(i.cantidad)} × ${i.nombre}`;

/** Lo que lleva un pedido, en el espacio de una línea: el primer ítem y cuántos más. */
export const resumenItems = (items: ItemPedido[]) =>
  items.length === 0 ? "Sin ítems" : `${textoItem(items[0])}${items.length > 1 ? ` +${items.length - 1}` : ""}`;

export const TIPOS: Record<TipoPedido, string> = {
  CL: "Corte láser",
  CM: "Corte manual",
  SP: "Solo planchas",
  PT: "Productos terminados",
  AC: "Accesorio",
};

export const PRODUCTOS: Record<ProductoTerminado, string> = {
  cajas: "Cajas",
  anforas: "Ánforas",
  displays: "Displays",
  porta_afiches: "Porta afiches",
  letras: "Letras",
  letreros: "Letreros",
  alzadores: "Alzadores",
  tarecos: "Tarecos",
  atriles: "Atriles",
  bandejas: "Bandejas",
  exhibidores: "Exhibidores",
  pivotante: "Pivotante",
  otro: "Otro",
};

export const ESTADOS: Record<Estado, string> = {
  registrado: "Registrado",
  en_proceso: "En proceso",
  observado: "Observado",
  listo: "Listo",
  en_transito: "En tránsito",
  entregado: "Entregado",
  anulado: "Anulado",
};

export const ORDEN_ESTADOS: Estado[] = [
  "registrado",
  "en_proceso",
  "observado",
  "listo",
  "en_transito",
  "entregado",
  "anulado",
];

export const LUGARES: Record<LugarEntrega, string> = {
  tienda: "En tienda",
  taller: "En taller",
  domicilio: "A domicilio",
  agencia: "Agencia",
};

/** Dónde se recoge un pedido "En tienda" o "En taller". */
export const DIRECCIONES_RECOJO: Partial<Record<LugarEntrega, string>> = {
  tienda: "Prolongación Andahuaylas 1580, La Victoria",
  taller: "Av. Isabel La Católica 753 Interior 148, La Victoria",
};

export const UBICACIONES: Record<Ubicacion, string> = {
  tienda: "En tienda",
  taller: "En taller",
  agencia: "En agencia",
};

export const PAGOS: Record<TipoPago, string> = {
  contado: "Al contado",
  a_cuenta: "A cuenta",
  credito: "Al crédito",
};

export const METODOS: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  yape_plin: "Yape / Plin",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

/** Cómo se llama cada archivo en pantalla. La sigla vive en la base. */
export const ADJUNTOS: Record<TipoAdjunto, string> = {
  diseno: "Diseño",
  factura: "Factura",
  guia: "Guía de remisión",
  foto_entrega: "Foto de entrega",
};

export const DOCUMENTOS: Record<TipoDocumento, string> = {
  DNI: "DNI",
  CE: "Carné de extranjería",
};

export const PLAZOS: PlazoCredito[] = [1, 7, 15, 30, 90];

/* Los trabajadores del taller ya no son una constante: `responsable_id` es una FK a
   la tabla `trabajadores`, así que salen de la base con su uuid
   (`lib/catalogos-servidor.ts`). Lo mismo el ubigeo. */

/* ── Roles y permisos ── */

export interface PermisosRol {
  nombre: string;
  descripcion: string;
  /**
   * Los filtros de alcance que el rol puede elegir en `/pedidos`. El primero es
   * con el que abre. Con uno solo, no se ofrece selector.
   */
  alcances: Alcance[];
  /** Qué pedidos le tocan al rol. Ningún filtro sale de aquí. */
  base: (p: Pedido) => boolean;
  /** El nombre del cliente. Lo ven los tres roles: el taller atiende llamadas
   *  por el pedido y con el código solo no sabe de cuál le hablan. */
  verCliente: boolean;
  /**
   * El teléfono del cliente lo leen quienes coordinan la entrega. Corregirlo va
   * con `editarTodo`, así que solo Administración lo escribe.
   */
  verTelefonoCliente: boolean;
  verMontos: boolean;
  verEnvioCompleto: boolean;
  verAuditoria: boolean;
  crearPedido: boolean;
  editarTodo: boolean;
  editarUbicacion: boolean;
  asignarResponsable: boolean;
  /** Corregir los datos de la agencia y de quien recoge en un envío a provincia. */
  editarEnvio: boolean;
  /**
   * Si puede mover el estado de este pedido. Ventas solo los de tienda (se
   * entregan o están en tienda). Como `validar_escritura_por_rol()` en la base.
   */
  moverEstado: (p: Pedido) => boolean;
  /** Emitir en Odoo la factura o boleta de un pedido. Como `anotar_factura_de_pedido()` en la base. */
  emitirComprobantes: boolean;
  /** Emitir la guía de remisión electrónica. Como las políticas de `guias_remision`. */
  emitirGuias: boolean;
  /** Subir y borrar los archivos del pedido. Es la misma condición que impone la
   *  política `adjuntos_storage_escritura`: el taller lee planos, no los cambia. */
  adjuntarArchivos: boolean;
  /** Chatear con el agente de cotizaciones (Quote Agent API) en `/cotizaciones/asistente`. */
  usarAgenteCotizacion: boolean;
  /** Registrar y ver las cotizaciones del sistema en `/cotizaciones`. Cada una se crea también en Odoo. */
  gestionarCotizaciones: boolean;
  /** Ver el dashboard de ventas, cobranza y cumplimiento en `/metricas`. */
  verMetricas: boolean;
  /** Cambiar los precios de corte y el catálogo de planchas en `/configuracion`. */
  configurar: boolean;
  /** Ver el stock de cada almacén y los sobrantes en `/almacen`. */
  verAlmacen: boolean;
  /**
   * Ingresar stock (compras y ajustes), crear planchas y accesorios, registrar
   * sobrantes a mano y administrar los almacenes. La misma condición que
   * `gestiona_stock()` en la base.
   */
  gestionarStock: boolean;
  /** Ver los precios de venta del almacén y descargar la lista de precios. */
  verPrecios: boolean;
  /** Cambiar el precio de venta de planchas, accesorios y sobrantes. */
  editarPrecios: boolean;
  /**
   * Registrar pre-compras, confirmarlas (orden de compra en Odoo), cargar sus
   * gastos y liquidar el costo en `/compras`. Como `gestiona_compras()` en la base.
   */
  gestionarCompras: boolean;
  /** Ver costos, márgenes y precios sugeridos en `/costos-precios`, y fijar los márgenes. */
  verCostos: boolean;
  /** Recibir una transferencia en camino: lo hace quien trabaja en el almacén de destino. */
  recibirTransferencias: boolean;
  /**
   * Cerrar los casos de stock (bajas reportadas y diferencias de conteo) con una
   * razón, aplicándolos en Odoo o descartándolos. Como `cerrar_caso()` en la base.
   */
  cerrarCasos: boolean;
  /** Hablar con el equipo en `/chat`: General, canales, directos y el chat de cada pedido. */
  usarChat: boolean;
  /** Diseñar piezas con el motor CAD (chat, render 3D y exportación DXF/STEP) en `/disenos`. */
  usarCad: boolean;
  /**
   * Probar y alimentar el agente de ventas de WhatsApp en `/agente-whatsapp`:
   * su base de conocimiento (catálogos, fichas, fotos) y sus ajustes.
   */
  usarAgenteWhatsapp: boolean;
  /**
   * Campañas de marketing por WhatsApp en `/marketing`: contactos, plantillas
   * aprobadas por Meta y envíos masivos. Solo Administración.
   */
  usarMarketing: boolean;
  /**
   * Atender las conversaciones del agente de WhatsApp en `/conversaciones`: ver las
   * que necesitan a un humano, responder como asesor, devolverlas al agente o
   * cerrarlas. Como `atiende_conversaciones()` en la base.
   */
  atenderConversaciones: boolean;
  /**
   * Consultar la biblioteca de procesos y puestos en `/procesos` (mapa de procesos,
   * procedimientos, RACI, fichas de puesto). Es de lectura y la ven todos: es el
   * manual de la empresa.
   */
  verProcesos: boolean;
}

export const ROLES: Record<Rol, PermisosRol> = {
  administracion: {
    nombre: "Administración",
    descripcion: "CRUD completo de los pedidos",
    alcances: ["todos", "mios", "taller", "tienda", "logistica"],
    base: () => true,
    verCliente: true,
    verTelefonoCliente: true,
    verMontos: true,
    verEnvioCompleto: true,
    verAuditoria: true,
    crearPedido: true,
    editarTodo: true,
    editarUbicacion: true,
    asignarResponsable: true,
    editarEnvio: true,
    moverEstado: () => true,
    emitirComprobantes: true,
    emitirGuias: true,
    adjuntarArchivos: true,
    usarAgenteCotizacion: true,
    gestionarCotizaciones: true,
    verMetricas: true,
    configurar: true,
    verAlmacen: true,
    gestionarStock: true,
    verPrecios: true,
    editarPrecios: true,
    gestionarCompras: true,
    verCostos: true,
    recibirTransferencias: true,
    cerrarCasos: true,
    usarChat: true,
    usarCad: true,
    usarAgenteWhatsapp: true,
    usarMarketing: true,
    atenderConversaciones: true,
    verProcesos: true,
  },
  logistica: {
    nombre: "Logística",
    descripcion:
      "Ve el pedido completo · edita estado, ubicación y responsable",
    alcances: ["logistica", "taller", "todos"],
    base: (p) => ALCANCES.logistica.filtro(p) || ALCANCES.taller.filtro(p),
    verCliente: true,
    verTelefonoCliente: true,
    verMontos: false,
    verEnvioCompleto: true,
    verAuditoria: false,
    crearPedido: false,
    editarTodo: false,
    editarUbicacion: true,
    asignarResponsable: true,
    editarEnvio: true,
    moverEstado: () => true,
    emitirComprobantes: false,
    emitirGuias: true,
    adjuntarArchivos: true,
    usarAgenteCotizacion: false,
    gestionarCotizaciones: false,
    verMetricas: false,
    configurar: false,
    verAlmacen: true,
    gestionarStock: true,
    verPrecios: true,
    editarPrecios: false,
    gestionarCompras: true,
    verCostos: false,
    recibirTransferencias: true,
    cerrarCasos: false,
    usarChat: true,
    usarCad: true,
    usarAgenteWhatsapp: false,
    usarMarketing: false,
    atenderConversaciones: false,
    verProcesos: true,
  },
  operaciones: {
    nombre: "Operaciones",
    descripcion:
      "Ve el cliente y los datos de producción · solo edita el estado",
    alcances: ["taller"],
    base: (p) => ALCANCES.taller.filtro(p),
    verCliente: true,
    verTelefonoCliente: false,
    verMontos: false,
    verEnvioCompleto: false,
    verAuditoria: false,
    crearPedido: false,
    editarTodo: false,
    editarUbicacion: false,
    asignarResponsable: false,
    editarEnvio: false,
    moverEstado: () => true,
    emitirComprobantes: false,
    emitirGuias: false,
    adjuntarArchivos: false,
    usarAgenteCotizacion: false,
    gestionarCotizaciones: false,
    verMetricas: false,
    configurar: false,
    verAlmacen: true,
    gestionarStock: false,
    verPrecios: false,
    editarPrecios: false,
    gestionarCompras: false,
    verCostos: false,
    recibirTransferencias: true,
    cerrarCasos: false,
    usarChat: true,
    usarCad: true,
    usarAgenteWhatsapp: false,
    usarMarketing: false,
    atenderConversaciones: false,
    verProcesos: true,
  },
  ventas: {
    nombre: "Ventas",
    descripcion:
      "Cotiza y registra pedidos · mueve el estado de los de tienda · ve montos y pagos · emite facturas y guías · solo lee productos, stock y precios · sin métricas ni configuración",
    // Abre en los pedidos que registró; "tienda" para los que puede mover; "todos"
    // para consultar el estado de cualquiera.
    alcances: ["mios", "tienda", "todos"],
    base: () => true,
    verCliente: true,
    verTelefonoCliente: true,
    verMontos: true,
    verEnvioCompleto: true,
    verAuditoria: false,
    crearPedido: true,
    editarTodo: false,
    editarUbicacion: false,
    asignarResponsable: false,
    editarEnvio: false,
    moverEstado: (p) => ALCANCES.tienda.filtro(p),
    emitirComprobantes: true,
    emitirGuias: true,
    adjuntarArchivos: false,
    usarAgenteCotizacion: true,
    gestionarCotizaciones: true,
    verMetricas: false,
    configurar: false,
    verAlmacen: true,
    gestionarStock: false,
    verPrecios: true,
    editarPrecios: false,
    gestionarCompras: false,
    verCostos: false,
    recibirTransferencias: false,
    cerrarCasos: false,
    usarChat: true,
    usarCad: true,
    usarAgenteWhatsapp: false,
    usarMarketing: false,
    atenderConversaciones: true,
    verProcesos: true,
  },
};

/* ── Máquina de estados ──
   Las mismas transiciones que valida el trigger en Postgres. */

export function transicionesValidas(p: Pedido): Estado[] {
  if (p.estado === "entregado" || p.estado === "anulado") return [];
  switch (p.estado) {
    case "registrado":
      // Una nota de venta es una venta rápida: puede entregarse de una vez.
      return p.tipoDocumentoVenta === "nota_venta"
        ? ["en_proceso", "entregado", "anulado"]
        : ["en_proceso", "anulado"];
    case "en_proceso":
      return ["listo", "observado", "anulado"];
    case "observado":
      return ["en_proceso", "anulado"];
    case "listo":
      return p.esProvincia
        ? ["en_transito", "anulado"]
        : ["entregado", "anulado"];
    case "en_transito":
      return ["entregado", "anulado"];
    default:
      return [];
  }
}

export function pasosDelFlujo(esProvincia: boolean): Estado[] {
  return esProvincia
    ? ["registrado", "en_proceso", "listo", "en_transito", "entregado"]
    : ["registrado", "en_proceso", "listo", "entregado"];
}

export const requiereMotivo = (e: Estado) =>
  e === "anulado" || e === "observado";
/** Al entregar, Administración puede anotar el comprobante. Es opcional. */
export const ofreceComprobante = (e: Estado) => e === "entregado";

/* ── Derivados ── */

export const saldoDe = (p: Pedido) => p.montoTotal - p.montoPagado;
export const estaPagado = (p: Pedido) => saldoDe(p) <= 0;
export const esTerminal = (e: Estado) => e === "entregado" || e === "anulado";

/**
 * `F` factura y `B` boleta son la numeración de la SUNAT; `P` proforma y `NV` nota
 * de venta son comprobantes internos. El prefijo del número es la única fuente: no
 * hay columna de tipo que pueda contradecirlo.
 */
export const tipoComprobante = (n: string) =>
  n.startsWith("NV")
    ? "nota_venta"
    : n.startsWith("P")
      ? "proforma"
      : n.startsWith("B")
        ? "boleta"
        : "factura";

const ETIQUETA_COMPROBANTE: Record<
  ReturnType<typeof tipoComprobante>,
  string
> = {
  factura: "Factura",
  boleta: "Boleta",
  proforma: "Proforma",
  nota_venta: "Nota de venta",
};

/** `Boleta B001-004512`, para mostrar el número con su tipo. */
export const etiquetaComprobante = (n: string) =>
  `${ETIQUETA_COMPROBANTE[tipoComprobante(n)]} ${n}`;

/**
 * Los tipos de un pedido, deducidos de sus líneas: un corte láser es CL, uno
 * manual CM, un producto terminado PT y un producto de Odoo tal cual SP. Nadie
 * los elige: el pedido es lo que dicen sus líneas. (AC solo existe en pedidos
 * anteriores, cuando se marcaba a mano.)
 */
export function tiposDeLineas(
  lineas: {
    corte?: { modalidad: string } | null;
    terminado?: unknown | null;
  }[],
): TipoPedido[] {
  const tipos = new Set<TipoPedido>();
  for (const l of lineas) {
    if (l.corte) tipos.add(l.corte.modalidad === "manual" ? "CM" : "CL");
    else if (l.terminado) tipos.add("PT");
    else tipos.add("SP");
  }
  return (Object.keys(TIPOS) as TipoPedido[]).filter((t) => tipos.has(t));
}

export const etiquetaTipos = (tipos: TipoPedido[]) =>
  tipos.map((t) => TIPOS[t]).join(" · ");

/** Media plancha se corta; media caja no existe. */
export const admiteDecimales = (tipos: TipoPedido[]) => tipos.includes("SP");
export const unidadDe = (tipos: TipoPedido[]) =>
  admiteDecimales(tipos) ? "planchas" : "unidades";

/** Un pedido cerrado tiene una de las dos fechas, nunca las dos. */
export const fechaCierreDe = (p: Pedido) =>
  p.fechaEntrega ?? p.fechaAnulacion ?? null;

/**
 * Suma días a una fecha ISO. Se construye y se lee en hora local: pasar por UTC
 * corre la fecha un día en la mitad de los husos horarios.
 */
export function sumarDias(iso: string, dias: number) {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  d.setDate(d.getDate() + dias);
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mes}-${dia}`;
}

/** Fecha en la que vence el crédito, contada desde que se registró el pedido. */
export function venceCreditoEl(p: Pedido): string | null {
  if (p.tipoPago !== "credito" || !p.plazoCredito) return null;
  return sumarDias(p.fechaCreacion, p.plazoCredito);
}

/* ── Vista de pedidos ──
   Una sola pantalla, `/pedidos`, con un filtro de alcance. Los cerrados conviven
   con los activos: el orden los deja al final y la lista va paginada. */

/** La única vista de pedidos. Raíz, login y guardas de permisos mandan aquí. */
export const RUTA_PEDIDOS = "/pedidos";

export interface ConfigAlcance {
  titulo: string;
  /** Para la barra del celular y los chips, donde no cabe el título. */
  corto: string;
  descripcion: string;
  filtro: (p: Pedido) => boolean;
}

export const ALCANCES: Record<Alcance, ConfigAlcance> = {
  todos: {
    titulo: "Todos los pedidos",
    corto: "Todos",
    descripcion: "Todos los pedidos que puedes ver",
    filtro: () => true,
  },
  mios: {
    titulo: "Mis pedidos",
    corto: "Míos",
    descripcion: "Los pedidos que registraste tú",
    filtro: (p) => p.creadoPorMi,
  },
  taller: {
    titulo: "Taller",
    corto: "Taller",
    descripcion: "Pedidos que se producen o están en el taller",
    filtro: (p) => p.entrega === "taller" || p.ubicacion === "taller",
  },
  tienda: {
    titulo: "Tienda",
    corto: "Tienda",
    descripcion: "Pedidos que se entregan o están en tienda",
    filtro: (p) => p.entrega === "tienda" || p.ubicacion === "tienda",
  },
  logistica: {
    titulo: "Logística",
    corto: "Logística",
    descripcion: "Pedidos que van a provincia",
    filtro: (p) => p.esProvincia,
  },
};

export const esAlcance = (v: unknown): v is Alcance =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(ALCANCES, v);

/** El alcance pedido si el rol lo tiene; si no, con el que abre el rol. */
export const alcanceDe = (permisos: PermisosRol, pedido: unknown): Alcance =>
  esAlcance(pedido) && permisos.alcances.includes(pedido)
    ? pedido
    : permisos.alcances[0];

/** La URL de la vista con un alcance; el inicial del rol no lleva parámetro. */
export const rutaAlcance = (permisos: PermisosRol, a: Alcance) =>
  a === permisos.alcances[0] ? RUTA_PEDIDOS : `${RUTA_PEDIDOS}?ver=${a}`;

/** El detalle puede volver al alcance desde el que se abrió. */
export const rutaDetalleDesdeLista = (codigo: string, desde?: Alcance) =>
  `${RUTA_PEDIDOS}/${codigo}${desde ? `?desde=${desde}` : ""}`;

/* ── Vistas del menú ──
   Las pantallas que, además de Pedidos, cuelgan del menú. Están aquí, y no
   escritas en el JSX de la navegación, porque las leen tres sitios: la barra
   lateral, el menú del celular y el buscador (⌘K). El icono no viene aquí: este
   archivo es el modelo, no la pantalla. */

/**
 * `principal` va junto a Pedidos, sin título: es el trabajo del día. Los demás
 * llevan su título y solo se pintan si al rol le toca alguna de sus vistas.
 */
export type GrupoNav = "principal" | "taller" | "gestion";

export const GRUPOS_NAV: { id: GrupoNav; titulo: string | null }[] = [
  { id: "principal", titulo: null },
  { id: "taller", titulo: "Taller" },
  { id: "gestion", titulo: "Gestión" },
];

export interface ConfigHerramienta {
  titulo: string;
  href: string;
  /** El permiso del rol que la habilita. */
  permiso: keyof PermisosRol;
  grupo: GrupoNav;
}

export const HERRAMIENTAS: ConfigHerramienta[] = [
  {
    titulo: "Cotizaciones",
    href: "/cotizaciones",
    permiso: "gestionarCotizaciones",
    grupo: "principal",
  },
  { titulo: "Chat", href: "/chat", permiso: "usarChat", grupo: "principal" },
  {
    titulo: "Conversaciones",
    href: "/conversaciones",
    permiso: "atenderConversaciones",
    grupo: "principal",
  },
  { titulo: "Procesos", href: "/procesos", permiso: "verProcesos", grupo: "principal" },
  { titulo: "Diseños", href: "/disenos", permiso: "usarCad", grupo: "taller" },
  {
    titulo: "Almacén",
    href: "/almacen",
    permiso: "verAlmacen",
    grupo: "taller",
  },
  {
    titulo: "Compras",
    href: "/compras",
    permiso: "gestionarCompras",
    grupo: "gestion",
  },
  {
    titulo: "Costos y precios",
    href: "/costos-precios",
    permiso: "verCostos",
    grupo: "gestion",
  },
  {
    titulo: "Métricas",
    href: "/metricas",
    permiso: "verMetricas",
    grupo: "gestion",
  },
  {
    titulo: "Agente de WhatsApp",
    href: "/agente-whatsapp",
    permiso: "usarAgenteWhatsapp",
    grupo: "gestion",
  },
  {
    titulo: "Marketing WhatsApp",
    href: "/marketing",
    permiso: "usarMarketing",
    grupo: "gestion",
  },
  {
    titulo: "Configuración",
    href: "/configuracion",
    permiso: "configurar",
    grupo: "gestion",
  },
];

export const herramientasDe = (permisos: PermisosRol) =>
  HERRAMIENTAS.filter((h) => permisos[h.permiso] === true);

/** Las vistas del rol, por grupo y sin grupos vacíos. `excluir` quita rutas ya pintadas en otro sitio. */
export const gruposDe = (permisos: PermisosRol, excluir: string[] = []) => {
  const vistas = herramientasDe(permisos).filter(
    (h) => !excluir.includes(h.href),
  );
  return GRUPOS_NAV.map((g) => ({
    ...g,
    vistas: vistas.filter((h) => h.grupo === g.id),
  })).filter((g) => g.vistas.length > 0);
};
