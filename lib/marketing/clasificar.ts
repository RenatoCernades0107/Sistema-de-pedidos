/**
 * Clasificar un contacto de marketing por rubro (segmento): las partes sin red ni
 * base de datos. El servidor (`clasificar-servidor.ts`) busca en Google, lee la
 * web y le pasa todo al modelo con `promptClasificacion`; lo que responde se lee
 * con `leerClasificacion`, que descarta cualquier enlace que no salió de lo leído
 * (el modelo no puede inventar la web de nadie).
 */

import { z } from "zod";
import { DESCRIPCION_SEGMENTO, ETIQUETA_SEGMENTO, SEGMENTOS, type Segmento } from "./tipos";

/** Un resultado de Google (Serper). */
export type ResultadoBusqueda = { titulo: string; url: string; fragmento: string };

/** Una web leída: título, descripción y texto visible (recortado). */
export type PaginaLeida = { url: string; titulo: string; texto: string };

export type CompraResumida = { producto: string; categoria: string | null; unidades: number };

export type DatosClasificacion = {
  nombre: string;
  empresa: string | null;
  ruc: string | null;
  ciudad: string | null;
  email: string | null;
  sitioWebOdoo: string | null;
  resultados: ResultadoBusqueda[];
  paginas: PaginaLeida[];
  compras: CompraResumida[];
};

export type Clasificacion = {
  segmento: Segmento;
  resumen: string;
  confianza: number;
  sitioWeb: string | null;
  facebook: string | null;
  instagram: string | null;
  tiktok: string | null;
};

/** RUC peruano (persona jurídica 20…, natural con negocio 10…, y los 15/17). */
export const esRuc = (v: string | null | undefined): boolean => !!v && /^(10|15|17|20)\d{9}$/.test(v);

/** Correos gratuitos: su dominio no es la web de nadie. */
const CORREO_GRATIS = new Set([
  "gmail.com",
  "hotmail.com",
  "hotmail.es",
  "outlook.com",
  "outlook.es",
  "live.com",
  "yahoo.com",
  "yahoo.es",
  "icloud.com",
  "msn.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
]);

/** El dominio propio de un correo ("ventas@acme.com.pe" → "acme.com.pe"); null si es gratuito. */
export function dominioPropio(email: string | null | undefined): string | null {
  const dominio = email?.trim().toLowerCase().split("@")[1];
  if (!dominio || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(dominio)) return null;
  if (CORREO_GRATIS.has(dominio)) return null;
  return dominio;
}

/** Una URL http(s); sin esquema se asume https. Otro esquema (ftp:, javascript:…) o basura → null. */
export function aUrl(url: string | null | undefined): URL | null {
  const t = url?.trim();
  if (!t) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^https?:\/\//i.test(t)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/** El host de una URL, sin `www.`; null si no se puede leer. */
export function hostDe(url: string | null | undefined): string | null {
  return aUrl(url)?.hostname.toLowerCase().replace(/^www\./, "") ?? null;
}

const enDominio = (host: string, dominios: readonly string[]) =>
  dominios.some((d) => host === d || host.endsWith(`.${d}`));

const REDES = ["facebook.com", "fb.com", "instagram.com", "tiktok.com"] as const;

/** Sitios que hablan de empresas pero no son la web de ninguna (directorios, bolsas de trabajo…). */
const DIRECTORIOS = [
  "universidadperu.com",
  "datosperu.org",
  "paginasamarillas.com.pe",
  "dateas.com",
  "sunat.gob.pe",
  "gob.pe",
  "kompass.com",
  "dnb.com",
  "opencorporates.com",
  "linkedin.com",
  "youtube.com",
  "twitter.com",
  "x.com",
  "mercadolibre.com.pe",
  "computrabajo.com.pe",
  "computrabajo.com",
  "bumeran.com.pe",
  "indeed.com",
  "wikipedia.org",
  "google.com",
  "waze.com",
  "foursquare.com",
  "yelp.com",
  "tripadvisor.com",
  "tripadvisor.com.pe",
  "infobel.com",
  "cylex.com.pe",
  "empresite.com",
  "infoisinfo.com.pe",
  "perudatos.com",
  "peruempresas.com",
  "empresasdelperu.com",
  "emis.com",
  "zoominfo.com",
  "pinterest.com",
  "threads.net",
];

export const esRedSocial = (url: string): boolean => {
  const h = hostDe(url);
  return !!h && enDominio(h, REDES);
};

export const esDirectorio = (url: string): boolean => {
  const h = hostDe(url);
  // Las consultas de RUC tienen "ruc" en el dominio (consultaruc, rucperu, ruc.com.pe…).
  return !!h && (enDominio(h, DIRECTORIOS) || /(^|[.-])ruc|ruc([.-]|$)|consultaruc|rucs?peru/.test(h));
};

/** Las URLs que pueden ser la web propia de la empresa: ni redes ni directorios, una por host. */
export function candidatasWeb(resultados: ResultadoBusqueda[], max = 2): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const r of resultados) {
    const h = hostDe(r.url);
    if (!h || vistos.has(h) || esRedSocial(r.url) || esDirectorio(r.url)) continue;
    vistos.add(h);
    salida.push(r.url);
    if (salida.length >= max) break;
  }
  return salida;
}

