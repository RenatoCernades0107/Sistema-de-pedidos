import { ACTORES_EXTERNOS, AREAS, NIVELES, ORDEN_AREAS, ORDEN_NIVELES } from "./estructura";
import { PROCESOS } from "./procesos";
import { PUESTOS, puestoPorCodigo } from "./puestos";
import type { LetraRaci, Proceso, Puesto, Subproceso } from "./tipos";

/**
 * Lo que las pantallas derivan de los datos: nada de esto se escribe a mano.
 * Las responsabilidades de un puesto salen del RACI; la matriz global, de los
 * subprocesos documentados.
 */

/** El nombre de quien hace un paso: un puesto o un actor externo. */
export function nombreActor(codigo: string): string {
  return puestoPorCodigo(codigo)?.nombre ?? ACTORES_EXTERNOS[codigo]?.nombre ?? codigo;
}

export const esExterno = (codigo: string) => codigo in ACTORES_EXTERNOS;

export const LETRAS_RACI: Record<LetraRaci, { nombre: string; explicacion: string }> = {
  R: { nombre: "Responsable", explicacion: "Lo hace. Puede haber varios." },
  A: { nombre: "Aprueba", explicacion: "Responde por el resultado y da el visto bueno. Uno solo." },
  C: { nombre: "Consultado", explicacion: "Se le pregunta antes o durante: da información o su opinión." },
  I: { nombre: "Informado", explicacion: "Se le avisa del resultado." },
  AR: { nombre: "Aprueba y hace", explicacion: "La misma persona lo hace y responde por él." },
};

export const hace = (l: LetraRaci) => l === "R" || l === "AR";
export const aprueba = (l: LetraRaci) => l === "A" || l === "AR";

export interface Responsabilidad {
  proceso: Proceso;
  subproceso: Subproceso;
  letra: LetraRaci;
}

/** Todo lo que le toca a un puesto según el RACI, en el orden del mapa de procesos. */
export function responsabilidadesDe(codigoPuesto: string): Responsabilidad[] {
  return PROCESOS.flatMap((proceso) =>
    (proceso.detalle?.subprocesos ?? []).flatMap((subproceso) => {
      const letra = subproceso.raci[codigoPuesto];
      return letra ? [{ proceso, subproceso, letra }] : [];
    }),
  );
}

/** Los procesos de los que el puesto es dueño. */
export const procesosDeDueno = (codigoPuesto: string) => PROCESOS.filter((p) => p.dueno === codigoPuesto);

/** Quienes le reportan directamente. */
export const subordinadosDe = (codigoPuesto: string) => PUESTOS.filter((p) => p.reportaA === codigoPuesto);

/** Los puestos ordenados como en el organigrama: por área y, dentro, de mayor a menor nivel. */
export function puestosOrdenados(): Puesto[] {
  return [...PUESTOS].sort(
    (a, b) =>
      ORDEN_AREAS.indexOf(a.area) - ORDEN_AREAS.indexOf(b.area) ||
      ORDEN_NIVELES.indexOf(a.nivel) - ORDEN_NIVELES.indexOf(b.nivel) ||
      a.codigo.localeCompare(b.codigo),
  );
}

export interface FilaRaci {
  proceso: Proceso;
  subproceso: Subproceso;
}

/** Las filas de la matriz RACI global: cada subproceso documentado. */
export function filasRaci(): FilaRaci[] {
  return PROCESOS.flatMap((proceso) => (proceso.detalle?.subprocesos ?? []).map((subproceso) => ({ proceso, subproceso })));
}

/** Cuántos puntos quedan por validar en un proceso (pasos y KPI). */
export function pendientesDeValidar(proceso: Proceso): number {
  const d = proceso.detalle;
  if (!d) return 0;
  const pasos = d.subprocesos.flatMap((s) => s.pasos).filter((p) => p.porValidar).length;
  return pasos + d.kpis.filter((k) => k.porValidar).length;
}

/** Los carriles de un subproceso: sus actores en el orden en que aparecen. */
export function carrilesDe(subproceso: Subproceso): string[] {
  return [...new Set(subproceso.pasos.map((p) => p.actor))];
}

export const nombreArea = (codigo: Puesto["area"]) => AREAS[codigo].nombre;
export const nombreNivel = (codigo: Puesto["nivel"]) => `${codigo} · ${NIVELES[codigo].nombre}`;

/** Fecha `AAAA-MM-DD` en texto corto, sin depender de la zona horaria. */
export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${d} ${MESES[m - 1]} ${a}`;
}
