"use server";

/**
 * Lo que se hace en /marketing (solo Administración): contactos, plantillas de
 * WhatsApp (aprobadas por Meta vía Kapso) y campañas.
 *
 * Cada acción revisa el permiso primero y valida la entrada con zod: llega del navegador.
 */

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { exigirMarketing } from "@/lib/sesion";
import {
  DIAS_ESPERA_MAX,
  ETAPAS_EMBUDO,
  MOTIVOS_PERDIDA,
  PASO_MAXIMO,
  SEGMENTOS,
  TIPOS_CONTACTO,
  type CampanaMarketing,
  type ContactoMarketing,
  type EnvioMarketing,
  type PasoCampana,
  type PlantillaMarketing,
  type Resultado,
  type TableroSeguimiento,
  type ResumenCampana,
  type ResumenImportacion,
} from "@/lib/marketing/tipos";
import { guardarContacto, importarContactosOdoo } from "@/lib/marketing/contactos-servidor";
import {
  analizarContacto,
  analizarPendientes,
  confirmarClasificacion,
  type AvanceAnalisis,
} from "@/lib/marketing/clasificar-servidor";
import { enviarAAprobacion, guardarPlantilla, sincronizarPlantillas, urlFirmadaMedia } from "@/lib/marketing/plantillas-servidor";
import {
  contarAudiencia,
  crearCampana,
  enviosDeCampana,
  lanzarCampana,
  listarCampanas,
  procesarPendientesCampana,
  resumenCampana,
} from "@/lib/marketing/campanas-servidor";
import {
  encolarRecordatorios,
  guardarPasosCampana,
  moverEtapa,
  tableroSeguimiento,
} from "@/lib/marketing/seguimiento-servidor";

const RUTA = "/marketing";

const fallo = (error: string) => ({ ok: false as const, error });
const mensajeDeError = (e: unknown) =>
  e instanceof Error && e.message ? e.message.slice(0, 300) : "Algo falló. Inténtalo de nuevo.";
const primerError = (e: z.ZodError) => e.issues[0]?.message ?? "Los datos no son válidos.";

/** Corre una función del servidor sin que un error suelto tumbe la pantalla. */
async function seguro<T>(fn: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await fn();
  } catch (e) {
    return fallo(mensajeDeError(e));
  }
}

const id = z.uuid("El registro no es válido");
const tipoContacto = z.enum(TIPOS_CONTACTO);
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "El texto es demasiado largo")
    .nullish()
    .transform((v) => (v ? v : null));

/* ── Contactos ─────────────────────────────────────────────────────────────── */

const esquemaContacto = z.object({
  id: id.optional(),
  nombre: z.string().trim().min(1, "Escribe el nombre").max(200, "El nombre es demasiado largo"),
  empresa: textoOpcional(200),
  telefono: textoOpcional(30),
  email: textoOpcional(254),
  tipo: tipoContacto,
  notas: textoOpcional(2000),
  noContactar: z.boolean().optional(),
});

export async function guardarContactoAccion(entrada: unknown): Promise<Resultado<ContactoMarketing>> {
  await exigirMarketing();
  const datos = esquemaContacto.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => guardarContacto(datos.data));
  if (r.ok) revalidatePath(RUTA);
  return r;
}

export async function importarOdooAccion(): Promise<Resultado<ResumenImportacion>> {
  await exigirMarketing();
  const r = await seguro(() => importarContactosOdoo());
  if (r.ok) revalidatePath(RUTA);
  return r;
}

/* ── Clasificación por segmento ─────────────────────────────────────────────── */

const segmento = z.enum(SEGMENTOS, "Elige un segmento");

/** Busca la web y las redes del contacto y propone su segmento (queda por revisar). */
export async function analizarContactoAccion(entrada: unknown): Promise<Resultado<ContactoMarketing>> {
  await exigirMarketing();
  const datos = id.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => analizarContacto(datos.data));
  revalidatePath(RUTA); // también si falló: el contacto queda con el error a la vista
  return r;
}

/**
 * Analiza los siguientes contactos sin analizar (unos pocos por llamada). La
 * pantalla la repite mientras queden y refresca al final, para no redibujar
 * toda la vista en cada vuelta.
 */
