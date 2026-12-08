/**
 * El motor del asistente de diseños en segundo plano.
 *
 * Un turno es una EJECUCIÓN (`cad_ejecuciones`) que corre en el servidor por
 * TRAMOS: cada tramo es una invocación de una función (con su tiempo máximo),
 * que hace vueltas del bucle de herramientas —el modelo pide, la app ejecuta
 * (`herramientas.ts`, o `herramientas-proyecto.ts` para el agente de un
 * proyecto), el resultado vuelve al modelo— hasta que contesta sin pedir nada,
 * pregunta algo a la persona o se le acaba el tiempo. Entonces guarda lo que
 * lleva (`ContextoEjecucion`) y lanza el tramo siguiente
 * (`/api/disenos/ejecuciones/[id]/continuar`). Así un turno puede durar lo que
 * haga falta, mire o no la persona.
 *
 * Lo que va pasando se escribe en `cad_eventos_ejecucion` (los `EventoChat` de
 * siempre): la pantalla los lee y, si se cerró y se vuelve a abrir, se pone al
 * día.
 *
 * Sesión: los tramos corren con la de quien lanzó el turno (sus cookies van en
 * la petición del tramo siguiente). Si está por vencer, no se refresca aquí (eso
 * le cambiaría la sesión al navegador): la ejecución queda `pausada` y la
 * retoma la pantalla, con su sesión fresca, la próxima vez que se abra.
 *
 * Qué se guarda al terminar: como antes, el mensaje de la persona y la
 * respuesta van juntos a `cad_mensajes`, solo si el turno dejó algo.
 */

import { cargarCatalogoPlanchas, cargarConfigCortes } from "@/lib/cortes-servidor";
import { cargarAccesorios } from "@/lib/stock-servidor";
import { productosPorCodigo } from "@/lib/odoo/catalogos";
import { perfilDeDiseno, perfilRapido } from "@/lib/llm/modelos-servidor";
import type { GrupoPlancha } from "@/lib/cortes/catalogo";
import type { Json } from "@/lib/supabase-tipos";
import {
  agregarMensaje,
  guardarVersionDiseno,
  listarMensajes,
  listarMensajesProyecto,
  obtenerDiseno,
  obtenerMaterialDiseno,
  obtenerMaterialesPorCopia,
  obtenerVersionActual,
  renombrarSiPorDefecto,
  type HerramientaUsada,
  type MensajeCad,
} from "./disenos-servidor";
import {
  ejecutarHerramienta,
  lotesDeLlamadas,
  herramientasDisponibles,
  type MaterialSugerido,
  type DependenciasCad,
  type DependenciasLibre,
  type DisenoActual,
  type ResultadoHerramienta,
} from "./herramientas";
import { ejecutarHerramientaProyecto, herramientasDeProyecto, type DependenciasProyecto, type DisenoDelProyecto } from "./herramientas-proyecto";
import { generarDiseno, listarPlantillas, obtenerPlantilla } from "./motor";
import {
  catalogoResumido,
  hablaDeMaterial,
  notaDeMaterial,
  resolverMaterial,
  type ResultadoSubagenteMaterial,
} from "./subagentes";
import type { PlantillaCad } from "./tipos";
import { contornosDeDiseno, guardarVersionLibre, listarContornos, obtenerVersionLibreNumero } from "./libre-servidor";
import { disenoLibreActivo, ejecutarCodigo, leerReferencia, listarReferencias, renderizar, verificarSandbox } from "./sandbox";
import { PLANTILLA_LIBRE } from "./tipos";
import { promptDeProyecto, promptDeTurno } from "./prompt";
import { NOMBRE_POR_DEFECTO, generarTitulo } from "./titulo";
import { mensajeConReferencias, type ReferenciaCara } from "./caras";
import { archivosParaCopiar, rutaDeDiseno, rutasAReenviar, type AdjuntoCad } from "./adjuntos";
import { AdjuntoNoDisponible, partesDeAdjuntos } from "./adjuntos-servidor";
import { extraerYGuardarContorno } from "./contornos-servidor";
import { crearDisenosEnProyecto, obtenerProyecto } from "./proyectos-servidor";
import { NOMBRE_PREGUNTAR, leerPregunta } from "./pregunta";
import { ESTADOS_EJECUCION, esActiva, recortarImagenes, type EjecucionResumen } from "./ejecuciones";
import {
  EjecucionOcupada,
  actualizarEjecucion,
  crearEjecucion,
  ejecucionActiva,
  insertarEventos,
  leerEjecucion,
  limpiarContexto,
  ultimasEjecucionesDe,
} from "./ejecuciones-servidor";
import {
  ErrorLlm,
  leerEsfuerzo,
  transmitirChat,
  type EsfuerzoRazonamiento,
  type BloqueRazonamiento,
  type HerramientaLlm,
  type LlamadaLlm,
  type MensajeLlm,
  type ParteLlm,
} from "@/lib/llm/inferhub";
import type { EventoChat } from "@/components/disenos/chat-sse";

/* ── Topes ─────────────────────────────────────────────────────────────────── */

/** El tiempo máximo de las rutas que corren tramos (`maxDuration`). */
export const DURACION_TRAMO_S = 300;

/**
 * Pasado este tiempo desde que empezó el tramo, no se empieza otra vuelta: se
 * guarda y se lanza el tramo siguiente. Deja margen para la vuelta más larga.
 */
const PRESUPUESTO_TRAMO_MS = Number(process.env.CAD_TRAMO_MS) || 200_000;

/** Tope de seguridad de vueltas de un turno (antes eran 8, o 16 con diseño libre). */
const MAX_VUELTAS = Number(process.env.CAD_MAX_VUELTAS) || 60;

/**
 * Con menos que esto de sesión, no se lanza otro tramo con ella: podría vencer
 * a la mitad (y refrescarla aquí le cambiaría la sesión al navegador).
 */
const MARGEN_SESION_MS = (DURACION_TRAMO_S + 90) * 1000;

/** Cada cuánto el tramo da señales de vida (y se entera de si lo detuvieron). */
const LATIDO_MS = 5_000;

/** Cuántos mensajes anteriores se le reenvían al modelo. */
const MAX_HISTORIAL = 40;

/** Cuántos archivos (los más recientes) se reenvían enteros; los más viejos solo se nombran. */
const MAX_ADJUNTOS_REENVIADOS = 8;

