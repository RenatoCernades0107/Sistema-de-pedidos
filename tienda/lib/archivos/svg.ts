/**
 * Análisis de SVG en el navegador. Por seguridad no se inserta el archivo del
 * cliente en la página: se reconstruye un SVG nuevo copiando solo elementos y
 * atributos geométricos (sin scripts, estilos, enlaces ni eventos), y ese es el
 * que se mide y se muestra.
 */

import type { AnalisisVectorial, UnidadDiseno } from "./tipos";

const ELEMENTOS = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "g"]);
const ATRIBUTOS = new Set(["d", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2", "points", "transform"]);
const NS = "http://www.w3.org/2000/svg";

function unidadDe(valor: string | null): { mm: number; unidad: UnidadDiseno } | null {
  if (!valor) return null;
  const m = /^([\d.]+)\s*(mm|cm|in|px|pt)?$/.exec(valor.trim());
  if (!m) return null;
  const n = Number(m[1]);
  switch (m[2]) {
    case "mm":
      return { mm: n, unidad: "mm" };
    case "cm":
      return { mm: n * 10, unidad: "mm" };
    case "in":
      return { mm: n * 25.4, unidad: "mm" };
    case "pt":
      return { mm: (n * 25.4) / 72, unidad: "mm" };
    default:
      return { mm: (n * 25.4) / 96, unidad: "px" };
  }
}

function copiar(origen: Element, destino: Element, cuenta: { n: number; otros: Set<string> }) {
  for (const hijo of Array.from(origen.children)) {
    const tag = hijo.localName;
    if (!ELEMENTOS.has(tag)) {
      if (!["defs", "title", "desc", "metadata", "style"].includes(tag)) cuenta.otros.add(tag);
      continue;
    }
    const nuevo = document.createElementNS(NS, tag);
    for (const a of Array.from(hijo.attributes)) if (ATRIBUTOS.has(a.localName)) nuevo.setAttribute(a.localName, a.value);
    destino.appendChild(nuevo);
    if (tag === "g") copiar(hijo, nuevo, cuenta);
    else cuenta.n++;
  }
}

export async function analizarSvg(texto: string): Promise<AnalisisVectorial> {
  const doc = new DOMParser().parseFromString(texto, "image/svg+xml");
  const raiz = doc.documentElement;
  if (raiz.localName !== "svg" || doc.querySelector("parsererror")) throw new Error("El archivo no es un SVG válido.");

  const svg = document.createElementNS(NS, "svg");
  const g = document.createElementNS(NS, "g");
  svg.appendChild(g);
  const cuenta = { n: 0, otros: new Set<string>() };
  copiar(raiz, g, cuenta);
  if (!cuenta.n) throw new Error("No se encontraron trazos vectoriales en el SVG (¿contiene solo imágenes o texto?).");

  // Medición fuera de pantalla.
  svg.setAttribute("style", "position:absolute;left:-99999px;top:0;width:10px;height:10px;visibility:hidden");
  document.body.appendChild(svg);
  try {
    const caja = g.getBBox();
    let longitud = 0;
    let contornos = 0;
    g.querySelectorAll("path,rect,circle,ellipse,line,polyline,polygon").forEach((el) => {
      const geo = el as SVGGeometryElement;
      try {
        longitud += geo.getTotalLength();
      } catch {
        /* elemento degenerado */
      }
      const tag = el.localName;
      if (tag === "path") contornos += Math.max(1, ((el.getAttribute("d") ?? "").match(/[Mm]/g) ?? []).length);
      else if (tag !== "line" && tag !== "polyline") contornos++;
    });

    // Escala: si el SVG declara ancho físico y viewBox, convertimos a mm.
    const vb = raiz.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
    const ancho = unidadDe(raiz.getAttribute("width"));
    let factor = 1;
    let unidadSugerida: UnidadDiseno = "px";
    if (ancho && vb && vb.length === 4 && vb[2] > 0) {
      factor = ancho.mm / vb[2];
      unidadSugerida = ancho.unidad === "mm" ? "mm" : "px";
      if (unidadSugerida === "px") factor = ancho.mm / vb[2] / (25.4 / 96);
    } else if (ancho?.unidad === "mm") {
      unidadSugerida = "mm";
    }

    const m = Math.max(caja.width, caja.height) * 0.04;
    svg.setAttribute("viewBox", `${caja.x - m} ${caja.y - m} ${caja.width + 2 * m} ${caja.height + 2 * m}`);
    svg.removeAttribute("style");
    svg.setAttribute("xmlns", NS);
    g.setAttribute("fill", "none");
    g.setAttribute("stroke", "#e11d48");
    g.setAttribute("stroke-width", String(Math.max(caja.width, caja.height) / 300));
    g.querySelectorAll("*").forEach((el) => el.setAttribute("vector-effect", "non-scaling-stroke"));
    const avisos: string[] = [];
    if (cuenta.otros.size) avisos.push(`Elementos ignorados (no son trazos de corte): ${[...cuenta.otros].join(", ")}.`);
    if (unidadSugerida === "px") avisos.push("El SVG no declara medidas físicas: confirma la unidad del diseño.");
    return {
      formato: "svg",
      ancho: caja.width * factor,
      alto: caja.height * factor,
      longitud: longitud * factor,
      contornos,
      entidades: cuenta.n,
      noSoportadas: [...cuenta.otros],
      unidadSugerida,
      previa: new XMLSerializer().serializeToString(svg),
      avisos,
    };
  } finally {
    svg.remove();
  }
}
