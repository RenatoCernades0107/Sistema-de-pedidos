/**
 * Marketing por WhatsApp (liquidación de policarbonato PC011 / PC015).
 *
 * Contrato compartido entre la base de datos (`supabase/migrations/*_marketing_whatsapp.sql`),
 * la audiencia de Odoo (`lib/odoo/marketing.ts`), el envío por Kapso
 * (`lib/marketing/kapso.ts`, `lib/marketing/campanas-servidor.ts`) y la vista `/marketing`.
 */

export type Resultado<T> = { ok: true; data: T } | { ok: false; error: string };

/* ── Contactos ─────────────────────────────────────────────────────────────── */

export const TIPOS_CONTACTO = ["cliente_pc", "prospecto_b2b", "recicladora"] as const;
export type TipoContacto = (typeof TIPOS_CONTACTO)[number];

export const ETIQUETA_TIPO_CONTACTO: Record<TipoContacto, string> = {
  cliente_pc: "Cliente de policarbonato",
  prospecto_b2b: "Prospecto B2B",
  recicladora: "Recicladora",
};

export type OrigenContacto = "odoo" | "manual";

/** El rubro del contacto, para dirigirle campañas sobre sus aplicaciones (migración 20270202000100). */
export const SEGMENTOS = [
  "publicidad_letreros",
  "imprenta_encuadernacion",
  "embalaje_industria",
  "construccion_arquitectura",
  "exhibicion_retail",
  "revendedor",
  "taller_fabricacion",
  "otro",
] as const;
export type Segmento = (typeof SEGMENTOS)[number];

export const ETIQUETA_SEGMENTO: Record<Segmento, string> = {
  publicidad_letreros: "Publicidad y letreros",
  imprenta_encuadernacion: "Imprenta y encuadernación",
  embalaje_industria: "Embalaje e industria",
  construccion_arquitectura: "Construcción y arquitectura",
  exhibicion_retail: "Exhibición y retail",
  revendedor: "Revendedor / distribuidor",
  taller_fabricacion: "Taller de corte y fabricación",
  otro: "Otro / sin clasificar",
};

/** Qué cubre cada segmento: lo lee el modelo al clasificar. */
export const DESCRIPCION_SEGMENTO: Record<Segmento, string> = {
  publicidad_letreros: "agencias de publicidad, letreros luminosos, señalética, rotulación, gigantografías, merchandising",
  imprenta_encuadernacion: "imprentas, encuadernación y anillados, gráficas, copisterías, papelería, serigrafía",
  embalaje_industria: "empaques y embalaje, separadores, fábricas, manufactura, mantenimiento industrial, guardas de máquinas",
  construccion_arquitectura: "constructoras, arquitectura, techos, coberturas, tragaluces, mamparas, vidriería, carpintería metálica, drywall",
  exhibicion_retail: "displays, exhibidores, vitrinas, stands, tiendas, decoración de interiores, mobiliario comercial",
  revendedor: "distribuidores o comercializadores de plásticos, ferreterías y otros que revenden planchas",
  taller_fabricacion: "talleres de corte láser o CNC, fabricación a medida en acrílico o plástico, termoformado, maquetas",
  otro: "no encaja claramente en ningún segmento o no hay información suficiente",
};

export const ESTADOS_CLASIFICACION = ["sin_analizar", "sugerido", "confirmado", "error"] as const;
export type EstadoClasificacion = (typeof ESTADOS_CLASIFICACION)[number];

export const ETIQUETA_ESTADO_CLASIFICACION: Record<EstadoClasificacion, string> = {
  sin_analizar: "Sin analizar",
  sugerido: "Por revisar",
  confirmado: "Confirmado",
  error: "Error al analizar",
};

/** Algo que se leyó para clasificar (un resultado de Google, la web). */
export type FuenteClasificacion = { titulo: string; url: string };

export type ContactoMarketing = {
  id: string;
  nombre: string;
  empresa: string | null;
  /** Solo dígitos con código de país (`51…`), como `telefonoWhatsApp()`. `null` = falta completarlo. */
  telefono: string | null;
  origen: OrigenContacto;
  tipo: TipoContacto;
  odooPartnerId: number | null;
  /** ISO date (YYYY-MM-DD) de la última venta confirmada de policarbonato. */
  ultimaCompraPc: string | null;
  /** Unidades de policarbonato compradas en total (ventas confirmadas). */
  unidadesPc: number | null;
  notas: string | null;
  noContactar: boolean;
  creadoEn: string;
  ruc: string | null;
  email: string | null;
  sitioWeb: string | null;
  ciudad: string | null;
  facebook: string | null;
  instagram: string | null;
  tiktok: string | null;
  segmento: Segmento | null;
  clasificacionEstado: EstadoClasificacion;
  /** A qué se dedica, en una o dos frases. */
  clasificacionResumen: string | null;
  /** 0..1: qué tan seguro está el modelo (de la empresa y del segmento). */
  clasificacionConfianza: number | null;
  clasificacionFuentes: FuenteClasificacion[];
  clasificacionError: string | null;
  clasificadoEn: string | null;
};

/** Lo que una persona revisa y confirma de una clasificación. */
export type EntradaConfirmacion = {
  id: string;
  segmento: Segmento;
  sitioWeb?: string | null;
  facebook?: string | null;
  instagram?: string | null;
  tiktok?: string | null;
};

