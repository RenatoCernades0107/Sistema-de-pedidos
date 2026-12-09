/**
 * Clasificar contactos de marketing por rubro (segmento), con la sesión de quien
 * llama (RLS: solo Administración). Por contacto:
 *
 *   1. Con RUC (o un prospecto cargado a mano con empresa): busca en Google su
 *      web y sus redes (Facebook, Instagram, TikTok) y lee hasta 2 webs. Las
 *      redes no se abren (piden iniciar sesión): basta lo que muestra Google.
 *   2. Si viene de Odoo, lee lo que compró (es lo único para una persona natural).
 *   3. Una llamada al modelo propone segmento, resumen, web y redes.
 *
 * Queda `sugerido` hasta que una persona lo revisa y lo confirma.
 */

import { comprasDePartner } from "@/lib/odoo/marketing";
import { transmitirChat } from "@/lib/llm/inferhub";
import { clienteServidor } from "@/lib/supabase-servidor";
import type { Database } from "@/lib/supabase-tipos";
import { MARKETING_NO_CONFIGURADO, marketingConfigurado, perfilDeMarketing } from "./config-llm";
import { buscadorConfigurado, buscarEnGoogle, FALTA_BUSCADOR } from "./buscador";
import {
  aUrl,
  candidatasWeb,
  dominioPropio,
  esRuc,
  hostDe,
  leerClasificacion,
  normalizarRed,
  promptClasificacion,
  raizWeb,
  SISTEMA_CLASIFICACION,
  type CompraResumida,
  type DatosClasificacion,
  type ResultadoBusqueda,
} from "./clasificar";
import { COLUMNAS_CONTACTO, deContacto } from "./contactos-servidor";
import { leerPagina } from "./pagina-web";
import type { ContactoMarketing, EntradaConfirmacion, FuenteClasificacion, Resultado } from "./tipos";

type FilaContacto = Database["public"]["Tables"]["marketing_contactos"]["Row"];
type CambioContacto = Database["public"]["Tables"]["marketing_contactos"]["Update"];

const TIEMPO_MODELO_MS = 45_000;
const log = (...a: unknown[]) => console.error("[marketing/clasificar]", ...a);
const mensaje = (e: unknown) => (e instanceof Error && e.message ? e.message : String(e));

/** Lo que se busca en internet: quien tiene RUC, o un prospecto cargado a mano con empresa. */
export const seBuscaEnInternet = (c: Pick<FilaContacto, "ruc" | "origen" | "empresa">) =>
  esRuc(c.ruc) || (c.origen === "manual" && !!c.empresa?.trim());

/** Junta resultados sin repetir URL. */
function unir(...listas: ResultadoBusqueda[][]): ResultadoBusqueda[] {
  const vistos = new Set<string>();
  return listas.flat().filter((r) => !vistos.has(r.url) && !!vistos.add(r.url));
}

/** Lo que se le pasa al modelo: datos, Google, webs y compras. */
async function reunirDatos(f: FilaContacto): Promise<DatosClasificacion> {
  const razon = (f.empresa || f.nombre).replace(/\s+/g, " ").trim();
  let resultados: ResultadoBusqueda[] = [];
  if (seBuscaEnInternet(f)) {
    if (!buscadorConfigurado()) throw new Error(FALTA_BUSCADOR);
    const [general, redes] = await Promise.all([
      buscarEnGoogle(`"${razon}" ${f.ciudad ?? ""} Perú`.replace(/\s+/g, " ")),
      buscarEnGoogle(`"${razon}" (site:facebook.com OR site:instagram.com OR site:tiktok.com)`),
    ]);
    resultados = unir(general, redes);
  }

  // Webs a leer: la de Odoo, la del dominio del correo y las de Google (hasta 2).
  const propias = [raizWeb(f.sitio_web), dominioPropio(f.email) ? `https://${dominioPropio(f.email)}` : null].filter(
    (u): u is string => !!u && !normalizarRed(u),
  );
  const hosts = new Set<string>();
  const aLeer = [...propias, ...candidatasWeb(resultados, 3)].filter((u) => {
    const h = hostDe(u);
    return !!h && !hosts.has(h) && !!hosts.add(h);
  });
  const paginas = (await Promise.all(aLeer.slice(0, 2).map(leerPagina))).filter((p) => p !== null);

  let compras: CompraResumida[] = [];
  if (f.odoo_partner_id) {
    try {
      compras = await comprasDePartner(f.odoo_partner_id);
    } catch (e) {
      log("compras de", f.odoo_partner_id, mensaje(e));
    }
  }

  return {
    nombre: f.nombre,
    empresa: f.empresa,
    ruc: f.ruc,
    ciudad: f.ciudad,
    email: f.email,
    sitioWebOdoo: f.sitio_web,
    resultados,
    paginas,
    compras,
  };
}

