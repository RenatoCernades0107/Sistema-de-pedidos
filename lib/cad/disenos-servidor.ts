/**
 * Los diseños CAD guardados, del lado del servidor: el diseño, sus versiones y
 * la conversación con el asistente.
 *
 * Como el resto de la app, se lee y se escribe con la sesión de quien pide: la
 * RLS es la que dice quién entra aquí (los tres roles, 20261129000300). Quién
 * puede llamar a esto lo comprueban las acciones y el route handler antes.
 *
 * La geometría no se guarda: una versión es una plantilla con sus parámetros, y
 * el motor (`lib/cad/motor.ts`) la vuelve a calcular cuando hace falta.
 */

import { clienteServidor } from "@/lib/supabase-servidor";
import { deAdjuntos, esRutaAdjunto, type AdjuntoCad } from "@/lib/cad/adjuntos";
import { mensajeDeError } from "@/lib/errores";
import { leerMateriales, type MaterialesPorCopia } from "./materiales";
import type { Json } from "@/lib/supabase-tipos";
import { esquemaReferenciaCara, type ReferenciaCara } from "./caras";
import type { DisenoCad, MaterialDiseno, ParametrosCad } from "./tipos";
import { estadoDeDiseno } from "./proyectos";
import { NOMBRE_POR_DEFECTO } from "./titulo";
import { urlMiniatura } from "./miniatura-url";
import type { FirmaVersion, OrigenHistorial, VersionHistorial } from "./historial";

export type OrigenVersion = "formulario" | "chat";

/** La versión vigente de un diseño, con de dónde vino el último cambio. */
export type VersionCad = {
  version: number;
  plantilla: string;
  versionPlantilla: number | null;
  parametros: ParametrosCad;
  origen: OrigenVersion;
  creadoEn: string;
};

/** Una herramienta que el asistente usó en un turno, como se guarda y se pinta. */
export type HerramientaUsada = {
  nombre: string;
  ok: boolean;
  /** Una línea para la ficha del chat: "Caja · 200 × 150 × 100 mm". */
  resumen: string;
  /** Una imagen para la ficha (ruta en `cad_adjuntos`): el contorno extraído sobre el plano. */
  imagen?: string;
  /** Algo que mirar aunque saliera bien (la ficha va en ámbar). */
  aviso?: string;
};

export type RolMensajeCad = "usuario" | "asistente";

export type MensajeCad = {
  id: string;
  rol: RolMensajeCad;
  contenido: string;
  herramientas: HerramientaUsada[];
  /** Las caras del visor que la persona señaló con el mensaje. */
  referencias: ReferenciaCara[];
  /** Los archivos (imágenes, PDF) que la persona adjuntó al mensaje. */
  adjuntos: AdjuntoCad[];
  creadoEn: string;
};

/** Lo que haya en `parametros`, quedándose con los valores planos que admite el motor. */
export function deParametros(valor: Json | null | undefined): ParametrosCad {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return {};
  const salida: ParametrosCad = {};
  for (const [clave, v] of Object.entries(valor)) {
    if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") salida[clave] = v;
  }
  return salida;
}

function deHerramientas(valor: Json | null): HerramientaUsada[] {
  if (!Array.isArray(valor)) return [];
  const salida: HerramientaUsada[] = [];
  for (const h of valor) {
    if (!h || typeof h !== "object" || Array.isArray(h) || typeof h.nombre !== "string") continue;
    salida.push({
      nombre: h.nombre,
      ok: h.ok !== false,
      resumen: typeof h.resumen === "string" ? h.resumen : "",
      ...(esRutaAdjunto(h.imagen) ? { imagen: h.imagen } : {}),
      ...(typeof h.aviso === "string" && h.aviso ? { aviso: h.aviso } : {}),
    });
  }
  return salida;
}

/** Las caras guardadas con un mensaje; las que no se entiendan se saltan. */
export function deReferencias(valor: Json | null): ReferenciaCara[] {
  if (!Array.isArray(valor)) return [];
  const salida: ReferenciaCara[] = [];
  for (const r of valor) {
    const leida = esquemaReferenciaCara.safeParse(r);
    if (leida.success) salida.push(leida.data);
  }
  return salida;
}