/**
 * Cuánto razona el modelo en las vueltas que solo siguen tras el resultado de
 * una herramienta (la primera del turno, y la que sigue a una respuesta de la
 * persona, razonan lo normal): `CAD_RAZONAMIENTO_SEGUIMIENTO` = `low` (por
 * defecto), `medium` o `high`; otro valor = lo normal. Con
 * `INFERHUB_RAZONAMIENTO=off` no se toca.
 */
const RAZONAMIENTO_SEGUIMIENTO: boolean | EsfuerzoRazonamiento =
  process.env.INFERHUB_RAZONAMIENTO?.trim().toLowerCase() === "off"
    ? true
    : (leerEsfuerzo(process.env.CAD_RAZONAMIENTO_SEGUIMIENTO ?? "low") ?? true);

/** Cuánto se espera a precargar las plantillas para el prompt (el motor a veces está frío). */
const TOPE_PRECARGA_MS = 4_000;

/** El nombre con que se ve el subagente de material en el chat. */
export const SUBAGENTE_MATERIAL = "subagente_material";

/* ── Lo que se guarda para retomar ─────────────────────────────────────────── */

export type ContextoEjecucion = {
  personalizado?: boolean;
  /** El mensaje de la persona (o el encargo del agente del proyecto). */
  mensaje: string;
  referencias: ReferenciaCara[];
  adjuntos: AdjuntoCad[];
  /** Cuándo empezó: el mensaje de la persona se guarda con esta fecha. */
  inicio: string;
  /** Si el mensaje lo escribió el agente del proyecto. */
  encargo?: boolean;
  /** Al terminar, avisar en el chat de este proyecto (cuando lo encargó su agente). */
  avisarProyecto?: string | null;
  /** Si quien lanzó el turno puede ver montos (Administración). */
  conPrecios: boolean;
  /** Primer turno de un diseño sin nombre: ponérselo al terminar. */
  ponerTitulo: boolean;
  /** Lo que el modelo pidió y lo que respondieron las herramientas en este turno (con las últimas imágenes). */
  turno: MensajeLlm[];
  /** El texto que lleva escrito. */
  texto: string;
  usadas: HerramientaUsada[];
  yaPenso: boolean;
  /** La pregunta que espera respuesta: la llamada a la que contesta. */
  preguntaPendiente?: { idLlamada: string; pregunta: string } | null;
  /** La respuesta, la escribe `cad_responder_ejecucion`. */
  respuesta?: string | null;
  /** Lo que ya hicieron los subagentes de este turno (sobrevive entre tramos). */
  subagentes?: {
    /** Ya se lanzó el de material (no se relanza en otro tramo). */
    materialLanzado?: boolean;
    material?: ResultadoSubagenteMaterial;
    /** El modelo principal ya se enteró del material (por la nota o por usarlo). */
    materialAvisado?: boolean;
    /** El título del diseño, generado en paralelo desde el inicio del turno. */
    titulo?: string;
  };
};

export function contextoInicial(entrada: {
  personalizado?: boolean;
  mensaje: string;
  referencias?: ReferenciaCara[];
  adjuntos?: AdjuntoCad[];
  conPrecios: boolean;
  ponerTitulo?: boolean;
  encargo?: boolean;
  avisarProyecto?: string | null;
}): ContextoEjecucion {
  return {
    personalizado: entrada.personalizado ?? false,
    mensaje: entrada.mensaje,
    referencias: entrada.referencias ?? [],
    adjuntos: entrada.adjuntos ?? [],
    inicio: new Date().toISOString(),
    encargo: entrada.encargo,
    avisarProyecto: entrada.avisarProyecto ?? null,
    conPrecios: entrada.conPrecios,
    ponerTitulo: entrada.ponerTitulo ?? false,
    turno: [],
    texto: "",
    usadas: [],
    yaPenso: false,
  };
}

function deContexto(valor: unknown): ContextoEjecucion | null {
  if (!valor || typeof valor !== "object") return null;
  const c = valor as Partial<ContextoEjecucion>;
  if (typeof c.mensaje !== "string" || !Array.isArray(c.turno)) return null;
  return {
    referencias: [],
    adjuntos: [],
    usadas: [],
    texto: "",
    yaPenso: false,
    conPrecios: false,
    ponerTitulo: false,
    inicio: new Date().toISOString(),
    ...c,
  } as ContextoEjecucion;
}

/** Cómo se lanza el tramo siguiente: la sesión de quien lanzó el turno y dónde está la app. */
export type SesionTramo = {
  /** Las cookies de la petición (la sesión de Supabase). */
  cookie: string | null;
  /** La URL base de la app, para llamarse a sí misma. */
  origen: string;
  /** Cuándo vence la sesión (ms). `null` si no se sabe. */
  expiraEn: number | null;
};

/* ── Lanzar ────────────────────────────────────────────────────────────────── */

/**
 * Pide el tramo siguiente a la app (una invocación nueva, con su propio tiempo).
 * Si la sesión está por vencer, o la llamada falla, la ejecución queda pausada.
 */
export async function lanzarTramo(id: string, tramo: number, sesion: SesionTramo): Promise<boolean> {
  const vigente = sesion.expiraEn === null || sesion.expiraEn - Date.now() > MARGEN_SESION_MS;
  if (!sesion.cookie || !vigente) return false;
  try {
    const res = await fetch(`${sesion.origen}/api/disenos/ejecuciones/${id}/continuar`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: sesion.cookie },
      body: JSON.stringify({ tramo }),
      cache: "no-store",
    });
    if (!res.ok) console.error(`[cad] ejecución ${id}: el tramo siguiente respondió ${res.status}`);
    return res.ok;
  } catch (e) {
    console.error(`[cad] ejecución ${id}: no se pudo lanzar el tramo siguiente`, e);
    return false;
  }
}

/* ── Lo que se le manda al modelo ──────────────────────────────────────────── */

function textoDeUsuario(mensaje: string, adjuntos: AdjuntoCad[]): string {
  if (mensaje) return mensaje;
  return adjuntos.length === 1 ? "(Te adjunto este archivo.)" : "(Te adjunto estos archivos.)";
}

async function mensajeDeUsuario(texto: string, adjuntos: AdjuntoCad[], reenviar: Set<string>, estricto: boolean): Promise<MensajeLlm> {
  if (!adjuntos.length) return { rol: "usuario", contenido: texto };
  const enteros = adjuntos.filter((a) => reenviar.has(a.ruta));
  const nombrados = adjuntos.filter((a) => !reenviar.has(a.ruta));
  const partes: ParteLlm[] = [{ tipo: "texto", texto }, ...(await partesDeAdjuntos(enteros, estricto))];
  if (nombrados.length) {
    partes.push({ tipo: "texto", texto: `[Adjuntó también, en un mensaje anterior: ${nombrados.map((a) => a.nombre).join(", ")}]` });
  }
  return { rol: "usuario", contenido: partes };
}

