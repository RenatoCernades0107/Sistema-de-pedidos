/**
 * Seguimiento de una campaña: el tablero del embudo, los recordatorios y los
 * cambios de etapa hechos a mano. Con la sesión de quien llama (RLS: solo
 * administración). La lógica está en `seguimiento.ts`.
 *
 * Los recordatorios no salen solos: la app no tiene clave de servicio para un
 * cron, así que el tablero muestra cuántos están listos y una persona los manda
 * (`encolarRecordatorios` + `procesarPendientesCampana`, igual que al lanzar).
 */

import { dbMarketing } from "./plantillas-servidor";
import { leerCampana, pasosDeCampana } from "./campanas-servidor";
import {
  armarTablero,
  validarMovimiento,
  validarPasos,
  type ContactoSeguimiento,
  type EnvioSeguimiento,
  type FilaSeguimiento,
} from "./seguimiento";
import type {
  EstadoEnvio,
  EtapaEmbudo,
  MotivoPerdida,
  PasoCampana,
  Resultado,
  TableroSeguimiento,
  TarjetaSeguimiento,
} from "./tipos";

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Marca de "lo está enviando alguien" (ver campanas-servidor.ts). */
const RECLAMO = "__enviando";

type FilaEnvio = {
  contacto_id: string;
  telefono: string;
  paso: number;
  estado: string;
  error: string | null;
  enviado_en: string | null;
  actualizado_en: string;
  marketing_contactos: { nombre: string; empresa: string | null; no_contactar: boolean } | null;
};

type FilaSeg = {
  contacto_id: string;
  etapa: string;
  motivo_perdida: string | null;
  nota: string | null;
  actualizado_en: string;
};

