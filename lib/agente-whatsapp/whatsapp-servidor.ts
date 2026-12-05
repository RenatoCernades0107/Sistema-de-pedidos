/**
 * Lo que hace el webhook de WhatsApp con cada lote de mensajes, del lado del
 * servidor. Llega sin sesión: todo lo de la base pasa por las funciones `wa_*`
 * con la clave del agente (`secreto.ts`), y lo de WhatsApp por Kapso (`canal.ts`).
 *
 * Por cada conversación del lote:
 *   1. Guarda los mensajes (los repetidos, por wamid, se saltan).
 *   2. Si llegó algo nuevo del cliente y la conversación es del agente, decide si
 *      al cliente le falta otro mensaje (`completitud.ts`): si falta, espera ~40 s
 *      al siguiente; si no, sigue. Cada mensaje nuevo invalida la espera del
 *      anterior, y solo quien tiene el token vigente reclama la respuesta: una
 *      ráfaga de mensajes se responde una sola vez.
 *   3. Hace responder al agente con el mismo motor que el área de pruebas.
 *   4. Guarda la respuesta solo si la conversación sigue siendo del agente y no
 *      llegó otro mensaje mientras el modelo pensaba, y entonces la manda por
 *      WhatsApp. Si el agente derivó, no manda nada.
 *   5. Si algo falla (el modelo, el envío), la conversación pasa a "necesita
 *      atención": que la vea una persona antes que dejar al cliente sin respuesta.
 *      Lo mismo si algo se cuelga: hay tiempos máximos (`limites`) para llegar
 *      antes de que la plataforma mate la función sin avisar a nadie.
 */

import { clienteServidor } from "@/lib/supabase-servidor";
import { pdfComoArchivo, type ParteLlm } from "@/lib/llm/inferhub";
import { paginasDePdf } from "@/lib/pdf-texto";
import { deGrupo, type FilaGrupo } from "@/lib/cortes-servidor";
import { armarDatosListaPrecios } from "@/lib/lista-precios-servidor";
import { leerConfigListaPrecios } from "@/lib/lista-precios-config";
import { leerConfigEmpresa } from "@/lib/empresa-config";
import { MONEDAS_CUENTA, TIPOS_CUENTA, type MonedaCuenta, type TipoCuenta } from "@/lib/cuentas-bancarias";
import { deAdjuntos, esTipoAdjunto, type TipoAdjunto } from "@/lib/cad/adjuntos";
import type { Json } from "@/lib/supabase-tipos";
import { leerAjustesAgente } from "./ajustes";
import { clienteWhatsApp, enviarRespuesta } from "./canal";
import { agenteConfigurado, perfilDelAgente } from "./config";
import { esperaSegundos, faltaOtroMensaje, topeEsperaSegundos } from "./completitud";
import { leerConfigModelos } from "@/lib/llm/modelos-config";
import { fragmentosDeFilas, vectorDeConsulta } from "./conocimiento-servidor";
import { unaVez } from "./contexto-servidor";
import type { ArchivoEnviable, ContextoHerramientas } from "./herramientas";
import { responderMensaje } from "./motor";
import { buscarPrecios } from "./precios";
import { leerAnuncio, leerAdjuntos, leerRol } from "./pruebas";
import { AGENTE_SIN_SECRETO, claveDelAgente } from "./secreto";
import { BUCKET_CONOCIMIENTO, esMimeDocumento, esTipoDocumento, type AdjuntoCliente, type TurnoHistorial } from "./tipos";
import { leerAdjuntosWhatsapp, type AdjuntoWhatsapp, type EventoWhatsapp } from "./webhook";
import { MOTIVO_RESPUESTA_CAMPANA, registrarRespuestasMarketing } from "@/lib/marketing/respuestas-servidor";

type Supabase = Awaited<ReturnType<typeof clienteServidor>>;

/** Cuántos archivos del cliente van enteros al modelo; los anteriores, solo nombrados. */
const ADJUNTOS_ENTEROS = 4;
/** Lo que pesa como mucho un archivo que se le pasa al modelo. */
const MAX_BYTES_MEDIO = 10 * 1024 * 1024;

const log = (...args: unknown[]) => console.error("[whatsapp]", ...args);

/* ── El contexto del agente, sin sesión ──────────────────────────────────────── */

interface DatosWa {
  empresa: unknown;
  ajustes: unknown;
  modelos?: unknown;
  lista_precios: unknown;
  cuentas: { banco: string; tipo: string; moneda: string; numero: string; cci: string | null }[];
  archivos: { id: string; nombre: string; tipo: string; mime: string; descripcion: string; ruta: string }[];
}