export async function analizarPendientesAccion(): Promise<Resultado<AvanceAnalisis>> {
  await exigirMarketing();
  return seguro(() => analizarPendientes(3));
}

const esquemaConfirmacion = z.object({
  id,
  segmento,
  sitioWeb: textoOpcional(500),
  facebook: textoOpcional(500),
  instagram: textoOpcional(500),
  tiktok: textoOpcional(500),
});

export async function confirmarClasificacionAccion(entrada: unknown): Promise<Resultado<ContactoMarketing>> {
  await exigirMarketing();
  const datos = esquemaConfirmacion.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => confirmarClasificacion(datos.data));
  if (r.ok) revalidatePath(RUTA);
  return r;
}

/* ── Plantillas ────────────────────────────────────────────────────────────── */

const esquemaPlantilla = z
  .object({
    nombre: z
      .string()
      .trim()
      .min(1, "Escribe el nombre")
      .max(512, "El nombre es demasiado largo")
      .regex(/^[a-z0-9_]+$/, "El nombre solo admite minúsculas, números y guion bajo"),
    cuerpo: z.string().trim().min(1, "Escribe el mensaje").max(1024, "El mensaje pasa de 1024 caracteres"),
    pie: textoOpcional(60),
    headerTipo: z.enum(["NONE", "IMAGE", "VIDEO"]),
    mediaPath: z
      .string()
      .trim()
      .startsWith("plantillas/", "El archivo no es válido")
      .nullish()
      .transform((v) => (v ? v : null)),
  })
  .refine((v) => v.headerTipo === "NONE" || !!v.mediaPath, "Sube la foto o el video de la cabecera.");

export async function guardarPlantillaAccion(entrada: unknown): Promise<Resultado<PlantillaMarketing>> {
  await exigirMarketing();
  const datos = esquemaPlantilla.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() =>
    guardarPlantilla({ ...datos.data, mediaPath: datos.data.headerTipo === "NONE" ? null : datos.data.mediaPath }),
  );
  if (r.ok) revalidatePath(RUTA);
  return r;
}

export async function enviarAAprobacionAccion(entrada: unknown): Promise<Resultado<PlantillaMarketing>> {
  await exigirMarketing();
  const datos = id.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => enviarAAprobacion(datos.data));
  if (r.ok) revalidatePath(RUTA);
  return r;
}

export async function sincronizarPlantillasAccion(): Promise<Resultado<{ actualizadas: number }>> {
  await exigirMarketing();
  const r = await seguro(() => sincronizarPlantillas());
  if (r.ok) revalidatePath(RUTA);
  return r;
}

/** Enlace temporal para ver la foto o el video de una plantilla (el bucket es privado). */
export async function urlMediaAccion(entrada: unknown): Promise<string | null> {
  await exigirMarketing();
  const datos = z.string().startsWith("plantillas/").safeParse(entrada);
  if (!datos.success) return null;
  try {
    return await urlFirmadaMedia(datos.data, 600);
  } catch {
    return null;
  }
}

/* ── Campañas ──────────────────────────────────────────────────────────────── */

const audiencia = z.array(tipoContacto).min(1, "Elige al menos un tipo de contacto");
const segmentos = z.array(segmento).default([]);

const esquemaCampana = z.object({
  nombre: z.string().trim().min(1, "Escribe el nombre de la campaña").max(200, "El nombre es demasiado largo"),
  plantillaId: z.uuid("Elige una plantilla aprobada"),
  audiencia,
  segmentos,
});

export async function crearCampanaAccion(entrada: unknown): Promise<Resultado<CampanaMarketing>> {
  await exigirMarketing();
  const datos = esquemaCampana.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() =>
    crearCampana({
      ...datos.data,
      audiencia: [...new Set(datos.data.audiencia)],
      segmentos: [...new Set(datos.data.segmentos)],
    }),
  );
  if (r.ok) revalidatePath(RUTA);
  return r;
}

export type ConteoAudiencia = Awaited<ReturnType<typeof contarAudiencia>>;

export async function contarAudienciaAccion(entrada: unknown): Promise<Resultado<ConteoAudiencia>> {
  await exigirMarketing();
  const datos = z.object({ audiencia, segmentos }).safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  try {
    return {
      ok: true,
      data: await contarAudiencia([...new Set(datos.data.audiencia)], [...new Set(datos.data.segmentos)]),
    };
  } catch (e) {
    return fallo(mensajeDeError(e));
  }
}