export type Red = "facebook" | "instagram" | "tiktok";

/** Rutas de Facebook/Instagram que no son el perfil de nadie. */
const RUTAS_NO_PERFIL = new Set([
  "sharer",
  "sharer.php",
  "share",
  "groups",
  "events",
  "watch",
  "marketplace",
  "login",
  "p",
  "reel",
  "reels",
  "stories",
  "explore",
  "hashtag",
  "photo",
  "photo.php",
  "story.php",
  "profile.php",
  "permalink.php",
  "tag",
  "discover",
  "search",
  "video",
]);

/**
 * El perfil de una red, normalizado: `https://www.facebook.com/acme`,
 * `https://www.instagram.com/acme`, `https://www.tiktok.com/@acme`. Una
 * publicación se lleva al perfil que la subió cuando se puede; si no, null.
 */
export function normalizarRed(url: string | null | undefined): { red: Red; url: string } | null {
  const u = aUrl(url);
  if (!u) return null;
  const h = u.hostname.toLowerCase().replace(/^(www|m|web|business|es-la|es-es)\./, "");
  const partes = u.pathname.split("/").filter(Boolean);
  if (h === "facebook.com" || h === "fb.com") {
    // facebook.com/pages/Nombre/123 → el ID; facebook.com/acme/posts/… → acme
    if (partes[0] === "pages" && partes[2]) return { red: "facebook", url: `https://www.facebook.com/${partes[2]}` };
    if (partes[0] === "profile.php" && u.searchParams.get("id")) {
      return { red: "facebook", url: `https://www.facebook.com/profile.php?id=${u.searchParams.get("id")}` };
    }
    const p = partes[0];
    if (!p || RUTAS_NO_PERFIL.has(p.toLowerCase())) return null;
    return { red: "facebook", url: `https://www.facebook.com/${p}` };
  }
  if (h === "instagram.com") {
    const p = partes[0];
    if (!p || RUTAS_NO_PERFIL.has(p.toLowerCase())) return null;
    return { red: "instagram", url: `https://www.instagram.com/${p}` };
  }
  if (h === "tiktok.com") {
    const p = partes.find((x) => x.startsWith("@"));
    return p && p.length > 1 ? { red: "tiktok", url: `https://www.tiktok.com/${p}` } : null;
  }
  return null;
}

/** La raíz de un sitio ("https://acme.pe/nosotros" → "https://acme.pe"). */
export function raizWeb(url: string | null | undefined): string | null {
  const u = aUrl(url);
  return u ? `${u.protocol}//${u.hostname.toLowerCase()}` : null;
}

/* ── El pedido al modelo ───────────────────────────────────────────────────── */

const LISTA_SEGMENTOS = SEGMENTOS.map((s) => `- ${s}: ${ETIQUETA_SEGMENTO[s]} (${DESCRIPCION_SEGMENTO[s]})`).join("\n");

export const SISTEMA_CLASIFICACION = `Eres analista comercial de Plexiacril, una empresa de Lima (Perú) que vende planchas de acrílico, policarbonato y otros plásticos, con corte a medida.
Te paso lo que sabemos de un cliente o prospecto: sus datos, lo que salió al buscarlo en Google, el texto de su web (si se encontró) y lo que nos compró.
Tu trabajo: decir a qué se dedica y en qué segmento va, para enviarle publicidad sobre las aplicaciones de nuestros productos en su rubro.

Segmentos (elige exactamente uno, por su clave):
${LISTA_SEGMENTOS}

Reglas:
- Los resultados de Google pueden ser de OTRA empresa con nombre parecido. Usa un resultado solo si coincide con el nombre o el RUC (y la ciudad, si se sabe). Si dudas, no lo uses.
- sitio_web, facebook, instagram y tiktok: solo URLs que aparezcan TAL CUAL en los datos y que sean de esta empresa. Si no hay, null. Nunca inventes una URL.
- coincide: true si encontraste en internet información que es claramente de esta empresa; false si no hubo nada o no estás seguro.
- Si no hay información de internet, clasifica por lo que compró (por ejemplo, acrílico y tiras LED suele ser publicidad y letreros) y baja la confianza.
- resumen: una o dos frases en español sobre a qué se dedica y por qué ese segmento. Si es una suposición, dilo.
- confianza: de 0 a 1. Alta (0.8+) solo si su web o sus redes dicen claramente a qué se dedica.

Responde SOLO con JSON, sin texto alrededor:
{"segmento": "<clave>", "resumen": "...", "confianza": 0.0, "coincide": true, "sitio_web": null, "facebook": null, "instagram": null, "tiktok": null}`;