/** Lee todo lo de la campaña y arma el tablero. */
async function leerTablero(id: string, ahora = new Date()) {
  const campana = await leerCampana(id);
  if (!campana) return null;
  const db = await dbMarketing();
  const [pasos, envios, segs] = await Promise.all([
    pasosDeCampana(id),
    db
      .from("marketing_envios")
      .select(
        "contacto_id, telefono, paso, estado, error, enviado_en, actualizado_en, marketing_contactos(nombre, empresa, no_contactar)",
      )
      .eq("campana_id", id)
      .order("paso"),
    db.from("marketing_seguimientos").select("contacto_id, etapa, motivo_perdida, nota, actualizado_en").eq("campana_id", id),
  ]);
  if (envios.error) throw new Error(`No se pudieron leer los envíos: ${envios.error.message}`);
  if (segs.error) throw new Error(`No se pudo leer el seguimiento: ${segs.error.message}`);

  const filas = (envios.data ?? []) as unknown as FilaEnvio[];
  const contactos = new Map<string, ContactoSeguimiento>();
  for (const f of filas) {
    // El último teléfono al que se le escribió (las filas vienen por paso).
    contactos.set(f.contacto_id, {
      id: f.contacto_id,
      nombre: f.marketing_contactos?.nombre ?? "",
      empresa: f.marketing_contactos?.empresa ?? null,
      telefono: f.telefono,
      noContactar: f.marketing_contactos?.no_contactar ?? false,
    });
  }
  const lista = [...contactos.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const { tarjetas, listos, proximo } = armarTablero(
    {
      contactos: lista,
      envios: filas.map(
        (f): EnvioSeguimiento => ({
          contactoId: f.contacto_id,
          paso: f.paso,
          estado: f.estado as EstadoEnvio,
          error: f.error === RECLAMO ? null : f.error,
          enviadoEn: f.enviado_en,
          actualizadoEn: f.actualizado_en,
        }),
      ),
      seguimientos: ((segs.data ?? []) as FilaSeg[]).map(
        (s): FilaSeguimiento => ({
          contactoId: s.contacto_id,
          etapa: s.etapa as EtapaEmbudo,
          motivoPerdida: s.motivo_perdida as MotivoPerdida | null,
          nota: s.nota,
          actualizadoEn: s.actualizado_en,
        }),
      ),
      pasos,
    },
    ahora,
  );
  return { campana, pasos, tarjetas, listos, proximo };
}

export async function tableroSeguimiento(id: string): Promise<TableroSeguimiento | null> {
  const t = await leerTablero(id);
  if (!t) return null;
  return {
    campana: t.campana,
    pasos: t.pasos,
    tarjetas: t.tarjetas,
    listosRecordatorio: t.listos.length,
    proximoRecordatorio: t.proximo,
  };
}

/**
 * Reemplaza los recordatorios de la campaña. Los pasos que ya tienen envíos se
 * conservan (solo pueden cambiar sus días).
 */
export async function guardarPasosCampana(
  id: string,
  pasos: { plantillaId: string; diasEspera: number }[],
): Promise<Resultado<PasoCampana[]>> {
  try {
    const campana = await leerCampana(id);
    if (!campana) return { ok: false, error: "No existe esa campaña." };
    const db = await dbMarketing();
    const [aprobadas, actuales, enviados] = await Promise.all([
      db.from("marketing_plantillas").select("id").eq("estado", "APPROVED"),
      pasosDeCampana(id),
      db.from("marketing_envios").select("paso").eq("campana_id", id).gte("paso", 2),
    ]);
    if (aprobadas.error) return { ok: false, error: `No se pudieron leer las plantillas: ${aprobadas.error.message}` };
    if (enviados.error) return { ok: false, error: `No se pudieron leer los envíos: ${enviados.error.message}` };
    const pasosEnviados = new Set(((enviados.data ?? []) as { paso: number }[]).map((f) => f.paso));
    const conEnvios = new Map(actuales.filter((p) => pasosEnviados.has(p.paso)).map((p) => [p.paso, p.plantillaId]));
    const v = validarPasos(pasos, {
      aprobadas: new Set(((aprobadas.data ?? []) as { id: string }[]).map((f) => f.id)),
      conEnvios,
    });
    if (!v.ok) return v;

    // Sin transacción desde el cliente: primero se ponen los nuevos y luego se
    // quitan los que sobran, para no dejar la campaña sin pasos si algo falla.
    if (v.data.length) {
      const { error } = await db.from("marketing_campana_pasos").upsert(
        v.data.map((p) => ({ campana_id: id, paso: p.paso, plantilla_id: p.plantillaId, dias_espera: p.diasEspera })),
        { onConflict: "campana_id,paso" },
      );
      if (error) return { ok: false, error: `No se pudieron guardar los recordatorios: ${error.message}` };
    }
    const { error: ed } = await db
      .from("marketing_campana_pasos")
      .delete()
      .eq("campana_id", id)
      .gt("paso", v.data.length + 1);
    if (ed) return { ok: false, error: `No se pudieron quitar los recordatorios: ${ed.message}` };
    return { ok: true, data: v.data };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}

/**
 * Deja en cola el siguiente recordatorio de cada contacto que ya cumplió los
 * días de espera y pasa la campaña a `enviando`. Después hay que llamar a
 * `procesarPendientesCampana`. La regla de días entre campañas no aplica: es la
 * misma campaña.
 */
export async function encolarRecordatorios(id: string): Promise<Resultado<{ encolados: number }>> {
  try {
    const t = await leerTablero(id);
    if (!t) return { ok: false, error: "No existe esa campaña." };
    if (t.campana.estado === "borrador") return { ok: false, error: "Primero envía el mensaje inicial." };
    if (t.listos.length === 0) return { ok: false, error: "No hay recordatorios listos para enviar." };

    const db = await dbMarketing();
    const ids = [...new Set(t.pasos.filter((p) => t.listos.some((l) => l.siguientePaso === p.paso)).map((p) => p.plantillaId))];
    const { data: pls, error: ep } = await db.from("marketing_plantillas").select("id, nombre, estado").in("id", ids);
    if (ep) return { ok: false, error: `No se pudieron leer las plantillas: ${ep.message}` };
    const noAprobada = ((pls ?? []) as { id: string; nombre: string; estado: string }[]).find((p) => p.estado !== "APPROVED");
    if (noAprobada || (pls ?? []).length < ids.length) {
      return { ok: false, error: `La plantilla ${noAprobada?.nombre ?? "de un recordatorio"} ya no está aprobada.` };
    }

    const filas = t.listos.map((l: TarjetaSeguimiento) => ({
      campana_id: id,
      contacto_id: l.contactoId,
      telefono: l.telefono,
      paso: l.siguientePaso!,
      estado: "pendiente",
    }));
    const { error } = await db
      .from("marketing_envios")
      .upsert(filas, { onConflict: "campana_id,contacto_id,paso", ignoreDuplicates: true });
    if (error) return { ok: false, error: `No se pudieron preparar los recordatorios: ${error.message}` };
    const { error: ee } = await db.from("marketing_campanas").update({ estado: "enviando" }).eq("id", id);
    if (ee) return { ok: false, error: `No se pudo reanudar la campaña: ${ee.message}` };
    return { ok: true, data: { encolados: filas.length } };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}

/** Fija a mano la etapa de un contacto en la campaña (y el motivo si se perdió). */
export async function moverEtapa(entrada: {
  campanaId: string;
  contactoId: string;
  etapa: string;
  motivoPerdida?: string | null;
  nota?: string | null;
}): Promise<Resultado<null>> {
  const v = validarMovimiento(entrada);
  if (!v.ok) return v;
  try {
    const db = await dbMarketing();
    const { count, error: ec } = await db
      .from("marketing_envios")
      .select("id", { count: "exact", head: true })
      .eq("campana_id", entrada.campanaId)
      .eq("contacto_id", entrada.contactoId);
    if (ec) return { ok: false, error: `No se pudo leer el contacto: ${ec.message}` };
    if (!count) return { ok: false, error: "Ese contacto no está en la campaña." };
    const { error } = await db.from("marketing_seguimientos").upsert(
      {
        campana_id: entrada.campanaId,
        contacto_id: entrada.contactoId,
        etapa: v.data.etapa,
        motivo_perdida: v.data.motivoPerdida,
        nota: v.data.nota,
        actualizado_en: new Date().toISOString(),
      },
      { onConflict: "campana_id,contacto_id" },
    );
    if (error) return { ok: false, error: `No se pudo guardar la etapa: ${error.message}` };
    return { ok: true, data: null };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}