/** El historial más el mensaje de este turno, con los archivos que tocan enteros. */
async function conversacion(historial: MensajeCad[], c: ContextoEjecucion, carpeta: string): Promise<{
  mensajes: MensajeLlm[];
  adjuntos: AdjuntoCad[];
}> {
  const anteriores = historial.filter((m) => m.contenido.trim() || m.adjuntos.length);
  const adjuntos = [...anteriores.flatMap((m) => m.adjuntos), ...c.adjuntos].filter((a) => rutaDeDiseno(a.ruta, carpeta));
  const reenviar = rutasAReenviar([...anteriores.map((m) => m.adjuntos), c.adjuntos], MAX_ADJUNTOS_REENVIADOS);
  const mensajes = await Promise.all([
    ...anteriores.map(
      (m): Promise<MensajeLlm> =>
        m.rol === "usuario"
          ? mensajeDeUsuario(mensajeConReferencias(textoDeUsuario(m.contenido, m.adjuntos), m.referencias), m.adjuntos, reenviar, false)
          : Promise.resolve({ rol: "asistente", contenido: m.contenido }),
    ),
    mensajeDeUsuario(mensajeConReferencias(textoDeUsuario(c.mensaje, c.adjuntos), c.referencias), c.adjuntos, reenviar, true),
  ]);
  return { mensajes: juntarSeguidos(mensajes), adjuntos };
}

/**
 * Dos mensajes seguidos del mismo rol (en el chat del proyecto llegan los avisos
 * de los diseños entre medio) se juntan en uno: los modelos esperan que alternen.
 */
function juntarSeguidos(mensajes: MensajeLlm[]): MensajeLlm[] {
  const salida: MensajeLlm[] = [];
  for (const m of mensajes) {
    const previo = salida[salida.length - 1];
    if (previo?.rol === "asistente" && m.rol === "asistente" && !previo.llamadas && !m.llamadas) {
      salida[salida.length - 1] = { rol: "asistente", contenido: `${previo.contenido}\n\n${m.contenido}` };
    } else if (previo?.rol === "usuario" && m.rol === "usuario") {
      const partes = (x: MensajeLlm & { rol: "usuario" }): ParteLlm[] =>
        typeof x.contenido === "string" ? [{ tipo: "texto", texto: x.contenido }] : x.contenido;
      salida[salida.length - 1] = { rol: "usuario", contenido: [...partes(previo), ...partes(m)] };
    } else salida.push(m);
  }
  return salida;
}

/* ── Las dependencias de un diseño (antes, en la ruta del chat) ───────────── */

async function disenoActual(disenoId: string): Promise<DisenoActual | null> {
  const v = await obtenerVersionActual(disenoId);
  if (!v) return null;
  const base: DisenoActual = { plantilla: v.plantilla, parametros: v.parametros, version: v.version, origen: v.origen };
  if (v.plantilla !== PLANTILLA_LIBRE) return base;
  const libre = await obtenerVersionLibreNumero(disenoId, v.version);
  return libre ? { ...base, codigo: libre.codigo, estado: libre.estado } : base;
}

function dependenciasLibre(disenoId: string): DependenciasLibre {
  let ultimoModelo: { codigo: string; glb_base64: string } | null = null;
  return {
    ejecutarCodigo: async (codigo) => {
      const r = await ejecutarCodigo(codigo, await contornosDeDiseno(disenoId));
      ultimoModelo = { codigo, glb_base64: r.glb_base64 };
      return r;
    },
    guardarVersionLibre: (codigo) => guardarVersionLibre({ disenoId, codigo, origen: "chat" }),
    guardarVersionLibreConMaterial: (codigo, material, acomodo, materiales) =>
      guardarVersionLibre({ disenoId, codigo, origen: "chat", material, acomodo: acomodo as unknown as Json, materiales }),
    renderizarActual: async (actual) => {
      if (actual.plantilla === PLANTILLA_LIBRE && actual.codigo) {
        if (ultimoModelo?.codigo === actual.codigo) return renderizar({ glb_base64: ultimoModelo.glb_base64 });
        return renderizar({ codigo: actual.codigo, contornos: await contornosDeDiseno(disenoId) });
      }
      const generado = await generarDiseno(actual.plantilla, actual.parametros);
      return renderizar({ glb_base64: generado.glb_base64 });
    },
    listarReferencias,
    leerReferencia,
    intentos: { n: 0 },
  };
}

async function preciosDePlanchas(codigos: string[]): Promise<Record<string, number>> {
  const productos = await productosPorCodigo(codigos);
  return Object.fromEntries([...productos].map(([codigo, p]) => [codigo, p.precio]));
}

function dependenciasDiseno(
  disenoId: string,
  libreActivo: boolean,
  conPrecios: boolean,
  adjuntos: readonly AdjuntoCad[],
  materialSugerido?: () => Promise<MaterialSugerido | null>,
): DependenciasCad {
  return {
    ...(materialSugerido ? { materialSugerido } : {}),
    listarPlantillas,
    obtenerPlantilla,
    generarDiseno,
    guardarVersion: ({ plantilla, parametros, versionPlantilla, material, acomodo, materiales }) =>
      guardarVersionDiseno({
        disenoId,
        plantilla,
        parametros,
        versionPlantilla,
        origen: "chat",
        material,
        acomodo: acomodo as unknown as Json,
        materiales,
      }),
    obtenerDisenoActual: () => disenoActual(disenoId),
    obtenerMaterial: () => obtenerMaterialDiseno(disenoId),
    obtenerMaterialesPorCopia: () => obtenerMaterialesPorCopia(disenoId),
    cargarAccesorios: async () => {
      const activos = (await cargarAccesorios()).filter((a) => a.activo);
      if (!activos.length) return [];
      const productos = await productosPorCodigo(activos.map((a) => a.codigo_odoo));
      return Array.from(productos, ([codigo, p]) => ({ codigo, nombre: p.nombre }));
    },
    cargarPlanchas: () => cargarCatalogoPlanchas(true),
    cargarConfigCortes,
    ...(conPrecios ? { cargarPrecios: preciosDePlanchas } : {}),
    crearDisenosEnProyecto: async (entrada) => {
      const diseno = await obtenerDiseno(disenoId);
      if (!diseno) throw new Error("El diseño ya no está disponible. Recarga la página.");
      return crearDisenosEnProyecto(
        {
          disenoActualId: disenoId,
          proyectoNombre: entrada.proyecto,
          disenos: entrada.disenos,
          adjuntos: archivosParaCopiar(adjuntos, entrada.adjuntos),
        },
        diseno.nombre,
      );
    },
    extraerContorno: (peticion) => extraerYGuardarContorno(disenoId, adjuntos, peticion),
    contornos: () => listarContornos(disenoId),
    ...(libreActivo ? { libre: dependenciasLibre(disenoId) } : {}),
  };
}

