/**
 * De un archivo de diseño (DXF o los trazos de un PDF) a un `DibujoArchivo`:
 * contornos cerrados en mm, con el origen arriba a la izquierda de su caja y la
 * y hacia abajo, que la figura "archivo" estira a la medida de la pieza.
 *
 * Puro: el lector DXF corre en el navegador y la limpieza la usan también la
 * ruta que lee los PDF y las pruebas.
 */

import { MAX_PUNTOS_DIBUJO, type DibujoArchivo, type Pt } from "./figuras";

export type UnidadDibujo = "mm" | "cm" | "in";

export const MM_POR_UNIDAD: Record<UnidadDibujo, number> = { mm: 1, cm: 10, in: 25.4 };

export const ETIQUETA_UNIDAD: Record<UnidadDibujo, string> = { mm: "mm", cm: "cm", in: "pulgadas" };

/** Lo que sale de leer un archivo, todavía en sus unidades y con la y hacia arriba (como un DXF). */
export interface TrazosLeidos {
  /** Polilíneas, cerradas o no (la última no repite la primera). */
  trazos: { puntos: Pt[]; cerrado: boolean }[];
  unidad: UnidadDibujo;
  /** `true` si el archivo dice su unidad. */
  unidadDeclarada: boolean;
  avisos: string[];
}

/* ── Limpieza ──────────────────────────────────────────────────────────────── */

const distancia = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Une tramos abiertos que se tocan por las puntas (líneas y arcos sueltos de un
 * DXF) en cadenas; las que vuelven a su inicio quedan cerradas.
 */
export function unirTramos(tramos: Pt[][], tolerancia: number): { puntos: Pt[]; cerrado: boolean }[] {
  const libres = tramos.filter((t) => t.length >= 2).map((t) => [...t]);
  const salida: { puntos: Pt[]; cerrado: boolean }[] = [];
  while (libres.length) {
    let cadena = libres.shift()!;
    let creció = true;
    while (creció && distancia(cadena[0], cadena.at(-1)!) > tolerancia) {
      creció = false;
      const fin = cadena.at(-1)!;
      const ini = cadena[0];
      for (let i = 0; i < libres.length; i++) {
        const t = libres[i];
        if (distancia(fin, t[0]) <= tolerancia) cadena = [...cadena, ...t.slice(1)];
        else if (distancia(fin, t.at(-1)!) <= tolerancia) cadena = [...cadena, ...[...t].reverse().slice(1)];
        else if (distancia(ini, t.at(-1)!) <= tolerancia) cadena = [...t.slice(0, -1), ...cadena];
        else if (distancia(ini, t[0]) <= tolerancia) cadena = [...[...t].reverse().slice(0, -1), ...cadena];
        else continue;
        libres.splice(i, 1);
        creció = true;
        break;
      }
    }
    const cerrado = cadena.length >= 3 && distancia(cadena[0], cadena.at(-1)!) <= tolerancia;
    salida.push({ puntos: cerrado ? cadena.slice(0, -1) : cadena, cerrado });
  }
  return salida;
}

/** Douglas-Peucker sobre un contorno cerrado: quita puntos que se desvían menos de `tol`. */
export function simplificar(p: Pt[], tol: number): Pt[] {
  if (p.length <= 4 || tol <= 0) return p;
  const dp = (pts: Pt[]): Pt[] => {
    if (pts.length <= 2) return pts;
    const a = pts[0];
    const b = pts.at(-1)!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    let max = -1;
    let k = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const q = pts[i];
      const d = l < 1e-12 ? distancia(q, a) : Math.abs(dy * q[0] - dx * q[1] + b[0] * a[1] - b[1] * a[0]) / l;
      if (d > max) [max, k] = [d, i];
    }
    if (max <= tol) return [a, b];
    return [...dp(pts.slice(0, k + 1)).slice(0, -1), ...dp(pts.slice(k))];
  };
  // Un contorno cerrado se parte en su punto más lejano al primero.
  let lejos = 0;
  for (let i = 1; i < p.length; i++) if (distancia(p[i], p[0]) > distancia(p[lejos], p[0])) lejos = i;
  const ida = dp(p.slice(0, lejos + 1));
  const vuelta = dp([...p.slice(lejos), p[0]]);
  const r = [...ida.slice(0, -1), ...vuelta.slice(0, -1)];
  return r.length >= 3 ? r : p;
}

/**
 * Los trazos leídos, como dibujo: solo los cerrados, en mm, con la y hacia abajo
 * y el origen en la esquina de su caja, simplificados hasta caber en el tope de
 * puntos. Lanza si no queda ningún contorno cerrado.
 */