interface FilaDiseno {
  id: string;
  nombre: string;
  proyecto_id: string | null;
  version_actual: number;
  creado_en: string;
  actualizado_en: string;
}

interface FilaVersion {
  diseno_id: string;
  version: number;
  plantilla: string;
  version_plantilla: number | null;
  parametros: Json;
  origen: string;
  estado: string;
  creado_en: string;
  miniatura_path: string | null;
}

const COLUMNAS_DISENO = "id, nombre, proyecto_id, version_actual, creado_en, actualizado_en";
const COLUMNAS_VERSION =
  "diseno_id, version, plantilla, version_plantilla, parametros, origen, estado, creado_en, miniatura_path";

const deDiseno = (d: FilaDiseno, v: FilaVersion | undefined): DisenoCad => ({
  id: d.id,
  nombre: d.nombre,
  // Recién creado no tiene versión: sin plantilla ni parámetros.
  plantilla: v?.plantilla ?? null,
  parametros: deParametros(v?.parametros),
  version: v ? v.version : 0,
  miniatura: urlMiniatura(v?.miniatura_path),
  proyecto_id: d.proyecto_id,
  estado: estadoDeDiseno(v ? { plantilla: v.plantilla, estado: v.estado } : null),
  creado_en: d.creado_en,
  actualizado_en: d.actualizado_en,
});

/** De estos diseños, los que tienen al menos un mensaje en su conversación. */
async function idsConMensajes(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const supabase = await clienteServidor();
  const { data, error } = await supabase.from("cad_mensajes").select("diseno_id").in("diseno_id", ids);
  if (error) throw new Error(`No se pudieron leer los diseños: ${error.message}`);
  return new Set((data ?? []).flatMap((m) => (m.diseno_id ? [m.diseno_id] : [])));
}

/** Pasado este tiempo, un borrador sin tocar se borra al crear otro. */
const VIDA_BORRADOR_MS = 24 * 60 * 60 * 1000;

export const NOMBRE_BORRADOR_TERMINADO = "Producto terminado";

/**
 * Un diseño nuevo para `usuarioId`. Si ya tiene un borrador sin tocar (sin
 * versión ni conversación) se reutiliza ese en vez de crear otro, así entrar y
 * salir de "Nuevo diseño" no va dejando diseños vacíos. De paso se borran sus
 * borradores viejos; si eso falla, no importa.
 */
export async function crearOReusarBorrador(usuarioId: string): Promise<{ id: string }> {
  const supabase = await clienteServidor();
  const { data: candidatos, error } = await supabase
    .from("cad_disenos")
    .select("id, creado_en")
    .eq("creado_por", usuarioId)
    .eq("version_actual", 0)
    .eq("nombre", NOMBRE_POR_DEFECTO)
    // Los de un proyecto no se reutilizan: pertenecen a su proyecto.
    .is("proyecto_id", null)
    .is("conversacion_id", null)
    .order("creado_en", { ascending: false });
  if (error) throw new Error(mensajeDeError(error));

  const conMensajes = await idsConMensajes((candidatos ?? []).map((d) => d.id));
  const vacios = (candidatos ?? []).filter((d) => !conMensajes.has(d.id));

  const limite = Date.now() - VIDA_BORRADOR_MS;
  const [reciente, ...resto] = vacios;
  const viejos = resto.filter((d) => new Date(d.creado_en).getTime() < limite).map((d) => d.id);
  if (viejos.length > 0) {
    const { error: errorBorrar } = await supabase.from("cad_disenos").delete().in("id", viejos);
    if (errorBorrar) console.error("[cad] borrar borradores vacíos", errorBorrar.message);
  }

  if (reciente) return { id: reciente.id };

  return crearDisenoSuelto();
}

