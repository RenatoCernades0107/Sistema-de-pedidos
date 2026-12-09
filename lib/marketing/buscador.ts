/**
 * Búsqueda en Google por Serper (https://serper.dev), para encontrar la web y las
 * redes de un contacto de marketing. Solo servidor.
 *
 *   SERPER_API_KEY → la clave (cabecera X-API-KEY). Sin ella no se busca.
 */

import type { ResultadoBusqueda } from "./clasificar";

const URL_SERPER = "https://google.serper.dev/search";
const TIEMPO_MAXIMO_MS = 10_000;

export const buscadorConfigurado = () => !!process.env.SERPER_API_KEY?.trim();

export const FALTA_BUSCADOR =
  "Falta SERPER_API_KEY (el buscador de Google) para buscar la web y las redes de los contactos con RUC.";

type Obj = Record<string, unknown>;
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Lee la respuesta de Serper: el panel de la empresa (si hay) y los resultados orgánicos. */
export function leerResultadosSerper(json: unknown): ResultadoBusqueda[] {
  const j = (json ?? {}) as Obj;
  const salida: ResultadoBusqueda[] = [];
  const kg = j.knowledgeGraph as Obj | undefined;
  if (kg && texto(kg.website)) {
    salida.push({ titulo: texto(kg.title) || "Ficha de Google", url: texto(kg.website), fragmento: texto(kg.description) });
  }
  for (const r of Array.isArray(j.organic) ? (j.organic as Obj[]) : []) {
    const url = texto(r.link);
    if (url) salida.push({ titulo: texto(r.title), url, fragmento: texto(r.snippet) });
  }
  return salida;
}

/** Busca en Google (Perú, en español). Lanza con un mensaje para mostrar. */
export async function buscarEnGoogle(consulta: string, cuantos = 8): Promise<ResultadoBusqueda[]> {
  const clave = process.env.SERPER_API_KEY?.trim();
  if (!clave) throw new Error(FALTA_BUSCADOR);
  let r: Response;
  try {
    r = await fetch(URL_SERPER, {
      method: "POST",
      headers: { "X-API-KEY": clave, "Content-Type": "application/json" },
      body: JSON.stringify({ q: consulta, gl: "pe", hl: "es", num: cuantos }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
  } catch {
    throw new Error("El buscador de Google no respondió. Inténtalo de nuevo.");
  }
  if (r.status === 401 || r.status === 403) throw new Error("La clave del buscador (SERPER_API_KEY) no es válida o se acabó el saldo.");
  if (r.status === 429) throw new Error("El buscador de Google pidió esperar (demasiadas búsquedas). Inténtalo en un rato.");
  if (!r.ok) throw new Error(`El buscador de Google respondió ${r.status}.`);
  return leerResultadosSerper(await r.json().catch(() => null));
}