async function preguntarAlModelo(contenido: string): Promise<string> {
  const perfil = await perfilDeMarketing();
  let texto = "";
  for await (const e of transmitirChat({
    sistema: SISTEMA_CLASIFICACION,
    mensajes: [{ rol: "usuario", contenido }],
    perfil,
    senal: AbortSignal.timeout(TIEMPO_MODELO_MS),
  })) {
    if (e.tipo === "texto") texto += e.delta;
  }
  return texto;
}

/** Las fuentes que se muestran al revisar: las webs leídas y los resultados de Google. */
function fuentesDe(d: DatosClasificacion): FuenteClasificacion[] {
  const vistas = new Set<string>();
  return [
    ...d.paginas.map((p) => ({ titulo: `Web: ${p.titulo}`, url: p.url })),
    ...d.resultados.map((r) => ({ titulo: r.titulo || r.url, url: r.url })),
  ]
    .filter((x) => !vistas.has(x.url) && !!vistas.add(x.url))
    .slice(0, 12);
}

/**
 * Analiza un contacto y guarda la propuesta como `sugerido` (o `error`, con el
 * motivo). Si ya tenía web o redes y el modelo no encontró otras, se conservan.
 */
export async function analizarContacto(id: string): Promise<Resultado<ContactoMarketing>> {
  const supabase = await clienteServidor();
  const { data: fila, error } = await supabase.from("marketing_contactos").select(COLUMNAS_CONTACTO).eq("id", id).maybeSingle();
  if (error) return { ok: false, error: `No se pudo leer el contacto: ${error.message}` };
  if (!fila) return { ok: false, error: "Ese contacto ya no existe." };
  const f = fila as unknown as FilaContacto;

  let cambios: CambioContacto;
  try {
    if (!marketingConfigurado()) throw new Error(MARKETING_NO_CONFIGURADO);
    const datos = await reunirDatos(f);
    if (datos.resultados.length === 0 && datos.paginas.length === 0 && datos.compras.length === 0) {
      throw new Error("No hay de dónde sacar información: no tiene RUC, ni web, ni compras en Odoo. Clasifícalo a mano.");
    }
    const c = leerClasificacion(await preguntarAlModelo(promptClasificacion(datos)), datos);
    cambios = {
      segmento: c.segmento,
      clasificacion_resumen: c.resumen,
      clasificacion_confianza: c.confianza,
      clasificacion_fuentes: fuentesDe(datos),
      clasificacion_estado: "sugerido",
      clasificacion_error: null,
      clasificado_en: new Date().toISOString(),
      sitio_web: c.sitioWeb ?? f.sitio_web,
      facebook: c.facebook ?? f.facebook,
      instagram: c.instagram ?? f.instagram,
      tiktok: c.tiktok ?? f.tiktok,
    };
  } catch (e) {
    log("analizar", id, mensaje(e));
    cambios = {
      // Lo que ya estaba confirmado no se pierde por un análisis fallido.
      clasificacion_estado: f.clasificacion_estado === "confirmado" ? "confirmado" : "error",
      clasificacion_error: mensaje(e).slice(0, 500),
      clasificado_en: new Date().toISOString(),
    };
  }

  const { data, error: e2 } = await supabase
    .from("marketing_contactos")
    .update(cambios)
    .eq("id", id)
    .select(COLUMNAS_CONTACTO)
    .single();
  if (e2) return { ok: false, error: `No se pudo guardar el análisis: ${e2.message}` };
  const contacto = deContacto(data as unknown as FilaContacto);
  if (cambios.clasificacion_error) return { ok: false, error: cambios.clasificacion_error };
  return { ok: true, data: contacto };
}

