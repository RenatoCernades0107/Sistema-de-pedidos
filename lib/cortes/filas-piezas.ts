/**
 * Las filas del editor de corte a medida: lo que se escribe (texto) y la pieza
 * que sale de ahí. Cada fila es una figura con sus medidas y su cantidad; las
 * esquinas redondeadas y los orificios son opcionales.
 *
 * Los dos campos de medida son siempre `ancho` y `alto`, sea cual sea la
 * figura: en un círculo `ancho` es el diámetro y en un anillo `alto` es el
 * diámetro interior (ver `FIGURAS`). Así una fila de antes —sin figura— sigue
 * siendo el rectángulo que era, y el borrador no cambia de forma.
 */

import type { PiezaPedida } from "./laser";
import {
  admiteEsquinas,
  patronesDe,
  piezaDeForma,
  tieneSegundaMedida,
  type Figura,
  type FormaPieza,
  type Patron,
} from "./figuras";

export interface FilaPieza {
  /** Sin figura: rectángulo. */
  figura?: Figura;
  ancho: string;
  alto: string;
  cantidad: string;
  tipoTriangulo?: "isosceles" | "rectangulo";
  /** Polígono: número de lados. */
  lados?: string;
  /** Rectángulo y cuadrado: radio de las esquinas, en cm. */
  radio?: string;
  /** Con orificios para tornillo. */
  perforar?: boolean;
  patron?: Patron;
  /** cm */
  diametroOrificio?: string;
  /** cm, del borde al centro del orificio. */
  margenOrificio?: string;
}

export const FILA_VACIA: FilaPieza = { ancho: "", alto: "", cantidad: "" };

export const aNumero = (t: string | undefined) => {
  if (t === undefined || t.trim() === "") return NaN;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};

const texto = (x: number | undefined) => (x === undefined ? "" : String(x));

/** Lo que trae una figura nueva al elegirla: las opciones de siempre. */
export function cambiarFigura(f: FilaPieza, figura: Figura): FilaPieza {
  const patrones = patronesDe(figura);
  return {
    ...f,
    figura,
    alto: tieneSegundaMedida(figura) ? f.alto : "",
    ...(figura === "triangulo" && !f.tipoTriangulo ? { tipoTriangulo: "isosceles" as const } : {}),
    ...(figura === "poligono" && !f.lados ? { lados: "6" } : {}),
    ...(admiteEsquinas(figura) ? {} : { radio: "" }),
    // La distribución de antes, si sirve en esta figura; si no, la primera.
    patron: f.patron && patrones.includes(f.patron) ? f.patron : patrones[0],
    perforar: figura === "anillo" ? false : f.perforar,
  };
}

/** Con orificios: los valores de siempre si todavía no hay. */
export const conOrificios = (f: FilaPieza, perforar: boolean): FilaPieza => ({
  ...f,
  perforar,
  patron: f.patron ?? patronesDe(f.figura ?? "rectangulo")[0],
  diametroOrificio: f.diametroOrificio || "0.5",
  margenOrificio: f.margenOrificio || "1.2",
});

/** La figura de la fila, con lo escrito. Los números que falten salen `NaN`: `problemaForma` lo dice. */
export function formaDeFila(f: FilaPieza): FormaPieza {
  const figura = f.figura ?? "rectangulo";
  const radio = aNumero(f.radio);
  return {
    figura,
    ancho: aNumero(f.ancho),
    ...(figura === "anillo" ? { interior: aNumero(f.alto) } : tieneSegundaMedida(figura) ? { alto: aNumero(f.alto) } : {}),
    ...(figura === "triangulo" ? { tipoTriangulo: f.tipoTriangulo ?? "isosceles" } : {}),
    ...(figura === "poligono" ? { lados: aNumero(f.lados) } : {}),
    ...(admiteEsquinas(figura) && radio > 0 ? { radioEsquinas: radio } : {}),
    ...(f.perforar && figura !== "anillo"
      ? {
          perforaciones: {
            patron: f.patron ?? patronesDe(figura)[0],
            diametro: aNumero(f.diametroOrificio),
            margen: f.patron === "centro-1" ? 0 : aNumero(f.margenOrificio),
          },
        }
      : {}),
  };
}

/** ¿Tiene la fila sus medidas y su cantidad? Si no, todavía no es una pieza. */
export function filaCompleta(f: FilaPieza): boolean {
  const figura = f.figura ?? "rectangulo";
  if (!(aNumero(f.ancho) > 0)) return false;
  if (tieneSegundaMedida(figura) && !(aNumero(f.alto) > 0)) return false;
  return Math.floor(aNumero(f.cantidad)) > 0;
}

/**
 * La pieza de una fila completa, lista para el cálculo; `null` si le falta un
 * número. No valida la figura: eso es `problemaForma`.
 */
export function piezaDeFila(f: FilaPieza): PiezaPedida | null {
  if (!filaCompleta(f)) return null;
  const cantidad = Math.floor(aNumero(f.cantidad));
  return piezaDeForma(formaDeFila(f), cantidad);
}

/** La fila con que se vuelve a editar una pieza guardada. */
export function filaDePieza(p: Pick<PiezaPedida, "ancho" | "alto" | "cantidad" | "forma">): FilaPieza {
  const f = p.forma;
  if (!f) return { ancho: String(p.ancho), alto: String(p.alto), cantidad: String(p.cantidad) };
  return {
    figura: f.figura,
    ancho: texto(f.ancho),
    alto: texto(f.figura === "anillo" ? f.interior : f.alto),
    cantidad: String(p.cantidad),
    ...(f.tipoTriangulo ? { tipoTriangulo: f.tipoTriangulo } : {}),
    ...(f.lados ? { lados: String(f.lados) } : {}),
    ...(f.radioEsquinas ? { radio: String(f.radioEsquinas) } : {}),
    ...(f.perforaciones
      ? {
          perforar: true,
          patron: f.perforaciones.patron,
          diametroOrificio: String(f.perforaciones.diametro),
          margenOrificio: f.perforaciones.patron === "centro-1" ? "1.2" : String(f.perforaciones.margen),
        }
      : {}),
  };
}

/** ¿Es una fila de rectángulo sin nada más? (La única que se corta a mano.) */
export const filaRectangular = (f: FilaPieza) =>
  (f.figura ?? "rectangulo") === "rectangulo" && !(aNumero(f.radio) > 0) && !f.perforar;
