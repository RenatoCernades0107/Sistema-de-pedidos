/**
 * Cuando la pasarela retira un modelo (o le cambia el nombre), la app no se
 * detiene: pregunta qué modelos hay (`GET {base}/models`), elige el más parecido
 * al que falta y lo recuerda. Así nadie tiene que cambiar `INFERHUB_MODELO` (ni
 * los modelos de `/configuracion`) a mano cada vez que la pasarela renueva su
 * lista.
 *
 * Todo vive en la memoria del proceso: tras un arranque en frío cuesta un 404 y
 * una consulta del catálogo, nada más. La clave solo se usa para la consulta;
 * en los mapas va un resumen suyo, nunca la clave.
 */

import { createHash } from "node:crypto";

/** Cuánto vale el catálogo leído antes de volver a preguntarlo. */
const VIGENCIA_CATALOGO_MS = 10 * 60_000;
/** Cuánto se recuerda un reemplazo antes de volver a probar el modelo original. */
const VIGENCIA_REEMPLAZO_MS = 6 * 60 * 60_000;
const ESPERA_CATALOGO_MS = 8_000;

type Catalogo = { ids: string[]; leido: number };

const catalogos = new Map<string, Catalogo>();
const reemplazos = new Map<string, { modelo: string; desde: number }>();

function cuenta(base: string, clave: string): string {
  return `${base}#${createHash("sha256").update(clave).digest("hex").slice(0, 16)}`;
}

/** Para las pruebas: olvida catálogos y reemplazos. */
export function olvidarCatalogo(): void {
  catalogos.clear();
  reemplazos.clear();
}

/** El modelo que hay que pedir en lugar de `modelo`, si ya se sabe que no existe. */
export function modeloVigente(base: string, clave: string, modelo: string): string {
  const r = reemplazos.get(`${cuenta(base, clave)}|${modelo}`);
  if (!r) return modelo;
  if (Date.now() - r.desde > VIGENCIA_REEMPLAZO_MS) {
    reemplazos.delete(`${cuenta(base, clave)}|${modelo}`);
    return modelo;
  }
  return r.modelo;
}

/** Los ids de `GET /models` (formato OpenAI `{ data: [{ id }] }` o una lista suelta). */
export function leerCatalogo(json: unknown): string[] {
  const lista = Array.isArray(json) ? json : (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(lista)) return [];
  const ids = lista
    .map((m) => (typeof m === "string" ? m : (m as { id?: unknown } | null)?.id))
    .filter((id): id is string => typeof id === "string" && id.trim() !== "")
    .map((id) => id.trim());
  return [...new Set(ids)];
}