const recortar = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** El mensaje con los datos del contacto, para `SISTEMA_CLASIFICACION`. */
export function promptClasificacion(d: DatosClasificacion): string {
  const lineas: string[] = ["## Datos del contacto"];
  lineas.push(`Nombre: ${d.nombre}`);
  if (d.empresa && d.empresa !== d.nombre) lineas.push(`Empresa: ${d.empresa}`);
  lineas.push(`RUC: ${d.ruc ?? "no tiene (persona natural o no registrado)"}`);
  if (d.ciudad) lineas.push(`Ciudad: ${d.ciudad}`);
  if (d.email) lineas.push(`Correo: ${d.email}`);
  if (d.sitioWebOdoo) lineas.push(`Web registrada en nuestro sistema: ${d.sitioWebOdoo}`);

  lineas.push("", "## Resultados de Google");
  if (d.resultados.length === 0) lineas.push("(no se buscó o no hubo resultados)");
  d.resultados.forEach((r, i) => {
    lineas.push(`${i + 1}. ${recortar(r.titulo, 150)}\n   ${r.url}\n   ${recortar(r.fragmento, 300)}`);
  });

  lineas.push("", "## Webs leídas");
  if (d.paginas.length === 0) lineas.push("(ninguna)");
  for (const p of d.paginas) lineas.push(`### ${p.url}\nTítulo: ${p.titulo}\n${recortar(p.texto, 3500)}`);

  lineas.push("", "## Lo que nos compró (productos con más unidades)");
  if (d.compras.length === 0) lineas.push("(sin datos)");
  for (const c of d.compras) lineas.push(`- ${c.producto}${c.categoria ? ` [${c.categoria}]` : ""}: ${c.unidades}`);

  return lineas.join("\n");
}

const urlONull = z
  .string()
  .nullish()
  .transform((v) => (v && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim() : null));

const esquemaRespuesta = z.object({
  segmento: z.string(),
  resumen: z.string().default(""),
  confianza: z.coerce.number().catch(0.3),
  coincide: z.boolean().catch(false),
  sitio_web: urlONull,
  facebook: urlONull,
  instagram: urlONull,
  tiktok: urlONull,
});

/** El primer objeto JSON del texto (el modelo a veces lo envuelve en ```json). */
function jsonDe(texto: string): unknown {
  const inicio = texto.indexOf("{");
  const fin = texto.lastIndexOf("}");
  if (inicio < 0 || fin <= inicio) throw new Error("El modelo no devolvió JSON.");
  return JSON.parse(texto.slice(inicio, fin + 1));
}

/**
 * Lee la respuesta del modelo. Solo acepta enlaces que salieron de los datos:
 * la web, si su host es el de algo leído (resultado, web leída o la de Odoo); las
 * redes, si su perfil normalizado está entre los resultados. Sin `coincide`, no
 * guarda enlaces y la confianza no pasa de 0.4. Lanza si no se puede leer.
 */
export function leerClasificacion(texto: string, d: DatosClasificacion): Clasificacion {
  let crudo: unknown;
  try {
    crudo = jsonDe(texto);
  } catch {
    throw new Error("La respuesta del modelo no se pudo leer.");
  }
  const r = esquemaRespuesta.safeParse(crudo);
  if (!r.success) throw new Error("La respuesta del modelo no tiene el formato esperado.");
  const v = r.data;
  const segmento = (SEGMENTOS as readonly string[]).includes(v.segmento) ? (v.segmento as Segmento) : "otro";
  let confianza = Math.min(1, Math.max(0, Number.isFinite(v.confianza) ? v.confianza : 0.3));

  const leidas = [
    ...d.resultados.map((x) => x.url),
    ...d.paginas.map((p) => p.url),
    ...(d.sitioWebOdoo ? [d.sitioWebOdoo] : []),
    ...(dominioPropio(d.email) ? [`https://${dominioPropio(d.email)}`] : []),
  ];
  const hostsWeb = new Set(leidas.filter((u) => !esRedSocial(u) && !esDirectorio(u)).map(hostDe).filter(Boolean));
  const perfiles = new Set(leidas.map((u) => normalizarRed(u)?.url).filter(Boolean));

  const web = v.sitio_web && !esRedSocial(v.sitio_web) && hostsWeb.has(hostDe(v.sitio_web)) ? raizWeb(v.sitio_web) : null;
  const red = (url: string | null, cual: Red) => {
    const n = normalizarRed(url);
    return n && n.red === cual && perfiles.has(n.url) ? n.url : null;
  };

  if (!v.coincide) confianza = Math.min(confianza, 0.4);
  return {
    segmento,
    resumen: v.resumen.trim().slice(0, 600) || ETIQUETA_SEGMENTO[segmento],
    confianza: Math.round(confianza * 100) / 100,
    sitioWeb: v.coincide ? web : null,
    facebook: v.coincide ? red(v.facebook, "facebook") : null,
    instagram: v.coincide ? red(v.instagram, "instagram") : null,
    tiktok: v.coincide ? red(v.tiktok, "tiktok") : null,
  };
}
