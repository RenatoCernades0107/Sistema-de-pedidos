/**
 * Motor genérico de configuración: valores iniciales, dependencias entre
 * parámetros, normalización, validación y serialización. No sabe nada de cajas
 * ni de piezas láser: todo lo específico está en la plantilla.
 *
 * Es código puro (sin React ni red), así que corre igual en el navegador (para
 * responder al instante) y en el servidor (para validar antes de aceptar un
 * pedido). En el sistema administrativo podrá reutilizarse tal cual.
 */

import { z } from "zod";
import type {
  ConfiguracionGuardada,
  Valores,
  ValorParametro,
} from "@/lib/dominio/tipos";
import type {
  Contexto,
  Dinamico,
  Opcion,
  Parametro,
  Plantilla,
  Problema,
} from "./tipos";

export function resolver<T>(d: Dinamico<T>, v: Valores, ctx: Contexto): T {
  return typeof d === "function" ? (d as (v: Valores, ctx: Contexto) => T)(v, ctx) : d;
}

export function esVisible(p: Parametro, v: Valores, ctx: Contexto): boolean {
  return p.visibleSi ? p.visibleSi(v, ctx) : true;
}

/** Opciones de un parámetro de selección, ya resueltas para los valores actuales. */
export function opcionesDe(p: Parametro, v: Valores, ctx: Contexto): Opcion[] {
  switch (p.tipo) {
    case "opcion":
    case "color":
      return resolver(p.opciones, v, ctx);
    case "material":
      return ctx.materiales.flatMap((m) => {
        const r = p.filtro(m);
        if (r === false) return [];
        return [
          {
            valor: m.id,
            etiqueta: m.nombre,
            descripcion: m.descripcion,
            deshabilitada: typeof r === "string" ? r : undefined,
          },
        ];
      });
    default:
      return [];
  }
}

export function limites(p: Parametro, v: Valores, ctx: Contexto) {
  if (p.tipo !== "numero") return null;
  return { min: resolver(p.min, v, ctx), max: resolver(p.max, v, ctx) };
}

function redondearAPaso(n: number, paso: number, min: number) {
  const pasos = Math.round((n - min) / paso);
  const r = min + pasos * paso;
  // Evita 0.30000000000000004
  return Number(r.toFixed(6));
}

function normalizarValor(
  p: Parametro,
  actual: ValorParametro | undefined,
  v: Valores,
  ctx: Contexto,
): ValorParametro {
  switch (p.tipo) {
    case "numero": {
      const { min, max } = limites(p, v, ctx)!;
      let n = typeof actual === "number" ? actual : Number(actual);
      if (!Number.isFinite(n)) n = p.porDefecto;
      n = Math.min(Math.max(n, min), max);
      n = redondearAPaso(n, p.paso, min);
      if (n > max) n -= p.paso;
      return n;
    }
    case "opcion":
    case "color":
    case "material": {
      const ops = opcionesDe(p, v, ctx).filter((o) => !o.deshabilitada);
      if (ops.some((o) => o.valor === actual)) return actual as string;
      if (ops.some((o) => o.valor === p.porDefecto)) return p.porDefecto;
      return ops[0]?.valor ?? p.porDefecto;
    }
    case "booleano":
      return typeof actual === "boolean" ? actual : p.porDefecto;
    case "texto": {
      const s = typeof actual === "string" ? actual : p.porDefecto;
      return s.slice(0, p.maxLength);
    }
  }
}

/**
 * Lleva los valores a un estado coherente: números dentro de sus límites y
 * opciones que existen y están habilitadas. Como unas dependen de otras (el
 * espesor depende del material, el color del espesor) se repite hasta que nada
 * cambia.
 */
export function normalizar(plantilla: Plantilla, valores: Valores, ctx: Contexto): Valores {
  let actual: Valores = { ...valores };
  for (let vuelta = 0; vuelta < 6; vuelta++) {
    let cambio = false;
    const siguiente: Valores = { ...actual };
    for (const p of plantilla.parametros) {
      const nuevo = normalizarValor(p, actual[p.id], siguiente, ctx);
      if (nuevo !== siguiente[p.id]) {
        siguiente[p.id] = nuevo;
        cambio = true;
      }
    }
    actual = siguiente;
    if (!cambio) break;
  }
  return actual;
}

export function valoresIniciales(
  plantilla: Plantilla,
  ctx: Contexto,
  parciales: Valores = {},
): Valores {
  const base: Valores = {};
  for (const p of plantilla.parametros) base[p.id] = p.porDefecto;
  return normalizar(plantilla, { ...base, ...parciales }, ctx);
}

