/**
 * Campañas de marketing por WhatsApp: crear, contar la audiencia, lanzar y
 * enviar (una plantilla aprobada por contacto, ~1 por segundo).
 *
 * El envío es reanudable: lanzar deja un envío `pendiente` por contacto elegible
 * (uno por campaña y contacto, sin duplicar) y `procesarPendientesCampana` los va
 * mandando. Si la función se corta, se vuelve a llamar y sigue donde quedó. Para
 * no esperar en la acción del servidor:
 *
 *   const r = await lanzarCampana(id, { procesar: false });
 *   if (r.ok) after(() => procesarPendientesCampana(id));
 *
 * Con la sesión de quien llama (RLS: solo administración).
 */

import { dePlantilla, dbMarketing, urlFirmadaMedia, type FilaPlantilla } from "./plantillas-servidor";
import { enviarPlantillaKapso } from "./kapso";
import { desdeRecientes, filtrarElegibles, filtrarPorSegmento, type ConteoAudiencia } from "./campanas";
import { resumenPorContacto } from "./seguimiento";
import {
  TIPOS_CONTACTO,
  type CampanaMarketing,
  type EnvioMarketing,
  type EstadoCampana,
  type EstadoEnvio,
  type PasoCampana,
  type PlantillaMarketing,
  type ResumenCampana,
  type Resultado,
  type Segmento,
  type TipoContacto,
  SEGMENTOS,
} from "./tipos";

export {
  componentesEnvio,
  componentesPlantilla,
  filtrarElegibles,
  nombreParaSaludo,
  resumenDeEstados,
  validarPlantilla,
} from "./campanas";

const log = (...args: unknown[]) => console.error("[marketing]", ...args);
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Entre un envío y el siguiente. En un objeto para que las pruebas no esperen. */
export const ritmoEnvio = {
  ms: 1000,
  dormir: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
};
/** Marca de "lo está enviando alguien" en `error` de un envío pendiente. */
const RECLAMO = "__enviando";
/** Un reclamo más viejo que esto se da por muerto (la función se cortó). */
const RECLAMO_VENCE_MS = 5 * 60_000;
/** Lo que dura el enlace firmado del archivo de la cabecera; se renueva antes. */
const VIDA_ENLACE_S = 3600;

type FilaCampana = {
  id: string;
  nombre: string;
  plantilla_id: string;
  audiencia: string[] | null;
  segmentos: string[] | null;
  estado: string;
  created_at: string;
};

const deCampana = (f: FilaCampana): CampanaMarketing => ({
  id: f.id,
  nombre: f.nombre,
  plantillaId: f.plantilla_id,
  audiencia: (f.audiencia ?? []).filter((t): t is TipoContacto => (TIPOS_CONTACTO as readonly string[]).includes(t)),
  segmentos: (f.segmentos ?? []).filter((s): s is Segmento => (SEGMENTOS as readonly string[]).includes(s)),
  estado: f.estado as EstadoCampana,
  creadoEn: f.created_at,
});

