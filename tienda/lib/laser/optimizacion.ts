/**
 * Optimización de corte de una lista de piezas láser, con el MISMO optimizador
 * de guillotina del sistema administrativo (`lib/compartido/cortes`).
 *
 * Cada pieza se empaqueta por su rectángulo envolvente (un círculo ocupa su
 * cuadrado) más una separación entre piezas, sobre la plancha del material.
 * Luego, como hace `lib/cortes/cobro.ts` en el sistema, cada plancha se vuelve
 * a empaquetar contra fracciones más pequeñas (cuarto, media) y se cobra la
 * primera en la que caben todas sus piezas; el resto queda como sobrante.
 *
 * ⚠️ Separación, margen, fracciones y recargos son de DEMOSTRACIÓN: en la
 * integración se usan los de la configuración de cortes del sistema.
 */

import {
  empaquetar,
  piezasDe,
  type Panel,
  type Pieza,
  type PlanchaCortada,
} from "@/lib/compartido/cortes/optimizador";

/** Separación entre piezas (incluye el ancho de corte), en cm. */
export const SEPARACION_CM = 0.5;
/** Borde de la plancha que no se usa, en cm. */
export const MARGEN_CM = 1;
/** Por encima de este número de piezas no se optimiza en el navegador: va a cotización. */
export const MAX_PIEZAS_OPTIMIZAR = 600;

const FRACCIONES = [
  { nombre: "1/4", factor: 0.25, w: 0.5, h: 0.5, recargoPct: 0.15 },
  { nombre: "1/2", factor: 0.5, w: 0.5, h: 1, recargoPct: 0.1 },
  { nombre: "1/2", factor: 0.5, w: 1, h: 0.5, recargoPct: 0.1 },
];

export interface CobroPlancha {
  nombre: string;
  factor: number;
  recargoPct: number;
  /** Pedazo cobrado, anclado en (0,0), en cm. */
  ancho: number;
  alto: number;
}

export interface PlanchaOptimizada extends PlanchaCortada {
  cobro: CobroPlancha;
}

export interface Optimizacion {
  /** Plancha en cm (apaisada). */
  plancha: { ancho: number; alto: number };
  planchas: PlanchaOptimizada[];
  /** Ids de fila de las piezas que no entran en la plancha. */
  noCaben: string[];
  /** m² equivalentes que se cobran (fracciones con su recargo). */
  m2Cobrados: number;
  /** m² ocupados por los rectángulos de las piezas. */
  m2Piezas: number;
  /** true si hay demasiadas piezas para optimizar al instante. */
  estimado: boolean;
}

export interface PiezaAOptimizar {
  filaId: string;
  anchoMm: number;
  altoMm: number;
  cantidad: number;
}

const cm = (mm: number) => Math.round(mm) / 10;

function sobrantes(W: number, H: number, w: number, h: number): Panel[] {
  const out: Panel[] = [];
  if (W - w > 1e-6) out.push({ x1: w, y1: 0, x2: W, y2: H, libre: true, sobrante: true });
  if (H - h > 1e-6) out.push({ x1: 0, y1: h, x2: w, y2: H, libre: true, sobrante: true });
  return out;
}

export function optimizarLote(piezas: PiezaAOptimizar[], formato: { anchoMm: number; largoMm: number }): Optimizacion {
  // Apaisada: se lee mejor.
  const W = Math.max(formato.anchoMm, formato.largoMm) / 10;
  const H = Math.min(formato.anchoMm, formato.largoMm) / 10;
  const total = piezas.reduce((s, p) => s + p.cantidad, 0);
  const m2Piezas = piezas.reduce((s, p) => s + ((p.anchoMm + SEPARACION_CM * 10) * (p.altoMm + SEPARACION_CM * 10) * p.cantidad) / 1e6, 0);

  if (total > MAX_PIEZAS_OPTIMIZAR) {
    return { plancha: { ancho: W, alto: H }, planchas: [], noCaben: [], m2Cobrados: m2Piezas * 1.25, m2Piezas, estimado: true };
  }

  const lista: Pieza[] = piezas.flatMap((p) =>
    Array.from({ length: p.cantidad }, (_, i) => ({ id: `${p.filaId}#${i}`, ancho: cm(p.anchoMm), alto: cm(p.altoMm) })),
  );
  const originales = new Map(lista.map((p) => [p.id, p]));
  const opciones = { kerf: SEPARACION_CM, margen: MARGEN_CM };
  const r = empaquetar(W, H, lista, opciones);

  const planchas: PlanchaOptimizada[] = r.planchas.map((pl) => {
    const propias = piezasDe(pl, originales);
    for (const f of FRACCIONES) {
      const w = W * f.w;
      const h = H * f.h;
      const sub = empaquetar(w, h, propias, opciones);
      if (sub.noCaben.length === 0 && sub.planchas.length === 1) {
        const paneles = [...sub.planchas[0].paneles, ...sobrantes(W, H, w, h)];
        return { ...pl, paneles, cobro: { nombre: f.nombre, factor: f.factor, recargoPct: f.recargoPct, ancho: w, alto: h } };
      }
    }
    return { ...pl, cobro: { nombre: "1", factor: 1, recargoPct: 0, ancho: W, alto: H } };
  });

  const m2Cobrados = planchas.reduce((s, p) => s + ((W * H) / 1e4) * p.cobro.factor * (1 + p.cobro.recargoPct), 0);
  return {
    plancha: { ancho: W, alto: H },
    planchas,
    noCaben: Array.from(new Set(r.noCaben.map((p) => p.id.split("#")[0]))),
    m2Cobrados,
    m2Piezas,
    estimado: false,
  };
}
