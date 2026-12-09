/**
 * Leer la web de un contacto para clasificarlo: solo el texto, con límites de
 * tiempo y tamaño, y nunca una dirección interna (la URL sale de Google o de
 * Odoo: no se confía en ella). Solo servidor.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { PaginaLeida } from "./clasificar";

const TIEMPO_MAXIMO_MS = 8000;
const MAX_BYTES = 500_000;
const MAX_REDIRECCIONES = 3;
const MAX_TEXTO = 6000;

/** ¿Es una IP privada, local, reservada o de enlace? (IPv4 y IPv6). */
export function esIpPrivada(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return true;
    const mapeada = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapeada) return esIpPrivada(mapeada[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return true;
}

/** Lanza si la URL no es http(s) pública (por nombre o porque resuelve a una IP interna). */
async function exigirPublica(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Solo se leen webs http(s).");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("Puerto no permitido.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new Error("Dirección interna.");
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  if (ips.length === 0 || ips.some(esIpPrivada)) throw new Error("Dirección interna.");
}

const ENTIDADES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Ntilde: "Ñ",
  uuml: "ü",
};

const decodificar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTIDADES[e] ?? m;
  });

const espacios = (s: string) => s.replace(/\s+/g, " ").trim();

/** Título, descripción y texto visible de un HTML (sin scripts, estilos ni etiquetas). */
export function textoDeHtml(html: string): { titulo: string; texto: string } {
  const titulo = espacios(decodificar(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""));
  const meta = (nombre: string) =>
    html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${nombre}["'][^>]*>`, "i"))?.[0].match(/content=["']([^"']*)["']/i)?.[1] ?? "";
  const descripcion = espacios(decodificar(meta("description") || meta("og:description")));
  const cuerpo = espacios(
    decodificar(
      html
        .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(br|p|div|li|h[1-6]|tr|section|article|header|footer)\b[^>]*>/gi, " · ")
        .replace(/<[^>]+>/g, " "),
    ),
  )
    .replace(/(\s*·\s*)+/g, " · ")
    .replace(/^ · | · $/g, "");
  const texto = [descripcion, cuerpo].filter(Boolean).join("\n").slice(0, MAX_TEXTO);
  return { titulo, texto };
}

/** Lee hasta `MAX_BYTES` del cuerpo y corta. */
async function leerCuerpo(r: Response): Promise<string> {
  if (!r.body) return "";
  const lector = r.body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BYTES) {
    const { done, value } = await lector.read();
    if (done) break;
    trozos.push(value);
    total += value.byteLength;
  }
  await lector.cancel().catch(() => {});
  const todo = new Uint8Array(Math.min(total, MAX_BYTES));
  let i = 0;
  for (const t of trozos) {
    const parte = t.subarray(0, Math.min(t.byteLength, todo.byteLength - i));
    todo.set(parte, i);
    i += parte.byteLength;
    if (i >= todo.byteLength) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(todo);
}

/**
 * Descarga una web y devuelve su texto, o null si no se pudo (no responde, no es
 * HTML, es interna, etc.). Sigue hasta 3 redirecciones, revisando cada una.
 */
export async function leerPagina(direccion: string): Promise<PaginaLeida | null> {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(direccion) ? direccion : `https://${direccion}`);
  } catch {
    return null;
  }
  const senal = AbortSignal.timeout(TIEMPO_MAXIMO_MS);
  try {
    for (let i = 0; i <= MAX_REDIRECCIONES; i++) {
      await exigirPublica(url);
      const r = await fetch(url, {
        redirect: "manual",
        cache: "no-store",
        signal: senal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; PlexiacrilBot/1.0)",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "es-PE,es;q=0.9",
        },
      });
      if (r.status >= 300 && r.status < 400) {
        const destino = r.headers.get("location");
        await r.body?.cancel().catch(() => {});
        if (!destino) return null;
        url = new URL(destino, url);
        continue;
      }
      if (!r.ok || !/html/i.test(r.headers.get("content-type") ?? "")) {
        await r.body?.cancel().catch(() => {});
        return null;
      }
      const { titulo, texto } = textoDeHtml(await leerCuerpo(r));
      return texto ? { url: url.toString(), titulo: titulo || url.hostname, texto } : null;
    }
    return null;
  } catch {
    return null;
  }
}
