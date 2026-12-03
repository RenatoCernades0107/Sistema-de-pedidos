/**
 * Las formas de una pieza de corte a medida: las mismas figuras que ofrece la
 * tienda online (`tienda/lib/configurador/plantillas/pieza-laser*.ts`) —
 * rectángulo, cuadrado, círculo, óvalo, triángulo, polígono y anillo—, con
 * esquinas redondeadas y perforaciones opcionales.
 *
 * Aquí las medidas van en centímetros, como todo el corte del sistema. La
 * geometría sale en milímetros: el contorno real (exterior más agujeros), su
 * largo de corte y cuántos contornos hay que empezar.
 *
 * Para acomodar en la plancha cuenta el rectángulo que envuelve la figura (un
 * círculo ocupa su cuadrado); para cobrar el láser, el contorno real
 * (`perimetroMm` e `inicios` de `PiezaPedida`). Un rectángulo sin esquinas ni
 * perforaciones no lleva forma: es la pieza de siempre.
 *
 * Puro: lo usan el editor, el servidor (que rehace la geometría antes de
 * guardar), el plano y el DXF.
 */

import { z } from "zod";

export type Figura = "rectangulo" | "cuadrado" | "circulo" | "ovalo" | "triangulo" | "poligono" | "anillo" | "archivo";

/**
 * Un dibujo cargado desde un PDF o un DXF: sus contornos cerrados en mm, al
 * tamaño original del archivo, con el origen arriba a la izquierda de su caja y
 * la y hacia abajo. La pieza lo estira a su `ancho × alto` (cm): proporcional o
 * no, lo decide quien la mide.
 */
export interface DibujoArchivo {
  /** Dónde quedó el original en Storage (bucket `cortes_archivos`). Vacío si no se subió. */
  ruta: string;
  nombre: string;
  formato: "pdf" | "dxf";
  /** mm */
  anchoBase: number;
  /** mm */
  altoBase: number;
  trazos: Pt[][];
}

export type Patron = "esquinas-4" | "superior-2" | "laterales-2" | "centro-1" | "vertices-3" | "circulo-4" | "circulo-6";

export interface Perforaciones {
  patron: Patron;
  /** Diámetro de cada orificio, en cm. */
  diametro: number;
  /** Del borde al centro del orificio, en cm (no aplica a `centro-1`). */
  margen: number;
}

export interface FormaPieza {
  figura: Figura;
  /**
   * cm. Rectángulo, óvalo y triángulo: el ancho (la base). Cuadrado: el lado.
   * Círculo: el diámetro. Polígono: el diámetro circunscrito. Anillo: el
   * diámetro exterior.
   */
  ancho: number;
  /** cm. Solo rectángulo, óvalo y triángulo. */
  alto?: number;
  /** cm. Solo anillo: el diámetro interior. */
  interior?: number;
  /** Solo triángulo. */
  tipoTriangulo?: "isosceles" | "rectangulo";
  /** Solo polígono: de 5 a 12. */
  lados?: number;
  /** cm. Solo rectángulo y cuadrado. */
  radioEsquinas?: number;
  /** Orificios para tornillo. No en el anillo. */
  perforaciones?: Perforaciones | null;
  /** Solo archivo: el dibujo cargado. */
  dibujo?: DibujoArchivo;
}

export interface OpcionFigura {
  valor: Figura;
  etiqueta: string;
  /** Las etiquetas de los dos campos de medida de la fila (el segundo, si lo hay). */
  medidas: [string, string?];
}

export const FIGURAS: OpcionFigura[] = [
  { valor: "rectangulo", etiqueta: "Rectángulo", medidas: ["Ancho", "Alto"] },
  { valor: "cuadrado", etiqueta: "Cuadrado", medidas: ["Lado"] },
  { valor: "circulo", etiqueta: "Círculo", medidas: ["Diámetro"] },
  { valor: "ovalo", etiqueta: "Óvalo", medidas: ["Ancho", "Alto"] },
  { valor: "triangulo", etiqueta: "Triángulo", medidas: ["Base", "Alto"] },
  { valor: "poligono", etiqueta: "Polígono", medidas: ["Diámetro"] },
  { valor: "anillo", etiqueta: "Anillo", medidas: ["Ø exterior", "Ø interior"] },
];

export const etiquetaFigura = (f: Figura) =>
  f === "archivo" ? "Archivo" : (FIGURAS.find((x) => x.valor === f)?.etiqueta ?? "Pieza");

