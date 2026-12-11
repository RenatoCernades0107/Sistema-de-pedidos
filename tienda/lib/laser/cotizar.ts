/**
 * Puente entre el editor de corte láser y la cotización del sistema. Puro: lo
 * usan el navegador (para pedir el precio) y el servidor de la tienda (para
 * revalidar el carrito).
 *
 * El sistema trabaja en cm y acomoda por rectángulo envolvente; el láser se
 * cobra por el contorno real (`perimetroMm`) y los inicios de corte.
 */

import type { Valores } from "@/lib/dominio/tipos";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import type { CotizacionCorteApi, PiezaCorteApi } from "@/lib/servicios/api/contrato";
import type { Optimizacion } from "./optimizacion";

const r1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Piezas del editor (sin el material común) → piezas del sistema, en cm.
 * `ids` va en el mismo orden que `piezas` (se saltan las que no tienen medida).
 */
export function piezasParaCotizar(lista: { id?: string; valores: Valores }[], comun: Valores, juegos = 1) {
  const k = Math.max(1, Math.floor(juegos));
  const piezas: PiezaCorteApi[] = [];
  const ids: string[] = [];
  lista.forEach((p, i) => {
    // Lo que la pieza no dice, como en la plantilla: sin esquinas redondeadas.
    const g = geometriaPieza({ radioEsquinas: 0, ...p.valores, ...comun });
    const cantidad = Math.floor(Number(p.valores.cantidad) || 0) * k;
    if (!(g.ancho > 0 && g.alto > 0 && cantidad > 0)) return;
    piezas.push({ ancho: r1(g.ancho / 10), alto: r1(g.alto / 10), cantidad, perimetroMm: Math.round(g.perimetroMm), inicios: g.inicios });
    ids.push(p.id ?? String(i));
  });
  return { piezas, ids };
}

/**
 * El acomodo que devuelve el sistema, con la forma que dibuja
 * `PlanchasOptimizadas`. `ids[i]` es la fila del editor de la pieza `i + 1`.
 */
export function aOptimizacion(c: CotizacionCorteApi, ids: string[]): Optimizacion {
  const W = c.planchas[0]?.ancho ?? c.formato.anchoCm;
  const H = c.planchas[0]?.alto ?? c.formato.largoCm;
  return {
    plancha: { ancho: W, alto: H },
    planchas: c.planchas.map((p) => ({
      ancho: p.ancho,
      alto: p.alto,
      origen: { tipo: "plancha" as const },
      piezas: p.piezas,
      areaUsada: 0,
      usoPct: p.usoPct,
      cobro: { nombre: p.cobro.nombre, factor: 1, recargoPct: 0, ancho: p.cobro.ancho, alto: p.cobro.alto },
      paneles: p.paneles.map((x, i) => ({
        x1: x.x1,
        y1: x.y1,
        x2: x.x2,
        y2: x.y2,
        libre: x.libre,
        ...(x.fila && ids[x.fila - 1] ? { piezaId: `${ids[x.fila - 1]}#${i}` } : {}),
        ...(x.rotada ? { rotada: true } : {}),
        ...(x.sobrante ? { sobrante: true } : {}),
      })),
    })),
    noCaben: [],
    // Solo para el porcentaje de aprovechamiento: área de piezas / área cobrada.
    m2Cobrados: c.planchas.reduce((s, p) => s + (p.cobro.ancho * p.cobro.alto) / 1e4, 0),
    m2Piezas: c.planchas.reduce(
      (s, p) => s + p.paneles.filter((x) => !x.libre && x.fila).reduce((t, x) => t + ((x.x2 - x.x1) * (x.y2 - x.y1)) / 1e4, 0),
      0,
    ),
    estimado: false,
  };
}

/** Inicios de corte que admite la API del sistema por pieza. */
export const MAX_INICIOS = 500;
/** Longitud de corte máxima por pieza que admite la API del sistema (mm). */
const MAX_PERIMETRO_MM = 1_000_000;

/**
 * Las medidas de un diseño subido (DXF, SVG o PDF), redondeadas como se guardan
 * en la línea del carrito: el navegador cotiza con estas mismas cifras y el
 * servidor revalida con ellas, así el precio coincide.
 */
export function medidasDeArchivo(m: { ancho: number; alto: number; perimetro: number; contornos: number }) {
  return {
    anchoMm: Math.round(m.ancho * 10) / 10,
    altoMm: Math.round(m.alto * 10) / 10,
    perimetroMm: Math.min(MAX_PERIMETRO_MM, Math.max(1, Math.round(m.perimetro))),
    inicios: Math.min(MAX_INICIOS, Math.max(1, Math.floor(m.contornos))),
  };
}

/** Un diseño subido se cotiza por su caja envolvente y su contorno real (en cm, como el sistema). */
export function piezasDeArchivo(v: Record<string, unknown>, cantidad: number): PiezaCorteApi[] | null {
  const ancho = Number(v.anchoMm), alto = Number(v.altoMm);
  if (!(ancho > 0 && alto > 0)) return null;
  const perimetro = Number(v.perimetroMm);
  const inicios = Number(v.inicios);
  return [
    {
      ancho: ancho / 10,
      alto: alto / 10,
      cantidad,
      ...(perimetro > 0 ? { perimetroMm: Math.min(MAX_PERIMETRO_MM, perimetro) } : {}),
      ...(inicios >= 1 ? { inicios: Math.min(MAX_INICIOS, Math.floor(inicios)) } : {}),
    },
  ];
}