/* ── Las del agente del proyecto ───────────────────────────────────────────── */

const ESTADO_DISENO: Record<string, string> = {
  sin_version: "sin generar",
  plantilla: "de plantilla (listo)",
  borrador: "personalizado en borrador (falta aprobar)",
  aprobado: "personalizado aprobado (listo)",
};

const textoAgente = (e: EjecucionResumen | undefined): string | null =>
  e ? `${ESTADOS_EJECUCION[e.estado]}${e.resumen && esActiva(e.estado) ? `: ${e.resumen}` : ""}` : null;

async function disenosDelProyecto(proyectoId: string): Promise<{ nombre: string; disenos: DisenoDelProyecto[] } | null> {
  const p = await obtenerProyecto(proyectoId);
  if (!p) return null;
  const ejecuciones = await ultimasEjecucionesDe(p.disenos.map((d) => d.id));
  return {
    nombre: p.nombre,
    disenos: p.disenos.map((d) => {
      const e = ejecuciones[d.id];
      return {
        id: d.id,
        nombre: d.nombre,
        estado: ESTADO_DISENO[d.estado] ?? d.estado,
        version: d.version,
        agente: textoAgente(e),
        ocupado: !!e && esActiva(e.estado),
      };
    }),
  };
}

/**
 * Lanza el asistente de un diseño con un mensaje (el encargo del agente del
 * proyecto): crea su ejecución y le pide su primer tramo.
 */
async function encargarDiseno(
  disenoId: string,
  instruccion: string,
  entrada: { padreId: string; proyectoId: string; conPrecios: boolean; sesion: SesionTramo },
): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const contexto = contextoInicial({
    mensaje: instruccion,
    conPrecios: entrada.conPrecios,
    encargo: true,
    avisarProyecto: entrada.proyectoId,
  });
  let id: string;
  try {
    id = await crearEjecucion({ disenoId, padreId: entrada.padreId, contexto, resumen: "Encargo del proyecto" });
  } catch (e) {
    if (e instanceof EjecucionOcupada) return { ok: false, motivo: "su asistente ya está ocupado" };
    throw e;
  }
  await insertarEventos(id, [{ tipo: "inicio", mensaje: instruccion, encargo: true }]);
  if (!(await lanzarTramo(id, 0, entrada.sesion))) {
    // Sin poder lanzarlo ahora, queda pausado: lo retoma quien abra el diseño o el proyecto.
    await actualizarEjecucion(id, 0, { estado: "pausada", resumen: "Pausado: se retoma al abrir el diseño" });
  }
  return { ok: true };
}

function dependenciasProyecto(
  proyectoId: string,
  adjuntos: readonly AdjuntoCad[],
  entrada: { ejecucionId: string; conPrecios: boolean; sesion: SesionTramo },
): DependenciasProyecto {
  return {
    crearDisenos: async (e) => {
      const p = await obtenerProyecto(proyectoId);
      if (!p) throw new Error("El proyecto ya no está disponible.");
      return crearDisenosEnProyecto({ proyectoId, disenos: e.disenos, adjuntos: archivosParaCopiar(adjuntos, e.adjuntos) }, p.nombre);
    },
    listarDisenos: async () => (await disenosDelProyecto(proyectoId))?.disenos ?? [],
    asignarTarea: (disenoId, instruccion) =>
      encargarDiseno(disenoId, instruccion, {
        padreId: entrada.ejecucionId,
        proyectoId,
        conPrecios: entrada.conPrecios,
        sesion: entrada.sesion,
      }),
    verResultado: async (disenoId) => {
      const datos = await disenosDelProyecto(proyectoId);
      const d = datos?.disenos.find((x) => x.id === disenoId);
      if (!d) return null;
      const ultimos = await listarMensajes(disenoId, 2);
      const respuesta = [...ultimos].reverse().find((m) => m.rol === "asistente");
      return {
        nombre: d.nombre,
        version: d.version,
        estado: d.estado,
        agente: d.agente,
        ultimaRespuesta: respuesta ? respuesta.contenido.slice(0, 3000) : null,
      };
    },
  };
}

/* ── El emisor de eventos ──────────────────────────────────────────────────── */

/**
 * Junta los trozos de texto y de razonamiento (llegan de a pocas letras) y los
 * escribe cada poco, en orden. Lo demás se escribe enseguida.
 */
class Emisor {
  private pendientes: EventoChat[] = [];
  private cola: Promise<void> = Promise.resolve();
  private reloj: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly id: string) {}

  emitir(evento: EventoChat) {
    const ultimo = this.pendientes[this.pendientes.length - 1];
    if ((evento.tipo === "texto" || evento.tipo === "razonamiento") && ultimo?.tipo === evento.tipo) {
      ultimo.delta += evento.delta;
    } else {
      this.pendientes.push(evento.tipo === "texto" || evento.tipo === "razonamiento" ? { ...evento } : evento);
    }
    if (evento.tipo === "texto" || evento.tipo === "razonamiento") {
      this.reloj ??= setTimeout(() => void this.vaciar(), 400);
    } else void this.vaciar();
  }

  vaciar(): Promise<void> {
    if (this.reloj) clearTimeout(this.reloj);
    this.reloj = null;
    const lote = this.pendientes;
    this.pendientes = [];
    if (lote.length) {
      this.cola = this.cola.then(() =>
        insertarEventos(this.id, lote).catch((e) => console.error(`[cad] ejecución ${this.id}: guardar eventos`, e)),
      );
    }
    return this.cola;
  }
}

/* ── Los subagentes de un tramo ────────────────────────────────────────────── */

const segundos = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/**
 * Lo que corre en paralelo con el modelo principal durante un tramo
 * (`lib/cad/subagentes.ts`). Lo que terminan queda en `c.subagentes`, que se
 * guarda con el contexto.
 */
class SubagentesTramo {
  private material: Promise<ResultadoSubagenteMaterial | null> | null = null;
  private materialListo = false;
  private titulo: Promise<void> | null = null;
  private readonly corte = new AbortController();
  private readonly senal: AbortSignal;
  /** El turno ya cerró: lo que termine después no se anuncia. */
  private cerrado = false;

