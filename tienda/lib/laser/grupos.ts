/**
 * La lista de corte se edita por formas: cada forma (rectángulo, círculo…) tiene
 * varias filas de medidas con su cantidad, como el formulario de cortes del
 * sistema ("ancho × alto, cantidad"). Las esquinas redondeadas y perforaciones
 * son opcionales y se aplican a todas las medidas de la forma.
 *
 * Para validar, valorar y guardar, las filas se aplanan en piezas de la
 * plantilla `pieza-laser` (ver `lote.ts`); al editar desde el carrito se
 * vuelven a agrupar.
 */

import type { Valores } from "@/lib/dominio/tipos";
import type { PiezaLote } from "./lote";

export interface CampoMedida {
  id: string;
  etiqueta: string;
}

/** Medidas de cada figura, en el orden en que se escriben. */
export const MEDIDAS: Record<string, CampoMedida[]> = {
  rectangulo: [
    { id: "ancho", etiqueta: "Ancho" },
    { id: "alto", etiqueta: "Alto" },
  ],
  cuadrado: [{ id: "lado", etiqueta: "Lado" }],
  circulo: [{ id: "diametro", etiqueta: "Diámetro" }],
  ovalo: [
    { id: "ancho", etiqueta: "Ancho" },
    { id: "alto", etiqueta: "Alto" },
  ],
  triangulo: [
    { id: "ancho", etiqueta: "Base" },
    { id: "alto", etiqueta: "Alto" },
  ],
  poligono: [{ id: "diametroPoligono", etiqueta: "Diámetro" }],
  anillo: [
    { id: "diametroExterior", etiqueta: "Ø exterior" },
    { id: "diametroInterior", etiqueta: "Ø interior" },
  ],
};

/** Medidas iniciales de una fila nueva (mm). */
export const MEDIDAS_INICIALES: Record<string, Valores> = {
  rectangulo: { ancho: 500, alto: 600 },
  cuadrado: { lado: 300 },
  circulo: { diametro: 150 },
  ovalo: { ancho: 300, alto: 200 },
  triangulo: { ancho: 300, alto: 260 },
  poligono: { diametroPoligono: 200 },
  anillo: { diametroExterior: 200, diametroInterior: 120 },
};

/** Opciones de la forma (comunes a sus medidas). */
export const OPCIONES_FORMA = ["tipoTriangulo", "lados"] as const;
export const EXTRAS = ["radioEsquinas", "perforaciones", "patron", "diametroPerforacion", "margenPerforacion"] as const;

export interface Fila {
  id: string;
  cantidad: number;
  medidas: Valores;
}

export interface Grupo {
  id: string;
  figura: string;
  /** Opciones de forma y extras (esquinas, perforaciones). */
  opciones: Valores;
  conExtras: boolean;
  filas: Fila[];
}

export const etiquetaFila = (gi: number, fi: number) => `${String.fromCharCode(65 + gi)}${fi + 1}`;

export function aplanar(grupos: Grupo[]): PiezaLote[] {
  return grupos.flatMap((g) =>
    g.filas.map((f) => ({
      id: f.id,
      valores: {
        figura: g.figura,
        ...Object.fromEntries(OPCIONES_FORMA.filter((k) => g.opciones[k] !== undefined).map((k) => [k, g.opciones[k]])),
        ...(g.conExtras
          ? Object.fromEntries(EXTRAS.filter((k) => g.opciones[k] !== undefined).map((k) => [k, g.opciones[k]]))
          : { radioEsquinas: 0, perforaciones: false }),
        ...f.medidas,
        cantidad: f.cantidad,
      },
    })),
  );
}

/** Reconstruye las formas a partir de piezas guardadas (filas consecutivas con la misma forma y opciones). */
export function agrupar(piezas: PiezaLote[]): Grupo[] {
  const grupos: Grupo[] = [];
  for (const p of piezas) {
    const v = p.valores;
    const figura = String(v.figura);
    const conExtras = Number(v.radioEsquinas || 0) > 0 || v.perforaciones === true;
    const opciones: Valores = Object.fromEntries([...OPCIONES_FORMA, ...EXTRAS].filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
    const firma = JSON.stringify([figura, conExtras, ...[...OPCIONES_FORMA, ...EXTRAS].map((k) => (conExtras || (OPCIONES_FORMA as readonly string[]).includes(k) ? opciones[k] : null))]);
    const medidas = Object.fromEntries((MEDIDAS[figura] ?? []).map((c) => [c.id, v[c.id]]));
    const fila = { id: p.id, cantidad: Number(v.cantidad) || 1, medidas };
    const ultimo = grupos.at(-1) as (Grupo & { firma?: string }) | undefined;
    if (ultimo && ultimo.firma === firma) ultimo.filas.push(fila);
    else grupos.push(Object.assign({ id: `g-${p.id}`, figura, opciones, conExtras, filas: [fila] }, { firma }));
  }
  return grupos.map(({ id, figura, opciones, conExtras, filas }) => ({ id, figura, opciones, conExtras, filas }));
}
