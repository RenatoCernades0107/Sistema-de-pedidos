/**
 * Lector de PDF vectorial para la vista previa y la estimación, con pdf.js
 * (`pdfjs-dist`, el mismo que usa el sistema administrativo en
 * `lib/pdf-vector.ts`).
 *
 * pdf.js no entrega los trazos tal cual: da la lista de operadores de la página.
 * Aquí se recorre siguiendo la matriz de transformación (`save`/`restore`/
 * `transform` y los XObjects de formulario) y se juntan los subtrazados de cada
 * `constructPath` que se pinta (trazo o relleno; los recortes se ignoran). Las
 * curvas se aproximan con tramos rectos de ~1 mm para medir la longitud de corte.
 *
 * Unidades: 1 pt = 25,4/72 mm (por `UserUnit` si la página lo declara). El
 * resultado está en mm, con la Y hacia abajo (como la página vista en pantalla).
 *
 * Este archivo es puro: recibe el módulo de pdf.js ya cargado. En el navegador
 * se carga con `cargarPdfjs` (`pdf-navegador.ts`); en las pruebas, con el build
 * `legacy` de Node.
 */

import type { AnalisisVectorial } from "./tipos";

export const MM_POR_PUNTO = 25.4 / 72;
/** Más que esto no es un diseño de corte razonable para estimar en el navegador. */
export const MAX_SEGMENTOS_PDF = 150_000;
/** Páginas que se revisan buscando el dibujo (si la primera no tiene vectores). */
const MAX_PAGINAS_REVISADAS = 20;

/** El PDF no tiene trazos vectoriales (imagen escaneada, solo texto…): se cotiza con revisión. */
export class PdfSinVectores extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "PdfSinVectores";
  }
}

type Matriz = [number, number, number, number, number, number];
export type Punto = [number, number];
export interface TrazoPdf {
  /** En mm, Y hacia abajo. */
  puntos: Punto[];
  cerrado: boolean;
}

/** Lo mínimo de pdf.js que se usa (así sirven tanto el build moderno como el `legacy`). */
export interface ModuloPdfjs {
  OPS: Record<string, number>;
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; verbosity?: number; useSystemFonts?: boolean }): {
    promise: Promise<DocumentoPdfjs>;
  };
}
interface DocumentoPdfjs {
  numPages: number;
  getPage(n: number): Promise<PaginaPdfjs>;
  destroy(): Promise<void>;
}
interface PaginaPdfjs {
  userUnit?: number;
  getViewport(p: { scale: number }): { transform: number[]; width: number; height: number };
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  cleanup?(): void;
}

/** `a × b`: aplica `b` primero y después `a`, como `ctx.transform` del canvas. */
function multiplicar(a: Matriz, b: Matriz): Matriz {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
const aplicar = (m: Matriz, x: number, y: number): Punto => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/**
 * Códigos de los datos de `constructPath` (`DrawOPS` de pdf.js, que no se
 * exporta). Si una versión nueva los cambia, las pruebas de este archivo fallan.
 */
const DRAW = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 } as const;

const cubica = (a: number, b: number, c: number, d: number, t: number) => {
  const m = 1 - t;
  return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
};

/** Una cúbica en tramos rectos de ~1 mm (entre 4 y 64), en puntos de página. */
function aplanar(p0: Punto, c1: Punto, c2: Punto, p3: Punto, mmPorPunto: number, salida: Punto[]) {
  const largo = Math.hypot(c1[0] - p0[0], c1[1] - p0[1]) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p3[0] - c2[0], p3[1] - c2[1]);
  const n = Math.max(4, Math.min(64, Math.ceil(largo * mmPorPunto)));
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    salida.push([cubica(p0[0], c1[0], c2[0], p3[0], t), cubica(p0[1], c1[1], c2[1], p3[1], t)]);
  }
}

type Sub = { puntos: Punto[]; cerrado: boolean };