  constructor(
    private readonly id: string,
    private readonly c: ContextoEjecucion,
    private readonly emisor: Emisor,
    senal: AbortSignal,
  ) {
    this.senal = AbortSignal.any([senal, this.corte.signal]);
  }

  /**
   * El turno terminó: el subagente de material que siga buscando ya no hace
   * falta (el principal contestó sin él). Se corta y su ficha se cierra.
   */
  terminar() {
    if (this.material && !this.materialListo && !this.cerrado) {
      this.emisor.emitir({ tipo: "herramienta", nombre: SUBAGENTE_MATERIAL, estado: "fin", ok: true, resumen: "No hizo falta" });
    }
    this.cerrado = true;
    this.corte.abort();
  }

  /** El subagente de material: lee el pedido y busca la plancha mientras el principal diseña. */
  lanzarMaterial(anteriores: string, catalogo: Promise<GrupoPlancha[]>) {
    const s = (this.c.subagentes ??= {});
    if (s.materialLanzado || this.material) return;
    s.materialLanzado = true;
    this.emisor.emitir({ tipo: "herramienta", nombre: SUBAGENTE_MATERIAL, estado: "inicio" });
    this.material = (async () => {
      try {
        const r = await resolverMaterial({
          mensaje: this.c.mensaje,
          anteriores,
          catalogo: await catalogo,
          perfil: await perfilRapido(),
          senal: this.senal,
        });
        this.materialListo = true;
        if (this.cerrado) return null;
        s.material = r;
        this.c.usadas.push({ nombre: SUBAGENTE_MATERIAL, ok: true, resumen: r.resumen });
        this.emisor.emitir({ tipo: "herramienta", nombre: SUBAGENTE_MATERIAL, estado: "fin", ok: true, resumen: `${r.resumen} · ${segundos(r.duracionMs)}` });
        console.info(`[cad] ejecución ${this.id}: subagente de material en ${r.duracionMs} ms → ${r.resumen}`);
        return r;
      } catch (e) {
        // `resolverMaterial` no lanza: esto es el catálogo, que no se pudo leer.
        this.materialListo = true;
        if (this.cerrado) return null;
        console.error(`[cad] ejecución ${this.id}: subagente de material`, e);
        this.emisor.emitir({ tipo: "herramienta", nombre: SUBAGENTE_MATERIAL, estado: "fin", ok: false, resumen: "No se pudo leer el catálogo" });
        return null;
      }
    })();
  }

  /** Para `elegir_material` sin argumentos y `material_sugerido`: si todavía busca, se espera. */
  async materialSugerido(): Promise<MaterialSugerido | null> {
    const r = this.c.subagentes?.material ?? (await this.material);
    if (!r) return null;
    this.c.subagentes!.materialAvisado = true;
    return r.sugerido;
  }

  /** La nota para el principal, una sola vez, en cuanto el subagente terminó. */
  notaPendiente(): string | null {
    const s = this.c.subagentes;
    if (!s?.material || s.materialAvisado) return null;
    s.materialAvisado = true;
    return notaDeMaterial(s.material);
  }

  /** El título del diseño, con el modelo rápido, desde el inicio del turno (antes se hacía al final). */
  lanzarTitulo() {
    const s = (this.c.subagentes ??= {});
    if (!this.c.ponerTitulo || s.titulo || this.titulo) return;
    const texto = this.c.mensaje || this.c.adjuntos.map((a) => a.nombre.replace(/\.[a-z0-9]+$/i, "")).join(", ");
    this.titulo = (async () => {
      const perfil = await perfilRapido();
      s.titulo = await generarTitulo(texto, {
        transmitir: (p) => transmitirChat({ ...p, perfil }),
      });
    })().catch(() => {});
  }

  /** El título ya generado (se espera si todavía corre), o `null` si no se lanzó. */
  async tituloListo(): Promise<string | null> {
    await this.titulo;
    return this.c.subagentes?.titulo ?? null;
  }
}

/** Le agrega una nota al último resultado de herramienta de la lista. */
function agregarNota(lista: MensajeLlm[], nota: string) {
  for (let i = lista.length - 1; i >= 0; i--) {
    const m = lista[i];
    if (m.rol === "herramienta") {
      lista[i] = { ...m, contenido: `${m.contenido}\n\n${nota}` };
      return;
    }
  }
}

/** Las últimas líneas de la conversación en texto, para el subagente de material. */
function textoAnterior(historial: MensajeCad[]): string {
  return historial
    .slice(-6)
    .filter((m) => m.contenido.trim())
    .map((m) => `${m.rol === "usuario" ? "Persona" : "Asistente"}: ${m.contenido.trim().slice(0, 600)}`)
    .join("\n");
}

/**
 * Las plantillas con sus parámetros, para el prompt. Si la lista no trae los
 * esquemas, se piden en paralelo. Nunca lanza y no espera más de
 * `TOPE_PRECARGA_MS`: sin ellas, el modelo usa `listar_plantillas`.
 */
async function precargarPlantillas(): Promise<PlantillaCad[]> {
  const carga = (async () => {
    const lista = await listarPlantillas();
    return Promise.all(
      lista.map(async (p) =>
        Object.keys(p.esquema?.properties ?? {}).length ? p : ((await obtenerPlantilla(p.codigo).catch(() => null)) ?? p),
      ),
    );
  })().catch(() => [] as PlantillaCad[]);
  const tope = new Promise<PlantillaCad[]>((r) => setTimeout(() => r([]), TOPE_PRECARGA_MS));
  return Promise.race([carga, tope]);
}

/* ── Un tramo ──────────────────────────────────────────────────────────────── */

type Base = {
  sistema: string;
  herramientas: HerramientaLlm[];
  mensajes: MensajeLlm[];
  ejecutar: (nombre: string, argumentos: unknown) => Promise<ResultadoHerramienta>;
  /** Para el nombre automático y el aviso al proyecto. */
  nombre: string | null;
};

