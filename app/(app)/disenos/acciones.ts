"use server";

/**
 * Lo que se guarda desde `/disenos`: crear un diseño, guardar una versión desde
 * el formulario, renombrarlo y borrarlo, y leer su versión vigente para un pedido.
 *
 * Las mismas reglas que el resto de acciones: se escribe con la sesión de quien
 * pide, se revalida con Zod —el navegador no es de fiar— y un UPDATE que no toca
 * filas se dice. Fallan lanzando: quien llama las envuelve en su `try`.
 *
 * Hablar con el asistente NO está aquí: va por `app/api/disenos/chat`, que
 * arranca el turno en segundo plano (`lib/cad/ejecucion.ts`).
 */

import { z } from "zod";
import { refresh } from "next/cache";
import { ROLES } from "@/lib/dominio";
import { exigirAdmin, exigirCad } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";
import { mensajeDeError } from "@/lib/errores";
import {
  crearDisenoEnProyecto,
  crearDisenoSuelto,
  crearOReusarBorrador,
  firmasDesde,
  guardarVersionDiseno,
  listarDisenos,
  listarMensajes,
  listarMensajesProyecto,
  listarVersiones,
  nombrarVersion,
  NOMBRE_BORRADOR_TERMINADO,
  obtenerDiseno,
  obtenerMaterialDiseno,
  obtenerMaterialesPorCopia,
  renombrarSiPorDefecto,
  restaurarVersion,
  type MensajeCad,
} from "@/lib/cad/disenos-servidor";
import { cambioAjenoDesde, limpiarNombreVersion, versionActual, type VersionHistorial } from "@/lib/cad/historial";
import { obtenerPlantilla } from "@/lib/cad/motor";
import { valoresPorDefecto } from "@/lib/cad/esquema";
import { aprobarVersionLibre, guardarMaterialLibre, obtenerVersionLibre } from "@/lib/cad/libre-servidor";
import { esquemaMaterialesGuardados, type MaterialesPorCopia } from "@/lib/cad/materiales";
import { PLANTILLA_LIBRE, type MaterialDiseno, type ParametrosCad, type VersionLibreCad } from "@/lib/cad/tipos";
import type { Json } from "@/lib/supabase-tipos";
import { disenoParaCotizar, type DisenoCotizable } from "@/lib/cad/cotizar-servidor";
import { cargarCatalogoPlanchas } from "@/lib/cortes-servidor";
import { esquemaNombreProyecto } from "@/lib/cad/proyectos";
import { calcularCorteProyecto, type CorteProyectoVista } from "@/lib/cad/proyecto-corte-servidor";
import {
  aprobarProyecto,
  crearProyecto,
  eliminarProyecto,
  quitarDeProyecto,
  renombrarProyecto,
} from "@/lib/cad/proyectos-servidor";

const ERROR_SIN_DISENO = "El diseño ya no está disponible. Recarga la página.";

const esquemaId = z.uuid("El diseño no es válido.");

const esquemaNombre = z
  .string()
  .trim()
  .min(1, "El nombre no puede quedar vacío.")
  .max(120, "El nombre es demasiado largo.");

/** El código de una plantilla del motor: "caja", "porta_afiche_a4". */
const esquemaPlantilla = z
  .string()
  .trim()
  .regex(/^[a-z0-9_-]{1,80}$/, "La plantilla no es válida.");

/** Solo valores planos, como los del esquema del motor (`docs/API_cad.md`). */
const esquemaParametros = z
  .record(z.string().min(1).max(80), z.union([z.number(), z.boolean(), z.string().max(500)]))
  // Además de los de la plantilla, un `espesor@<nodo>` por cada copia con espesor propio.
  .refine((p) => Object.keys(p).length <= 300, "El diseño tiene demasiados parámetros.");

/** Lo validado, o el primer problema dicho en una frase. */
function validar<T>(esquema: z.ZodType<T>, valor: unknown): T {
  const r = esquema.safeParse(valor);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Los datos no son válidos.");
  return r.data;
}

