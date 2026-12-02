/**
 * ⚠️  Precio DEMO de corte láser.
 *
 * Material (área del rectángulo envolvente × aprovechamiento) + longitud de
 * corte × tarifa por espesor + inicios de corte + preparación del trabajo
 * prorrateada, con cargo mínimo. Las variables son las propuestas en el brief;
 * sus valores son inventados.
 */

import type { Valores } from "@/lib/dominio/tipos";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { precioM2 } from "@/lib/servicios/mock/datos/materiales";
import type { ResultadoPrecio } from "../tipos";
import { armarResultado, tarifaCorteM } from "./comun";

export const REGLAS_LASER = "demo-laser-1";

const PREPARACION = 12;
const CARGO_MINIMO_LINEA = 20;
const POR_INICIO = 0.2;

export interface MedidasCorte {
  anchoMm: number;
  altoMm: number;
  areaMm2: number;
  perimetroMm: number;
  inicios: number;
}

export function precioCorte(
  m: MedidasCorte,
  material: { id: string; espesor: number; color: string },
  cantidad: number,
  opts: { estimado?: boolean; plazoDias?: number } = {},
): ResultadoPrecio {
  const envolvente = (m.anchoMm * m.altoMm) / 1e6;
  const costoMaterial = envolvente * 1.15 * precioM2(material.id, material.espesor, material.color);
  const corte = (m.perimetroMm / 1000) * tarifaCorteM(material.espesor);
  const inicios = m.inicios * POR_INICIO;
  const q = Math.max(1, cantidad);
  let unitario = (costoMaterial + corte + inicios) * 1.2 + PREPARACION / q;
  if (unitario * q < CARGO_MINIMO_LINEA) unitario = CARGO_MINIMO_LINEA / q;
  return armarResultado({
    reglasVersion: REGLAS_LASER,
    unitarioLista: unitario,
    cantidad: q,
    plazoDias: (opts.plazoDias ?? 2) + (q > 100 ? 2 : 0),
    incluye: ["Material", "Corte láser", "Retiro de film protector bajo pedido"],
    estimado: opts.estimado,
  });
}

export function precioPiezaLaser(v: Valores): ResultadoPrecio {
  const g = geometriaPieza(v);
  return precioCorte(
    { anchoMm: g.ancho, altoMm: g.alto, areaMm2: g.areaMm2, perimetroMm: g.perimetroMm, inicios: g.inicios },
    { id: String(v.material), espesor: Number(v.espesor), color: String(v.color) },
    Number(v.cantidad) || 1,
  );
}