async function prepararDiseno(
  disenoId: string,
  c: ContextoEjecucion,
  sub: SubagentesTramo,
): Promise<Base | { error: string }> {
  // Todo lo que no depende de otra cosa va a la vez; los subagentes arrancan en
  // cuanto tienen lo suyo, antes de la primera vuelta del modelo principal.
  const catalogo = cargarCatalogoPlanchas(true);
  catalogo.catch(() => {});
  const plantillas = c.personalizado ? Promise.resolve([]) : precargarPlantillas();
  sub.lanzarTitulo();
  const [diseno, libreActivo, actual, historial] = await Promise.all([
    obtenerDiseno(disenoId),
    disenoLibreActivo() ? verificarSandbox().then((v) => v.ok) : Promise.resolve(false),
    disenoActual(disenoId),
    listarMensajes(disenoId, MAX_HISTORIAL),
  ]);
  if (!diseno) return { error: "El diseño ya no está disponible." };
  if (c.personalizado && !libreActivo) return { error: "El motor de diseño personalizado no está disponible. Intenta de nuevo cuando esté conectado." };
  if (hablaDeMaterial(c.mensaje)) sub.lanzarMaterial(textoAnterior(historial), catalogo);
  const [{ mensajes, adjuntos }, listaPlantillas, resumenCatalogo] = await Promise.all([
    conversacion(historial, c, disenoId),
    plantillas,
    catalogo.then((g) => catalogoResumido(g)).catch(() => ""),
  ]);
  const deps = dependenciasDiseno(disenoId, libreActivo, c.conPrecios, adjuntos, () => sub.materialSugerido());
  return {
    sistema: promptDeTurno(actual, {
      disenoLibre: libreActivo,
      personalizado: c.personalizado,
      plantillas: listaPlantillas,
      catalogo: resumenCatalogo,
    }),
    herramientas: herramientasDisponibles(libreActivo, c.personalizado),
    mensajes,
    ejecutar: (nombre, argumentos) => ejecutarHerramienta(nombre, argumentos, deps),
    nombre: diseno.nombre,
  };
}

async function prepararProyecto(
  proyectoId: string,
  c: ContextoEjecucion,
  entrada: { ejecucionId: string; sesion: SesionTramo },
): Promise<Base | { error: string }> {
  const datos = await disenosDelProyecto(proyectoId);
  if (!datos) return { error: "El proyecto ya no está disponible." };
  const historial = await listarMensajesProyecto(proyectoId, MAX_HISTORIAL);
  const { mensajes, adjuntos } = await conversacion(historial, c, proyectoId);
  const deps = dependenciasProyecto(proyectoId, adjuntos, { ejecucionId: entrada.ejecucionId, conPrecios: c.conPrecios, sesion: entrada.sesion });
  return {
    sistema: promptDeProyecto({ nombre: datos.nombre }, datos.disenos),
    herramientas: herramientasDeProyecto(),
    mensajes,
    ejecutar: (nombre, argumentos) => ejecutarHerramientaProyecto(nombre, argumentos, deps),
    nombre: datos.nombre,
  };
}

const resumenDe = (texto: string) => {
  const linea = texto.trim().split("\n").find((l) => l.trim()) ?? "";
  return linea.length > 140 ? `${linea.slice(0, 137)}…` : linea;
};

/**
 * Corre un tramo de la ejecución `id`, que ya se tomó (`tomarEjecucion`) con el
 * número `tramo`. No lanza: lo que falle queda en la ejecución y en sus eventos.
 */