/**
 * Un diseño vacío, sin plantilla todavía: la primera versión llega al elegirla.
 * Si quien pide ya tiene uno sin tocar, se reutiliza ese (ver
 * `crearOReusarBorrador`).
 */
export async function crearDiseno(): Promise<{ id: string }> {
  const perfil = await exigirCad();
  return crearOReusarBorrador(perfil.id);
}

/** Cada producto tiene su propio diseño, incluso si todavía no tiene modelo. */
export async function crearDisenoTerminado(): Promise<{ id: string }> {
  await exigirCad();
  return crearDisenoSuelto(NOMBRE_BORRADOR_TERMINADO);
}

export async function crearDisenoDesdePlantilla(plantilla: string): Promise<{ id: string }> {
  await exigirCad();
  const codigo = validar(esquemaPlantilla, plantilla);
  const modelo = await obtenerPlantilla(codigo);
  if (!modelo) throw new Error("La plantilla ya no está disponible.");
  const parametros = validar(esquemaParametros, valoresPorDefecto(modelo.esquema));
  const diseno = await crearDisenoSuelto(modelo.nombre);

  try {
    await guardarVersionDiseno({
      disenoId: diseno.id,
      plantilla: codigo,
      parametros,
      origen: "formulario",
      versionPlantilla: modelo.version,
    });
    refresh();
    return diseno;
  } catch (error) {
    await eliminarDiseno(diseno.id).catch(() => {});
    throw error;
  }
}

