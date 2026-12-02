/**
 * Lector DXF ASCII mínimo para la vista previa y la estimación: LINE, CIRCLE,
 * ARC, LWPOLYLINE y POLYLINE/VERTEX. Ignora bloques y estilos. No pretende ser
 * un lector CAD completo (eso lo hará el motor CAD con ezdxf/build123d).
 */

import type { AnalisisVectorial, UnidadDiseno } from "./tipos";

type Par = [number, string];

const INSUNITS: Record<number, UnidadDiseno> = { 1: "in", 4: "mm", 5: "cm" };

export function analizarDxf(texto: string): AnalisisVectorial {
  const lineas = texto.split(/\r?\n/);
  const pares: Par[] = [];
  for (let i = 0; i + 1 < lineas.length; i += 2) pares.push([Number(lineas[i].trim()), lineas[i + 1].trim()]);

  let unidad: UnidadDiseno = "mm";
  let sugerida = false;
  for (let i = 0; i < pares.length - 1; i++) {
    if (pares[i][0] === 9 && pares[i][1] === "$INSUNITS") {
      const u = INSUNITS[Number(pares[i + 1][1])];
      if (u) {
        unidad = u;
        sugerida = true;
      }
    }
  }

  const ini = pares.findIndex((p, i) => p[0] === 2 && p[1] === "ENTITIES" && pares[i - 1]?.[1] === "SECTION");
  if (ini < 0) throw new Error("El archivo DXF no tiene sección de entidades.");

  const caminos: string[] = [];
  let longitud = 0;
  let contornos = 0;
  let entidades = 0;
  let abiertos = 0;
  const noSoportadas = new Set<string>();
  const xs: number[] = [];
  const ys: number[] = [];
  const punto = (x: number, y: number) => {
    xs.push(x);
    ys.push(y);
  };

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

  while (i < pares.length) {
    if (pares[i][0] !== 0) {
      i++;
      continue;
    }
    if (pares[i][1] === "ENDSEC") break;
    const { tipo, datos } = leerEntidad();
    switch (tipo) {
      case "LINE": {
        const [x1, y1, x2, y2] = [val(datos, 10), val(datos, 20), val(datos, 11), val(datos, 21)];
        caminos.push(`M${x1},${-y1}L${x2},${-y2}`);
        longitud += Math.hypot(x2 - x1, y2 - y1);
        punto(x1, y1);
        punto(x2, y2);
        entidades++;
        abiertos++;
        break;
      }
      case "CIRCLE": {
        const [cx, cy, r] = [val(datos, 10), val(datos, 20), val(datos, 40)];
        caminos.push(`M${cx - r},${-cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`);
        longitud += 2 * Math.PI * r;
        punto(cx - r, cy - r);
        punto(cx + r, cy + r);
        entidades++;
        contornos++;
        break;
      }
      case "ARC": {
        const [cx, cy, r, a0, a1] = [val(datos, 10), val(datos, 20), val(datos, 40), val(datos, 50), val(datos, 51)];
        let barrido = a1 - a0;
        if (barrido <= 0) barrido += 360;
        const rad = (g: number) => (g * Math.PI) / 180;
        const p0 = [cx + r * Math.cos(rad(a0)), cy + r * Math.sin(rad(a0))];
        const p1 = [cx + r * Math.cos(rad(a1)), cy + r * Math.sin(rad(a1))];
        caminos.push(`M${p0[0]},${-p0[1]}A${r},${r} 0 ${barrido > 180 ? 1 : 0},0 ${p1[0]},${-p1[1]}`);
        longitud += rad(barrido) * r;
        for (let k = 0; k <= 8; k++) {
          const a = rad(a0 + (barrido * k) / 8);
          punto(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
        entidades++;
        abiertos++;
        break;
      }
      case "LWPOLYLINE": {
        const cerrada = (val(datos, 70) & 1) === 1;
        const pts: [number, number][] = [];
        for (let k = 0; k < datos.length; k++) if (datos[k][0] === 10) pts.push([Number(datos[k][1]), Number(datos[k + 1]?.[0] === 20 ? datos[k + 1][1] : 0)]);
        if (pts.length < 2) break;
        caminos.push(`M${pts.map(([x, y]) => `${x},${-y}`).join("L")}${cerrada ? "Z" : ""}`);
        for (let k = 1; k < pts.length; k++) longitud += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (cerrada) longitud += Math.hypot(pts[0][0] - pts.at(-1)![0], pts[0][1] - pts.at(-1)![1]);
        pts.forEach(([x, y]) => punto(x, y));
        entidades++;
        if (cerrada) contornos++;
        else abiertos++;
        if (datos.some((d) => d[0] === 42 && Number(d[1]) !== 0)) noSoportadas.add("arcos en polilíneas (se aproximan con rectas)");
        break;
      }
      case "POLYLINE": {
        const cerrada = (val(datos, 70) & 1) === 1;
        const pts: [number, number][] = [];
        while (i < pares.length && pares[i][1] === "VERTEX") {
          const vtx = leerEntidad();
          pts.push([val(vtx.datos, 10), val(vtx.datos, 20)]);
        }
        if (pares[i]?.[1] === "SEQEND") leerEntidad();
        if (pts.length < 2) break;
        caminos.push(`M${pts.map(([x, y]) => `${x},${-y}`).join("L")}${cerrada ? "Z" : ""}`);
        for (let k = 1; k < pts.length; k++) longitud += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (cerrada) longitud += Math.hypot(pts[0][0] - pts.at(-1)![0], pts[0][1] - pts.at(-1)![1]);
        pts.forEach(([x, y]) => punto(x, y));
        entidades++;
        if (cerrada) contornos++;
        else abiertos++;
        break;
      }
      default:
        if (!["POINT", "VIEWPORT", "ATTRIB", "SEQEND"].includes(tipo)) noSoportadas.add(tipo);
    }
  }

  if (!xs.length) throw new Error("No se encontraron entidades de corte compatibles en el DXF.");
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const ancho = maxX - minX, alto = maxY - minY;
  const m = Math.max(ancho, alto) * 0.04;
  const avisos: string[] = [];
  if (abiertos) avisos.push(`${abiertos} trazo${abiertos > 1 ? "s" : ""} abierto${abiertos > 1 ? "s" : ""} (líneas o arcos sueltos): se revisará que formen contornos cerrados.`);
  if (!sugerida) avisos.push("El archivo no declara unidades: confirma la unidad del diseño.");
  if (noSoportadas.size) avisos.push(`Elementos no interpretados en la vista previa: ${[...noSoportadas].join(", ")}.`);
  const previa = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX - m} ${-maxY - m} ${ancho + 2 * m} ${alto + 2 * m}"><path d="${caminos.join("")}" fill="none" stroke="#e11d48" stroke-width="${Math.max(ancho, alto) / 300}" vector-effect="non-scaling-stroke"/></svg>`;
  return {
    formato: "dxf",
    ancho,
    alto,
    longitud,
    contornos: contornos + (abiertos ? 1 : 0),
    entidades,
    noSoportadas: [...noSoportadas],
    unidadSugerida: unidad,
    previa,
    avisos,
  };
}
