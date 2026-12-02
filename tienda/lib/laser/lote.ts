/**
 * Lista de piezas de corte láser (varias figuras y medidas, un mismo material).
 *
 * Reutiliza la plantilla `pieza-laser`: cada pieza son sus valores de figura,
 * medidas, perforaciones y cantidad; el material, el espesor y el color son
 * comunes a toda la lista. Código puro: lo usan el editor y el servidor.
 */

import type { ConfiguracionGuardada, Valores } from "@/lib/dominio/tipos";
import { normalizar, validar, validarEstricto, valoresAplicables } from "@/lib/configurador/motor";
import { FIGURAS, piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import type { Contexto, Problema } from "@/lib/configurador/tipos";
import { precioLote, REGLAS_LASER, type ResultadoLote } from "@/lib/precios/simulado/laser";
import { precioM2 } from "@/lib/servicios/mock/datos/materiales";
import { optimizarLote, type Optimizacion } from "./optimizacion";

export const CAMPOS_COMUNES = ["material", "espesor", "color"] as const;
export const MAX_TIPOS = 20;

export interface PiezaLote {
  id: string;
  valores: Valores;
}

export function soloComunes(v: Valores): Valores {
  return Object.fromEntries(CAMPOS_COMUNES.map((k) => [k, v[k]]));
}

export function sinComunes(v: Valores): Valores {
  return Object.fromEntries(Object.entries(v).filter(([k]) => !(CAMPOS_COMUNES as readonly string[]).includes(k)));
}

/** Valores completos de una pieza (con el material común), normalizados. */
export function valoresPieza(p: PiezaLote, comun: Valores, ctx: Contexto): Valores {
  return normalizar(piezaLaser, { ...p.valores, ...comun }, ctx);
}

const r1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");

/** "Círculo Ø 150 mm", "Rectángulo 80 × 100 mm · R 5 · 4 × Ø 5" */
export function nombrePieza(v: Valores, unidad: "mm" | "cm" = "mm"): string {
  const f = (x: number) => (unidad === "cm" ? r1(x / 10) : r1(x));
  const u = unidad;
  const fig = FIGURAS.find((x) => x.valor === v.figura)?.etiqueta ?? "Pieza";
  const n = (k: string) => Number(v[k]);
  let medidas: string;
  switch (v.figura) {
    case "circulo":
      medidas = `Ø ${f(n("diametro"))} ${u}`;
      break;
    case "cuadrado":
      medidas = `${f(n("lado"))} × ${f(n("lado"))} ${u}`;
      break;
    case "poligono":
      medidas = `${n("lados")} lados · Ø ${f(n("diametroPoligono"))} ${u}`;
      break;
    case "anillo":
      medidas = `Ø ${f(n("diametroExterior"))} / Ø ${f(n("diametroInterior"))} ${u}`;
      break;
    default:
      medidas = `${f(n("ancho"))} × ${f(n("alto"))} ${u}`;
  }
  const extras: string[] = [];
  if ((v.figura === "rectangulo" || v.figura === "cuadrado") && n("radioEsquinas") > 0) extras.push(`R ${f(n("radioEsquinas"))}`);
  const g = geometriaPieza(v);
  if (g.perforaciones.length) extras.push(`${g.perforaciones.length} × Ø ${f(n("diametroPerforacion"))}`);
  return [`${fig} ${medidas}`, ...extras].join(" · ");
}

export function problemasLote(piezas: PiezaLote[], comun: Valores, ctx: Contexto) {
  const porPieza: Record<string, Problema[]> = {};
  for (const p of piezas) porPieza[p.id] = validar(piezaLaser, valoresPieza(p, comun, ctx), ctx);
  const generales: Problema[] = [];
  if (!piezas.length) generales.push({ nivel: "error", mensaje: "Agrega al menos una pieza." });
  if (piezas.length > MAX_TIPOS) generales.push({ nivel: "error", mensaje: `Máximo ${MAX_TIPOS} tipos de pieza por lista.` });
  const total = piezas.reduce((s, p) => s + Number(p.valores.cantidad || 0), 0);
  if (total > 1000) generales.push({ nivel: "revision", mensaje: "Más de 1000 piezas: optimizamos el acomodo y te enviamos una cotización." });
  return { porPieza, generales };
}

/** Marca las piezas que no entran en la plancha del material según el optimizador. */
export function problemasOptimizacion(o: Optimizacion | undefined): Record<string, Problema[]> {
  const out: Record<string, Problema[]> = {};
  for (const id of o?.noCaben ?? []) {
    out[id] = [{ nivel: "error", mensaje: `No entra en la plancha de ${o!.plancha.ancho} × ${o!.plancha.alto} cm. Reduce sus medidas.` }];
  }
  return out;
}

export function precioDeLote(piezas: PiezaLote[], comun: Valores, ctx: Contexto, juegos = 1): ResultadoLote {
  const k = Math.max(1, juegos);
  const items = piezas.map((p) => {
    const v = valoresPieza(p, comun, ctx);
    const g = geometriaPieza(v);
    return { id: p.id, cantidad: Number(v.cantidad) || 1, medidas: { anchoMm: g.ancho, altoMm: g.alto, areaMm2: g.areaMm2, perimetroMm: g.perimetroMm, inicios: g.inicios } };
  });
  const material = { id: String(comun.material), espesor: Number(comun.espesor), color: String(comun.color) };
  const formato = ctx.materiales.find((m) => m.id === material.id)?.formatos[0];

  // Material: lo que se cobra según el acomodo en planchas, repartido por área envolvente.
  let optimizacion: Optimizacion | undefined;
  let materialUnitario: Record<string, number> | undefined;
  if (formato) {
    optimizacion = optimizarLote(
      items.map((i) => ({ filaId: i.id, anchoMm: i.medidas.anchoMm, altoMm: i.medidas.altoMm, cantidad: i.cantidad * k })),
      formato,
    );
    const costo = optimizacion.m2Cobrados * precioM2(material.id, material.espesor, material.color);
    const areaTotal = items.reduce((s, i) => s + i.medidas.anchoMm * i.medidas.altoMm * i.cantidad * k, 0) || 1;
    materialUnitario = Object.fromEntries(items.map((i) => [i.id, (costo * i.medidas.anchoMm * i.medidas.altoMm) / areaTotal]));
  }
  return { ...precioLote(items, material, k, materialUnitario), optimizacion };
}

export function aConfiguracionLote(piezas: PiezaLote[], comun: Valores, ctx: Contexto): ConfiguracionGuardada {
  return {
    esquema: "plexiacril.configuracion",
    schemaVersion: 1,
    plantillaId: piezaLaser.id,
    plantillaVersion: piezaLaser.version,
    reglasPrecioVersion: REGLAS_LASER,
    unidades: "mm",
    valores: soloComunes(comun),
    piezas: piezas.map((p) => ({ id: p.id, valores: sinComunes(valoresAplicables(piezaLaser, valoresPieza(p, comun, ctx), ctx)) })),
  };
}

/** Validación estricta en el servidor: cada pieza con el material común, sin corregir nada. */
export function validarLoteEstricto(conf: ConfiguracionGuardada, ctx: Contexto) {
  const piezas = conf.piezas ?? [];
  const problemas: string[] = [];
  let revision = false;
  if (!piezas.length || piezas.length > MAX_TIPOS) problemas.push("Lista de piezas vacía o demasiado larga.");
  for (const p of piezas) {
    const r = validarEstricto(piezaLaser, { ...conf, piezas: undefined, valores: { ...p.valores, ...soloComunes(conf.valores) } }, ctx);
    if (!r.ok) problemas.push(...r.problemas.filter((x) => x.nivel === "error").map((x) => `${nombrePieza({ ...p.valores, ...conf.valores })}: ${x.mensaje}`));
    else if (r.problemas.some((x) => x.nivel === "revision")) revision = true;
  }
  return { ok: problemas.length === 0, problemas, revision };
}