/** "porta_afiche_a4" → "Porta afiche a4", por si el motor no da el nombre. */
function nombreDeCodigo(codigo: string): string {
  const t = codigo.replace(/[_-]+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** El material elegido: un grupo del catálogo y, si el grupo lo pide, el color. */
const esquemaMaterial = z.object({
  grupoPlanchaId: z.uuid("El material no es válido."),
  color: z.string().trim().min(1).max(80).nullable(),
});

/**
 * La foto del acomodo: se guarda tal cual para saber qué se mandó a cortar, así
 * que basta con que sea un objeto y no sea enorme.
 */
const esquemaAcomodo = z
  .record(z.string(), z.unknown())
  .refine((a) => JSON.stringify(a).length <= 200_000, "El acomodo es demasiado grande.");

/** El material propio de cada copia, por nodo. */
const esquemaPorCopia = esquemaMaterialesGuardados.shape.porCopia;

/**
 * Una versión nueva desde el formulario. Las del asistente las guarda el chat.
 * Sin `material` ni `materiales`, la versión hereda los de la anterior.
 */
export async function guardarVersion(
  disenoId: string,
  plantilla: string,
  parametros: ParametrosCad,
  material?: MaterialDiseno | null,
  acomodo?: Record<string, unknown> | null,
  materiales?: MaterialesPorCopia | null,
): Promise<{ version: number }> {
  await exigirCad();

  const id = validar(esquemaId, disenoId);
  const codigo = validar(esquemaPlantilla, plantilla);
  const guardada = await guardarVersionDiseno({
    disenoId: id,
    plantilla: codigo,
    parametros: validar(esquemaParametros, parametros),
    origen: "formulario",
    material: material ? validar(esquemaMaterial, material) : null,
    acomodo: acomodo ? (validar(esquemaAcomodo, acomodo) as Json) : null,
    materiales: materiales ? validar(esquemaPorCopia, materiales) : null,
  });

  // Hecho a mano sin pasar por el chat: el diseño toma el nombre de la plantilla.
  // Si ya tenía nombre (puesto a mano o por el chat) no se toca.
  if (guardada.version === 1) {
    try {
      const nombre = (await obtenerPlantilla(codigo).catch(() => null))?.nombre ?? nombreDeCodigo(codigo);
      await renombrarSiPorDefecto(id, nombre);
    } catch (e) {
      console.error("[cad] nombrar por la plantilla", e);
    }
  }
  return guardada;
}

/**
 * El material de un diseño libre (hecho con código): guarda el mismo código de
 * la versión vigente —lo lee la base, no el navegador— como versión nueva con el
 * material y su acomodo. Si el código ya estaba aprobado, sigue aprobado.
 * Devuelve la versión libre que quedó vigente (número y estado).
 */
export async function guardarMaterialDisenoLibre(
  disenoId: string,
  material: MaterialDiseno | null,
  acomodo?: Record<string, unknown> | null,
  materiales?: MaterialesPorCopia | null,
): Promise<VersionLibreCad | null> {
  await exigirCad();

  const id = validar(esquemaId, disenoId);
  await guardarMaterialLibre({
    disenoId: id,
    material: material ? validar(esquemaMaterial, material) : null,
    acomodo: acomodo ? (validar(esquemaAcomodo, acomodo) as Json) : null,
    materiales: materiales ? validar(esquemaPorCopia, materiales) : null,
    origen: "formulario",
  });
  return obtenerVersionLibre(id);
}

export async function renombrarDiseno(disenoId: string, nombre: string): Promise<void> {
  await exigirCad();
  const id = validar(esquemaId, disenoId);
  const limpio = validar(esquemaNombre, nombre);

  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("cad_disenos")
    .update({ nombre: limpio })
    .eq("id", id)
    .select("id");
  if (error) throw new Error(mensajeDeError(error));
  if (data.length === 0) throw new Error(ERROR_SIN_DISENO);
}

/** Se lleva sus versiones y su conversación (cascada en la base). */
export async function eliminarDiseno(disenoId: string): Promise<void> {
  await exigirCad();
  const id = validar(esquemaId, disenoId);

  const supabase = await clienteServidor();
  const { data, error } = await supabase.from("cad_disenos").delete().eq("id", id).select("id");
  // La FK de `cotizacion_productos.diseno_version_id` lo impide si está cotizado.
  if (error?.code === "23503")
    throw new Error("Este diseño está en una cotización: no se puede borrar.");
  if (error) throw new Error(mensajeDeError(error));
  if (data.length === 0) {
    // Lo ve pero no lo borró: la RLS solo deja borrar el propio (o a Administración).
    if (await obtenerDiseno(id)) throw new Error("Solo quien creó este diseño (o Administración) puede borrarlo.");
    throw new Error(ERROR_SIN_DISENO);
  }
}

/** La conversación guardada de un diseño, para pintarla al abrirlo. */
export async function cargarMensajes(disenoId: string): Promise<MensajeCad[]> {
  await exigirCad();
  return listarMensajes(validar(esquemaId, disenoId));
}

/** La conversación con el agente de un proyecto, para pintarla al abrirlo. */
export async function cargarMensajesProyecto(proyectoId: string): Promise<MensajeCad[]> {
  await exigirCad();
  return listarMensajesProyecto(validar(esquemaId, proyectoId));
}

/**
 * Aprueba la versión libre vigente de un diseño (diseño personalizado hecho con
 * código): desde aquí ya se puede bajar el DXF. Solo Administración; la base lo
 * vuelve a comprobar (`aprobar_version_diseno`).
 */
export async function aprobarDisenoLibre(disenoId: string, version: number): Promise<void> {
  await exigirAdmin();
  await aprobarVersionLibre(
    validar(esquemaId, disenoId),
    validar(z.number().int().min(1, "La versión no es válida."), version),
  );
}

/**
 * La versión vigente de un diseño, lista para volverse una línea de pedido (el
 * producto terminado de `/pedidos/nuevo`). Las mismas reglas que "Agregar a
 * cotización": con material, y si es libre, aprobado.
 */
export async function disenoParaPedido(disenoId: string): Promise<DisenoCotizable> {
  const perfil = await exigirCad();
  const id = validar(esquemaId, disenoId);
  return disenoParaCotizar(id, await cargarCatalogoPlanchas(true), ROLES[perfil.rol].verPrecios);
}

/** Lo que hace falta para volver a abrir un diseño fuera de `/disenos` (al editar una línea del pedido). */
export async function abrirDiseno(disenoId: string): Promise<{
  version: number;
  plantilla: string | null;
  parametros: ParametrosCad;
  material: MaterialDiseno | null;
  materiales: MaterialesPorCopia;
}> {
  await exigirCad();
  const id = validar(esquemaId, disenoId);
  const [diseno, material, materiales] = await Promise.all([
    obtenerDiseno(id),
    obtenerMaterialDiseno(id),
    obtenerMaterialesPorCopia(id),
  ]);
  if (!diseno) throw new Error(ERROR_SIN_DISENO);
  return { version: diseno.version, plantilla: diseno.plantilla, parametros: diseno.parametros, material, materiales };
}

/** Un diseño de "Mis diseños" (pestaña Modelo del pedido). */
export type DisenoBuscado = {
  id: string;
  nombre: string;
  plantilla: string;
  parametros: ParametrosCad;
  actualizadoEn: string;
};

const POR_PAGINA_MIS_DISENOS = 12;

const esquemaBusqueda = z.object({
  texto: z.string().max(80, "La búsqueda es demasiado larga.").default(""),
  pagina: z.number().int().min(1).default(1),
  excluir: z.uuid().nullish(),
});

/** Minúsculas y sin tildes, para comparar. */
const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Los diseños guardados que se pueden usar como base de un producto terminado
 * (con plantilla del motor: los libres no se reaplican), filtrados y paginados.
 *
 * El texto se parte en palabras y números: las palabras se buscan en el nombre y
 * la plantilla; los números ("200x150", "200 150") tienen que estar todos entre
 * las medidas del diseño. Se filtra en memoria porque las medidas viven en el
 * JSON de la versión vigente.
 */
export async function buscarMisDisenos(entrada: {
  texto?: string;
  pagina?: number;
  excluir?: string | null;
}): Promise<{ disenos: DisenoBuscado[]; total: number; pagina: number; paginas: number }> {
  await exigirCad();
  const { texto, pagina, excluir } = validar(esquemaBusqueda, entrada);

  const limpio = normalizar(texto.trim());
  const numeros = (limpio.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => Number(n.replace(",", ".")));
  const palabras = limpio
    .replace(/\d+(?:[.,]\d+)?/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 0 && p !== "x" && p !== "mm" && p !== "cm");

  const todos = (await listarDisenos()).filter(
    (d): d is typeof d & { plantilla: string } =>
      d.plantilla !== null && d.plantilla !== PLANTILLA_LIBRE && d.id !== excluir,
  );

  const coinciden = todos.filter((d) => {
    const donde = normalizar(`${d.nombre} ${d.plantilla.replace(/[_-]/g, " ")}`);
    if (!palabras.every((p) => donde.includes(p))) return false;
    if (numeros.length === 0) return true;
    const medidas = Object.values(d.parametros).filter((v): v is number => typeof v === "number");
    return numeros.every((n) => medidas.some((m) => Math.abs(m - n) < 0.01));
  });

  const total = coinciden.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA_MIS_DISENOS));
  const actual = Math.min(pagina, paginas);
  const desde = (actual - 1) * POR_PAGINA_MIS_DISENOS;
  return {
    disenos: coinciden.slice(desde, desde + POR_PAGINA_MIS_DISENOS).map((d) => ({
      id: d.id,
      nombre: d.nombre,
      plantilla: d.plantilla,
      parametros: d.parametros,
      actualizadoEn: d.actualizado_en,
    })),
    total,
    pagina: actual,
    paginas,
  };
}

