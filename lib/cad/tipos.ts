/**
 * Tipos del motor CAD, tal como viajan por su API (`docs/API_cad.md`).
 *
 * Todas las medidas van en milímetros. El catálogo de la app guarda
 * centímetros: quien cruza la frontera convierte.
 */

import type { EstadoDiseno } from "./proyectos";

export type FamiliaCad =
  | "anforas"
  | "bandejas"
  | "cajas"
  | "displays"
  | "porta_afiches"
  | "letras"
  | "alzadores"
  | "tarecos"
  | "letreros"
  | "atriles";

/** Una propiedad del esquema de parámetros. Solo tipos planos. */
export type PropiedadEsquema = {
  type: "number" | "integer" | "boolean" | "string";
  title?: string;
  description?: string;
  default?: number | boolean | string;
  minimum?: number;
  maximum?: number;
  enum?: string[];
};

export type EsquemaParametros = {
  type: "object";
  properties: Record<string, PropiedadEsquema>;
  required?: string[];
};

export type ValorParametro = number | boolean | string;
export type ParametrosCad = Record<string, ValorParametro>;

export type PlantillaCad = {
  codigo: string;
  nombre: string;
  familia: FamiliaCad;
  version: number;
  descripcion: string;
  esquema: EsquemaParametros;
};

export type PiezaCad = {
  id: string;
  nombre: string;
  cantidad: number;
  espesor_mm: number;
  ancho_mm: number;
  alto_mm: number;
  area_mm2: number;
  perimetro_mm: number;
  /**
   * El nombre en el GLB de cada copia (`lateral_1`, `lateral_2`; `base` si va
   * una vez). Una copia con espesor propio sale como pieza aparte
   * (`lateral__5mm`) y conserva su nombre de nodo. Motores viejos no lo mandan.
   */
  nodos?: string[];
  /** El id de la pieza de la plantilla de la que salió (el mismo `id` si no se separó). */
  origen?: string;
  /**
   * El contorno de corte acostado, como `d` de un path SVG: en mm, con el
   * origen en la esquina de su caja envolvente y la Y hacia abajo. Incluye los
   * agujeros (se pinta con `fill-rule: evenodd`). Motores viejos no lo mandan.
   */
  contorno?: string;
  /**
   * Las líneas de doblez de una pieza que se corta plana y se dobla en
   * caliente, como `d` de un path SVG (solo trazos abiertos), en el mismo
   * sistema que `contorno`. Vacío si no se dobla. Motores viejos no lo mandan.
   */
  dobleces?: string;
  /** Cuántos dobleces lleva la pieza. Motores viejos no lo mandan. */
  cantidad_dobleces?: number;
};

export type ValidacionCad = {
  nivel: "error" | "aviso";
  codigo: string;
  mensaje: string;
  pieza?: string;
};

export type AccesorioCad = { codigo: string; nombre: string; cantidad: number };

export type ResultadoGeneracion = {
  accesorios?: AccesorioCad[];
  plantilla: string;
  version_plantilla: number;
  parametros: ParametrosCad;
  dimensiones: { x: number; y: number; z: number };
  glb_base64: string;
  piezas: PiezaCad[];
  validaciones: ValidacionCad[];
};

export type OpcionesDxf = { kerf_mm?: number; separacion_mm?: number };

/** Solo algunas copias de un despiece: `{ id de pieza: [copias, de 1 a la cantidad] }`. */
export type CopiasSolo = Record<string, number[]>;

/** Un diseño guardado, con su versión vigente. */
export type DisenoCad = {
  id: string;
  nombre: string;
  plantilla: string | null;
  parametros: ParametrosCad;
  version: number;
  /** La foto PNG de la versión vigente (URL pública). `null` si todavía no tiene. */
  miniatura: string | null;
  /** El proyecto al que pertenece (`lib/cad/proyectos.ts`); `null` si es un diseño suelto. */
  proyecto_id: string | null;
  /** Si está listo para producción: de plantilla, personalizado aprobado o en borrador, o aún vacío. */
  estado: EstadoDiseno;
  creado_en: string;
  actualizado_en: string;
};

/* ── Planchas: el diseño acomodado en planchas del catálogo ─────────────────── */

/** Una copia de una pieza en una plancha, como la recibe `POST /dxf/planchas`. */
export type PiezaEnPlanchaCad = {
  id: string;
  /** Qué copia es, de 1 a `cantidad`. */
  indice: number;
  /** Esquina inferior izquierda de la caja nominal, origen abajo a la izquierda, Y arriba. */
  x_mm: number;
  y_mm: number;
  /** Girada 90° antihorario. */
  rotada: boolean;
};

export type PlanchaAcomodadaCad = {
  ancho_mm: number;
  alto_mm: number;
  /** Rótulo de la plancha en el DXF («Acrílico ECO · Cristal · 3 mm»). */
  etiqueta?: string;
  piezas: PiezaEnPlanchaCad[];
};

/**
 * `parcial`: solo las planchas de un grupo (material y espesor): pueden faltar copias.
 * `unidades`: un lote; cada pieza tiene `cantidad × unidades` copias.
 */
export type OpcionesDxfPlanchas = { kerf_mm?: number; parcial?: boolean; unidades?: number };

/** El material elegido para un diseño: un grupo del catálogo y, si pide, un color. */
export type MaterialDiseno = {
  grupoPlanchaId: string;
  /**
   * El color de los grupos que compartían código entre colores. Ya no hay: cada
   * color tiene su grupo, y los diseños nuevos lo guardan en `null`.
   */
  color: string | null;
};

/* ── Diseño libre: código build123d ejecutado en el sandbox ─────────────────── */

/** Una versión libre nace en borrador y no va a producción hasta que se aprueba. */
export type EstadoDisenoLibre = "borrador" | "aprobado";

/** El código que pone `plantilla` en las versiones libres. */
export const PLANTILLA_LIBRE = "libre";

/** Lo que devuelve `POST /ejecutar` del sandbox (la forma de `/generar`, más el código). */
export type ResultadoLibre = {
  accesorios?: AccesorioCad[];
  codigo: string;
  nombre?: string | null;
  dimensiones: { x: number; y: number; z: number };
  glb_base64: string;
  piezas: PiezaCad[];
  validaciones: ValidacionCad[];
  /** Lo que imprimió el código (recortado). */
  salida?: string;
};

/** Por qué el código no produjo un diseño, para que el modelo lo corrija. */
export type ErrorCodigoLibre = {
  tipo: "sintaxis" | "prohibido" | "ejecucion" | "tiempo" | "memoria" | "contrato" | "geometria" | "salida";
  mensaje: string;
  linea?: number;
  columna?: number;
  traza?: string;
  salida?: string;
};

/** La versión libre vigente de un diseño. */
export type VersionLibreCad = {
  version: number;
  codigo: string;
  estado: EstadoDisenoLibre;
  aprobadoEn: string | null;
};