export const PATRONES: Record<Patron, string> = {
  "esquinas-4": "4 en esquinas",
  "superior-2": "2 arriba (colgar)",
  "laterales-2": "2 laterales",
  "centro-1": "1 central",
  "vertices-3": "3 en vértices",
  "circulo-4": "4 en círculo",
  "circulo-6": "6 en círculo",
};

/** Las distribuciones de orificios que tienen sentido en cada figura. */
export function patronesDe(figura: Figura): Patron[] {
  switch (figura) {
    case "rectangulo":
    case "cuadrado":
      return ["esquinas-4", "superior-2", "laterales-2", "centro-1"];
    case "triangulo":
      return ["vertices-3", "centro-1"];
    case "anillo":
    case "archivo":
      return [];
    default:
      return ["circulo-4", "circulo-6", "centro-1"];
  }
}

export const LADOS_MIN = 5;
export const LADOS_MAX = 12;
/** La pared de un anillo, en cm: más delgada se rompe. */
export const PARED_MIN_ANILLO = 0.6;

/** ¿Lleva medida de alto (el segundo campo)? */
export const tieneSegundaMedida = (f: Figura) =>
  f === "archivo" || FIGURAS.find((x) => x.valor === f)?.medidas[1] !== undefined;
/** ¿Admite esquinas redondeadas? */
export const admiteEsquinas = (f: Figura) => f === "rectangulo" || f === "cuadrado";

/* ── Geometría ─────────────────────────────────────────────────────────────── */

/** Un punto en mm. */
export type Pt = [number, number];

export interface GeometriaForma {
  /** El contorno exterior, en mm, con el origen arriba a la izquierda de su caja y la y hacia abajo. */
  contorno: Pt[];
  /** Agujeros (el centro de un anillo, las perforaciones), igual que el contorno. */
  agujeros: Pt[][];
  /** Centros y radios de las perforaciones, en mm. */
  perforaciones: { centro: Pt; r: number }[];
  /** La caja que envuelve la figura, en mm. */
  anchoMm: number;
  altoMm: number;
  areaMm2: number;
  /** Lo que recorre el láser: el contorno más los agujeros, en mm. */
  perimetroMm: number;
  /** Contornos que empiezan un corte: el exterior más cada agujero. */
  inicios: number;
}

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

function poligonoRegular(lados: number, R: number): Pt[] {
  // Con un lado apoyado abajo.
  const a0 = -Math.PI / 2 + Math.PI / lados;
  return Array.from({ length: lados }, (_, i) => {
    const a = a0 + (i / lados) * Math.PI * 2;
    return [R * Math.cos(a), R * Math.sin(a)] as Pt;
  });
}