/** El contexto del agente leído con la clave, para el webhook. */
export function contextoWhatsapp(supabase: Supabase, clave: string) {
  const datos = unaVez(async (): Promise<DatosWa> => {
    const { data, error } = await supabase.rpc("wa_contexto", { p_clave: clave });
    if (error) throw new Error(`No se pudo leer el contexto del agente: ${error.message}`);
    return data as unknown as DatosWa;
  });

  const lista = unaVez(async () => {
    const { data, error } = await supabase.rpc("wa_catalogo", { p_clave: clave });
    if (error) throw new Error(`No se pudo leer el catálogo: ${error.message}`);
    const c = data as unknown as {
      grupos: FilaGrupo[];
      accesorios: { codigo_odoo: string; categoria_id: string; activo: boolean }[];
      categorias: { id: string; nombre: string; orden: number }[];
    };
    const grupos = c.grupos
      .map(deGrupo)
      .map((g) => ({ ...g, formatos: g.formatos.filter((f) => f.activo) }))
      .filter((g) => g.formatos.length > 0);
    return armarDatosListaPrecios(grupos, c.accesorios, c.categorias);
  });

  const archivos = async (): Promise<(ArchivoEnviable & { ruta: string })[]> =>
    (await datos()).archivos.flatMap((a) =>
      esTipoDocumento(a.tipo) && esMimeDocumento(a.mime)
        ? [{ documentoId: a.id, nombre: a.nombre, tipo: a.tipo, mime: a.mime, descripcion: a.descripcion, ruta: a.ruta }]
        : [],
    );

  const contexto: ContextoHerramientas = {
    buscarPrecios: async (consulta) => buscarPrecios(await lista(), consulta),
    buscarInformacion: async (consulta) => {
      const vector = await vectorDeConsulta(consulta);
      const { data, error } = await supabase.rpc("wa_buscar_fragmentos", {
        p_clave: clave,
        p_texto: consulta,
        ...vector,
        p_limite: 6,
      });
      if (error) throw new Error(`No se pudo buscar en los documentos: ${error.message}`);
      return fragmentosDeFilas(data ?? []);
    },
    datosEmpresa: async () => {
      const d = await datos();
      return {
        ...leerConfigEmpresa(d.empresa),
        cuentas: d.cuentas.map((c) => ({
          banco: c.banco,
          tipo: TIPOS_CUENTA[c.tipo as TipoCuenta] ?? c.tipo,
          moneda: MONEDAS_CUENTA[c.moneda as MonedaCuenta] ?? c.moneda,
          numero: c.numero,
          cci: c.cci,
        })),
      };
    },
    archivosEnviables: archivos,
  };

  return { contexto, datos, archivos };
}

/* ── Los tiempos máximos ─────────────────────────────────────────────────────── */

/** En un objeto para que las pruebas no esperen de verdad. */
export const limites = {
  /**
   * Desde que empieza el lote, esperas incluidas. Por debajo del `maxDuration`
   * (300 s) de las rutas: queda margen para pedir atención.
   */
  totalMs: 270_000,
  /** Lo que puede tardar una respuesta. Menos que el candado de la base (3 min): si no, la reclamaría otra función. */
  respuestaMs: 170_000,
  /** Bajar un archivo de Kapso. */
  descargaMs: 20_000,
};

/** La promesa, o el motivo del aborto si la señal salta antes (aunque la promesa no la escuche). */
function antesDe<T>(promesa: Promise<T>, senal: AbortSignal): Promise<T> {
  return new Promise<T>((resolver, rechazar) => {
    const cortar = () => rechazar(senal.reason);
    if (senal.aborted) cortar();
    else senal.addEventListener("abort", cortar, { once: true });
    promesa.then(resolver, rechazar).finally(() => senal.removeEventListener("abort", cortar));
  });
}

/* ── Los archivos del cliente ────────────────────────────────────────────────── */

/** Baja un archivo de Kapso (con su clave). */
async function bajarDeKapso(url: string): Promise<Buffer> {
  const respuesta = await fetch(url, {
    headers: { "X-API-Key": process.env.KAPSO_API_KEY?.trim() ?? "" },
    cache: "no-store",
    // Cubre también la lectura del cuerpo.
    signal: AbortSignal.timeout(limites.descargaMs),
  });
  if (!respuesta.ok) throw new Error(`Kapso respondió ${respuesta.status} al bajar un archivo`);
  const bytes = Buffer.from(await respuesta.arrayBuffer());
  if (bytes.length > MAX_BYTES_MEDIO) throw new Error("el archivo pesa demasiado");
  return bytes;
}