export async function crearDisenoSuelto(nombre?: string): Promise<{ id: string }> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.from("cad_disenos").insert(nombre ? { nombre } : {}).select("id").single();
  if (error) throw new Error(mensajeDeError(error));
  return { id: data.id };
}

/**
 * Un diseño nuevo dentro de un proyecto, al final. Siempre crea uno: los
 * borradores sueltos que reutiliza `crearOReusarBorrador` no son de un proyecto.
 */
export async function crearDisenoEnProyecto(proyectoId: string, nombre?: string): Promise<{ id: string; orden: number }> {
  const supabase = await clienteServidor();
  const { data: ultimo, error } = await supabase
    .from("cad_disenos")
    .select("orden")
    .eq("proyecto_id", proyectoId)
    .order("orden", { ascending: false, nullsFirst: false })
    .limit(1);
  if (error) throw new Error(mensajeDeError(error));
  const orden = (ultimo?.[0]?.orden ?? 0) + 1;
  const { data, error: errorCrear } = await supabase
    .from("cad_disenos")
    .insert({ proyecto_id: proyectoId, orden, ...(nombre?.trim() ? { nombre: nombre.trim().slice(0, 120) } : {}) })
    .select("id")
    .single();
  if (errorCrear) throw new Error(mensajeDeError(errorCrear));
  return { id: data.id, orden };
}

/**
 * Pone `nombre` solo si el diseño sigue con el nombre por defecto: así no se
 * pisa uno que la persona ya cambió a mano. Devuelve si lo cambió.
 */
export async function renombrarSiPorDefecto(disenoId: string, nombre: string): Promise<boolean> {
  const limpio = nombre.trim().slice(0, 120);
  if (!limpio || limpio === NOMBRE_POR_DEFECTO || limpio === NOMBRE_BORRADOR_TERMINADO) return false;
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_disenos")
    .update({ nombre: limpio })
    .eq("id", disenoId)
    .in("nombre", [NOMBRE_POR_DEFECTO, NOMBRE_BORRADOR_TERMINADO])
    .select("id");
  if (error) throw new Error(mensajeDeError(error));
  return (data?.length ?? 0) > 0;
}

/**
 * Los diseños, el tocado más recientemente primero. Con `proyectoId` solo los de
 * ese proyecto, en su orden; con `soloSueltos`, solo los que no están en uno (la
 * lista de /disenos los muestra aparte, dentro de su proyecto); con
 * `soloEnProyectos`, solo los que sí (para contar los de cada proyecto).
 */
export async function listarDisenos(
  opciones: { proyectoId?: string; soloSueltos?: boolean; soloEnProyectos?: boolean } = {},
): Promise<DisenoCad[]> {
  const supabase = await clienteServidor();
  let consulta = supabase.from("cad_disenos").select(COLUMNAS_DISENO);
  if (opciones.proyectoId) {
    consulta = consulta.eq("proyecto_id", opciones.proyectoId).order("orden", { ascending: true, nullsFirst: false });
  } else {
    if (opciones.soloSueltos) consulta = consulta.is("proyecto_id", null);
    if (opciones.soloEnProyectos) consulta = consulta.not("proyecto_id", "is", null);
    consulta = consulta.order("actualizado_en", { ascending: false });
  }
  const { data, error } = await consulta;
  if (error) throw new Error(`No se pudieron leer los diseños: ${error.message}`);
  let disenos = data;
  if (!disenos || disenos.length === 0) return [];

  // Los que no tienen versión ni conversación son borradores sin tocar: no se
  // listan, como un chat de Claude que todavía no tiene mensajes. Dentro de un
  // proyecto sí: alguien lo agregó a propósito y tiene que poder abrirlo.
  if (!opciones.proyectoId && !opciones.soloEnProyectos) {
    const sinVersion = disenos.filter((d) => d.version_actual === 0).map((d) => d.id);
    const conMensajes = await idsConMensajes(sinVersion);
    disenos = disenos.filter((d) => d.version_actual > 0 || conMensajes.has(d.id));
  }
  if (disenos.length === 0) return [];

  // Las versiones vigentes en una sola consulta. Se filtra por los números que
  // están en uso y se casa después: PostgREST no compara dos columnas entre sí.
  const conVersion = disenos.filter((d) => d.version_actual > 0);
  const vigentes = new Map<string, FilaVersion>();
  if (conVersion.length > 0) {
    const { data: versiones, error: errorVersiones } = await supabase
      .from("cad_diseno_versiones")
      .select(COLUMNAS_VERSION)
      .in("diseno_id", conVersion.map((d) => d.id))
      .in("version", [...new Set(conVersion.map((d) => d.version_actual))]);
    if (errorVersiones) throw new Error(`No se pudieron leer los diseños: ${errorVersiones.message}`);

    const actual = new Map(conVersion.map((d) => [d.id, d.version_actual]));
    for (const v of versiones ?? []) {
      if (actual.get(v.diseno_id) === v.version) vigentes.set(v.diseno_id, v);
    }
  }

  return disenos.map((d) => deDiseno(d, vigentes.get(d.id)));
}

