/**
 * Esquema de plantillas paramétricas.
 *
 * Una plantilla describe un producto configurable: sus parámetros (con tipos,
 * límites, valores por defecto y dependencias), sus restricciones de
 * fabricación y cómo se resume. El mismo motor (`motor.ts`) y el mismo panel de
 * UI (`components/configurador/panel-parametros.tsx`) sirven para todas las
 * familias: agregar un producto nuevo es agregar una plantilla, no programar un
 * configurador.
 *
 * Separación de responsabilidades (pensando en CAD/CAM futuro):
 *   - Parámetros comerciales y restricciones   → la plantilla (este archivo)
 *   - Reglas geométricas                         → `geometria` de la plantilla
 *   - Precio                                     → `lib/precios` (simulado hoy)
 *   - Visualización                              → `components/visor-*`
 */

import type { IlustracionId, Material, Proceso, Valores } from "@/lib/dominio/tipos";

export interface Contexto {
  materiales: Material[];
}

/** Algo que puede ser fijo o depender de los valores actuales. */
export type Dinamico<T> = T | ((v: Valores, ctx: Contexto) => T);

export interface Opcion {
  valor: string;
  etiqueta: string;
  descripcion?: string;
  /** Si está, la opción se muestra pero no se puede elegir; el texto es el motivo. */
  deshabilitada?: string;
  /** Color de muestra (selector de colores). */
  muestra?: string;
  /** Acabado del color, para pintar la muestra (transparente con cuadrícula, etc.). */
  acabado?: string;
  /** Ícono o figura (clave libre que interpreta la UI). */
  icono?: string;
}

interface Base {
  id: string;
  etiqueta: string;
  ayuda?: string;
  grupo: string;
  /** Si devuelve false el parámetro no aplica: no se muestra ni se valida. */
  visibleSi?: (v: Valores, ctx: Contexto) => boolean;
}

export interface ParametroNumero extends Base {
  tipo: "numero";
  unidad?: "mm" | "u" | "cm";
  min: Dinamico<number>;
  max: Dinamico<number>;
  paso: number;
  porDefecto: number;
  /** Mostrar deslizador además del campo. */
  deslizador?: boolean;
}

export interface ParametroOpcion extends Base {
  tipo: "opcion";
  opciones: Dinamico<Opcion[]>;
  porDefecto: string;
  presentacion?: "tarjetas" | "chips" | "lista";
}

/** Selector de materiales: opciones a partir de los materiales del contexto. */
export interface ParametroMaterial extends Base {
  tipo: "material";
  filtro: (m: Material) => boolean | string;
  porDefecto: string;
}

/** Selector de colores con muestras. */
export interface ParametroColor extends Base {
  tipo: "color";
  opciones: Dinamico<Opcion[]>;
  porDefecto: string;
}

export interface ParametroBooleano extends Base {
  tipo: "booleano";
  porDefecto: boolean;
  /** Recargo informativo para mostrar junto al interruptor. */
  detalle?: string;
}

export interface ParametroTexto extends Base {
  tipo: "texto";
  porDefecto: string;
  maxLength: number;
  placeholder?: string;
}

export type Parametro =
  | ParametroNumero
  | ParametroOpcion
  | ParametroMaterial
  | ParametroColor
  | ParametroBooleano
  | ParametroTexto;

export type NivelProblema = "error" | "aviso" | "revision";

export interface Problema {
  nivel: NivelProblema;
  mensaje: string;
  parametroId?: string;
}

export type Restriccion = (v: Valores, ctx: Contexto) => Problema | Problema[] | null;

/**
 * Pieza física de un producto armado por paneles. Todo en mm. La posición es
 * del centro de la pieza; el sistema de ejes: X ancho, Y alto, Z profundidad.
 */
export interface Pieza {
  id: string;
  nombre: string;
  /** Dimensiones en X, Y, Z del prisma ya colocado (mm). */
  dims: [number, number, number];
  posicion: [number, number, number];
  /** Dirección de "explosión" para la vista despiezada. */
  explosion?: [number, number, number];
  /** Color propio (accesorios, bases), si no, el del material elegido. */
  color?: string;
  acabado?: "transparente" | "translucido" | "opaco" | "espejo" | "metal";
  rol: "estructura" | "tapa" | "division" | "accesorio" | "base";
  /** Si se corta de plancha (cuenta para material) o es un accesorio comprado. */
  dePlancha: boolean;
}

export interface Cota {
  desde: [number, number, number];
  hasta: [number, number, number];
  /** Hacia dónde se desplaza la línea de cota, en mm. */
  desplazamiento: [number, number, number];
  etiqueta: string;
}

export interface Geometria {
  piezas: Pieza[];
  cotas: Cota[];
  /** Texto a grabar en la cara frontal, si aplica. */
  grabado?: { texto: string; centro: [number, number, number]; ancho: number };
}

export interface Plantilla {
  id: string;
  version: string;
  nombre: string;
  descripcion: string;
  ilustracion: IlustracionId;
  proceso: Proceso;
  plazoDias: number;
  grupos: { id: string; etiqueta: string }[];
  parametros: Parametro[];
  restricciones: Restriccion[];
  resumen: (v: Valores, ctx: Contexto) => string[];
  /** Geometría 3D por paneles (productos terminados). */
  geometria?: (v: Valores, ctx: Contexto) => Geometria;
  /** Presets: configuraciones listas para empezar. */
  presets?: { id: string; etiqueta: string; valores: Valores }[];
}