/** Lo que el modelo ve de un archivo de WhatsApp: imagen o PDF. Lo demás, solo nombrado. */
async function partesDeMedio(a: AdjuntoWhatsapp): Promise<ParteLlm[] | undefined> {
  if (!esTipoAdjunto(a.mime)) return undefined;
  try {
    const bytes = await bajarDeKapso(a.url);
    if (a.mime.startsWith("image/")) {
      return [
        { tipo: "texto", texto: `[Imagen adjunta: ${a.nombre}]` },
        { tipo: "imagen", url: `data:${a.mime};base64,${bytes.toString("base64")}` },
      ];
    }
    if (pdfComoArchivo()) {
      return [
        { tipo: "texto", texto: `[PDF adjunto: ${a.nombre}]` },
        { tipo: "archivo", nombre: a.nombre, mime: a.mime, datos: bytes.toString("base64") },
      ];
    }
    const { paginas } = await paginasDePdf(bytes, { maxPaginas: 20, maxCaracteres: 20_000 });
    const texto = paginas.map((p) => `— Página ${p.numero} —\n${p.texto}`).join("\n\n");
    return [{ tipo: "texto", texto: texto ? `[PDF adjunto: ${a.nombre}]\n${texto}` : `[PDF adjunto sin texto: ${a.nombre}]` }];
  } catch (e) {
    log("bajar archivo", e instanceof Error ? e.message : e);
    return [{ tipo: "texto", texto: `[Adjuntó ${a.nombre}, pero no se pudo abrir]` }];
  }
}

/** Un archivo de WhatsApp como adjunto del cliente para el motor (la "ruta" es su URL de Kapso). */
const comoAdjuntoCliente = (a: AdjuntoWhatsapp): AdjuntoCliente => ({
  ruta: a.url,
  nombre: a.nombre,
  mime: a.mime as TipoAdjunto,
  tamano: a.tamano,
});

/* ── Responder ───────────────────────────────────────────────────────────────── */

async function pedirAtencion(supabase: Supabase, clave: string, conversacion: string, motivo: string) {
  const { error } = await supabase.rpc("wa_pedir_atencion", {
    p_clave: clave,
    p_conversacion: conversacion,
    p_motivo: motivo.slice(0, 300),
  });
  if (error) log("pedir atención", error.message);
}

interface DatosRespuesta {
  conversacion: string;
  phoneNumberId: string;
  telefono: string;
  /** Para el "escribiendo…"; vacío si no se sabe. */
  ultimoWamid: string;
  anuncio: unknown;
  /** El token con el que se reclamó la respuesta: si cambió al guardar, llegó otro mensaje. */
  token?: string | null;
  /** La hora (ms) a la que hay que haber terminado: ver `limites.totalMs`. */
  vence: number;
}

async function liberar(supabase: Supabase, clave: string, conversacion: string) {
  const { error } = await supabase.rpc("wa_liberar_respuesta", { p_clave: clave, p_conversacion: conversacion });
  if (error) log("liberar respuesta", error.message);
}

/** La conversación para el modelo (`wa_historial`: los últimos 60 mensajes). */
async function leerHistorial(supabase: Supabase, clave: string, conversacion: string) {
  const { data: filas, error } = await supabase.rpc("wa_historial", { p_clave: clave, p_conversacion: conversacion });
  return { filas, error };
}

function turnosDe(filas: NonNullable<Awaited<ReturnType<typeof leerHistorial>>["filas"]>): TurnoHistorial[] {
  return filas.map((f) => {
    const rol = leerRol(f.rol);
    return {
      rol,
      contenido: f.contenido,
      adjuntos: rol === "agente" ? leerAdjuntos(f.adjuntos) : undefined,
      adjuntosCliente:
        rol === "cliente" ? [...deAdjuntos(f.adjuntos), ...leerAdjuntosWhatsapp(f.adjuntos).map(comoAdjuntoCliente)] : undefined,
    };
  });
}

/**
 * Hace responder al agente sin pasarse del tiempo. Si algo se cuelga (el modelo,
 * una descarga, la base, el envío), la conversación pasa a una persona y queda en
 * el log en qué paso fue.
 */
