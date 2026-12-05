/**
 * Plantillas de marketing: borradores en la base, aprobación de Meta por Kapso.
 * Con la sesión de quien llama (RLS: solo administración).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { clienteServidor } from "@/lib/supabase-servidor";
import { validarPlantilla } from "./campanas";
import { crearPlantillaEnKapso, listarPlantillasKapso } from "./kapso";
import type { EntradaPlantilla, EstadoPlantilla, HeaderPlantilla, PlantillaMarketing, Resultado } from "./tipos";

export const BUCKET_MARKETING = "marketing";

/** Las tablas de marketing todavía no están en `supabase-tipos.ts`: cliente sin tipos. */
export async function dbMarketing(): Promise<SupabaseClient> {
  return (await clienteServidor()) as unknown as SupabaseClient;
}

export type FilaPlantilla = {
  id: string;
  nombre: string;
  idioma: string;
  cuerpo: string;
  pie: string | null;
  header_tipo: string;
  media_path: string | null;
  kapso_template_id: string | null;
  estado: string;
  motivo_rechazo: string | null;
  created_at: string;
};

export function dePlantilla(f: FilaPlantilla): PlantillaMarketing {
  return {
    id: f.id,
    nombre: f.nombre,
    idioma: f.idioma,
    cuerpo: f.cuerpo,
    pie: f.pie,
    headerTipo: f.header_tipo as HeaderPlantilla,
    mediaPath: f.media_path,
    kapsoTemplateId: f.kapso_template_id,
    estado: f.estado as EstadoPlantilla,
    motivoRechazo: f.motivo_rechazo,
    creadoEn: f.created_at,
  };
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function listarPlantillas(): Promise<PlantillaMarketing[]> {
  const db = await dbMarketing();
  const { data, error } = await db.from("marketing_plantillas").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer las plantillas: ${error.message}`);
  return ((data ?? []) as FilaPlantilla[]).map(dePlantilla);
}

export async function leerPlantilla(id: string): Promise<PlantillaMarketing | null> {
  const db = await dbMarketing();
  const { data, error } = await db.from("marketing_plantillas").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`No se pudo leer la plantilla: ${error.message}`);
  return data ? dePlantilla(data as FilaPlantilla) : null;
}

/**
 * Guarda una plantilla como borrador (por nombre: si ya existe y sigue en
 * borrador o fue rechazada, se reemplaza; si está en revisión o aprobada, no).
 */
export async function guardarPlantilla(e: EntradaPlantilla): Promise<Resultado<PlantillaMarketing>> {
  const v = validarPlantilla(e);
  if (!v.ok) return v;
  const db = await dbMarketing();
  const { data: existente } = await db
    .from("marketing_plantillas")
    .select("id, estado")
    .eq("nombre", v.data.nombre)
    .maybeSingle();
  const fila = {
    nombre: v.data.nombre,
    cuerpo: v.data.cuerpo,
    pie: v.data.pie ?? null,
    header_tipo: v.data.headerTipo,
    media_path: v.data.mediaPath ?? null,
    estado: "BORRADOR",
    motivo_rechazo: null,
    kapso_template_id: null,
  };
  const ex = existente as { id: string; estado: string } | null;
  if (ex && (ex.estado === "PENDING" || ex.estado === "APPROVED")) {
    return { ok: false, error: "Esa plantilla ya está en Meta: usa otro nombre para una versión nueva." };
  }
  const consulta = ex
    ? db.from("marketing_plantillas").update(fila).eq("id", ex.id).select("*").single()
    : db.from("marketing_plantillas").insert(fila).select("*").single();
  const { data, error } = await consulta;
  if (error) return { ok: false, error: `No se pudo guardar la plantilla: ${error.message}` };
  return { ok: true, data: dePlantilla(data as FilaPlantilla) };
}

/** URL temporal de un archivo del bucket `marketing`. */
export async function urlFirmadaMedia(path: string, segundos: number): Promise<string> {
  const db = await dbMarketing();
  const { data, error } = await db.storage.from(BUCKET_MARKETING).createSignedUrl(path, segundos);
  if (error || !data?.signedUrl) throw new Error(`No se pudo firmar el archivo: ${error?.message ?? "sin URL"}`);
  return data.signedUrl;
}

/** Crea la plantilla en Meta (por Kapso) y la deja en revisión (PENDING). */
export async function enviarAAprobacion(id: string): Promise<Resultado<PlantillaMarketing>> {
  try {
    const p = await leerPlantilla(id);
    if (!p) return { ok: false, error: "No existe esa plantilla." };
    if (p.estado !== "BORRADOR" && p.estado !== "REJECTED") {
      return { ok: false, error: "La plantilla ya se envió a Meta." };
    }
    if (p.headerTipo !== "NONE" && !p.mediaPath) return { ok: false, error: "Falta el archivo de la cabecera." };
    const url = p.mediaPath ? await urlFirmadaMedia(p.mediaPath, 3600) : null;
    const creada = await crearPlantillaEnKapso(p, url);
    const db = await dbMarketing();
    const { data, error } = await db
      .from("marketing_plantillas")
      .update({
        kapso_template_id: creada.id,
        estado: creada.estado === "BORRADOR" ? "PENDING" : creada.estado,
        motivo_rechazo: null,
      })
      .eq("id", id)
      .select("*")
      .single();
    if (error) return { ok: false, error: `Se creó en Meta pero no se pudo guardar: ${error.message}` };
    return { ok: true, data: dePlantilla(data as FilaPlantilla) };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}

/** Trae de Meta el estado de las plantillas enviadas (por nombre) y lo guarda. */
export async function sincronizarPlantillas(): Promise<Resultado<{ actualizadas: number }>> {
  try {
    const remotas = await listarPlantillasKapso();
    const porNombre = new Map(remotas.map((r) => [r.nombre, r]));
    const db = await dbMarketing();
    const { data, error } = await db
      .from("marketing_plantillas")
      .select("id, nombre, estado, motivo_rechazo, kapso_template_id")
      .neq("estado", "BORRADOR");
    if (error) return { ok: false, error: `No se pudieron leer las plantillas: ${error.message}` };
    let actualizadas = 0;
    for (const f of (data ?? []) as Pick<FilaPlantilla, "id" | "nombre" | "estado" | "motivo_rechazo" | "kapso_template_id">[]) {
      const r = porNombre.get(f.nombre);
      if (!r) continue;
      const motivo = r.estado === "REJECTED" ? r.motivo ?? "Rechazada por Meta" : null;
      if (r.estado === f.estado && motivo === f.motivo_rechazo && (r.id || null) === f.kapso_template_id) continue;
      const { error: e2 } = await db
        .from("marketing_plantillas")
        .update({ estado: r.estado, motivo_rechazo: motivo, kapso_template_id: r.id || f.kapso_template_id })
        .eq("id", f.id);
      if (e2) return { ok: false, error: `No se pudo actualizar ${f.nombre}: ${e2.message}` };
      actualizadas++;
    }
    return { ok: true, data: { actualizadas } };
  } catch (e) {
    return { ok: false, error: mensaje(e) };
  }
}
