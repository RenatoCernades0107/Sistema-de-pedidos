/**
 * Parámetros que comparten muchas plantillas: material → espesor → color, y
 * cantidad. La cadena de dependencias es la misma en todas: los espesores
 * dependen del material, y los colores del material y del espesor.
 */

import type { Material, Valores } from "@/lib/dominio/tipos";
import type {
  Contexto,
  Opcion,
  ParametroColor,
  ParametroMaterial,
  ParametroNumero,
  ParametroOpcion,
} from "../tipos";

export function materialDe(v: Valores, ctx: Contexto, campo = "material"): Material | undefined {
  return ctx.materiales.find((m) => m.id === v[campo]);
}

export function colorDe(v: Valores, ctx: Contexto) {
  return materialDe(v, ctx)?.colores.find((c) => c.id === v.color);
}

export const fmtEsp = (e: number) => `${String(e).replace(".", ",")} mm`;

export function paramMaterial(
  filtro: ParametroMaterial["filtro"],
  porDefecto = "acrilico",
): ParametroMaterial {
  return {
    id: "material",
    tipo: "material",
    etiqueta: "Material",
    grupo: "material",
    filtro,
    porDefecto,
  };
}

/**
 * Espesores del material elegido. `minimo` permite que la plantilla exija un
 * espesor mínimo según las medidas (regla de fabricación), mostrando el motivo.
 */
export function paramEspesor(opts: {
  porDefecto: number;
  permitidos?: (m: Material) => number[];
  minimo?: (v: Valores) => { mm: number; motivo: string } | null;
}): ParametroOpcion {
  return {
    id: "espesor",
    tipo: "opcion",
    etiqueta: "Espesor",
    grupo: "material",
    presentacion: "chips",
    porDefecto: String(opts.porDefecto),
    opciones: (v, ctx) => {
      const m = materialDe(v, ctx);
      if (!m) return [];
      const lista = opts.permitidos ? opts.permitidos(m) : m.espesores;
      const min = opts.minimo?.(v);
      return lista.map<Opcion>((e) => ({
        valor: String(e),
        etiqueta: fmtEsp(e),
        deshabilitada: min && e < min.mm ? min.motivo : undefined,
      }));
    },
  };
}

export function paramColor(porDefecto = "transparente"): ParametroColor {
  return {
    id: "color",
    tipo: "color",
    etiqueta: "Color",
    grupo: "material",
    porDefecto,
    opciones: (v, ctx) => {
      const m = materialDe(v, ctx);
      if (!m) return [];
      const e = Number(v.espesor);
      return m.colores.map((c) => ({
        valor: c.id,
        etiqueta: c.nombre,
        muestra: c.hex,
        acabado: c.acabado,
        deshabilitada:
          c.espesores && !c.espesores.includes(e)
            ? `Disponible solo en ${c.espesores.map(fmtEsp).join(", ")}`
            : undefined,
      }));
    },
  };
}

export function paramCantidad(max = 500): ParametroNumero {
  return {
    id: "cantidad",
    tipo: "numero",
    etiqueta: "Cantidad",
    grupo: "pedido",
    unidad: "u",
    min: 1,
    max,
    paso: 1,
    porDefecto: 1,
  };
}

export function resumenMaterial(v: Valores, ctx: Contexto) {
  const m = materialDe(v, ctx);
  const c = colorDe(v, ctx);
  return `${m?.nombre ?? "—"} ${fmtEsp(Number(v.espesor))} · ${c?.nombre ?? "—"}`;
}