async function responder(supabase: Supabase, clave: string, c: DatosRespuesta) {
  const corte = new AbortController();
  const plazo = Math.max(0, Math.min(limites.respuestaMs, c.vence - Date.now()));
  const reloj = setTimeout(() => corte.abort(), plazo);
  let paso = "empezar";
  try {
    await antesDe(contestar(supabase, clave, c, corte.signal, (p) => (paso = p)), corte.signal);
  } catch (e) {
    if (!corte.signal.aborted) throw e;
    log(`tiempo agotado al ${paso} (${Math.round(plazo / 1000)} s)`, c.conversacion);
    await pedirAtencion(supabase, clave, c.conversacion, `el agente tardó demasiado: se colgó al ${paso}`);
  } finally {
    clearTimeout(reloj);
  }
}

/** La respuesta en sí. Con `senal` abortada ya no guarda ni envía: de eso se encargó `responder`. */
async function contestar(
  supabase: Supabase,
  clave: string,
  c: DatosRespuesta,
  senal: AbortSignal,
  enPaso: (paso: string) => void,
) {
  if (!agenteConfigurado()) return pedirAtencion(supabase, clave, c.conversacion, "el agente no está configurado");
  const whatsapp = clienteWhatsApp();
  if (!whatsapp) return pedirAtencion(supabase, clave, c.conversacion, "falta la clave de Kapso (KAPSO_API_KEY)");

  // "Escribiendo…" en el teléfono del cliente mientras el agente piensa. Si falla, da igual.
  if (c.ultimoWamid) {
    whatsapp.messages
      .markRead({ phoneNumberId: c.phoneNumberId, messageId: c.ultimoWamid, typingIndicator: { type: "text" } })
      .catch((e: unknown) => log("marcar leído", e instanceof Error ? e.message : e));
  }

  enPaso("leer la conversación");
  const { filas, error } = await leerHistorial(supabase, clave, c.conversacion);
  if (error) return pedirAtencion(supabase, clave, c.conversacion, `no se pudo leer la conversación: ${error.message}`);

  const historial = turnosDe(filas ?? []);

  // Los archivos más recientes del cliente van enteros (imagen o PDF).
  const medios = (filas ?? []).flatMap((f) => (leerRol(f.rol) === "cliente" ? leerAdjuntosWhatsapp(f.adjuntos) : []));
  const recientes = medios.slice(-ADJUNTOS_ENTEROS);
  enPaso("abrir los archivos del cliente");
  const partes = new Map<string, ParteLlm[] | undefined>(
    await Promise.all(recientes.map(async (a) => [a.url, await partesDeMedio(a)] as const)),
  );

  const { contexto, datos, archivos } = contextoWhatsapp(supabase, clave);
  let respuesta;
  try {
    enPaso("leer los datos del agente");
    const d = await datos();
    if (senal.aborted) return;
    enPaso("pensar la respuesta (modelo y consultas)");
    respuesta = await responderMensaje({
      senal,
      historial,
      anuncio: leerAnuncio(c.anuncio),
      ajustes: leerAjustesAgente(d.ajustes),
      contexto,
      perfil: perfilDelAgente(leerConfigModelos(d.modelos).whatsapp),
      notaPrecios: leerConfigListaPrecios(d.lista_precios).notaPie,
      partesDe: (a) => partes.get(a.ruta),
    });
  } catch (e) {
    if (senal.aborted) return;
    log("responder", e);
    return pedirAtencion(supabase, clave, c.conversacion, `el agente falló: ${e instanceof Error ? e.message : "error"}`);
  }

  const textos = respuesta.mensajes.flatMap((m) => (m.tipo === "texto" ? [m.texto] : []));
  const enviados = respuesta.mensajes.flatMap((m) => (m.tipo === "archivo" ? [{ ...m.adjunto, texto: m.texto }] : []));
  if (senal.aborted) return;
  enPaso("guardar la respuesta");
  const { data: puede, error: errorGuardar } = await supabase.rpc("wa_guardar_respuesta", {
    p_clave: clave,
    p_conversacion: c.conversacion,
    p_contenido: textos.join("\n\n"),
    p_adjuntos: (enviados.length ? enviados : null) as unknown as Json,
    p_traza: respuesta.traza as unknown as Json,
    p_derivado: respuesta.derivado,
    p_motivo: respuesta.motivoDerivacion ?? null,
    ...(c.token ? { p_token: c.token } : {}),
  });
  if (errorGuardar) {
    log("guardar respuesta", errorGuardar.message);
    return liberar(supabase, clave, c.conversacion);
  }
  // Un asesor la tomó mientras el agente pensaba, llegó otro mensaje del cliente
  // (esa respuesta ya quedó vieja y la dará quien tenga el token nuevo), o el
  // agente derivó: no se manda nada.
  if (!puede || respuesta.mensajes.length === 0 || senal.aborted) return;

  enPaso("enviar por WhatsApp (puede haber llegado en parte)");
  try {
    const rutas = new Map((await archivos()).map((a) => [a.documentoId, a.ruta]));
    const aFirmar = enviados.flatMap((a) => (rutas.has(a.documentoId) ? [rutas.get(a.documentoId)!] : []));
    const enlaces = new Map<string, string>();
    if (aFirmar.length) {
      const { data } = await supabase.storage.from(BUCKET_CONOCIMIENTO).createSignedUrls(aFirmar, 3600);
      const porRuta = new Map((data ?? []).flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl] as const] : [])));
      for (const [id, ruta] of rutas) if (porRuta.has(ruta)) enlaces.set(id, porRuta.get(ruta)!);
    }
    await enviarRespuesta(whatsapp, { phoneNumberId: c.phoneNumberId, to: c.telefono }, respuesta.mensajes, enlaces);
  } catch (e) {
    if (senal.aborted) return;
    log("enviar", e);
    await pedirAtencion(
      supabase,
      clave,
      c.conversacion,
      `no se pudo enviar por WhatsApp: ${e instanceof Error ? e.message : "error"}`,
    );
  }
}

