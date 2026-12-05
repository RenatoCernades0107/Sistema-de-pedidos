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
};

/** Lo que devuelve la lectura de Odoo, antes de guardarse. */
export type ClienteOdooPc = {
  partnerId: number;
  nombre: string;
  empresa: string | null;
  /** Normalizado con `telefonoWhatsApp()`; `null` si no hay número válido. */
  telefono: string | null;
  ultimaCompra: string | null;
  unidades: number;
  /** Códigos de producto comprados (p.ej. ["PC011", "PC015"]). */
  productos: string[];
};

export type ResumenImportacion = {
  encontrados: number;
  conTelefono: number;
  nuevos: number;
  actualizados: number;
};

export type EntradaContactoManual = {
  id?: string;
  nombre: string;
  empresa?: string | null;
  telefono?: string | null;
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