/** Área con signo: positiva si el contorno gira en sentido antihorario (con la y hacia arriba). */
function areaConSigno(p: Pt[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

export const areaPoligono = (p: Pt[]) => Math.abs(areaConSigno(p));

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
function distanciaABorde(pt: Pt, p: Pt[]) {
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

function dentro(pt: Pt, p: Pt[]) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * Un dibujo cargado, estirado a `w × h` mm y centrado con la y hacia arriba. El
 * contorno es el trazo de más área; los demás, agujeros (o piezas sueltas dentro
 * del mismo dibujo: igual se cortan).
 */
function geometriaArchivo(d: DibujoArchivo | undefined, w: number, h: number) {
  const trazos = (d?.trazos ?? []).filter((t) => t.length >= 3);
  const sx = d && d.anchoBase > 0 ? w / d.anchoBase : 0;
  const sy = d && d.altoBase > 0 ? h / d.altoBase : 0;
  const llevar = (t: Pt[]) => t.map(([x, y]): Pt => [x * sx - w / 2, h / 2 - y * sy]);
  const escalados = trazos.map(llevar);
  let mayor = 0;
  escalados.forEach((t, i) => {
    if (areaPoligono(t) > areaPoligono(escalados[mayor])) mayor = i;
  });
  const contorno: Pt[] = escalados[mayor] ?? [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const agujeros = escalados.filter((_, i) => i !== mayor);
  // La caja es la del dibujo entero, no solo la del contorno mayor.
  const b = { minX: -w / 2, maxX: w / 2, minY: -h / 2, maxY: h / 2 };
  return { contorno, agujeros, perforaciones: [] as { centro: Pt; r: number }[], b, ancho: w, alto: h };
}

/** La geometría en mm con el origen en el centro y la y hacia arriba, como la de la tienda. */
function geometriaCentrada(f: FormaPieza) {
  const mm = (cm: number | undefined) => (cm ?? 0) * 10;
  const w = mm(f.ancho);
  const h = mm(f.alto);
  let contorno: Pt[];
  const agujeros: Pt[][] = [];
  const perforaciones: { centro: Pt; r: number }[] = [];

  if (f.figura === "archivo") return geometriaArchivo(f.dibujo, w, h);

  switch (f.figura) {
    case "cuadrado":
      contorno = rectRedondeado(w, w, mm(f.radioEsquinas));
      break;
    case "circulo":
      contorno = circulo(0, 0, w / 2);
      break;
    case "ovalo":
      contorno = elipse(w / 2, h / 2);
      break;
    case "triangulo":
      contorno =
        f.tipoTriangulo === "rectangulo"
          ? [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2]]
          : [[-w / 2, -h / 2], [w / 2, -h / 2], [0, h / 2]];
      break;
    case "poligono":
      contorno = poligonoRegular(Math.round(f.lados ?? 6), w / 2);
      break;
    case "anillo":
      contorno = circulo(0, 0, w / 2);
      agujeros.push(circulo(0, 0, mm(f.interior) / 2));
      break;
    default:
      contorno = rectRedondeado(w, h, mm(f.radioEsquinas));
  }

  const b = caja(contorno);
  const ancho = b.maxX - b.minX;
  const alto = b.maxY - b.minY;

  const p = f.perforaciones;
  if (p && f.figura !== "anillo") {
    const r = mm(p.diametro) / 2;
    const m = mm(p.margen);
    const centros: Pt[] = [];
    // El centro de la caja: en un triángulo no es el de la figura.
    const cx0 = (b.minX + b.maxX) / 2;
    const cy0 = (b.minY + b.maxY) / 2;
    if (p.patron === "centro-1") {
      if (f.figura === "triangulo") {
        centros.push([contorno.reduce((s, q) => s + q[0], 0) / 3, contorno.reduce((s, q) => s + q[1], 0) / 3]);
      } else centros.push([cx0, cy0]);
    } else if (p.patron === "esquinas-4") {
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) centros.push([sx * (ancho / 2 - m), sy * (alto / 2 - m)]);
    } else if (p.patron === "laterales-2") {
      centros.push([-(ancho / 2 - m), 0], [ancho / 2 - m, 0]);
    } else if (p.patron === "superior-2") {
      centros.push([-(ancho / 2 - m), alto / 2 - m], [ancho / 2 - m, alto / 2 - m]);
    } else if (p.patron === "circulo-4" || p.patron === "circulo-6") {
      const k = p.patron === "circulo-4" ? 4 : 6;
      const R = Math.min(ancho, alto) / 2 - m;
      for (let i = 0; i < k; i++) {
        const a = Math.PI / 2 + (i / k) * Math.PI * 2;
        centros.push([R * Math.cos(a), R * Math.sin(a)]);
      }
    } else if (p.patron === "vertices-3") {
      // Desde cada vértice hacia el centroide.
      const cx = contorno.reduce((s, q) => s + q[0], 0) / contorno.length;
      const cy = contorno.reduce((s, q) => s + q[1], 0) / contorno.length;
      for (const q of contorno) {
        const dx = cx - q[0];
        const dy = cy - q[1];
        const l = Math.hypot(dx, dy) || 1;
        const k = Math.min(m * 2.2, l * 0.6);
        centros.push([q[0] + (dx / l) * k, q[1] + (dy / l) * k]);
      }
    }
    for (const c of centros) {
      perforaciones.push({ centro: c, r });
      agujeros.push(circulo(c[0], c[1], r, 40));
    }
  }

  return { contorno, agujeros, perforaciones, b, ancho, alto };
}

/**
 * La figura en mm, con el origen arriba a la izquierda de su caja y la y hacia
 * abajo: como el optimizador acomoda las piezas.
 */
export function geometriaForma(f: FormaPieza): GeometriaForma {
  const g = geometriaCentrada(f);
  const mover = ([x, y]: Pt): Pt => [x - g.b.minX, g.b.maxY - y];
  const contorno = g.contorno.map(mover);
  const agujeros = g.agujeros.map((a) => a.map(mover));
  return {
    contorno,
    agujeros,
    perforaciones: g.perforaciones.map((p) => ({ centro: mover(p.centro), r: p.r })),
    anchoMm: g.ancho,
    altoMm: g.alto,
    areaMm2: areaPoligono(contorno) - agujeros.reduce((s, a) => s + areaPoligono(a), 0),
    perimetroMm: longitud(contorno) + agujeros.reduce((s, a) => s + longitud(a), 0),
    inicios: 1 + agujeros.length,
  };
}

/* ── Validar ───────────────────────────────────────────────────────────────── */

const positivo = (x: number | undefined): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** Lo que impide cortar la forma, en palabras; `null` si está bien. `espesorMm`, para el borde de los orificios. */
export function problemaForma(f: FormaPieza, espesorMm = 0): string | null {
  const nombre = etiquetaFigura(f.figura).toLowerCase();
  if (f.figura === "archivo") {
    if (!f.dibujo || !f.dibujo.trazos.some((t) => t.length >= 3)) return "El archivo no trae contornos cerrados para cortar.";
    if (!positivo(f.ancho) || !positivo(f.alto)) return "Falta el largo o el alto del dibujo.";
    return null;
  }
  if (!positivo(f.ancho)) return `Falta la medida del ${nombre}.`;
  if (tieneSegundaMedida(f.figura) && f.figura !== "anillo" && !positivo(f.alto)) return `Falta el alto del ${nombre}.`;
  if (f.figura === "anillo") {
    if (!positivo(f.interior)) return "Falta el diámetro interior del anillo.";
    if (f.interior > f.ancho - 2 * PARED_MIN_ANILLO + 1e-9) {
      return `La pared del anillo tiene que medir al menos ${PARED_MIN_ANILLO * 10} mm: el Ø interior es muy grande.`;
    }
  }
  if (f.figura === "poligono") {
    const l = f.lados ?? 0;
    if (!Number.isInteger(l) || l < LADOS_MIN || l > LADOS_MAX) return `El polígono va de ${LADOS_MIN} a ${LADOS_MAX} lados.`;
  }
  if (f.radioEsquinas) {
    const menor = f.figura === "cuadrado" ? f.ancho : Math.min(f.ancho, f.alto ?? 0);
    if (f.radioEsquinas < 0 || f.radioEsquinas > menor / 2 + 1e-9) return "El radio de las esquinas no puede pasar de la mitad del lado más corto.";
  }
  const p = f.perforaciones;
  if (p && f.figura !== "anillo") {
    if (!patronesDe(f.figura).includes(p.patron)) return "Esa distribución de orificios no va con esta figura.";
    if (!positivo(p.diametro)) return "Falta el diámetro de los orificios.";
    if (p.patron !== "centro-1" && !positivo(p.margen)) return "Falta la distancia de los orificios al borde.";
    const g = geometriaCentrada(f);
    const holgura = Math.max(2, espesorMm * 0.6);
    for (const [i, a] of g.perforaciones.entries()) {
      if (!dentro(a.centro, g.contorno) || distanciaABorde(a.centro, g.contorno) < a.r + holgura) {
        return "Los orificios quedan muy cerca del borde o fuera de la pieza: aléjalos del borde o achícalos.";
      }
      for (const b of g.perforaciones.slice(i + 1)) {
        if (Math.hypot(a.centro[0] - b.centro[0], a.centro[1] - b.centro[1]) < a.r + b.r + 3) {
          return "Los orificios se pisan: achícalos o cambia la distribución.";
        }
      }
    }
  }
  return null;
}

/* ── De forma a pieza ──────────────────────────────────────────────────────── */

/** ¿Es la pieza rectangular de siempre (sin esquinas ni orificios)? Entonces no lleva forma. */
export const esRectanguloSimple = (f: FormaPieza) =>
  f.figura === "rectangulo" && !(f.radioEsquinas && f.radioEsquinas > 0) && !f.perforaciones;

const redondear = (x: number, d: number) => Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d;

/** Solo los campos que aplican a la figura: lo que se guarda. */
export function limpiarForma(f: FormaPieza): FormaPieza {
  const fig = f.figura;
  if (fig === "archivo") return { figura: fig, ancho: f.ancho, alto: f.alto, ...(f.dibujo ? { dibujo: f.dibujo } : {}) };
  return {
    figura: fig,
    ancho: f.ancho,
    ...(fig === "rectangulo" || fig === "ovalo" || fig === "triangulo" ? { alto: f.alto } : {}),
    ...(fig === "anillo" ? { interior: f.interior } : {}),
    ...(fig === "triangulo" ? { tipoTriangulo: f.tipoTriangulo ?? "isosceles" } : {}),
    ...(fig === "poligono" ? { lados: f.lados ?? 6 } : {}),
    ...(admiteEsquinas(fig) && f.radioEsquinas && f.radioEsquinas > 0 ? { radioEsquinas: f.radioEsquinas } : {}),
    ...(fig !== "anillo" && f.perforaciones
      ? {
          perforaciones: {
            patron: f.perforaciones.patron,
            diametro: f.perforaciones.diametro,
            margen: f.perforaciones.patron === "centro-1" ? 0 : f.perforaciones.margen,
          },
        }
      : {}),
  };
}

/**
 * La pieza que entra al cálculo: la caja de la figura en cm, su contorno real y
 * la forma para dibujarla. Un rectángulo simple sale como siempre, sin forma.
 */
export function piezaDeForma(f: FormaPieza, cantidad: number) {
  if (esRectanguloSimple(f)) return { ancho: f.ancho, alto: f.alto ?? 0, cantidad };
  const forma = limpiarForma(f);
  const g = geometriaForma(forma);
  return {
    ancho: redondear(g.anchoMm / 10, 3),
    alto: redondear(g.altoMm / 10, 3),
    cantidad,
    perimetroMm: redondear(g.perimetroMm, 1),
    inicios: g.inicios,
    forma,
  };
}

/* ── Decirlo en palabras ───────────────────────────────────────────────────── */

const n = (x: number | undefined) => String(+(x ?? 0).toFixed(2));

/** "Círculo Ø 15 cm", "Rectángulo 30×20 cm · R 1 · 4 orificios Ø 0.5". */
export function nombreForma(f: FormaPieza): string {
  let medidas: string;
  switch (f.figura) {
    case "circulo":
      medidas = `Ø ${n(f.ancho)} cm`;
      break;
    case "cuadrado":
      medidas = `${n(f.ancho)}×${n(f.ancho)} cm`;
      break;
    case "poligono":
      medidas = `${f.lados} lados Ø ${n(f.ancho)} cm`;
      break;
    case "anillo":
      medidas = `Ø ${n(f.ancho)} / Ø ${n(f.interior)} cm`;
      break;
    case "archivo":
      medidas = `${f.dibujo?.nombre ? `${f.dibujo.nombre} ` : ""}${n(f.ancho)}×${n(f.alto)} cm`;
      break;
    case "triangulo":
      medidas = `${f.tipoTriangulo === "rectangulo" ? "rectángulo " : ""}${n(f.ancho)}×${n(f.alto)} cm`;
      break;
    default:
      medidas = `${n(f.ancho)}×${n(f.alto)} cm`;
  }
  const extras: string[] = [];
  if (admiteEsquinas(f.figura) && f.radioEsquinas && f.radioEsquinas > 0) extras.push(`esquinas R ${n(f.radioEsquinas)}`);
  if (f.perforaciones && f.figura !== "anillo") {
    const k = geometriaForma(f).perforaciones.length;
    extras.push(`${k} ${k === 1 ? "orificio" : "orificios"} Ø ${n(f.perforaciones.diametro)}`);
  }
  return [`${etiquetaFigura(f.figura)} ${medidas}`, ...extras].join(" · ");
}

/* ── Leer lo guardado ──────────────────────────────────────────────────────── */

const medida = z.number().finite().positive().max(10_000);

/** Tope de puntos de un dibujo cargado: más no aporta al corte, engorda lo guardado y no cabe en el envío (1 MB). */
export const MAX_PUNTOS_DIBUJO = 6_000;

const punto = z.tuple([z.number().finite(), z.number().finite()]);
export const esquemaDibujo = z
  .object({
    ruta: z.string().max(500),
    nombre: z.string().max(200),
    formato: z.enum(["pdf", "dxf"]),
    anchoBase: medida,
    altoBase: medida,
    trazos: z.array(z.array(punto).min(3)).min(1).max(2_000),
  })
  .refine((d) => d.trazos.reduce((s, t) => s + t.length, 0) <= MAX_PUNTOS_DIBUJO, "El dibujo trae demasiados puntos.");

export const esquemaForma = z.object({
  figura: z.enum(["rectangulo", "cuadrado", "circulo", "ovalo", "triangulo", "poligono", "anillo", "archivo"]),
  ancho: medida,
  alto: medida.optional(),
  interior: medida.optional(),
  tipoTriangulo: z.enum(["isosceles", "rectangulo"]).optional(),
  lados: z.number().int().min(LADOS_MIN).max(LADOS_MAX).optional(),
  radioEsquinas: z.number().finite().min(0).max(5_000).optional(),
  perforaciones: z
    .object({
      patron: z.enum(["esquinas-4", "superior-2", "laterales-2", "centro-1", "vertices-3", "circulo-4", "circulo-6"]),
      diametro: medida,
      margen: z.number().finite().min(0).max(5_000),
    })
    .nullable()
    .optional(),
  dibujo: esquemaDibujo.optional(),
}) satisfies z.ZodType<FormaPieza>;

/* ── Contorno corrido (DXF) ────────────────────────────────────────────────── */

/**
 * El contorno corrido `d` hacia afuera (negativo: hacia adentro), con esquinas
 * en inglete. Para figuras convexas, que son todas las de aquí.
 */
export function desplazar(p: Pt[], d: number): Pt[] {
  if (d === 0 || p.length < 3) return p;
  // Hacia afuera es a la izquierda de cada lado si el área sale positiva, a la derecha si no.
  const s = areaConSigno(p) > 0 ? 1 : -1;
  const k = p.length;
  return p.map((actual, i) => {
    const prev = p[(i - 1 + k) % k];
    const sig = p[(i + 1) % k];
    const normal = (a: Pt, b: Pt): Pt => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      return [(s * dy) / l, (-s * dx) / l];
    };
    const n1 = normal(prev, actual);
    const n2 = normal(actual, sig);
    const bx = n1[0] + n2[0];
    const by = n1[1] + n2[1];
    const bl = Math.hypot(bx, by);
    if (bl < 1e-9) return [actual[0] + n1[0] * d, actual[1] + n1[1] * d] as Pt;
    // El inglete: más largo cuanto más cerrada la esquina, con un tope.
    const cos = Math.max(0.25, (n1[0] * bx + n1[1] * by) / bl);
    const m = d / cos;
    return [actual[0] + (bx / bl) * m, actual[1] + (by / bl) * m] as Pt;
  });
}

/* ── En la plancha ─────────────────────────────────────────────────────────── */

/**
 * Un punto de una pieza, en el plano apaisado de una plancha parada. El plano
 * pone la caja de la pieza con x e y cambiadas; la figura, en cambio, se gira
 * 90° (antihorario) dentro de esa caja, para no verse reflejada.
 */
export function puntoApaisado(panel: { x1: number; x2: number }, [x, y]: Pt): Pt {
  return [y, panel.x1 + panel.x2 - x];
}

/**
 * La figura puesta en su lugar de la plancha: el contorno y los agujeros en cm,
 * en las coordenadas del optimizador (origen arriba a la izquierda). Si el
 * optimizador la giró, va girada 90°. La figura se centra en el panel: si el
 * panel guardado difiere en algo de la caja (redondeos), queda al medio.
 */
export function formaEnPanel(
  forma: FormaPieza,
  panel: { x1: number; y1: number; x2: number; y2: number; rotada?: boolean },
): { contorno: Pt[]; agujeros: Pt[][]; centro: Pt } {
  const g = geometriaForma(forma);
  const W = g.anchoMm / 10;
  const H = g.altoMm / 10;
  const w = panel.x2 - panel.x1;
  const h = panel.y2 - panel.y1;
  // Sin la marca (cortes viejos), se deduce de las medidas.
  const rotada = panel.rotada ?? (Math.abs(w - W) > 0.01 && Math.abs(w - H) <= 0.01);
  const ancho = rotada ? H : W;
  const alto = rotada ? W : H;
  const ox = panel.x1 + (w - ancho) / 2;
  const oy = panel.y1 + (h - alto) / 2;
  const mover = ([u, v]: Pt): Pt => {
    const x = u / 10;
    const y = v / 10;
    // 90° en sentido horario: lo que era el alto pasa a ser el ancho.
    return rotada ? [ox + (H - y), oy + x] : [ox + x, oy + y];
  };
  const contorno = g.contorno.map(mover);
  const cx = contorno.reduce((s, q) => s + q[0], 0) / contorno.length;
  const cy = contorno.reduce((s, q) => s + q[1], 0) / contorno.length;
  return { contorno, agujeros: g.agujeros.map((a) => a.map(mover)), centro: [cx, cy] };
}