export async function listarCampanas(): Promise<CampanaMarketing[]> {
  const db = await dbMarketing();
  const { data, error } = await db.from("marketing_campanas").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer las campañas: ${error.message}`);
  return ((data ?? []) as FilaCampana[]).map(deCampana);
}

export async function leerCampana(id: string): Promise<CampanaMarketing | null> {
  const db = await dbMarketing();
  const { data, error } = await db.from("marketing_campanas").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`No se pudo leer la campaña: ${error.message}`);
  return data ? deCampana(data as FilaCampana) : null;
}

type FilaPaso = { paso: number; plantilla_id: string; dias_espera: number };

/** Los recordatorios de la campaña (paso 2 en adelante), en orden. */
export async function pasosDeCampana(id: string): Promise<PasoCampana[]> {
  const db = await dbMarketing();
  const { data, error } = await db
    .from("marketing_campana_pasos")
    .select("paso, plantilla_id, dias_espera")
    .eq("campana_id", id)
    .order("paso");
  if (error) throw new Error(`No se pudieron leer los recordatorios: ${error.message}`);
  return ((data ?? []) as FilaPaso[]).map((f) => ({ paso: f.paso, plantillaId: f.plantilla_id, diasEspera: f.dias_espera }));
}

/** La plantilla de cada paso de la campaña (1 = la de la campaña). */
async function plantillasPorPaso(campana: CampanaMarketing): Promise<Map<number, PlantillaMarketing>> {
  const pasos = await pasosDeCampana(campana.id);
  const ids = [...new Set([campana.plantillaId, ...pasos.map((p) => p.plantillaId)])];
  const db = await dbMarketing();
  const { data, error } = await db.from("marketing_plantillas").select("*").in("id", ids);
  if (error) throw new Error(`No se pudieron leer las plantillas: ${error.message}`);
  const porId = new Map(((data ?? []) as FilaPlantilla[]).map((f) => [f.id, dePlantilla(f)]));
  const mapa = new Map<number, PlantillaMarketing>();
  const inicial = porId.get(campana.plantillaId);
  if (inicial) mapa.set(1, inicial);
  for (const p of pasos) {
    const pl = porId.get(p.plantillaId);
    if (pl) mapa.set(p.paso, pl);
  }
  return mapa;
}

export async function crearCampana({
  nombre,
  plantillaId,
  audiencia,
  segmentos = [],
}: {
  nombre: string;
  plantillaId: string;
  audiencia: TipoContacto[];
  segmentos?: Segmento[];
}): Promise<Resultado<CampanaMarketing>> {
  const n = nombre?.trim();
  if (!n) return { ok: false, error: "Ponle un nombre a la campaña." };
  const tipos = [...new Set(audiencia ?? [])].filter((t) => (TIPOS_CONTACTO as readonly string[]).includes(t));
  if (tipos.length === 0) return { ok: false, error: "Elige al menos un tipo de contacto." };
  if (!plantillaId) return { ok: false, error: "Elige una plantilla." };
  const db = await dbMarketing();
  const { data, error } = await db
    .from("marketing_campanas")
    .insert({
      nombre: n,
      plantilla_id: plantillaId,
      audiencia: tipos,
      segmentos: [...new Set(segmentos)].filter((s) => (SEGMENTOS as readonly string[]).includes(s)),
      estado: "borrador",
    })
    .select("*")
    .single();
  if (error) return { ok: false, error: `No se pudo crear la campaña: ${error.message}` };
  return { ok: true, data: deCampana(data as FilaCampana) };
}

type ContactoAudiencia = {
  id: string;
  nombre: string;
  telefono: string | null;
  noContactar: boolean;
  segmento: string | null;
  clasificacionEstado: string;
};

/**
 * Los contactos de esos tipos (y, si hay, de esos segmentos ya confirmados) y lo
 * que recibió cada uno hace poco (fuera de `excluirCampana`).
 */
async function audienciaDe(audiencia: TipoContacto[], segmentos: readonly Segmento[], excluirCampana?: string) {
  const db = await dbMarketing();
  const { data, error } = await db
    .from("marketing_contactos")
    .select("id, nombre, telefono, no_contactar, segmento, clasificacion_estado")
    .in("tipo", audiencia.length ? audiencia : ["-"])
    .order("nombre");
  if (error) throw new Error(`No se pudieron leer los contactos: ${error.message}`);
  type Fila = {
    id: string;
    nombre: string;
    telefono: string | null;
    no_contactar: boolean;
    segmento: string | null;
    clasificacion_estado: string;
  };
  const { dentro: contactos, sinConfirmar } = filtrarPorSegmento<ContactoAudiencia>(
    ((data ?? []) as Fila[]).map((c) => ({
      id: c.id,
      nombre: c.nombre,
      telefono: c.telefono,
      noContactar: c.no_contactar,
      segmento: c.segmento,
      clasificacionEstado: c.clasificacion_estado,
    })),
    segmentos,
  );

  let q = db
    .from("marketing_envios")
    .select("contacto_id, telefono")
    .gte("created_at", desdeRecientes())
    .neq("estado", "fallo");
  if (excluirCampana) q = q.neq("campana_id", excluirCampana);
  const { data: recientes, error: e2 } = await q;
  if (e2) throw new Error(`No se pudieron leer los envíos recientes: ${e2.message}`);
  const filas = (recientes ?? []) as { contacto_id: string; telefono: string }[];
  const r = filtrarElegibles(contactos, {
    contactos: filas.map((r) => r.contacto_id),
    telefonos: filas.map((r) => r.telefono),
  });
  r.conteo.sinConfirmar = sinConfirmar;
  return r;
}

export async function contarAudiencia(audiencia: TipoContacto[], segmentos: Segmento[] = []): Promise<ConteoAudiencia> {
  return (await audienciaDe(audiencia, segmentos)).conteo;
}

/**
 * Lanza la campaña: exige la plantilla aprobada, deja un envío `pendiente` por
 * contacto elegible (los que ya tenía no se duplican), la pasa a `enviando` y,
 * salvo `procesar: false`, manda los pendientes. Se puede volver a llamar.
 */
export async function lanzarCampana(
  id: string,
  { procesar = true }: { procesar?: boolean } = {},
): Promise<Resultado<{ encolados: number }>> {
  try {
    const campana = await leerCampana(id);
    if (!campana) return { ok: false, error: "No existe esa campaña." };
    if (campana.estado === "terminada") return { ok: false, error: "La campaña ya terminó." };
    const db = await dbMarketing();
    const { data: p, error: ep } = await db
      .from("marketing_plantillas")
      .select("estado")
      .eq("id", campana.plantillaId)
      .maybeSingle();
    if (ep) return { ok: false, error: `No se pudo leer la plantilla: ${ep.message}` };
    if ((p as { estado: string } | null)?.estado !== "APPROVED") {
      return { ok: false, error: "La plantilla todavía no está aprobada por Meta." };
    }

    const { elegibles } = await audienciaDe(campana.audiencia, campana.segmentos, id);
    if (elegibles.length) {
      const { error } = await db.from("marketing_envios").upsert(
        elegibles.map((c) => ({
          campana_id: id,
          contacto_id: c.id,
          telefono: c.telefono!,
          paso: 1,
          estado: "pendiente",
        })),
        { onConflict: "campana_id,contacto_id,paso", ignoreDuplicates: true },
      );
      if (error) return { ok: false, error: `No se pudieron preparar los envíos: ${error.message}` };
    }
    const { error: ee } = await db.from("marketing_campanas").update({ estado: "enviando" }).eq("id", id);
    if (ee) return { ok: false, error: `No se pudo lanzar la campaña: ${ee.message}` };

    if (procesar) await procesarPendientesCampana(id);
    return { ok: true, data: { encolados: elegibles.length } };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}

type FilaPendiente = {
  id: string;
  telefono: string;
  paso: number;
  marketing_contactos: { nombre: string; no_contactar: boolean } | null;
};

/**
 * Manda los envíos pendientes de la campaña, de a uno (~1 por segundo), hasta
 * `limite` o hasta que no quede ninguno; entonces la campaña pasa a `terminada`.
 * Nunca lanza: lo que falla queda en el envío (`fallo` + error) o en el log.
 */
export async function procesarPendientesCampana(
  id: string,
  { limite = Infinity }: { limite?: number } = {},
): Promise<{ enviados: number; fallidos: number; quedan: number }> {
  const cuenta = { enviados: 0, fallidos: 0, quedan: 0 };
  try {
    const db = await dbMarketing();
    const campana = await leerCampana(id);
    if (!campana || campana.estado !== "enviando") return cuenta;
    // La plantilla de cada paso: el 1 es la de la campaña; los demás, los recordatorios.
    const plantillas = await plantillasPorPaso(campana);

    const enlaces = new Map<number, { url: string; vence: number }>();
    const enlaceMedia = async (paso: number, plantilla: PlantillaMarketing) => {
      if (plantilla.headerTipo === "NONE" || !plantilla.mediaPath) return null;
      const enlace = enlaces.get(paso);
      if (enlace && enlace.vence >= Date.now()) return enlace.url;
      const nuevo = {
        url: await urlFirmadaMedia(plantilla.mediaPath, VIDA_ENLACE_S),
        vence: Date.now() + (VIDA_ENLACE_S - 600) * 1000,
      };
      enlaces.set(paso, nuevo);
      return nuevo.url;
    };

    let procesados = 0;
    while (procesados < limite) {
      const vencido = new Date(Date.now() - RECLAMO_VENCE_MS).toISOString();
      const { data: filas, error } = await db
        .from("marketing_envios")
        .select("id, telefono, paso, marketing_contactos(nombre, no_contactar)")
        .eq("campana_id", id)
        .eq("estado", "pendiente")
        .or(`error.is.null,actualizado_en.lt.${vencido}`)
        .order("created_at")
        .limit(20);
      if (error) throw new Error(`No se pudieron leer los pendientes: ${error.message}`);
      const lote = (filas ?? []) as unknown as FilaPendiente[];
      if (lote.length === 0) break;

      for (const f of lote) {
        if (procesados >= limite) break;
        // Reclamarlo: si otra función ya lo tomó, se salta.
        const { data: tomado } = await db
          .from("marketing_envios")
          .update({ error: RECLAMO, actualizado_en: new Date().toISOString() })
          .eq("id", f.id)
          .eq("estado", "pendiente")
          .or(`error.is.null,actualizado_en.lt.${vencido}`)
          .select("id");
        if (!tomado?.length) continue;
        procesados++;

        const plantilla = plantillas.get(f.paso);
        let cambio: { estado: EstadoEnvio; wamid?: string; error: string | null; enviado_en?: string };
        if (f.marketing_contactos?.no_contactar) {
          cambio = { estado: "fallo", error: "El contacto pidió no recibir mensajes." };
        } else if (!plantilla || plantilla.estado !== "APPROVED") {
          cambio = { estado: "fallo", error: `La plantilla del mensaje ${f.paso} no está aprobada.` };
        } else {
          try {
            const { wamid } = await enviarPlantillaKapso({
              telefono: f.telefono,
              plantilla,
              nombreContacto: f.marketing_contactos?.nombre ?? "",
              mediaLink: await enlaceMedia(f.paso, plantilla),
            });
            cambio = { estado: "enviado", wamid, error: null, enviado_en: new Date().toISOString() };
          } catch (e) {
            cambio = { estado: "fallo", error: mensaje(e).slice(0, 500) };
          }
        }
        if (cambio.estado === "enviado") cuenta.enviados++;
        else cuenta.fallidos++;
        const { error: eu } = await db
          .from("marketing_envios")
          .update({ ...cambio, actualizado_en: new Date().toISOString() })
          .eq("id", f.id)
          .eq("estado", "pendiente");
        if (eu) log("guardar envío", f.id, eu.message);
        await ritmoEnvio.dormir(ritmoEnvio.ms);
      }
    }

    const { count } = await db
      .from("marketing_envios")
      .select("id", { count: "exact", head: true })
      .eq("campana_id", id)
      .eq("estado", "pendiente");
    cuenta.quedan = count ?? 0;
    if (cuenta.quedan === 0) {
      await db.from("marketing_campanas").update({ estado: "terminada" }).eq("id", id).eq("estado", "enviando");
    }
  } catch (e) {
    log("procesar campaña", id, mensaje(e));
  }
  return cuenta;
}

type FilaEnvio = {
  id: string;
  campana_id: string;
  contacto_id: string;
  telefono: string;
  paso: number;
  enviado_en: string | null;
  wamid: string | null;
  estado: string;
  error: string | null;
  actualizado_en: string;
  marketing_contactos: { nombre: string } | null;
};

export async function enviosDeCampana(id: string): Promise<EnvioMarketing[]> {
  const db = await dbMarketing();
  const { data, error } = await db
    .from("marketing_envios")
    .select(
      "id, campana_id, contacto_id, telefono, paso, enviado_en, wamid, estado, error, actualizado_en, marketing_contactos(nombre)",
    )
    .eq("campana_id", id)
    .order("created_at");
  if (error) throw new Error(`No se pudieron leer los envíos: ${error.message}`);
  return ((data ?? []) as unknown as FilaEnvio[]).map((f) => ({
    id: f.id,
    campanaId: f.campana_id,
    contactoId: f.contacto_id,
    contactoNombre: f.marketing_contactos?.nombre ?? "",
    telefono: f.telefono,
    paso: f.paso,
    wamid: f.wamid,
    estado: f.estado as EstadoEnvio,
    error: f.error === RECLAMO ? null : f.error,
    enviadoEn: f.enviado_en,
    actualizadoEn: f.actualizado_en,
  }));
}

export async function resumenCampana(id: string): Promise<ResumenCampana> {
  const db = await dbMarketing();
  const { data, error } = await db.from("marketing_envios").select("contacto_id, estado").eq("campana_id", id);
  if (error) throw new Error(`No se pudo leer el resumen: ${error.message}`);
  // Con recordatorios un contacto tiene varios envíos: cuenta una vez.
  return resumenPorContacto(
    ((data ?? []) as { contacto_id: string; estado: string }[]).map((f) => ({ contactoId: f.contacto_id, estado: f.estado })),
  );
}