/** Lo que devuelve la lectura de Odoo, antes de guardarse. */
export type ClienteOdooPc = {
  partnerId: number;
  nombre: string;
  empresa: string | null;
  /** Normalizado con `telefonoWhatsApp()`; `null` si no hay número válido. */
  telefono: string | null;
  /** RUC de la empresa (o del contacto), si Odoo lo tiene. */
  ruc: string | null;
  email: string | null;
  sitioWeb: string | null;
  ciudad: string | null;
  ultimaCompra: string | null;
  unidades: number;
  /** Códigos de producto comprados (p.ej. ["PC011", "PC015"]). */
  productos: string[];
};

export type ResumenImportacion = {
  encontrados: number;
  conTelefono: number;
  conCorreo: number;
  nuevos: number;
  actualizados: number;
};

export type EntradaContactoManual = {
  id?: string;
  nombre: string;
  empresa?: string | null;
  telefono?: string | null;
  email?: string | null;
  tipo: TipoContacto;
  notas?: string | null;
  noContactar?: boolean;
};

/* ── Plantillas ────────────────────────────────────────────────────────────── */

export type EstadoPlantilla = "BORRADOR" | "PENDING" | "APPROVED" | "REJECTED";
export type HeaderPlantilla = "NONE" | "IMAGE" | "VIDEO";

export type PlantillaMarketing = {
  id: string;
  /** Nombre en Meta: minúsculas, números y guion bajo. */
  nombre: string;
  idioma: string; // "es"
  cuerpo: string; // usa {{nombre}} (parámetro con nombre)
  pie: string | null;
  headerTipo: HeaderPlantilla;
  /** Ruta en el bucket `marketing` de Supabase Storage. */
  mediaPath: string | null;
  kapsoTemplateId: string | null;
  estado: EstadoPlantilla;
  motivoRechazo: string | null;
  creadoEn: string;
};

export type EntradaPlantilla = {
  nombre: string;
  cuerpo: string;
  pie?: string | null;
  headerTipo: HeaderPlantilla;
  mediaPath?: string | null;
};

export const PIE_BAJA = "Responde BAJA si no deseas recibir más ofertas.";
export const PALABRAS_BAJA = ["baja", "stop", "no molestar", "no me escriban"];

export const PLANTILLAS_SUGERIDAS: EntradaPlantilla[] = [
  {
    nombre: "liquidacion_pc_clientes",
    headerTipo: "VIDEO",
    pie: PIE_BAJA,
    cuerpo:
      "Hola {{nombre}}, somos Plexiacril. Estamos liquidando policarbonato sólido de 0,6 y 0,8 mm de " +
      "segunda selección, con observaciones en el protector o acabado según lote. Tenemos precio especial " +
      "por volumen desde 20 planchas y muestras para validar su aplicación. ¿Trabajan con láminas delgadas? " +
      "Podemos enviar fotos, ficha del lote y cotización.",
  },
  {
    nombre: "cotizacion_reciclaje_pc",
    headerTipo: "IMAGE",
    pie: PIE_BAJA,
    cuerpo:
      "Hola {{nombre}}, somos Plexiacril (Lima). Tenemos un lote de policarbonato (PC) de 0,6 y 0,8 mm, " +
      "transparente, parte con film protector adherido. Queremos cotizar su compra por kilogramo: " +
      "¿reciben PC con film adherido? ¿Cuál es el precio por kg, el mínimo de retiro y si incluye recojo? " +
      "¿Entregan constancia de pesaje y recepción? Podemos enviar fotos y peso estimado.",
  },
];

/* ── Campañas y envíos ─────────────────────────────────────────────────────── */

export type EstadoCampana = "borrador" | "enviando" | "terminada";

export type CampanaMarketing = {
  id: string;
  nombre: string;
  plantillaId: string;
  audiencia: TipoContacto[];
  /** Vacío = todos; si no, solo contactos confirmados de esos segmentos. */
  segmentos: Segmento[];
  estado: EstadoCampana;
  creadoEn: string;
};

export const ESTADOS_ENVIO = ["pendiente", "enviado", "entregado", "leido", "respondio", "fallo"] as const;
export type EstadoEnvio = (typeof ESTADOS_ENVIO)[number];

/** Orden de avance: un estado nunca retrocede (p.ej. `leido` no vuelve a `entregado`). */
export const RANGO_ESTADO_ENVIO: Record<EstadoEnvio, number> = {
  pendiente: 0,
  fallo: 1,
  enviado: 2,
  entregado: 3,
  leido: 4,
  respondio: 5,
};

export type EnvioMarketing = {
  id: string;
  campanaId: string;
  contactoId: string;
  contactoNombre: string;
  telefono: string;
  wamid: string | null;
  estado: EstadoEnvio;
  error: string | null;
  actualizadoEn: string;
};

export type ResumenCampana = Record<EstadoEnvio, number> & { total: number };

/** Evento de estado de un mensaje saliente, leído del webhook de Kapso. */
export type EventoEstadoMensaje = {
  wamid: string;
  estado: "entregado" | "leido" | "fallo" | "enviado";
  error: string | null;
};

/** No volver a escribir a un contacto que ya recibió una campaña hace menos de esto. */
export const DIAS_ENTRE_CAMPANAS = 7;
/** Meta del plan (día 7): contactos únicos. */
export const META_CONTACTOS_DIA_7 = 60;

/** Para el webhook: ¿el texto pide no recibir más mensajes? */
export function pideBaja(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = texto.trim().toLowerCase();
  return PALABRAS_BAJA.some((p) => t === p || t.startsWith(`${p} `) || t.startsWith(`${p}.`));
}

/** Sube un estado solo si avanza. */
export function avanzarEstado(actual: EstadoEnvio, nuevo: EstadoEnvio): EstadoEnvio {
  return RANGO_ESTADO_ENVIO[nuevo] > RANGO_ESTADO_ENVIO[actual] ? nuevo : actual;
}
