/**
 * Geometría 2D de las piezas de corte láser: contornos como polilíneas cerradas
 * en mm (origen en el centro, Y hacia arriba), con área, longitud de corte e
 * inicios de corte (uno por contorno).
 *
 * Es la base de la vista previa, del precio simulado y de la extrusión 3D. NO es
 * una geometría de fabricación: no considera kerf, orden de corte ni
 * tolerancias; eso lo hará el motor CAD en una fase posterior.
 */

import type { Valores } from "@/lib/dominio/tipos";

export type Pt = [number, number];

export interface Cota2D {
  desde: Pt;
  hasta: Pt;
  /** Desplazamiento de la línea de cota respecto a los puntos medidos. */
  desplazamiento: Pt;
  etiqueta: string;
}

export interface GeometriaPieza {
  contorno: Pt[];
  agujeros: Pt[][];
  /** Centros y radios de perforaciones (para validar y acotar). */
  perforaciones: { centro: Pt; r: number }[];
  ancho: number;
  alto: number;
  areaMm2: number;
  perimetroMm: number;
  inicios: number;
  cotas: Cota2D[];
  notas: string[];
}

const n = (v: Valores, k: string) => Number(v[k]);

function circulo(cx: number, cy: number, r: number, seg = 96): Pt[] {
  return Array.from({ length: seg }, (_, i) => {
    const a = (i / seg) * Math.PI * 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Pt;
  });
}

function elipse(rx: number, ry: number, seg = 120): Pt[] {
  return Array.from({ length: seg }, (_, i) => {
    const a = (i / seg) * Math.PI * 2;
    return [rx * Math.cos(a), ry * Math.sin(a)] as Pt;
  });
}

function rectRedondeado(w: number, h: number, r: number): Pt[] {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr < 0.01) return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const pts: Pt[] = [];
  const esquinas: [number, number, number][] = [
    [w / 2 - rr, -h / 2 + rr, -Math.PI / 2],
    [w / 2 - rr, h / 2 - rr, 0],
    [-w / 2 + rr, h / 2 - rr, Math.PI / 2],
    [-w / 2 + rr, -h / 2 + rr, Math.PI],
  ];
  for (const [cx, cy, a0] of esquinas) {
    for (let i = 0; i <= 12; i++) {
      const a = a0 + (i / 12) * (Math.PI / 2);
      pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
    }
  }
  return pts;
}

function poligono(lados: number, R: number): Pt[] {
  // Con un lado apoyado abajo.
  const a0 = -Math.PI / 2 + Math.PI / lados;
  return Array.from({ length: lados }, (_, i) => {
    const a = a0 + (i / lados) * Math.PI * 2;
    return [R * Math.cos(a), R * Math.sin(a)] as Pt;
  });
}

export function areaPoligono(p: Pt[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export function longitud(p: Pt[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += Math.hypot(x2 - x1, y2 - y1);
  }
  return s;
}

function caja(p: Pt[]) {
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Distancia mínima de un punto a los bordes de un polígono. */
export function distanciaABorde(pt: Pt, p: Pt[]) {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / l2));
    d = Math.min(d, Math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy)));
  }
  return d;
}

export function dentro(pt: Pt, p: Pt[]) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const mm = (x: number) => `${Math.round(x * 10) / 10} mm`.replace(".", ",");