/* ── Historial de versiones ── */

const esquemaVersion = z.number().int().min(1, "La versión no es válida.");

/** Las versiones de un diseño, la más nueva primero (ver `components/disenos/historial-versiones.tsx`). */
export async function cargarHistorial(disenoId: string): Promise<VersionHistorial[]> {
  await exigirCad();
  return listarVersiones(validar(esquemaId, disenoId));
}

/**
 * Vuelve a una versión anterior: la copia como versión nueva (nada se pierde).
 * Devuelve el número de la nueva vigente.
 */
export async function restaurarVersionDiseno(disenoId: string, version: number): Promise<{ version: number }> {
  await exigirCad();
  return restaurarVersion(validar(esquemaId, disenoId), validar(esquemaVersion, version));
}

/** Pone, cambia o quita (texto vacío) el nombre de una versión: "Aprobada por el cliente". */
export async function nombrarVersionDiseno(disenoId: string, version: number, nombre: string): Promise<void> {
  await exigirCad();
  const texto = validar(z.string().max(200, "El nombre es demasiado largo."), nombre);
  await nombrarVersion(validar(esquemaId, disenoId), validar(esquemaVersion, version), limpiarNombreVersion(texto));
}

/**
 * Edición en paralelo: la versión vigente y, si después de `desde` guardó
 * alguien que no es quien pregunta, la más nueva de esas (número y nombre).
 * Lo llaman el guardado y el volver a la pestaña.
 */