async function leerDiseno(id: string): Promise<{ diseno: FilaDiseno; version: FilaVersion | undefined } | null> {
  const supabase = await clienteServidor();
  const { data: diseno, error } = await supabase
    .from("cad_disenos")
    .select(COLUMNAS_DISENO)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el diseño: ${error.message}`);
  if (!diseno) return null;
  if (diseno.version_actual === 0) return { diseno, version: undefined };

  const { data: version, error: errorVersion } = await supabase
    .from("cad_diseno_versiones")
    .select(COLUMNAS_VERSION)
    .eq("diseno_id", id)
    .eq("version", diseno.version_actual)
    .maybeSingle();
  if (errorVersion) throw new Error(`No se pudo leer el diseño: ${errorVersion.message}`);
  return { diseno, version: version ?? undefined };
}

/** Un diseño con su versión vigente. `null` si no existe o no se puede ver. */
export async function obtenerDiseno(id: string): Promise<DisenoCad | null> {
  const leido = await leerDiseno(id);
  return leido ? deDiseno(leido.diseno, leido.version) : null;
}

/**
 * La versión vigente con su origen: el asistente necesita saber si lo último lo
 * cambió él o alguien desde el formulario. `null` si el diseño no tiene versión
 * todavía (o no existe).
 */
export async function obtenerVersionActual(disenoId: string): Promise<VersionCad | null> {
  const leido = await leerDiseno(disenoId);
  const v = leido?.version;
  if (!v) return null;
  return {
    version: v.version,
    plantilla: v.plantilla,
    versionPlantilla: v.version_plantilla,
    parametros: deParametros(v.parametros),
    origen: v.origen === "chat" ? "chat" : "formulario",
    creadoEn: v.creado_en,
  };
}

/**
 * Guarda una versión nueva y la deja como vigente. El número lo pone la base
 * (`guardar_version_diseno`), que es quien puede darlo sin carreras entre el
 * formulario y el asistente.
 */
export async function guardarVersionDiseno(entrada: {
  disenoId: string;
  plantilla: string;
  parametros: ParametrosCad;
  origen: OrigenVersion;
  versionPlantilla?: number | null;
  /** Sin material, la versión hereda el de la anterior (lo hace la base). */
  material?: MaterialDiseno | null;
  /** Foto del acomodo en planchas (`AcomodoGuardado` de `lib/cad/materiales.ts`). */
  acomodo?: Json | null;
  /** El material propio de cada copia. Sin él (y sin material), se heredan los de la anterior. */
  materiales?: MaterialesPorCopia | null;
}): Promise<{ version: number }> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.rpc("guardar_version_diseno", {
    p_diseno_id: entrada.disenoId,
    p_plantilla: entrada.plantilla,
    p_parametros: entrada.parametros,
    p_origen: entrada.origen,
    p_version_plantilla: entrada.versionPlantilla ?? undefined,
    p_grupo_plancha_id: entrada.material?.grupoPlanchaId ?? undefined,
    p_color: entrada.material?.color ?? undefined,
    p_acomodo: entrada.acomodo ?? undefined,
    p_materiales: entrada.materiales ? ({ porCopia: entrada.materiales } as unknown as Json) : undefined,
  });
  if (error) throw new Error(mensajeDeError(error));
  return { version: data };
}

/** El material propio de cada copia en la versión vigente. Vacío si no hay. */
export async function obtenerMaterialesPorCopia(disenoId: string): Promise<MaterialesPorCopia> {
  const supabase = await clienteServidor();
  const { data: diseno, error } = await supabase
    .from("cad_disenos")
    .select("version_actual")
    .eq("id", disenoId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el diseño: ${error.message}`);
  if (!diseno || diseno.version_actual === 0) return {};
  const { data, error: errorVersion } = await supabase
    .from("cad_diseno_versiones")
    .select("materiales")
    .eq("diseno_id", disenoId)
    .eq("version", diseno.version_actual)
    .maybeSingle();
  if (errorVersion) throw new Error(`No se pudo leer el material del diseño: ${errorVersion.message}`);
  return leerMateriales(data?.materiales);
}