/**
 * Encola los envíos y responde enseguida; los mensajes salen después de la
 * respuesta (`after`), a ritmo de Kapso. La pantalla sigue el avance con
 * `estadoCampanaAccion`.
 */
export async function lanzarCampanaAccion(entrada: unknown): Promise<Resultado<{ encolados: number }>> {
  await exigirMarketing();
  const datos = id.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => lanzarCampana(datos.data, { procesar: false }));
  if (r.ok) {
    after(async () => {
      try {
        await procesarPendientesCampana(datos.data);
      } catch (e) {
        console.error("[marketing] procesarPendientesCampana", datos.data, e);
      }
    });
    revalidatePath(RUTA);
  }
  return r;
}

export type EstadoCampanaVista = {
  campana: CampanaMarketing | null;
  envios: EnvioMarketing[];
  resumen: ResumenCampana;
};

/** Para el sondeo de la pantalla mientras la campaña se envía. */
export async function estadoCampanaAccion(entrada: unknown): Promise<Resultado<EstadoCampanaVista>> {
  await exigirMarketing();
  const datos = id.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  try {
    const [campanas, envios, resumen] = await Promise.all([
      listarCampanas(),
      enviosDeCampana(datos.data),
      resumenCampana(datos.data),
    ]);
    return { ok: true, data: { campana: campanas.find((c) => c.id === datos.data) ?? null, envios, resumen } };
  } catch (e) {
    return fallo(mensajeDeError(e));
  }
}

/* ── Seguimiento: secuencia y embudo ───────────────────────────────────────── */

/** El tablero del embudo de una campaña. */
export async function tableroSeguimientoAccion(entrada: unknown): Promise<Resultado<TableroSeguimiento>> {
  await exigirMarketing();
  const datos = id.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  try {
    const t = await tableroSeguimiento(datos.data);
    return t ? { ok: true, data: t } : fallo("No existe esa campaña.");
  } catch (e) {
    return fallo(mensajeDeError(e));
  }
}

const esquemaPasos = z.object({
  campanaId: id,
  pasos: z
    .array(
      z.object({
        plantillaId: z.uuid("Elige una plantilla aprobada"),
        diasEspera: z.coerce
          .number()
          .int("Los días deben ser un número entero")
          .min(1, "Al menos 1 día de espera")
          .max(DIAS_ESPERA_MAX, `Como máximo ${DIAS_ESPERA_MAX} días de espera`),
      }),
    )
    .max(PASO_MAXIMO - 1, `Como máximo ${PASO_MAXIMO - 1} recordatorios`),
});

export async function guardarPasosAccion(entrada: unknown): Promise<Resultado<PasoCampana[]>> {
  await exigirMarketing();
  const datos = esquemaPasos.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => guardarPasosCampana(datos.data.campanaId, datos.data.pasos));
  if (r.ok) revalidatePath(RUTA);
  return r;
}

/** Encola los recordatorios listos y los manda después de responder, como al lanzar. */
export async function enviarRecordatoriosAccion(entrada: unknown): Promise<Resultado<{ encolados: number }>> {
  await exigirMarketing();
  const datos = id.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  const r = await seguro(() => encolarRecordatorios(datos.data));
  if (r.ok) {
    after(async () => {
      try {
        await procesarPendientesCampana(datos.data);
      } catch (e) {
        console.error("[marketing] recordatorios", datos.data, e);
      }
    });
    revalidatePath(RUTA);
  }
  return r;
}

const esquemaMovimiento = z.object({
  campanaId: id,
  contactoId: id,
  etapa: z.enum(ETAPAS_EMBUDO, "Etapa inválida"),
  motivoPerdida: z.enum(MOTIVOS_PERDIDA).nullish(),
  nota: textoOpcional(2000),
});

export async function moverEtapaAccion(entrada: unknown): Promise<Resultado<null>> {
  await exigirMarketing();
  const datos = esquemaMovimiento.safeParse(entrada);
  if (!datos.success) return fallo(primerError(datos.error));
  return seguro(() => moverEtapa(datos.data));
}