export type AvanceAnalisis = { analizados: number; conError: number; quedan: number };

/**
 * Analiza los siguientes `limite` contactos sin analizar (primero los que se
 * buscan en internet, luego por unidades compradas), en paralelo. El navegador
 * la llama una y otra vez mientras `quedan > 0`: cada llamada dura poco.
 * Los que fallan quedan en `error` y no se repiten solos (se reintentan uno por uno).
 */
export async function analizarPendientes(limite = 3): Promise<Resultado<AvanceAnalisis>> {
  if (!marketingConfigurado()) return { ok: false, error: MARKETING_NO_CONFIGURADO };
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("marketing_contactos")
    .select("id, ruc, origen, empresa, unidades_pc")
    .eq("clasificacion_estado", "sin_analizar");
  if (error) return { ok: false, error: `No se pudieron leer los contactos: ${error.message}` };

  const pendientes = (data ?? []).sort(
    (a, b) =>
      Number(seBuscaEnInternet(b)) - Number(seBuscaEnInternet(a)) || Number(b.unidades_pc ?? 0) - Number(a.unidades_pc ?? 0),
  );
  const lote = pendientes.slice(0, Math.max(1, Math.min(limite, 5)));
  if (lote.length && !buscadorConfigurado() && lote.some(seBuscaEnInternet)) return { ok: false, error: FALTA_BUSCADOR };

  const resultados = await Promise.all(lote.map((c) => analizarContacto(c.id)));
  return {
    ok: true,
    data: {
      analizados: resultados.filter((r) => r.ok).length,
      conError: resultados.filter((r) => !r.ok).length,
      quedan: pendientes.length - lote.length,
    },
  };
}

/** Confirma (o corrige) la clasificación de un contacto: segmento, web y redes. */
export async function confirmarClasificacion(e: EntradaConfirmacion): Promise<Resultado<ContactoMarketing>> {
  const enlace = (v: string | null | undefined, nombre: string): string | null => {
    if (!v?.trim()) return null;
    const url = aUrl(v);
    if (!url || !url.hostname.includes(".") || /\s/.test(v.trim())) throw new Error(`${nombre}: no es un enlace válido.`);
    return url.toString();
  };
  let cambios: CambioContacto;
  try {
    cambios = {
      segmento: e.segmento,
      clasificacion_estado: "confirmado",
      clasificacion_error: null,
      ...(e.sitioWeb !== undefined ? { sitio_web: enlace(e.sitioWeb, "Web") } : {}),
      ...(e.facebook !== undefined ? { facebook: enlace(e.facebook, "Facebook") } : {}),
      ...(e.instagram !== undefined ? { instagram: enlace(e.instagram, "Instagram") } : {}),
      ...(e.tiktok !== undefined ? { tiktok: enlace(e.tiktok, "TikTok") } : {}),
    };
  } catch (err) {
    return { ok: false, error: mensaje(err) };
  }
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("marketing_contactos")
    .update(cambios)
    .eq("id", e.id)
    .select(COLUMNAS_CONTACTO)
    .maybeSingle();
  if (error) return { ok: false, error: `No se pudo confirmar: ${error.message}` };
  if (!data) return { ok: false, error: "Ese contacto ya no existe." };
  return { ok: true, data: deContacto(data as unknown as FilaContacto) };
}