export function dibujoDeTrazos(
  leidos: Pick<TrazosLeidos, "trazos">,
  mmPorUnidad: number,
  datos: Pick<DibujoArchivo, "ruta" | "nombre" | "formato">,
  yHaciaArriba = true,
): { dibujo: DibujoArchivo; abiertos: number } {
  const cerrados = leidos.trazos.filter((t) => t.cerrado && t.puntos.length >= 3);
  const abiertos = leidos.trazos.length - cerrados.length;
  if (!cerrados.length) throw new Error("El archivo no trae contornos cerrados para cortar.");
  const xs = cerrados.flatMap((t) => t.puntos.map((q) => q[0]));
  const ys = cerrados.flatMap((t) => t.puntos.map((q) => q[1]));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const anchoBase = (maxX - minX) * mmPorUnidad;
  const altoBase = (maxY - minY) * mmPorUnidad;
  if (!(anchoBase > 0.1) || !(altoBase > 0.1)) throw new Error("El dibujo no tiene tamaño.");
  const llevar = ([x, y]: Pt): Pt => [(x - minX) * mmPorUnidad, (yHaciaArriba ? maxY - y : y - minY) * mmPorUnidad];
  let trazos = cerrados.map((t) => t.puntos.map(llevar));

  // Simplificar de a poco hasta entrar en el tope: primero lo que no se ve.
  const total = () => trazos.reduce((s, t) => s + t.length, 0);
  let tol = 0.02;
  const originales = trazos;
  while (total() > MAX_PUNTOS_DIBUJO && tol < 5) {
    trazos = originales.map((t) => simplificar(t, tol));
    tol *= 2;
  }
  if (total() > MAX_PUNTOS_DIBUJO) throw new Error("El dibujo tiene demasiado detalle para cortarlo desde aquí.");
  // Al centésimo de mm: el láser no da más, y el dibujo viaja y se guarda.
  const r = (x: number) => Math.round(x * 100) / 100;
  trazos = trazos.slice(0, 2000).map((t) => t.map(([x, y]): Pt => [r(x), r(y)]));
  return { dibujo: { ...datos, anchoBase: r(anchoBase), altoBase: r(altoBase), trazos }, abiertos };
}

/* ── DXF ───────────────────────────────────────────────────────────────────── */

type Par = [number, string];

const INSUNITS: Record<number, UnidadDibujo> = { 1: "in", 4: "mm", 5: "cm" };

const rad = (g: number) => (g * Math.PI) / 180;

/** Segmentos para un arco de `barrido` radianes: uno cada ~1.6°, sin depender de la unidad del archivo. */
const segmentos = (barrido: number) => Math.max(8, Math.min(360, Math.ceil(Math.abs(barrido) * 36)));

function arco(cx: number, cy: number, r: number, a0: number, barrido: number): Pt[] {
  const n = segmentos(barrido);
  return Array.from({ length: n + 1 }, (_, k) => {
    const a = a0 + (barrido * k) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Pt;
  });
}

/** Un tramo de polilínea con abombado (`bulge`): un arco de p a q. */
function tramoBulge(p: Pt, q: Pt, bulge: number): Pt[] {
  if (Math.abs(bulge) < 1e-9) return [p, q];
  const barrido = 4 * Math.atan(bulge);
  const cuerda = distancia(p, q);
  const r = cuerda / (2 * Math.sin(Math.abs(barrido) / 2));
  const mx = (p[0] + q[0]) / 2;
  const my = (p[1] + q[1]) / 2;
  const h = Math.sqrt(Math.max(0, r * r - (cuerda / 2) ** 2)) * Math.sign(bulge) * (Math.abs(barrido) > Math.PI ? -1 : 1);
  const ux = (q[0] - p[0]) / cuerda;
  const uy = (q[1] - p[1]) / cuerda;
  const cx = mx - uy * h;
  const cy = my + ux * h;
  const a0 = Math.atan2(p[1] - cy, p[0] - cx);
  return arco(cx, cy, r, a0, barrido);
}

function polilineaConBulges(pts: Pt[], bulges: number[], cerrada: boolean): Pt[] {
  const salida: Pt[] = [];
  const n = pts.length;
  const tramos = cerrada ? n : n - 1;
  for (let i = 0; i < tramos; i++) {
    const t = tramoBulge(pts[i], pts[(i + 1) % n], bulges[i] ?? 0);
    salida.push(...(i === 0 ? t : t.slice(1)));
  }
  if (cerrada && salida.length > 1 && distancia(salida[0], salida.at(-1)!) < 1e-9) salida.pop();
  return salida;
}