export async function revisarCambiosAjenos(
  disenoId: string,
  desde: number,
): Promise<{ actual: number; ajena: { version: number; autorNombre: string } | null }> {
  const perfil = await exigirCad();
  const id = validar(esquemaId, disenoId);
  const firmas = await firmasDesde(id, validar(z.number().int().min(0), desde));
  const ajena = cambioAjenoDesde(firmas, desde, perfil.id);
  return {
    actual: versionActual(firmas)?.version ?? desde,
    ajena: ajena ? { version: ajena.version, autorNombre: ajena.autorNombre } : null,
  };
}


/* ── Proyectos: varios diseños de un mismo trabajo ───────────────────────────── */

const esquemaIdProyecto = z.uuid("El proyecto no es válido.");

/** Un proyecto vacío; los diseños se le agregan después (a mano o desde el chat). */
export async function crearProyectoAccion(nombre: string): Promise<{ id: string }> {
  await exigirCad();
  return crearProyecto(validar(esquemaNombreProyecto, nombre));
}

export async function renombrarProyectoAccion(proyectoId: string, nombre: string): Promise<void> {
  await exigirCad();
  await renombrarProyecto(validar(esquemaIdProyecto, proyectoId), validar(esquemaNombreProyecto, nombre));
}

/** Borra el proyecto; sus diseños quedan sueltos. Solo quien lo creó o Administración (la base lo comprueba). */
export async function eliminarProyectoAccion(proyectoId: string): Promise<void> {
  await exigirCad();
  await eliminarProyecto(validar(esquemaIdProyecto, proyectoId));
}

/** Un diseño vacío al final del proyecto; devuelve su id para abrirlo. */
export async function agregarDisenoAProyecto(proyectoId: string): Promise<{ id: string }> {
  await exigirCad();
  const { id } = await crearDisenoEnProyecto(validar(esquemaIdProyecto, proyectoId));
  return { id };
}

/** Saca un diseño de su proyecto (queda suelto). */
export async function quitarDisenoDeProyecto(disenoId: string): Promise<void> {
  await exigirCad();
  await quitarDeProyecto(validar(esquemaId, disenoId));
}

/**
 * Aprueba de una vez los diseños personalizados en borrador del proyecto. Solo
 * Administración; la base lo vuelve a comprobar (`aprobar_proyecto`). Devuelve cuántos aprobó.
 */
export async function aprobarProyectoAccion(proyectoId: string): Promise<number> {
  await exigirAdmin();
  return aprobarProyecto(validar(esquemaIdProyecto, proyectoId));
}

/**
 * El corte conjunto del proyecto: las piezas de todos sus diseños acomodadas juntas en
 * las planchas del catálogo. Regenera cada diseño (unos segundos), así que se pide a
 * demanda. Los archivos se bajan por `/api/cad/dxf-proyecto` y `/api/cad/dxf-suelto`.
 */
export async function calcularCorteProyectoAccion(proyectoId: string): Promise<CorteProyectoVista> {
  await exigirCad();
  const corte = await calcularCorteProyecto(validar(esquemaIdProyecto, proyectoId));
  if (!corte) throw new Error("El proyecto ya no está disponible. Recarga la página.");
  return corte.vista;
}
