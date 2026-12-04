/**
 * Lo que la hoja de corte dice en palabras: qué indicaciones dejó quien registró
 * el pedido y de dónde sale cada plancha.
 *
 * Funciones puras: las usa la hoja en el navegador y las pruebas sin React.
 */

import { detalleDesdeLineas } from "./cotizaciones";
import { MODALIDADES, filaDe } from "./cortes/calcular";
import {
  formatoDePlancha,
  materialDeCorte,
  type CorteGuardado,
  type FormatoGuardado,
  type PlanchaGuardada,
} from "./cortes/guardado";
import type { FormaPieza } from "./cortes/figuras";
import { materialDeTerminado, tituloTerminado, type TerminadoGuardado } from "./terminados/guardado";
import type { LineaDePedido } from "./pedido-lineas";

/**
 * Las indicaciones para el taller, sin la lista de productos que el detalle del
 * pedido lleva delante.
 *
 * Al registrar, el detalle se arma como "las líneas + una línea en blanco + las
 * indicaciones" (`registrarPedido`). En la hoja las líneas ya están dibujadas, así
 * que repetirlas sería ruido. Si el detalle no empieza por esas líneas —se editó
 * a mano, o es de un pedido de antes—, se devuelve entero: mejor de más que
 * perder una indicación.
 */
export function indicacionesDe(detalle: string, lineas: LineaDePedido[]): string {
  const texto = detalle.trim();
  if (!texto || lineas.length === 0) return texto;

  const base = detalleDesdeLineas(
    lineas.map((l) => ({
      posicion: l.posicion,
      productoId: l.productoId,
      nombre: l.nombre,
      codigo: l.codigo,
      descripcion: l.descripcion,
      indicaciones: l.indicaciones,
      cantidad: l.cantidad,
      precioUnitario: 0,
      corte: l.corte,
      terminado: l.terminado,
      importe: 0,
    })),
  );
  return texto.startsWith(base) ? texto.slice(base.length).trim() : texto;
}

const n = (x: number) => String(+x.toFixed(2));

/**
 * De qué sale una plancha: una nueva del formato elegido o un sobrante del
 * almacén. Los sobrantes llegan con la Fase 5; el plano ya sabe decirlo.
 */
export function origenDePlancha(
  p: Pick<PlanchaGuardada, "origen" | "ancho" | "alto">,
  corte: Pick<CorteGuardado, "formato" | "formatos">,
): string {
  return p.origen.tipo === "sobrante"
    ? `Sobrante ${p.origen.id} del almacén (${n(p.ancho)}×${n(p.alto)})`
    : `Plancha nueva ${formatoDePlancha(corte, p).codigo} (${n(p.ancho)}×${n(p.alto)})`;
}

/** Cuántas piezas de cada medida lleva una plancha: "4 × #1, 2 × #3". */
export function piezasDePlancha(p: Pick<PlanchaGuardada, "paneles">): { fila: number; cantidad: number }[] {
  const cuenta = new Map<number, number>();
  for (const panel of p.paneles) {
    if (panel.libre || !panel.piezaId) continue;
    const fila = filaDe(panel.piezaId);
    cuenta.set(fila, (cuenta.get(fila) ?? 0) + 1);
  }
  return [...cuenta].sort((a, b) => a[0] - b[0]).map(([fila, cantidad]) => ({ fila, cantidad }));
}

/** Lo mínimo de una línea para saber si se corta y cómo: sirve la del pedido y la de la cotización. */
export interface LineaConCorte {
  cantidad: number;
  corte: CorteGuardado | null;
  terminado: TerminadoGuardado | null;
}

/** ¿Esta línea pasa por la mesa de corte? Un producto terminado con sus piezas calculadas también. */
export const seCorta = (l: Pick<LineaConCorte, "corte" | "terminado">): boolean =>
  !!(l.corte || l.terminado?.corte);

/** Lo que la hoja necesita de un corte, venga de una línea de corte o de un producto terminado. */
export interface VistaCorte {
  titulo: string;
  /** Las partes del nombre de un archivo (el DXF). */
  nombreArchivo: string[];
  laser: boolean;
  manual: boolean;
  /** "3 unidades", solo en un producto terminado. */
  unidades: string | null;
  piezas: { ancho: number; alto: number; cantidad: number; forma?: FormaPieza; nombre: string | null }[];
  formato: FormatoGuardado | { codigo: string; ancho: number; alto: number; precio: number };
  formatos: FormatoGuardado[] | undefined;
  planchas: PlanchaGuardada[];
  rotable: boolean;
  /** Un corte a medida (no un producto terminado): lleva "planchas usadas". */
  esCorte: boolean;
}

/** La vista de una línea que se corta. Solo se llama con `seCorta(l)`. */
export function vistaDeCorte(l: LineaConCorte): VistaCorte {
  if (l.corte) {
    const c = l.corte;
    return {
      titulo: `${MODALIDADES[c.modalidad]} · ${materialDeCorte(c)}`,
      nombreArchivo: [materialDeCorte(c)],
      laser: c.modalidad === "laser",
      manual: c.modalidad === "manual",
      unidades: null,
      piezas: c.piezas.map((p) => ({ ...p, nombre: null })),
      formato: c.formato,
      formatos: c.formatos,
      planchas: c.planchas,
      rotable: c.rotable,
      esCorte: true,
    };
  }
  const t = l.terminado!;
  const c = t.corte!;
  return {
    titulo: `Producto terminado · ${tituloTerminado(t)}${t.material ? ` · ${materialDeTerminado(t.material)}` : ""}`,
    nombreArchivo: [tituloTerminado(t)],
    // Las piezas de un producto terminado se calculan siempre para láser.
    laser: true,
    manual: false,
    unidades: `${n(l.cantidad)} ${l.cantidad === 1 ? "unidad" : "unidades"}`,
    piezas: c.piezas.map((p) => ({ ...p, nombre: p.nombre as string | null })),
    formato: c.formato,
    formatos: undefined,
    planchas: c.planchas,
    rotable: c.rotable,
    esCorte: false,
  };
}