/** Un B-spline (NURBS si trae pesos) evaluado por de Boor. */
function spline(grado: number, nudos: number[], control: Pt[], pesos: number[]): Pt[] {
  const n = control.length;
  if (n < 2) return control;
  const p = Math.max(1, Math.min(grado, n - 1));
  let U = nudos;
  if (U.length !== n + p + 1) {
    // Nudos uniformes anclados, si el archivo no los trae bien.
    U = [...Array(p + 1).fill(0), ...Array.from({ length: n - p - 1 }, (_, i) => i + 1), ...Array(p + 1).fill(n - p)];
  }
  const w = pesos.length === n ? pesos : Array(n).fill(1);
  const t0 = U[p];
  const t1 = U[n];
  const pasos = Math.min(400, Math.max(16, n * 8));
  const salida: Pt[] = [];
  for (let s = 0; s <= pasos; s++) {
    const t = s === pasos ? t1 - 1e-9 * (t1 - t0) : t0 + ((t1 - t0) * s) / pasos;
    let k = p;
    while (k < n - 1 && t >= U[k + 1]) k++;
    const d = Array.from({ length: p + 1 }, (_, j) => {
      const c = control[k - p + j];
      const wj = w[k - p + j];
      return [c[0] * wj, c[1] * wj, wj];
    });
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const i = k - p + j;
        const den = U[i + p - r + 1] - U[i];
        const a = den === 0 ? 0 : (t - U[i]) / den;
        d[j] = [0, 1, 2].map((m) => (1 - a) * d[j - 1][m] + a * d[j][m]);
      }
    }
    const [x, y, ww] = d[p];
    salida.push([x / (ww || 1), y / (ww || 1)]);
  }
  return salida;
}

/**
 * Lee un DXF ASCII: LINE, ARC, CIRCLE, ELLIPSE, LWPOLYLINE (con arcos),
 * POLYLINE y SPLINE, de la sección de entidades. Los bloques (INSERT) y los
 * textos no se cortan. Las coordenadas salen en las unidades del archivo, con la
 * y hacia arriba.
 */