export async function ejecutarTramo(id: string, tramo: number, sesion: SesionTramo): Promise<void> {
  const comienzo = Date.now();
  const emisor = new Emisor(id);
  const corte = new AbortController();
  /** Si la ejecución dejó de ser de este tramo (detenida, o la tomó otro). */
  let perdida = false;
  /** Si fue porque la detuvieron (si no, otro tramo la tomó y este solo se va). */
  let detenida = false;

  const latido = setInterval(() => {
    if (perdida) return;
    actualizarEjecucion(id, tramo, { latido: true })
      .then(async (sigue) => {
        if (sigue || perdida) return;
        perdida = true;
        detenida = (await leerEjecucion(id).catch(() => null))?.estado === "cancelada";
        corte.abort();
      })
      .catch(() => {});
  }, LATIDO_MS);

  const fila = await leerEjecucion(id).catch(() => null);
  const c = deContexto(fila?.contexto);
  if (!fila || !c) {
    clearInterval(latido);
    if (fila) await actualizarEjecucion(id, tramo, { estado: "error", error: "No se pudo retomar el turno." }).catch(() => {});
    return;
  }

  let vueltas = fila.vueltas;
  const sub = new SubagentesTramo(id, c, emisor, corte.signal);
  /** La vuelta que sigue razona lo normal: la primera del turno, o tras la respuesta de la persona. */
  let razonarCompleto = !c.turno.some((m) => m.rol === "asistente");
  const escribir = (delta: string) => {
    c.texto += delta;
    emisor.emitir({ tipo: "texto", delta });
  };
  const guardar = (extra: Parameters<typeof actualizarEjecucion>[2] = {}) =>
    actualizarEjecucion(id, tramo, { contexto: c, vueltas, ...extra }).catch((e) => {
      console.error(`[cad] ejecución ${id}: guardar`, e);
      return false;
    });

  try {
    if (tramo > 1) emisor.emitir({ tipo: "estado", estado: "corriendo" });

    // La respuesta a la pregunta que quedó pendiente vuelve al modelo como el resultado de la herramienta.
    if (c.preguntaPendiente && typeof c.respuesta === "string") {
      const respuesta = c.respuesta;
      c.turno.push({
        rol: "herramienta",
        idLlamada: c.preguntaPendiente.idLlamada,
        contenido: JSON.stringify({ respuesta }),
      });
      c.usadas.push({ nombre: NOMBRE_PREGUNTAR, ok: true, resumen: `${c.preguntaPendiente.pregunta} → ${respuesta}` });
      emisor.emitir({ tipo: "respuesta", texto: respuesta });
      razonarCompleto = true;
      c.preguntaPendiente = null;
      c.respuesta = null;
      await guardar({ resumen: "Sigue con tu respuesta" });
    }

    let base: Base | { error: string };
    try {
      base = fila.disenoId ? await prepararDiseno(fila.disenoId, c, sub) : await prepararProyecto(fila.proyectoId!, c, { ejecucionId: id, sesion });
    } catch (e) {
      if (e instanceof AdjuntoNoDisponible) base = { error: `${e.message} Vuelve a adjuntarlo.` };
      else throw e;
    }
    if ("error" in base) throw new ErrorTurno(base.error);

    const mensajes: MensajeLlm[] = [...base.mensajes, ...c.turno];

    for (;;) {
      if (perdida) break;
      // Sin tiempo para otra vuelta: el tramo siguiente sigue desde aquí.
      if (Date.now() - comienzo > PRESUPUESTO_TRAMO_MS) {
        await emisor.vaciar();
        clearInterval(latido);
        await guardar({ resumen: resumenDe(c.texto) || "Trabajando…" });
        if (!(await lanzarTramo(id, tramo, sesion))) {
          await guardar({ estado: "pausada", resumen: "Pausado: se retoma al volver a abrirlo" });
          await insertarEventos(id, [{ tipo: "estado", estado: "pausada" }]).catch(() => {});
        }
        return;
      }

      let textoDeVuelta = "";
      let pensadoDeVuelta = "";
      let bloques: BloqueRazonamiento[] = [];
      const llamadas: (LlamadaLlm & { argumentosInvalidos?: string })[] = [];
      const comienzoVuelta = Date.now();
      const razonamiento = razonarCompleto ? true : RAZONAMIENTO_SEGUIMIENTO;
      razonarCompleto = false;

      for await (const evento of transmitirChat({
        perfil: await perfilDeDiseno(),
        sistema: base.sistema,
        mensajes,
        herramientas: base.herramientas,
        exigirVision: true,
        razonamiento,
        senal: corte.signal,
      })) {
        if (evento.tipo === "razonamiento") {
          if (!pensadoDeVuelta && c.yaPenso) emisor.emitir({ tipo: "razonamiento", delta: "\n\n" });
          pensadoDeVuelta += evento.delta;
          c.yaPenso = true;
          emisor.emitir({ tipo: "razonamiento", delta: evento.delta });
        } else if (evento.tipo === "bloques_razonamiento") {
          bloques = evento.bloques;
        } else if (evento.tipo === "texto") {
          if (!textoDeVuelta && c.texto && !c.texto.endsWith("\n")) escribir("\n\n");
          textoDeVuelta += evento.delta;
          escribir(evento.delta);
        } else if (evento.tipo === "llamada_herramienta") {
          llamadas.push({ id: evento.id, nombre: evento.nombre, argumentos: evento.argumentos, argumentosInvalidos: evento.argumentosInvalidos });
        }
      }
      if (perdida) break;
      vueltas++;
      console.info(
        `[cad] ejecución ${id}: vuelta ${vueltas} en ${Date.now() - comienzoVuelta} ms` +
          ` (razonamiento ${razonamiento === true ? "normal" : razonamiento}, ${llamadas.length} herramientas: ${llamadas.map((l) => l.nombre).join(", ") || "ninguna"})`,
      );

      if (llamadas.length === 0) break;

      if (vueltas >= MAX_VUELTAS) {
        if (c.texto && !c.texto.endsWith("\n")) escribir("\n\n");
        escribir("Me detuve porque este pedido me estaba tomando demasiados pasos. Dime cómo seguimos.");
        break;
      }

      const asistente: MensajeLlm = {
        rol: "asistente",
        contenido: textoDeVuelta,
        llamadas: llamadas.map(({ id: idLlamada, nombre, argumentos }) => ({ id: idLlamada, nombre, argumentos })),
        ...(bloques.length ? { razonamiento: { texto: pensadoDeVuelta, bloques } } : {}),
      };
      mensajes.push(asistente);
      c.turno.push(asistente);

      // La pregunta va al final: primero se resuelve lo demás que pidió en la misma vuelta.
      const orden = [...llamadas].sort((a, b) => Number(a.nombre === NOMBRE_PREGUNTAR) - Number(b.nombre === NOMBRE_PREGUNTAR));
      const puedePreguntar = base.herramientas.some((h) => h.nombre === NOMBRE_PREGUNTAR);
      let pregunto = false;

      const resolver = (llamada: (typeof orden)[number]): Promise<ResultadoHerramienta> | ResultadoHerramienta =>
        !base.herramientas.some((h) => h.nombre === llamada.nombre)
          ? { ok: false, contenido: "Herramienta no disponible en este modo. Continúa con las herramientas indicadas.", resumen: "Herramienta no disponible" }
          : llamada.argumentosInvalidos
            ? {
                ok: false,
                contenido: JSON.stringify({
                  error: {
                    codigo: "argumentos_invalidos",
                    mensaje: "Los argumentos no eran un objeto JSON válido. Vuelve a llamar con JSON correcto.",
                    recibido: llamada.argumentosInvalidos,
                  },
                }),
                resumen: "Argumentos inválidos",
              }
            : llamada.nombre === NOMBRE_PREGUNTAR
              ? {
                  ok: false,
                  contenido: JSON.stringify({
                    error: { codigo: pregunto ? "una_pregunta_a_la_vez" : "pregunta_invalida", mensaje: "Haz una sola pregunta, con 2 a 4 opciones." },
                  }),
                  resumen: "Pregunta inválida",
                }
              : base.ejecutar(llamada.nombre, llamada.argumentos);

      // Las de solo lectura seguidas corren a la vez; las que cambian el diseño, de a una y en orden.
      for (const lote of lotesDeLlamadas(orden)) {
        if (perdida) break;

        const [primera] = lote;
        if (lote.length === 1 && puedePreguntar && primera.nombre === NOMBRE_PREGUNTAR && !pregunto) {
          const pregunta = leerPregunta(primera.argumentos);
          if (pregunta) {
            pregunto = true;
            c.preguntaPendiente = { idLlamada: primera.id, pregunta: pregunta.pregunta };
            emisor.emitir({ tipo: "pregunta", pregunta });
            continue;
          }
        }

        for (const llamada of lote) emisor.emitir({ tipo: "herramienta", nombre: llamada.nombre, estado: "inicio" });
        const resultados = await Promise.all(
          lote.map(async (llamada) => {
            const t0 = Date.now();
            const resultado = await resolver(llamada);
            return { resultado, ms: Date.now() - t0 };
          }),
        );
        if (lote.length > 1 || resultados[0].ms > 1000) {
          console.info(
            `[cad] ejecución ${id}: ${lote.map((l, i) => `${l.nombre} ${resultados[i].ms} ms`).join(", ")}${lote.length > 1 ? " (en paralelo)" : ""}`,
          );
        }

        lote.forEach((llamada, i) => {
          const { resultado, ms } = resultados[i];
          const deHerramienta: MensajeLlm = {
            rol: "herramienta",
            idLlamada: llamada.id,
            contenido: resultado.contenido,
            ...(resultado.imagenes?.length ? { imagenes: resultado.imagenes } : {}),
          };
          mensajes.push(deHerramienta);
          c.turno = recortarImagenes([...c.turno, deHerramienta]);
          const vista = {
            ...(resultado.imagenChat ? { imagen: resultado.imagenChat } : {}),
            ...(resultado.aviso ? { aviso: resultado.aviso } : {}),
          };
          c.usadas.push({ nombre: llamada.nombre, ok: resultado.ok, resumen: resultado.resumen, ...vista });
          emisor.emitir({ tipo: "herramienta", nombre: llamada.nombre, estado: "fin", ok: resultado.ok, resumen: resultado.resumen, duracionMs: ms, ...vista });
          if (resultado.diseno) emisor.emitir({ tipo: "diseno", ...resultado.diseno });
        });
      }
      if (perdida) break;

      // Lo que el subagente de material encontró mientras tanto, al final del último resultado.
      const nota = pregunto ? null : sub.notaPendiente();
      if (nota) {
        agregarNota(mensajes, nota);
        agregarNota(c.turno, nota);
      }

      if (pregunto) {
        // Espera a la persona: no queda nada corriendo. Contestar la deja pausada y lanza un tramo.
        await emisor.vaciar();
        clearInterval(latido);
        const pregunta = leerPregunta(orden.find((l) => l.id === c.preguntaPendiente?.idLlamada)?.argumentos);
        await guardar({ estado: "esperando_respuesta", pregunta, resumen: c.preguntaPendiente?.pregunta ?? "Pregunta" });
        return;
      }

      await guardar({ resumen: c.usadas[c.usadas.length - 1]?.resumen ?? "Trabajando…" });
    }
  } catch (e) {
    if (!perdida) {
      const mensaje =
        e instanceof ErrorTurno
          ? e.message
          : e instanceof ErrorLlm
            ? e.message
            : "El asistente falló. Intenta de nuevo.";
      if (e instanceof ErrorLlm) console.error(`[cad] ejecución ${id}: modelo (${e.codigo}${e.estado ? ` ${e.estado}` : ""})`, e.message);
      else if (!(e instanceof ErrorTurno)) console.error(`[cad] ejecución ${id}`, e);
      emisor.emitir({ tipo: "error", mensaje });
      await cerrar(id, tramo, c, fila, emisor, sub, { estado: "error", error: mensaje, vueltas });
      clearInterval(latido);
      return;
    }
  }

  clearInterval(latido);
  if (perdida && !detenida) {
    // Otro tramo la retomó (este se dio por muerto): lo que siga es cosa suya.
    await emisor.vaciar();
    return;
  }
  await cerrar(id, tramo, c, fila, emisor, sub, { estado: perdida ? null : "completada", vueltas });
}

