export type UnidadDiseno = "mm" | "cm" | "in" | "px";

export const MM_POR_UNIDAD: Record<UnidadDiseno, number> = { mm: 1, cm: 10, in: 25.4, px: 25.4 / 96 };

export const ETIQUETA_UNIDAD: Record<UnidadDiseno, string> = {
  mm: "Milímetros",
  cm: "Centímetros",
  in: "Pulgadas",
  px: "Píxeles (96 ppp)",
};

/**
 * Resultado del análisis preliminar de un archivo vectorial, en unidades del
 * dibujo. Es una estimación para orientar el precio: la validación técnica real
 * (contornos abiertos, duplicados, kerf, etc.) la hará el motor CAD.
 */
export interface AnalisisVectorial {
  formato: "svg" | "dxf" | "pdf";
  ancho: number;
  alto: number;
  longitud: number;
  contornos: number;
  entidades: number;
  noSoportadas: string[];
  unidadSugerida: UnidadDiseno;
  /** SVG saneado (solo geometría) para la vista previa. */
  previa: string;
  avisos: string[];
}