export function leerDxf(texto: string): TrazosLeidos {
  if (texto.startsWith("AutoCAD Binary DXF")) throw new Error("El DXF es binario: guárdalo como DXF ASCII.");
  const lineas = texto.split(/\r?\n/);
  const pares: Par[] = [];
  for (let i = 0; i + 1 < lineas.length; i += 2) pares.push([Number(lineas[i].trim()), lineas[i + 1].trim()]);

  let unidad: UnidadDibujo = "mm";
  let unidadDeclarada = false;
  for (let i = 0; i < pares.length - 1; i++) {
    if (pares[i][0] === 9 && pares[i][1] === "$INSUNITS") {
      const u = INSUNITS[Number(pares[i + 1][1])];
      if (u) [unidad, unidadDeclarada] = [u, true];
    }
  }

  const ini = pares.findIndex((p, i) => p[0] === 2 && p[1] === "ENTITIES" && pares[i - 1]?.[1] === "SECTION");
  if (ini < 0) throw new Error("El archivo DXF no tiene sección de entidades.");

  const cerrados: { puntos: Pt[]; cerrado: boolean }[] = [];
  const abiertos: Pt[][] = [];
  const ignoradas = new Set<string>();

  let i = ini + 1;
  const leerEntidad = () => {
    const tipo = pares[i][1];
    const datos: Par[] = [];
    i++;
    while (i < pares.length && pares[i][0] !== 0) datos.push(pares[i++]);
    return { tipo, datos };
  };
  const val = (d: Par[], c: number, def = 0) => {
    const p = d.find((x) => x[0] === c);
    return p ? Number(p[1]) : def;
  };
  const todos = (d: Par[], c: number) => d.filter((x) => x[0] === c).map((x) => Number(x[1]));
  const agregar = (puntos: Pt[], cerrado: boolean) => {
    if (puntos.length < 2) return;
    if (cerrado) cerrados.push({ puntos, cerrado: true });
    else abiertos.push(puntos);
  };

  while (i < pares.length) {
    if (pares[i][0] !== 0) {
      i++;
      continue;
    }
    if (pares[i][1] === "ENDSEC") break;
    const { tipo, datos } = leerEntidad();
    switch (tipo) {
      case "LINE":
        agregar([[val(datos, 10), val(datos, 20)], [val(datos, 11), val(datos, 21)]], false);
        break;
      case "CIRCLE": {
        const pts = arco(val(datos, 10), val(datos, 20), val(datos, 40), 0, Math.PI * 2);
        pts.pop();
        agregar(pts, true);
        break;
      }
      case "ARC": {
        let barrido = val(datos, 51) - val(datos, 50);
        if (barrido <= 0) barrido += 360;
        agregar(arco(val(datos, 10), val(datos, 20), val(datos, 40), rad(val(datos, 50)), rad(barrido)), false);
        break;
      }
      case "ELLIPSE": {
        const [cx, cy, mx, my, k] = [val(datos, 10), val(datos, 20), val(datos, 11), val(datos, 21), val(datos, 40, 1)];
        const t0 = val(datos, 41, 0);
        let t1 = val(datos, 42, Math.PI * 2);
        if (t1 <= t0) t1 += Math.PI * 2;
        const completa = Math.abs(t1 - t0 - Math.PI * 2) < 1e-6;
        const R = Math.hypot(mx, my);
        const giro = Math.atan2(my, mx);
        const n = segmentos(t1 - t0);
        const pts = Array.from({ length: n + 1 }, (_, s) => {
          const t = t0 + ((t1 - t0) * s) / n;
          const x = R * Math.cos(t);
          const y = R * k * Math.sin(t);
          return [cx + x * Math.cos(giro) - y * Math.sin(giro), cy + x * Math.sin(giro) + y * Math.cos(giro)] as Pt;
        });
        if (completa) pts.pop();
        agregar(pts, completa);
        break;
      }
      case "LWPOLYLINE": {
        const cerrada = (val(datos, 70) & 1) === 1;
        const pts: Pt[] = [];
        const bulges: number[] = [];
        for (let k = 0; k < datos.length; k++) {
          if (datos[k][0] === 10) {
            pts.push([Number(datos[k][1]), datos[k + 1]?.[0] === 20 ? Number(datos[k + 1][1]) : 0]);
            bulges.push(0);
          } else if (datos[k][0] === 42 && bulges.length) bulges[bulges.length - 1] = Number(datos[k][1]);
        }
        agregar(polilineaConBulges(pts, bulges, cerrada), cerrada);
        break;
      }
      case "POLYLINE": {
        const cerrada = (val(datos, 70) & 1) === 1;
        const pts: Pt[] = [];
        const bulges: number[] = [];
        while (i < pares.length && pares[i][1] === "VERTEX") {
          const v = leerEntidad();
          pts.push([val(v.datos, 10), val(v.datos, 20)]);
          bulges.push(val(v.datos, 42));
        }
        if (pares[i]?.[1] === "SEQEND") leerEntidad();
        agregar(polilineaConBulges(pts, bulges, cerrada), cerrada);
        break;
      }
      case "SPLINE": {
        const xs = todos(datos, 10);
        const ys = todos(datos, 20);
        const control = xs.map((x, k): Pt => [x, ys[k] ?? 0]);
        let pts: Pt[];
        if (control.length >= 2) pts = spline(val(datos, 71, 3), todos(datos, 40), control, todos(datos, 41));
        else pts = todos(datos, 11).map((x, k): Pt => [x, todos(datos, 21)[k] ?? 0]);
        const cerrada = (val(datos, 70) & 1) === 1 || (pts.length > 2 && distancia(pts[0], pts.at(-1)!) < 1e-6);
        if (cerrada && pts.length > 2 && distancia(pts[0], pts.at(-1)!) < 1e-6) pts.pop();
        agregar(pts, cerrada);
        break;
      }
      default:
        if (!["POINT", "VIEWPORT", "ATTRIB", "SEQEND", "VERTEX"].includes(tipo)) ignoradas.add(tipo);
    }
  }

  // Lo abierto se intenta cerrar uniendo puntas: un rectángulo hecho de 4 LINE.
  const xs = [...cerrados.flatMap((t) => t.puntos), ...abiertos.flat()].map((q) => Math.abs(q[0]) + Math.abs(q[1]));
  const escala = xs.length ? Math.max(...xs) : 1;
  const unidos = unirTramos(abiertos, Math.max(1e-6, escala * 1e-6, 0.01 / MM_POR_UNIDAD[unidad]));
  const trazos = [...cerrados, ...unidos];

  const avisos: string[] = [];
  const sueltos = unidos.filter((t) => !t.cerrado).length;
  if (sueltos) avisos.push(`${sueltos} trazo${sueltos > 1 ? "s" : ""} abierto${sueltos > 1 ? "s" : ""} no se cortan: el láser solo corta contornos cerrados.`);
  if (!unidadDeclarada) avisos.push("El archivo no dice su unidad: confírmala.");
  if (ignoradas.size) avisos.push(`No se leyeron: ${[...ignoradas].join(", ")}.`);
  if (!trazos.length) throw new Error("No se encontraron líneas para cortar en el DXF.");
  return { trazos, unidad, unidadDeclarada, avisos };
}
