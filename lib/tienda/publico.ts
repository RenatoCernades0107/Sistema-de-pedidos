/**
 * Lo que el sistema le entrega a la tienda online (`/api/tienda/v1`). Puro.
 *
 * Es una lista blanca: cada respuesta se arma campo por campo desde los datos
 * internos, así que un campo nuevo en el catálogo, en Odoo o en el cálculo no
 * sale hacia la tienda por accidente. Nada de costos (`standard_price`),
 * proveedores, códigos internos de servicio ni la configuración de tarifas.
 */

import type { CalculoCorte } from "../cortes/calcular";
import { filaDe } from "../cortes/calcular";
import { colorDe, type GrupoPlancha } from "../cortes/catalogo";

export type Disponibilidad = "stock" | "pocas" | "sin-stock" | "desconocida";

export interface FormatoPublico {
  id: string;
  anchoCm: number;
  largoCm: number;
  /** Precio de venta de la plancha entera (el de Odoo). */
  precio: number;
  disponibilidad: Disponibilidad;
}

export interface MaterialPublico {
  id: string;
  material: string;
  color: string;
  espesorMm: number;
  laser: boolean;
  /** Si las piezas se pueden girar al acomodarlas (veta, dibujo). */
  rotable: boolean;
  formatos: FormatoPublico[];
}

/** Cuántas planchas libres cuentan como "pocas". */
export const POCAS = 3;

export function disponibilidadDe(libre: number | null | undefined): Disponibilidad {
  if (libre == null || !Number.isFinite(libre)) return "desconocida";
  if (libre <= 0) return "sin-stock";
  return libre <= POCAS ? "pocas" : "stock";
}

/**
 * Un grupo del catálogo como lo ve la tienda. Los formatos sin precio en Odoo
 * no se venden; un grupo sin ningún formato vendible no se publica.
 */
export function aMaterialPublico(
  g: GrupoPlancha,
  precios: Map<string, { precio: number; productoId: number }>,
  stockLibre: Map<number, number>,
): MaterialPublico | null {
  const formatos = g.formatos
    .filter((f) => f.activo && precios.has(f.codigo))
    .map<FormatoPublico>((f) => {
      const p = precios.get(f.codigo)!;
      return {
        id: f.id,
        anchoCm: f.anchoCm,
        largoCm: f.largoCm,
        precio: p.precio,
        disponibilidad: disponibilidadDe(stockLibre.get(p.productoId)),
      };
    });
  if (!formatos.length) return null;
  return {
    id: g.id,
    material: g.material,
    color: colorDe(g),
    espesorMm: g.espesorMm,
    laser: g.laser === true,
    rotable: g.rotable,
    formatos,
  };
}

/** Un accesorio del Almacén como lo ve la tienda: nombre y precio de venta de Odoo. */
export interface AccesorioPublico {
  /** El id del accesorio en el sistema (no el código de Odoo). */
  id: string;
  /** La categoría del Almacén (Bisagras, Adhesivos…). */
  categoria: string;
  nombre: string;
  /** Precio de venta de Odoo (con IGV), por unidad de venta. */
  precio: number;
  /** Unidad de venta de Odoo ("Unidades", "ml"…), si la hay. */
  unidad: string | null;
  disponibilidad: Disponibilidad;
}

/**
 * Un accesorio activo como lo ve la tienda. Sin precio de venta en Odoo no se
 * vende: no se publica. El código de Odoo y el id del producto no salen.
 */
export function aAccesorioPublico(
  a: { id: string; codigo: string; activo: boolean; categoria: string },
  productos: Map<string, { id: number; nombre: string; precio: number; unidad: string | null }>,
  stockLibre: Map<number, number>,
): AccesorioPublico | null {
  const p = productos.get(a.codigo);
  if (!a.activo || !p || !(p.precio > 0)) return null;
  // Odoo a veces guarda el nombre con la referencia delante: "[ACC003] Bisagra…".
  const nombre = p.nombre.replace(/^\s*\[[^\]]*\]\s*/, "").trim() || a.categoria;
  return {
    id: a.id,
    categoria: a.categoria,
    nombre,
    precio: p.precio,
    unidad: p.unidad,
    disponibilidad: disponibilidadDe(stockLibre.get(p.id)),
  };
}

export interface PanelPublico {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  libre: boolean;
  /** Fila del pedido (desde 1) de la pieza que lo ocupa. */
  fila?: number;
  rotada?: boolean;
  sobrante?: boolean;
}

export interface PlanchaPublica {
  ancho: number;
  alto: number;
  /** Qué se cobra: "1" (completa), "1/2", "1/4"… y el pedazo, anclado en (0,0). */
  cobro: { nombre: string; ancho: number; alto: number };
  piezas: number;
  usoPct: number;
  paneles: PanelPublico[];
}

export interface CotizacionCortePublica {
  formato: { anchoCm: number; largoCm: number };
  piezas: number;
  planchas: PlanchaPublica[];
  /** Por el material (planchas o fracciones). */
  material: number;
  /** Por el corte. */
  servicio: number;
  total: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** El cálculo del sistema, sin desglose interno (tarifas, minutos, códigos). */
export function aCotizacionPublica(c: CalculoCorte): CotizacionCortePublica {
  return {
    formato: { anchoCm: c.formato.ancho, largoCm: c.formato.alto },
    piezas: c.piezas,
    planchas: c.planchas.map((p) => ({
      ancho: p.ancho,
      alto: p.alto,
      cobro: { nombre: p.cobro.nombre, ancho: p.cobro.ancho, alto: p.cobro.alto },
      piezas: p.piezas,
      usoPct: r2(p.usoPct),
      paneles: p.paneles.map((x) => ({
        x1: r2(x.x1),
        y1: r2(x.y1),
        x2: r2(x.x2),
        y2: r2(x.y2),
        libre: x.libre,
        ...(x.piezaId ? { fila: filaDe(x.piezaId) } : {}),
        ...(x.rotada ? { rotada: true } : {}),
        ...(x.sobrante ? { sobrante: true } : {}),
      })),
    })),
    material: c.material,
    servicio: c.servicio,
    total: c.total,
  };
}