/* ── Esperar al siguiente mensaje, y responder una sola vez ──────────────────── */

/** Las pausas, en un objeto para que las pruebas no esperen de verdad. */
export const pausas = {
  dormir: (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms)),
};

/** Margen para que el reloj de la base (que fija la hora) ya haya pasado cuando reclamamos. */
const MARGEN_ESPERA_MS = 1000;
/** Si otra respuesta está en curso, cada cuánto se vuelve a mirar y hasta cuándo. */
const REINTENTO_MS = 3000;
const MAX_REINTENTOS = 50;

type Reclamo = "ok" | "espera" | "obsoleto" | "ocupado";

async function reclamar(supabase: Supabase, clave: string, conversacion: string, token: string): Promise<Reclamo> {
  const { data, error } = await supabase.rpc("wa_tomar_respuesta", {
    p_clave: clave,
    p_conversacion: conversacion,
    p_token: token,
  });
  if (error) {
    log("reclamar respuesta", error.message);
    return "obsoleto";
  }
  return data === "ok" || data === "espera" || data === "ocupado" ? data : "obsoleto";
}

/**
 * Llegó un mensaje nuevo del cliente. Decide si falta otro; si falta, espera; y
 * responde solo si este mensaje sigue siendo el último de la ráfaga.
 */
async function esperarYResponder(supabase: Supabase, clave: string, c: Omit<DatosRespuesta, "token">) {
  let falta = false;
  const espera = esperaSegundos();
  if (espera > 0 && agenteConfigurado()) {
    const { filas } = await leerHistorial(supabase, clave, c.conversacion);
    falta = await faltaOtroMensaje(turnosDe(filas ?? []), { perfil: perfilDelAgente() });
  }

  const { data: token, error } = await supabase.rpc("wa_programar_respuesta", {
    p_clave: clave,
    p_conversacion: c.conversacion,
    p_espera_seg: falta ? espera : 0,
    p_tope_seg: topeEsperaSegundos(),
  });
  if (error) {
    // Sin el control de ráfagas (p. ej. falta la migración) es mejor contestar que dejar al cliente en visto.
    log("programar respuesta", error.message);
    return responder(supabase, clave, c);
  }
  if (!token) return; // ya no es del agente

  if (falta) await pausas.dormir(espera * 1000 + MARGEN_ESPERA_MS);

  for (let intento = 0; intento <= MAX_REINTENTOS; intento++) {
    const r = await reclamar(supabase, clave, c.conversacion, token);
    if (r === "ok") return responder(supabase, clave, { ...c, token });
    if (r === "obsoleto") return; // llegó otro mensaje (él responde) o ya se respondió
    await pausas.dormir(r === "espera" ? MARGEN_ESPERA_MS : REINTENTO_MS);
  }
  log("la respuesta sigue ocupada; la recogerá la red de seguridad", c.conversacion);
}

/**
 * La red de seguridad (la llama el cron por `/api/whatsapp/pendientes`): contesta
 * lo que quedó sin contestar porque la función que esperaba se cortó. Nunca lanza.
 */