/** El material de la versión vigente de un diseño. `null` si no tiene. */
export async function obtenerMaterialDiseno(disenoId: string): Promise<MaterialDiseno | null> {
  const supabase = await clienteServidor();
  const { data: diseno, error } = await supabase
    .from("cad_disenos")
    .select("version_actual")
    .eq("id", disenoId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el diseño: ${error.message}`);
  if (!diseno || diseno.version_actual === 0) return null;

  const { data, error: errorVersion } = await supabase
    .from("cad_diseno_versiones")
    .select("grupo_plancha_id, color")
    .eq("diseno_id", disenoId)
    .eq("version", diseno.version_actual)
    .maybeSingle();
  if (errorVersion) throw new Error(`No se pudo leer el material del diseño: ${errorVersion.message}`);
  if (!data?.grupo_plancha_id) return null;
  return { grupoPlanchaId: data.grupo_plancha_id, color: data.color };
}

/**
 * La conversación de un diseño, en orden. Con `limite`, solo los últimos: es lo
 * que se le reenvía al modelo.
 */
export async function listarMensajes(disenoId: string, limite?: number): Promise<MensajeCad[]> {
  return listarMensajesDe("diseno_id", disenoId, limite);
}

/** La conversación del agente de un proyecto, en orden. */
export async function listarMensajesProyecto(proyectoId: string, limite?: number): Promise<MensajeCad[]> {
  return listarMensajesDe("proyecto_id", proyectoId, limite);
}

async function listarMensajesDe(columna: "diseno_id" | "proyecto_id", id: string, limite?: number): Promise<MensajeCad[]> {
  const supabase = await clienteServidor();
  let consulta = supabase
    .from("cad_mensajes")
    .select("id, rol, contenido, herramientas, referencias, adjuntos, creado_en")
    .eq(columna, id)
    .order("creado_en", { ascending: false });
  if (limite) consulta = consulta.limit(limite);

  const { data, error } = await consulta;
  if (error) throw new Error(`No se pudo leer la conversación: ${error.message}`);

  return (data ?? []).reverse().map((m) => ({
    id: m.id,
    rol: m.rol === "usuario" ? "usuario" : "asistente",
    contenido: m.contenido,
    herramientas: deHerramientas(m.herramientas),
    referencias: deReferencias(m.referencias),
    adjuntos: deAdjuntos(m.adjuntos),
    creadoEn: m.creado_en,
  }));
}

/** Añade un mensaje a la conversación de un diseño (o, con `proyectoId`, a la del proyecto). */
export async function agregarMensaje(entrada: {
  disenoId?: string;
  proyectoId?: string;
  rol: RolMensajeCad;
  contenido: string;
  herramientas?: HerramientaUsada[];
  referencias?: ReferenciaCara[];
  adjuntos?: AdjuntoCad[];
  /** Solo para ordenar los dos mensajes de un turno que se guardan a la vez. */
  creadoEn?: string;
}): Promise<void> {
  const supabase = await clienteServidor();
  const { error } = await supabase.from("cad_mensajes").insert({
    ...(entrada.proyectoId ? { proyecto_id: entrada.proyectoId } : { diseno_id: entrada.disenoId }),
    rol: entrada.rol,
    contenido: entrada.contenido,
    herramientas: entrada.herramientas?.length ? entrada.herramientas : null,
    referencias: entrada.referencias?.length ? (entrada.referencias as unknown as Json) : null,
    adjuntos: entrada.adjuntos?.length ? (entrada.adjuntos as unknown as Json) : null,
    ...(entrada.creadoEn ? { creado_en: entrada.creadoEn } : {}),
  });
  if (error) throw new Error(mensajeDeError(error));
}

/* ── Historial de versiones (20261129000300) ─────────────────────────────── */

/** Cuántas versiones trae el historial, las más nuevas. Un diseño muy trabajado puede tener cientos. */
const MAX_HISTORIAL = 300;

const deOrigen = (o: string): OrigenHistorial =>
  o === "chat" ? "chat" : o === "restauracion" ? "restauracion" : "formulario";

/** Las versiones de un diseño, la más nueva primero, con quién las guardó y su foto. */
export async function listarVersiones(disenoId: string): Promise<VersionHistorial[]> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_diseno_versiones")
    .select(
      "version, creado_en, creado_por, autor_nombre, origen, nombre_version, restaurada_de, estado, miniatura_path, plantilla, parametros, grupo_plancha_id, color, materiales",
    )
    .eq("diseno_id", disenoId)
    .order("version", { ascending: false })
    .limit(MAX_HISTORIAL);
  if (error) throw new Error(`No se pudo leer el historial: ${error.message}`);
  return (data ?? []).map((v) => ({
    version: v.version,
    creadoEn: v.creado_en,
    creadoPor: v.creado_por,
    autorNombre: v.autor_nombre,
    origen: deOrigen(v.origen),
    nombreVersion: v.nombre_version,
    restauradaDe: v.restaurada_de,
    estado: v.estado === "borrador" ? "borrador" : "aprobado",
    miniatura: urlMiniatura(v.miniatura_path),
    plantilla: v.plantilla,
    parametros: deParametros(v.parametros),
    material: v.grupo_plancha_id ? { grupoPlanchaId: v.grupo_plancha_id, color: v.color } : null,
    materiales: leerMateriales(v.materiales),
  }));
}

/**
 * Las versiones guardadas después de `desde` (número y autor), para saber si
 * alguien más guardó mientras se editaba. Pocas filas: solo las nuevas.
 */
export async function firmasDesde(disenoId: string, desde: number): Promise<FirmaVersion[]> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_diseno_versiones")
    .select("version, creado_por, autor_nombre")
    .eq("diseno_id", disenoId)
    .gt("version", desde)
    .order("version", { ascending: false })
    .limit(50);
  if (error) throw new Error(`No se pudo leer el diseño: ${error.message}`);
  return (data ?? []).map((v) => ({ version: v.version, creadoPor: v.creado_por, autorNombre: v.autor_nombre }));
}

/**
 * Copia una versión vieja como la nueva vigente (`restaurar_version_diseno`):
 * nada se pierde, la que se reemplaza sigue en el historial. Devuelve el número nuevo.
 */
export async function restaurarVersion(disenoId: string, version: number): Promise<{ version: number }> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.rpc("restaurar_version_diseno", {
    p_diseno_id: disenoId,
    p_version: version,
  });
  if (error) throw new Error(mensajeDeError(error));
  return { version: data };
}

/** Pone, cambia o quita (`null`) el nombre de una versión. */
export async function nombrarVersion(disenoId: string, version: number, nombre: string | null): Promise<void> {
  const supabase = await clienteServidor();
  const { error } = await supabase.rpc("nombrar_version_diseno", {
    p_diseno_id: disenoId,
    p_version: version,
    p_nombre: nombre ?? "",
  });
  if (error) throw new Error(mensajeDeError(error));
}