export function geometriaPieza(v: Valores): GeometriaPieza {
  const figura = String(v.figura);
  let contorno: Pt[];
  const agujeros: Pt[][] = [];
  const notas: string[] = [];
  const perforaciones: { centro: Pt; r: number }[] = [];

  switch (figura) {
    case "cuadrado":
      contorno = rectRedondeado(n(v, "lado"), n(v, "lado"), n(v, "radioEsquinas"));
      break;
    case "circulo":
      contorno = circulo(0, 0, n(v, "diametro") / 2);
      break;
    case "ovalo":
      contorno = elipse(n(v, "ancho") / 2, n(v, "alto") / 2);
      break;
    case "triangulo": {
      const w = n(v, "ancho"), h = n(v, "alto");
      contorno = v.tipoTriangulo === "rectangulo"
        ? [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2]]
        : [[-w / 2, -h / 2], [w / 2, -h / 2], [0, h / 2]];
      break;
    }
    case "poligono":
      contorno = poligono(n(v, "lados"), n(v, "diametroPoligono") / 2);
      break;
    case "anillo": {
      contorno = circulo(0, 0, n(v, "diametroExterior") / 2);
      agujeros.push(circulo(0, 0, n(v, "diametroInterior") / 2));
      break;
    }
    default:
      contorno = rectRedondeado(n(v, "ancho"), n(v, "alto"), n(v, "radioEsquinas"));
  }

  const b = caja(contorno);
  const ancho = b.maxX - b.minX;
  const alto = b.maxY - b.minY;

  // Perforaciones según el patrón elegido.
  if (v.perforaciones === true && figura !== "anillo") {
    const r = n(v, "diametroPerforacion") / 2;
    const m = n(v, "margenPerforacion");
    const patron = String(v.patron);
    const centros: Pt[] = [];
    if (patron === "centro-1") centros.push([0, 0]);
    else if (patron === "esquinas-4") {
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) centros.push([sx * (ancho / 2 - m), sy * (alto / 2 - m)]);
    } else if (patron === "laterales-2") {
      centros.push([-(ancho / 2 - m), 0], [ancho / 2 - m, 0]);
    } else if (patron === "superior-2") {
      centros.push([-(ancho / 2 - m), alto / 2 - m], [ancho / 2 - m, alto / 2 - m]);
    } else if (patron.startsWith("circulo-")) {
      const k = Number(patron.split("-")[1]);
      const R = Math.min(ancho, alto) / 2 - m;
      for (let i = 0; i < k; i++) {
        const a = Math.PI / 2 + (i / k) * Math.PI * 2;
        centros.push([R * Math.cos(a), R * Math.sin(a)]);
      }
    } else if (patron === "vertices-3") {
      // Hacia el interior desde cada vértice, a lo largo de la bisectriz aproximada (hacia el centroide).
      const cx = contorno.reduce((s, p) => s + p[0], 0) / contorno.length;
      const cy = contorno.reduce((s, p) => s + p[1], 0) / contorno.length;
      for (const p of contorno) {
        const dx = cx - p[0], dy = cy - p[1];
        const l = Math.hypot(dx, dy) || 1;
        const k = Math.min(m * 2.2, l * 0.6);
        centros.push([p[0] + (dx / l) * k, p[1] + (dy / l) * k]);
      }
    }
    for (const c of centros) {
      perforaciones.push({ centro: c, r });
      agujeros.push(circulo(c[0], c[1], r, 40));
    }
    if (centros.length) notas.push(`${centros.length} × Ø ${mm(r * 2)}`);
  }

  const areaMm2 = areaPoligono(contorno) - agujeros.reduce((s, a) => s + areaPoligono(a), 0);
  const perimetroMm = longitud(contorno) + agujeros.reduce((s, a) => s + longitud(a), 0);

  const cotas: Cota2D[] = [
    { desde: [b.minX, b.minY], hasta: [b.maxX, b.minY], desplazamiento: [0, -1], etiqueta: mm(ancho) },
    { desde: [b.maxX, b.minY], hasta: [b.maxX, b.maxY], desplazamiento: [1, 0], etiqueta: mm(alto) },
  ];
  if (figura === "anillo") {
    const ri = n(v, "diametroInterior") / 2;
    cotas.push({ desde: [-ri, 0], hasta: [ri, 0], desplazamiento: [0, 0], etiqueta: `Ø ${mm(ri * 2)}` });
  }
  if ((figura === "rectangulo" || figura === "cuadrado") && n(v, "radioEsquinas") > 0) notas.push(`Esquinas R ${mm(n(v, "radioEsquinas"))}`);
  if (figura === "circulo") notas.push(`Ø ${mm(n(v, "diametro"))}`);
  if (figura === "poligono") notas.push(`${n(v, "lados")} lados · Ø circunscrito ${mm(n(v, "diametroPoligono"))}`);

  return {
    contorno,
    agujeros,
    perforaciones,
    ancho,
    alto,
    areaMm2,
    perimetroMm,
    inicios: 1 + agujeros.length,
    cotas,
    notas,
  };
}