export async function procesarPendientes(): Promise<number> {
  const clave = claveDelAgente();
  if (!clave) {
    log(AGENTE_SIN_SECRETO);
    return 0;
  }
  try {
    const vence = Date.now() + limites.totalMs;
    const supabase = await clienteServidor();
    const { data, error } = await supabase.rpc("wa_pendientes", { p_clave: clave });
    if (error) {
      log("pendientes", error.message);
      return 0;
    }
    let respondidas = 0;
    await Promise.all(
      (data ?? []).map(async (p) => {
        try {
          if (!p.token || !p.phone_number_id || !p.telefono) return;
          if ((await reclamar(supabase, clave, p.conversacion_id, p.token)) !== "ok") return;
          respondidas++;
          await responder(supabase, clave, {
            conversacion: p.conversacion_id,
            phoneNumberId: p.phone_number_id,
            telefono: p.telefono,
            ultimoWamid: "",
            anuncio: p.anuncio,
            token: p.token,
            vence,
          });
        } catch (e) {
          log("pendiente", e);
        }
      }),
    );
    return respondidas;
  } catch (e) {
    log("pendientes", e);
    return 0;
  }
}

/* ── El lote ─────────────────────────────────────────────────────────────────── */

/** Guarda los mensajes de un webhook y, donde toca, hace responder al agente. Nunca lanza. */
export async function procesarEventos(eventos: EventoWhatsapp[]): Promise<void> {
  if (eventos.length === 0) return;
  const clave = claveDelAgente();
  if (!clave) return log(AGENTE_SIN_SECRETO);
  const vence = Date.now() + limites.totalMs;
  const supabase = await clienteServidor();

  // Por conversación, en orden; conversaciones distintas, en paralelo.
  const porConversacion = new Map<string, EventoWhatsapp[]>();
  for (const e of eventos) {
    const clavePar = `${e.phoneNumberId}|${e.telefono}`;
    porConversacion.set(clavePar, [...(porConversacion.get(clavePar) ?? []), e]);
  }

  await Promise.all(
    [...porConversacion.values()].map(async (lote) => {
      try {
        let ultimo: { conversacion: string; estado: string; anuncio: unknown } | null = null;
        let nuevoDelCliente: EventoWhatsapp | null = null;
        const nuevosDelCliente: EventoWhatsapp[] = [];
        for (const e of lote) {
          const { data, error } = await supabase.rpc("wa_recibir_mensaje", {
            p_clave: clave,
            p_phone_number_id: e.phoneNumberId,
            p_telefono: e.telefono,
            p_contacto: e.contacto,
            p_wamid: e.wamid,
            p_rol: e.rol,
            p_contenido: e.texto,
            p_adjuntos: (e.adjuntos.length ? e.adjuntos : null) as unknown as Json,
            p_anuncio: (e.anuncio ?? null) as unknown as Json,
            p_creado_en: e.creadoEn,
          });
          const r = data?.[0];
          if (error || !r) {
            log("guardar mensaje", error?.message ?? "sin respuesta");
            continue;
          }
          ultimo = { conversacion: r.conversacion_id, estado: r.estado, anuncio: r.anuncio };
          if (!r.duplicado && e.rol === "cliente") {
            nuevoDelCliente = e;
            nuevosDelCliente.push(e);
          }
          // Si el equipo respondió desde el celular, lo que vino antes ya lo atendió una persona.
          if (!r.duplicado && e.rol === "asesor") nuevoDelCliente = null;
        }
        // Si respondió a una campaña de marketing, la atiende una persona: el agente no cotiza la liquidación.
        const deCampana = await registrarRespuestasMarketing(nuevosDelCliente);
        if (ultimo && nuevoDelCliente && ultimo.estado === "agente" && deCampana) {
          await pedirAtencion(supabase, clave, ultimo.conversacion, MOTIVO_RESPUESTA_CAMPANA);
          return;
        }
        if (ultimo && nuevoDelCliente && ultimo.estado === "agente") {
          await esperarYResponder(supabase, clave, {
            conversacion: ultimo.conversacion,
            phoneNumberId: nuevoDelCliente.phoneNumberId,
            telefono: nuevoDelCliente.telefono,
            ultimoWamid: nuevoDelCliente.wamid,
            anuncio: ultimo.anuncio,
            vence,
          });
        }
      } catch (e) {
        log("procesar", e);
      }
    }),
  );
}