async function catalogo(
  base: string,
  clave: string,
  fresco: boolean,
  senal?: AbortSignal,
): Promise<string[] | null> {
  const k = cuenta(base, clave);
  const guardado = catalogos.get(k);
  if (!fresco && guardado && Date.now() - guardado.leido < VIGENCIA_CATALOGO_MS) return guardado.ids;
  try {
    const tiempo = AbortSignal.timeout(ESPERA_CATALOGO_MS);
    const respuesta = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${clave}`, Accept: "application/json" },
      signal: senal ? AbortSignal.any([senal, tiempo]) : tiempo,
      cache: "no-store",
    });
    if (!respuesta.ok) {
      console.warn(`[inferhub] No se pudo leer el catálogo de modelos (HTTP ${respuesta.status}).`);
      return guardado?.ids ?? null;
    }
    const ids = leerCatalogo(await respuesta.json());
    if (ids.length === 0) return guardado?.ids ?? null;
    catalogos.set(k, { ids, leido: Date.now() });
    return ids;
  } catch (e) {
    if (senal?.aborted) throw e;
    console.warn("[inferhub] No se pudo leer el catálogo de modelos.");
    return guardado?.ids ?? null;
  }
}

/* ── El parecido ───────────────────────────────────────────────────────────── */

/** Lo que no sirve para conversar. */
const NO_CONVERSA = /embed|rerank|whisper|transcri|tts|speech|audio|dall-?e|image-gen|imagen-|moderation|stable-diffusion|flux|veo-|sora/i;

/** Familias, de la que más se parece a la que menos (para cuando no hay parecido). */
const FAMILIAS = ["claude", "gpt", "gemini", "grok", "deepseek", "qwen", "glm", "kimi", "mistral", "llama"];
/** Gamas dentro de una familia: cambiar de gama pesa más que cambiar de proveedor. */
const GAMAS = ["opus", "sonnet", "haiku", "pro", "flash", "lite", "mini", "nano", "medium", "large", "small", "max", "plus", "turbo", "codex"];
const PENSANTE = /thinking|reason|-r1\b|high$/i;

function palabras(id: string): string[] {
  const nombre = id.toLowerCase().split("/").pop() ?? "";
  return nombre.split(/[^a-z0-9]+|(?<=[a-z])(?=\d)/).filter(Boolean);
}

function prefijo(id: string): string {
  const i = id.indexOf("/");
  return i < 0 ? "" : id.slice(0, i).toLowerCase();
}

/** Los números del nombre, para preferir la versión más nueva (sin fechas largas). */
function version(id: string): number[] {
  return palabras(id)
    .map((p) => p.replace(/^v/, ""))
    .filter((p) => /^\d{1,3}$/.test(p))
    .map(Number);
}

function compararVersion(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

function parecido(buscado: string, candidato: string): number {
  const pb = new Set(palabras(buscado));
  const pc = new Set(palabras(candidato));
  let puntos = 0;
  const familia = FAMILIAS.find((f) => pb.has(f) || [...pb].some((p) => p.startsWith(f)));
  if (familia && [...pc].some((p) => p.startsWith(familia))) puntos += 20;
  for (const g of GAMAS) if (pb.has(g) && pc.has(g)) puntos += 30;
  for (const g of GAMAS) if (!pb.has(g) && pc.has(g) && ["mini", "nano", "lite", "small", "haiku"].includes(g)) puntos -= 10;
  if (PENSANTE.test(buscado) === PENSANTE.test(candidato)) puntos += 4;
  if (prefijo(buscado) && prefijo(buscado) === prefijo(candidato)) puntos += 3;
  return puntos;
}

function preferenciaDeFamilia(id: string): number {
  const ps = palabras(id);
  const i = FAMILIAS.findIndex((f) => ps.some((p) => p.startsWith(f)));
  return i < 0 ? FAMILIAS.length : i;
}

/**
 * El modelo del catálogo más parecido a `buscado`: misma familia y gama si las
 * hay (claude opus → claude opus), y de esos el de versión más nueva. Si nada
 * se parece, el mejor de la familia preferida. `null` si no queda ninguno.
 */
export function elegirReemplazo(buscado: string, ids: string[], descartados: Set<string> = new Set()): string | null {
  const candidatos = ids.filter((id) => id !== buscado && !descartados.has(id) && !NO_CONVERSA.test(id));
  if (candidatos.length === 0) return null;
  const ordenados = [...candidatos].sort((a, b) => {
    const d = parecido(buscado, b) - parecido(buscado, a);
    if (d !== 0) return d;
    const f = preferenciaDeFamilia(a) - preferenciaDeFamilia(b);
    if (f !== 0) return f;
    const v = compararVersion(version(b), version(a));
    if (v !== 0) return v;
    return a.length - b.length;
  });
  return ordenados[0];
}

/**
 * La pasarela dijo que `fallido` (lo que se pidió en lugar de `pedido`) no
 * existe: busca con qué cambiarlo, lo recuerda y lo devuelve. `null` si no se
 * pudo leer el catálogo o no hay nada que no se haya probado ya.
 */
export async function reemplazarModelo(
  base: string,
  clave: string,
  pedido: string,
  fallido: string,
  probados: Set<string>,
  senal?: AbortSignal,
): Promise<string | null> {
  const k = cuenta(base, clave);
  reemplazos.delete(`${k}|${pedido}`);
  let ids = await catalogo(base, clave, false, senal);
  // Si el catálogo guardado todavía lo traía, está viejo: se pregunta de nuevo.
  if (ids?.includes(fallido)) ids = await catalogo(base, clave, true, senal);
  if (!ids) return null;
  const elegido = elegirReemplazo(pedido, ids.filter((id) => id !== fallido), probados);
  if (!elegido) return null;
  reemplazos.set(`${k}|${pedido}`, { modelo: elegido, desde: Date.now() });
  console.warn(`[inferhub] La pasarela ya no ofrece «${pedido}»; se usa «${elegido}» en su lugar.`);
  return elegido;
}