/** Los subtrazados de un `constructPath`, en puntos de página (Y hacia abajo), con las curvas ya aplanadas. */
function subtrazados(datos: ArrayLike<number>, m: Matriz, mmPorPunto: number): Sub[] {
  const salida: Sub[] = [];
  let actual: Sub | null = null;
  let ultimo: Punto = [0, 0];
  let inicio: Punto = [0, 0];
  const nuevo = (p: Punto) => {
    actual = { puntos: [p], cerrado: false };
    salida.push(actual);
    inicio = p;
  };
  let i = 0;
  while (i < datos.length) {
    const op = datos[i++];
    if (op === DRAW.moveTo) {
      ultimo = aplicar(m, datos[i], datos[i + 1]);
      i += 2;
      nuevo(ultimo);
    } else if (op === DRAW.lineTo) {
      const p = aplicar(m, datos[i], datos[i + 1]);
      i += 2;
      if (!actual) nuevo(ultimo);
      actual!.puntos.push(p);
      ultimo = p;
    } else if (op === DRAW.curveTo) {
      const c1 = aplicar(m, datos[i], datos[i + 1]);
      const c2 = aplicar(m, datos[i + 2], datos[i + 3]);
      const p = aplicar(m, datos[i + 4], datos[i + 5]);
      i += 6;
      if (!actual) nuevo(ultimo);
      aplanar(ultimo, c1, c2, p, mmPorPunto, actual!.puntos);
      ultimo = p;
    } else if (op === DRAW.quadraticCurveTo) {
      // Cuadrática → cúbica exacta: C1 = P0 + 2/3 (Q − P0), C2 = P + 2/3 (Q − P).
      const q = aplicar(m, datos[i], datos[i + 1]);
      const p = aplicar(m, datos[i + 2], datos[i + 3]);
      i += 4;
      const c1: Punto = [ultimo[0] + (2 / 3) * (q[0] - ultimo[0]), ultimo[1] + (2 / 3) * (q[1] - ultimo[1])];
      const c2: Punto = [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])];
      if (!actual) nuevo(ultimo);
      aplanar(ultimo, c1, c2, p, mmPorPunto, actual!.puntos);
      ultimo = p;
    } else if (op === DRAW.closePath) {
      if (actual) (actual as Sub).cerrado = true;
      // Tras cerrar, un trazo sin `moveTo` arranca donde empezó este.
      ultimo = inicio;
      actual = null;
    } else {
      throw new Error("El PDF trae un trazo con un operador que no se reconoce.");
    }
  }
  return salida.filter((s) => s.puntos.length > 1);
}

/** Lo que se encontró en una página: trazos en mm y lo que no son trazos. */
export interface ContenidoPagina {
  trazos: TrazoPdf[];
  imagenes: number;
  textos: number;
  /** Fondos del tamaño de la hoja que se descartaron. */
  fondos: number;
  anchoMm: number;
  altoMm: number;
}

/**
 * Recorre la lista de operadores de una página. `vista` es el viewport a escala
 * 1 (puntos, Y hacia abajo); `mmPorPunto` incluye el `UserUnit`.
 */