class ErrorTurno extends Error {}

/**
 * El turno terminó (bien, con error o detenido): se guarda la conversación si
 * dejó algo, se le pone nombre al diseño, se avisa al proyecto y se cierra.
 */
async function cerrar(
  id: string,
  tramo: number,
  c: ContextoEjecucion,
  fila: NonNullable<Awaited<ReturnType<typeof leerEjecucion>>>,
  emisor: Emisor,
  sub: SubagentesTramo,
  fin: { estado: "completada" | "error" | null; error?: string; vueltas: number },
) {
  sub.terminar();
  // Detenida a media pregunta: la pregunta queda contada como sin respuesta.
  if (c.preguntaPendiente) c.usadas.push({ nombre: NOMBRE_PREGUNTAR, ok: false, resumen: `${c.preguntaPendiente.pregunta} → sin respuesta` });
  const texto = c.texto.trim();
  const dejoAlgo = !!texto || c.usadas.length > 0;
  const destino = fila.disenoId ? { disenoId: fila.disenoId } : { proyectoId: fila.proyectoId! };

  if (dejoAlgo) {
    try {
      const inicio = new Date(c.inicio);
      await agregarMensaje({
        ...destino,
        rol: "usuario",
        contenido: c.encargo ? `(Encargo del agente del proyecto)\n${c.mensaje}` : c.mensaje,
        referencias: c.referencias,
        adjuntos: c.adjuntos,
        creadoEn: inicio.toISOString(),
      });
      await agregarMensaje({
        ...destino,
        rol: "asistente",
        contenido: texto,
        herramientas: c.usadas,
        creadoEn: new Date(Math.max(Date.now(), inicio.getTime() + 1)).toISOString(),
      });
    } catch (e) {
      console.error(`[cad] ejecución ${id}: guardar la conversación`, e);
      emisor.emitir({ tipo: "error", mensaje: "La respuesta no se pudo guardar: al recargar no estará en la conversación." });
    }
  }

  if (fila.disenoId && c.ponerTitulo && dejoAlgo) {
    try {
      const diseno = await obtenerDiseno(fila.disenoId);
      if (diseno?.nombre === NOMBRE_POR_DEFECTO) {
        // Casi siempre ya está: lo generó el modelo rápido en paralelo, desde el inicio del turno.
        const nombre =
          (await sub.tituloListo()) ??
          (await generarTitulo(c.mensaje || c.adjuntos.map((a) => a.nombre.replace(/\.[a-z0-9]+$/i, "")).join(", ")));
        if (await renombrarSiPorDefecto(fila.disenoId, nombre)) emisor.emitir({ tipo: "nombre", nombre });
      }
    } catch (e) {
      console.error(`[cad] ejecución ${id}: poner el nombre`, e);
    }
  }

  // El agente del proyecto se entera (y la persona lo ve en el chat del proyecto).
  if (fila.disenoId && c.avisarProyecto) {
    try {
      const diseno = await obtenerDiseno(fila.disenoId);
      const como = fin.estado === "error" ? `tuvo un error: ${fin.error}` : fin.estado === null ? "se detuvo" : "terminó";
      const cuerpo = texto ? `\n\n${texto.length > 1500 ? `${texto.slice(0, 1500)}…` : texto}` : "";
      await agregarMensaje({
        proyectoId: c.avisarProyecto,
        rol: "asistente",
        contenido: `**«${diseno?.nombre ?? "Diseño"}»** · su asistente ${como}.${cuerpo}`,
      });
    } catch (e) {
      console.error(`[cad] ejecución ${id}: avisar al proyecto`, e);
    }
  }

  emisor.emitir({ tipo: "fin" });
  await emisor.vaciar();
  if (fin.estado) {
    await actualizarEjecucion(id, tramo, {
      estado: fin.estado,
      contexto: {},
      pregunta: null,
      vueltas: fin.vueltas,
      resumen: fin.estado === "error" ? (fin.error ?? "Error") : resumenDe(texto) || "Listo",
      ...(fin.error ? { error: fin.error } : {}),
    }).catch((e) => console.error(`[cad] ejecución ${id}: cerrar`, e));
  } else {
    await limpiarContexto(id).catch(() => {});
  }
}

/* ── Para las rutas ────────────────────────────────────────────────────────── */

export { EjecucionOcupada, ejecucionActiva };
