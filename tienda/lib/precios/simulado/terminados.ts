/**
 * ⚠️  Precio DEMO de productos terminados armados por paneles.
 *
 * Material (área de las piezas × precio por m² × aprovechamiento) + corte +
 * armado por pieza + extras de cada plantilla. En producción esto lo calcula el
 * backend con las reglas reales (ver `lib/terminados/calcular.ts` y
 * `lib/costeo.ts` del sistema administrativo, punto de integración de Fase 2).
 */

import type { Valores } from "@/lib/dominio/tipos";
import type { Contexto, Plantilla } from "@/lib/configurador/tipos";
import { precioM2 } from "@/lib/servicios/mock/datos/materiales";
import type { ResultadoPrecio } from "../tipos";
import { armarResultado, tarifaCorteM } from "./comun";

export const REGLAS_TERMINADOS = "demo-terminados-1";

type Extra = { concepto: string; monto: number };

/** Extras por plantilla (accesorios y acabados), demo. */
const EXTRAS: Record<string, (v: Valores, base: number) => Extra[]> = {
  "caja-acrilico": (v, base) => {
    const out: Extra[] = [];
    if (v.pulido === true) out.push({ concepto: "Cantos pulidos", monto: base * 0.08 });
    if (v.modelo === "con-tapa" && v.tapa === "bisagra") out.push({ concepto: "Bisagras", monto: 14 });
    if (v.modelo === "con-tapa" && v.tapa === "corrediza") out.push({ concepto: "Ranurado", monto: 8 });
    if (v.modelo === "con-tapa" && v.tirador === true) out.push({ concepto: "Tirador", monto: 9 });
    if (v.modelo !== "urna" && v.patas === true) out.push({ concepto: "Patas", monto: 4 });
    if (v.modelo === "urna" && v.base && v.base !== "ninguna") {
      const area = ((Number(v.ancho) + 30) * (Number(v.profundidad) + 30)) / 1e6;
      out.push({ concepto: "Base", monto: area * precioM2("acrilico", 10, v.base === "espejo" ? "espejo-plata" : "negro") * 1.3 + 6 });
    }
    if (v.grabado === true) out.push({ concepto: "Grabado", monto: 12 + 0.6 * String(v.grabadoTexto ?? "").length });
    return out;
  },
  anfora: (v) => {
    const out: Extra[] = [{ concepto: "Ranura", monto: 5 }];
    if (v.cerradura === true) out.push({ concepto: "Puerta con cerradura", monto: 22 });
    if (v.grabado === true) out.push({ concepto: "Grabado", monto: 12 + 0.6 * String(v.grabadoTexto ?? "").length });
    return out;
  },
  "porta-afiche": (v) => (v.modelo === "pared" ? [{ concepto: "Separadores", monto: 24 }] : [{ concepto: "Doblado", monto: 6 }]),
  alzador: () => [],
};

const INCLUYE: Record<string, string[]> = {
  "caja-acrilico": ["Material", "Corte láser de piezas", "Pegado y armado", "Limpieza y embalaje"],
  anfora: ["Material", "Corte láser y ranura", "Armado", "Embalaje"],
  "porta-afiche": ["Material", "Corte y doblado", "Embalaje"],
  alzador: ["Material", "Corte láser", "Pegado y armado", "Embalaje"],
};

export function precioTerminado(plantilla: Plantilla, v: Valores, ctx: Contexto): ResultadoPrecio {
  const geo = plantilla.geometria?.(v, ctx);
  const t = Number(v.espesor);
  const m2 = precioM2(String(v.material), t, String(v.color));
  let area = 0;
  let perimetro = 0;
  let piezas = 0;
  for (const p of geo?.piezas ?? []) {
    if (!p.dePlancha) continue;
    const [a, b] = [...p.dims].sort((x, y) => y - x);
    area += (a * b) / 1e6;
    perimetro += (2 * (a + b)) / 1000;
    piezas++;
  }
  const material = area * m2 * 1.3; // aprovechamiento demo
  const corte = perimetro * tarifaCorteM(t);
  const armado = piezas * (t >= 6 ? 7.5 : 5.5);
  const base = material + corte + armado;
  const extras = (EXTRAS[plantilla.id]?.(v, base) ?? []).reduce((s, e) => s + e.monto, 0);
  const unitario = Math.max(25, (base + extras) * 1.15);
  const cantidad = Number(v.cantidad) || 1;
  return armarResultado({
    reglasVersion: REGLAS_TERMINADOS,
    unitarioLista: unitario,
    cantidad,
    plazoDias: plantilla.plazoDias + (cantidad > 20 ? 3 : cantidad > 5 ? 1 : 0),
    incluye: INCLUYE[plantilla.id] ?? ["Material", "Fabricación"],
  });
}