export function contenidoDeOperadores(
  lista: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  OPS: Record<string, number>,
  vista: { transform: number[]; width: number; height: number },
  mmPorPunto = MM_POR_PUNTO,
): ContenidoPagina {
  const PINTA_TRAZO = new Set([OPS.stroke, OPS.closeStroke]);
  const PINTA_RELLENO = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const SOLO_RELLENO = new Set([OPS.fill, OPS.eoFill]);
  const IMAGENES = new Set(
    [
      "paintImageXObject",
      "paintInlineImageXObject",
      "paintInlineImageXObjectGroup",
      "paintImageXObjectRepeat",
      "paintImageMaskXObject",
      "paintImageMaskXObjectGroup",
      "paintImageMaskXObjectRepeat",
      "paintSolidColorImageMask",
    ]
      .map((n) => OPS[n])
      .filter((n) => n !== undefined),
  );
  const TEXTOS = new Set(["showText", "showSpacedText", "nextLineShowText", "nextLineSetSpacingShowText"].map((n) => OPS[n]).filter((n) => n !== undefined));

  const base = vista.transform.slice(0, 6) as Matriz;
  let ctm: Matriz = base;
  const pila: Matriz[] = [];
  const trazos: TrazoPdf[] = [];
  const fondosPosibles: TrazoPdf[] = [];
  const vistos = new Set<string>();
  let imagenes = 0;
  let textos = 0;
  let segmentos = 0;

  for (let i = 0; i < lista.fnArray.length; i++) {
    const fn = lista.fnArray[i];
    const args = lista.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) pila.push(ctm);
    else if (fn === OPS.restore) ctm = pila.pop() ?? base;
    else if (fn === OPS.transform) ctm = multiplicar(ctm, args as unknown as Matriz);
    else if (fn === OPS.paintFormXObjectBegin) {
      pila.push(ctm);
      if (Array.isArray(args?.[0]) || ArrayBuffer.isView(args?.[0])) ctm = multiplicar(ctm, Array.from(args![0] as ArrayLike<number>) as Matriz);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = pila.pop() ?? base;
    else if (IMAGENES.has(fn)) imagenes++;
    else if (TEXTOS.has(fn)) textos++;
    else if (fn === OPS.constructPath && args) {
      const pintura = args[0] as number;
      // `endPath` (n) es un recorte o un trazo sin pintar: no se corta.
      if (!PINTA_TRAZO.has(pintura) && !PINTA_RELLENO.has(pintura)) continue;
      const relleno = PINTA_RELLENO.has(pintura);
      const bloques = (args[1] as ArrayLike<number>[] | null) ?? [];
      for (const datos of bloques) {
        for (const s of subtrazados(datos, ctm, mmPorPunto)) {
          segmentos += s.puntos.length;
          if (segmentos > MAX_SEGMENTOS_PDF) throw new Error("El PDF trae demasiado detalle para analizarlo en línea. Solicita una cotización con revisión.");
          const mm = s.puntos.map(([x, y]): Punto => [x * mmPorPunto, y * mmPorPunto]);
          const vuelve = mm.length > 2 && Math.hypot(mm[0][0] - mm.at(-1)![0], mm[0][1] - mm.at(-1)![1]) < 0.01;
          if (vuelve) mm.pop();
          const trazo: TrazoPdf = { puntos: mm, cerrado: relleno || s.cerrado || vuelve };
          // Un relleno y su borde dibujados aparte son el mismo corte.
          const clave = mm.map(([x, y]) => `${Math.round(x * 10)},${Math.round(y * 10)}`).sort().join(";");
          if (vistos.has(clave)) continue;
          vistos.add(clave);
          // Un fondo relleno del tamaño de la hoja no es una pieza (un borde trazado sí puede serlo).
          if (SOLO_RELLENO.has(pintura) && esFondo(mm, vista.width * mmPorPunto, vista.height * mmPorPunto)) fondosPosibles.push(trazo);
          else trazos.push(trazo);
        }
      }
    }
  }
  // Si el "fondo" es lo único que hay, es el dibujo (una placa del tamaño de la hoja).
  const fondos = trazos.length ? fondosPosibles.length : 0;
  if (!trazos.length) trazos.push(...fondosPosibles);
  return { trazos, imagenes, textos, fondos, anchoMm: vista.width * mmPorPunto, altoMm: vista.height * mmPorPunto };
}

function esFondo(p: Punto[], ancho: number, alto: number) {
  if (p.length > 5) return false;
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  return Math.max(...xs) - Math.min(...xs) >= ancho * 0.98 && Math.max(...ys) - Math.min(...ys) >= alto * 0.98;
}

const n2 = (x: number) => String(Math.round(x * 100) / 100);