/** Problemas de la configuración: errores bloquean, avisos informan, revisión deriva a cotización. */
export function validar(plantilla: Plantilla, v: Valores, ctx: Contexto): Problema[] {
  const problemas: Problema[] = [];
  for (const r of plantilla.restricciones) {
    const res = r(v, ctx);
    if (!res) continue;
    problemas.push(...(Array.isArray(res) ? res : [res]));
  }
  return problemas;
}

export function hayErrores(problemas: Problema[]) {
  return problemas.some((p) => p.nivel === "error");
}

export function requiereRevision(problemas: Problema[]) {
  return problemas.some((p) => p.nivel === "revision");
}

/** Solo los valores de parámetros que aplican: lo que se guarda y se fabrica. */
export function valoresAplicables(plantilla: Plantilla, v: Valores, ctx: Contexto): Valores {
  const out: Valores = {};
  for (const p of plantilla.parametros) {
    if (esVisible(p, v, ctx) && v[p.id] !== undefined) out[p.id] = v[p.id];
  }
  return out;
}

export function aConfiguracion(
  plantilla: Plantilla,
  v: Valores,
  ctx: Contexto,
  reglasPrecioVersion: string,
): ConfiguracionGuardada {
  return {
    esquema: "plexiacril.configuracion",
    schemaVersion: 1,
    plantillaId: plantilla.id,
    plantillaVersion: plantilla.version,
    reglasPrecioVersion,
    unidades: "mm",
    valores: valoresAplicables(plantilla, v, ctx),
  };
}

export const esquemaConfiguracion = z.object({
  esquema: z.literal("plexiacril.configuracion"),
  schemaVersion: z.literal(1),
  plantillaId: z.string().min(1).max(80),
  plantillaVersion: z.string().max(40),
  reglasPrecioVersion: z.string().max(40),
  unidades: z.literal("mm"),
  valores: z.record(
    z.string().max(60),
    z.union([z.number().finite(), z.string().max(200), z.boolean()]),
  ),
  piezas: z
    .array(
      z.object({
        id: z.string().max(60),
        valores: z.record(z.string().max(60), z.union([z.number().finite(), z.string().max(200), z.boolean()])),
      }),
    )
    .max(30)
    .optional(),
});

/**
 * Validación estricta, pensada para el servidor: no corrige nada. Si un valor
 * está fuera de rango o una opción no está disponible, lo rechaza. Así se evita
 * que alguien manipule la configuración desde el navegador.
 */
export function validarEstricto(
  plantilla: Plantilla,
  conf: ConfiguracionGuardada,
  ctx: Contexto,
): { ok: true; valores: Valores; problemas: Problema[] } | { ok: false; problemas: Problema[] } {
  const parsed = esquemaConfiguracion.safeParse(conf);
  if (!parsed.success) {
    return { ok: false, problemas: [{ nivel: "error", mensaje: "Configuración con formato inválido." }] };
  }
  if (conf.plantillaId !== plantilla.id) {
    return { ok: false, problemas: [{ nivel: "error", mensaje: "La configuración no corresponde al producto." }] };
  }
  const v = conf.valores;
  const problemas: Problema[] = [];
  for (const p of plantilla.parametros) {
    if (!esVisible(p, v, ctx)) continue;
    const x = v[p.id];
    if (x === undefined) {
      problemas.push({ nivel: "error", parametroId: p.id, mensaje: `Falta ${p.etiqueta}.` });
      continue;
    }
    if (p.tipo === "numero") {
      const { min, max } = limites(p, v, ctx)!;
      if (typeof x !== "number" || x < min || x > max) {
        problemas.push({ nivel: "error", parametroId: p.id, mensaje: `${p.etiqueta} fuera de rango.` });
      }
    } else if (p.tipo === "booleano") {
      if (typeof x !== "boolean") problemas.push({ nivel: "error", parametroId: p.id, mensaje: `${p.etiqueta} inválido.` });
    } else if (p.tipo === "texto") {
      if (typeof x !== "string" || x.length > p.maxLength) {
        problemas.push({ nivel: "error", parametroId: p.id, mensaje: `${p.etiqueta} inválido.` });
      }
    } else {
      const ok = opcionesDe(p, v, ctx).some((o) => o.valor === x && !o.deshabilitada);
      if (!ok) problemas.push({ nivel: "error", parametroId: p.id, mensaje: `${p.etiqueta}: opción no disponible.` });
    }
  }
  problemas.push(...validar(plantilla, v, ctx));
  if (hayErrores(problemas)) return { ok: false, problemas };
  return { ok: true, valores: v, problemas };
}
