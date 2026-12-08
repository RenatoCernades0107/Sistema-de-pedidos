/**
 * De un diseño CAD a una línea de cotización: un producto terminado
 * personalizado, con el área de sus piezas y la referencia al diseño y su
 * versión enlazada por clave foránea (`cotizacion_productos.diseno_version_id`).
 *
 * El precio no se pone aquí: lo fija quien cotiza en el editor del producto
 * terminado, que recalcula todo al abrirse con el material real.
 *
 * Puro: lo usan la página de nueva cotización (servidor) y las pruebas.
 */

import { nombreDeGrupo, type GrupoPlancha } from "@/lib/cortes/catalogo";
import type { LineaTerminado } from "@/lib/lineas-cotizacion";
import { calcularTerminado, type Accesorio } from "@/lib/terminados/calcular";

export interface DisenoParaCotizar {
  disenoId: string;
  nombre: string;
  version: number;
  /** `cad_diseno_versiones.id`: lo que guarda la línea. */
  versionId: string;
  /** De la foto del acomodo guardada con la versión. `null` si no hay. */
  areaPiezasMm2: number | null;
  /** Accesorios de una unidad del diseño. */
  accesorios?: Accesorio[];
  grupo: GrupoPlancha | null;
  color: string | null;
  /**
   * Las piezas que van en otra plancha (otro material o espesor por copia): la
   * línea es del material del diseño y estas quedan anotadas.
   */
  otrasPlanchas?: { etiqueta: string; areaPiezasMm2: number }[];
}

const redondear4 = (x: number) =>
  Math.round((x + Number.EPSILON) * 10000) / 10000;

/** «También en: Acrílico ECO · Rojo · 3 mm (0,012 m²).» */
function notasDeOtras(otras: DisenoParaCotizar["otrasPlanchas"]): string {
  if (!otras?.length) return "";
  const lista = otras.map((o) => `${o.etiqueta} (${redondear4(o.areaPiezasMm2 / 1e6).toLocaleString("es-PE")} m²)`);
  return `También lleva piezas en: ${lista.join("; ")}.`.slice(0, 500);
}

/** Lo que el pedido ya sabe al agregar: cuántas, a cuánto y de qué tipo. */
export interface ExtrasLineaDiseno {
  cantidad?: number;
  /** Precio confirmado en el editor CAD, si ya se eligió. */
  precioUnitario?: number | null;
  nombre?: string | null;
  tipoCodigo?: string | null;
}

export function lineaDeDiseno(
  d: DisenoParaCotizar,
  extras: ExtrasLineaDiseno = {},
): Omit<LineaTerminado, "tipo" | "clave"> {
  const cantidad = extras.cantidad && extras.cantidad > 0 ? Math.floor(extras.cantidad) : 1;
  const areaManualM2 =
    d.areaPiezasMm2 && d.areaPiezasMm2 > 0
      ? Math.max(0.0001, redondear4(d.areaPiezasMm2 / 1e6))
      : null;
  const accesorios = (d.accesorios ?? []).map((a) => ({ ...a, cantidad: a.cantidad * cantidad }));
  const calculo = calcularTerminado({
    geometria: "manual",
    medidas: {},
    areaManualM2,
    cantidad,
    plancha: null,
    accesorios,
    factor: 1,
    extras: [],
    mermaPct: 0,
    anchoDeLetra: 0,
  });
  return {
    productoCodigo: null,
    tipoCodigo: extras.tipoCodigo ?? null,
    nombre: (extras.nombre ?? d.nombre).trim().slice(0, 160) || "Diseño CAD",
    geometria: "manual",
    medidas: {},
    grupoId: d.grupo?.id ?? null,
    materialTexto: d.grupo ? nombreDeGrupo(d.grupo) : "",
    color: d.color,
    opciones: [],
    opcionesTexto: [],
    texto: "",
    notas: notasDeOtras(d.otrasPlanchas),
    disenoVersionId: d.versionId,
    areaManualM2,
    accesorios,
    cantidad,
    precioUnitario:
      typeof extras.precioUnitario === "number" && extras.precioUnitario >= 0
        ? Math.round(extras.precioUnitario * 100) / 100
        : 0, // El material aún no se ha valorizado en esta línea inicial.
    reservar: false,
    calculo,
  };
}