/** Trazos de una página → el mismo análisis que el DXF y el SVG (en mm). */
export function analisisDeContenido(c: ContenidoPagina, extra: { pagina: number; paginas: number }): AnalisisVectorial {
  if (!c.trazos.length) throw new PdfSinVectores(mensajeSinVectores(c));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let longitud = 0;
  let cerrados = 0;
  let abiertos = 0;
  const caminos: string[] = [];
  for (const t of c.trazos) {
    const p = t.puntos;
    for (let k = 0; k < p.length; k++) {
      const [x, y] = p[k];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (k) longitud += Math.hypot(x - p[k - 1][0], y - p[k - 1][1]);
    }
    if (t.cerrado) {
      longitud += Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1]);
      cerrados++;
    } else abiertos++;
    caminos.push(`M${p.map(([x, y]) => `${n2(x)},${n2(y)}`).join("L")}${t.cerrado ? "Z" : ""}`);
  }
  const ancho = maxX - minX;
  const alto = maxY - minY;
  if (!(ancho > 0 || alto > 0)) throw new PdfSinVectores("Los trazos del PDF no tienen tamaño. Revisa el archivo o solicita una cotización con revisión.");

  const avisos: string[] = [];
  if (extra.paginas > 1) avisos.push(`El PDF tiene ${extra.paginas} páginas: se analizó la página ${extra.pagina}. Si hay piezas en otras páginas, indícalo en las observaciones.`);
  if (abiertos) avisos.push(`${abiertos} trazo${abiertos > 1 ? "s" : ""} abierto${abiertos > 1 ? "s" : ""} (líneas sueltas, cotas): se revisará que formen contornos cerrados.`);
  if (c.textos) avisos.push("El PDF tiene textos como fuente: no se incluyen en la vista previa ni en el precio. Conviértelos a contornos (curvas) si se deben cortar o grabar.");
  if (c.imagenes) avisos.push("El PDF incluye imágenes: se ignoran, solo se cortan los trazos vectoriales.");
  if (c.fondos) avisos.push("Se ignoró el fondo del tamaño de la hoja.");
  avisos.push("Las medidas salen del tamaño real del PDF (exportado a escala 1:1). Si tu diseño no está a escala real, ajusta la unidad o indícalo en las observaciones.");

  const noSoportadas = [...(c.textos ? ["textos"] : []), ...(c.imagenes ? ["imágenes"] : [])];
  const m = Math.max(ancho, alto) * 0.04 || 1;
  const previa = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n2(minX - m)} ${n2(minY - m)} ${n2(ancho + 2 * m)} ${n2(alto + 2 * m)}"><path d="${caminos.join("")}" fill="none" stroke="#e11d48" stroke-width="${n2(Math.max(ancho, alto) / 300)}" vector-effect="non-scaling-stroke"/></svg>`;
  return {
    formato: "pdf",
    ancho,
    alto,
    longitud,
    contornos: cerrados + (abiertos ? 1 : 0),
    entidades: c.trazos.length,
    noSoportadas,
    unidadSugerida: "mm",
    previa,
    avisos,
  };
}

function mensajeSinVectores(c: Pick<ContenidoPagina, "imagenes" | "textos">) {
  if (c.imagenes)
    return "Tu PDF contiene solo imágenes (por ejemplo, un plano escaneado o una foto), no trazos vectoriales, así que no podemos medirlo automáticamente. Exporta el PDF desde tu programa de diseño (Illustrator, Inkscape, CorelDRAW, AutoCAD) o solicita una cotización con revisión.";
  if (c.textos)
    return "Tu PDF contiene solo texto, sin trazos vectoriales que cortar. Convierte los textos a contornos (curvas) o solicita una cotización con revisión.";
  return "No encontramos trazos vectoriales en el PDF. Revisa el archivo o solicita una cotización con revisión.";
}

/**
 * Analiza la primera página con dibujo vectorial (normalmente la 1). Lanza
 * `PdfSinVectores` si no hay trazos (PDF escaneado, solo texto) y `Error` si
 * el archivo no se puede leer.
 */
export async function analizarPdf(bytes: Uint8Array, pdfjs: ModuloPdfjs): Promise<AnalisisVectorial> {
  let doc: DocumentoPdfjs;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  } catch (e) {
    const nombre = (e as { name?: string })?.name;
    if (nombre === "PasswordException") throw new Error("El PDF está protegido con contraseña. Quita la protección o solicita una cotización con revisión.");
    throw new Error("El archivo no es un PDF válido o está dañado.");
  }
  try {
    const total = { imagenes: 0, textos: 0 };
    const ultima = Math.min(doc.numPages, MAX_PAGINAS_REVISADAS);
    for (let n = 1; n <= ultima; n++) {
      const hoja = await doc.getPage(n);
      const mmPorPunto = MM_POR_PUNTO * (hoja.userUnit || 1);
      const c = contenidoDeOperadores(await hoja.getOperatorList(), pdfjs.OPS, hoja.getViewport({ scale: 1 }), mmPorPunto);
      hoja.cleanup?.();
      total.imagenes += c.imagenes;
      total.textos += c.textos;
      if (c.trazos.length) return analisisDeContenido(c, { pagina: n, paginas: doc.numPages });
    }
    throw new PdfSinVectores(mensajeSinVectores(total));
  } finally {
    await doc.destroy();
  }
}
