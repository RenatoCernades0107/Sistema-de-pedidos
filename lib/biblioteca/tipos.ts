import type { Rol } from "@/lib/dominio";

/**
 * El modelo de la Biblioteca de Procesos y Puestos: el Manual de Procedimientos
 * (MAPRO) y el de Organización y Funciones (MOF) de Plexiacril en un solo sitio.
 *
 * Todo es dato tipado y no texto suelto, por dos razones: las pantallas se arman
 * solas (el diagrama de carriles sale de los pasos, la ficha del puesto sale del
 * RACI) y `validar.ts` puede comprobar que la teoría está completa: ninguna
 * actividad sin dueño, ningún paso hecho por un puesto que no existe.
 *
 * Dos conceptos de "rol" que no se mezclan:
 * - **Puesto**: el cargo en el organigrama (Área × Nivel). Es lo que se documenta aquí.
 * - **Rol de sistema** (`Rol` de `lib/dominio.ts`): lo que la app deja hacer. Cada
 *   puesto apunta a uno. Esta biblioteca no cambia permisos: solo los cita.
 */

/* ── Estructura de la organización ── */

/** Las seis áreas del organigrama. El código es el prefijo de sus puestos. */
export type CodigoArea = "DIR" | "ADF" | "ATC" | "IMP" | "LOG" | "OPE";

export interface Area {
  codigo: CodigoArea;
  nombre: string;
  /** Para qué existe el área, en una frase. */
  proposito: string;
}

/**
 * La escala de niveles: la misma para todas las áreas. Un puesto nuevo se arma
 * eligiendo área y nivel; el nivel ya dice cuánta autonomía tiene, qué decide y
 * a quién supervisa, así que no se inventa de cero.
 */
export type CodigoNivel = "N1" | "N2" | "N3" | "N4" | "N5";

export interface Nivel {
  codigo: CodigoNivel;
  nombre: string;
  /** Títulos típicos de los puestos de ese nivel. */
  titulos: string[];
  autonomia: string;
  decide: string;
  supervisa: string;
  /** Lo que se espera para subir al siguiente nivel. */
  paraSubir: string | null;
}

/** Puesto organizacional. Código: `ÁREA-NIVEL-NN`, por ejemplo `ATC-N2-01`. */
export interface Puesto {
  codigo: string;
  nombre: string;
  /** Nombre corto para la cabecera de la matriz RACI. */
  corto: string;
  area: CodigoArea;
  nivel: CodigoNivel;
  /** El puesto al que reporta. `null` solo para la Gerencia General. */
  reportaA: string | null;
  /** El rol con el que entra a la app, o `null` si no usa la app. */
  rolSistema: Rol | null;
  /** Para qué existe el puesto, en una frase. */
  proposito: string;
  /** Lo que tiene que saber o saber hacer. */
  competencias: string[];
  /** Lo que aún no está confirmado con la empresa. */
  porValidar?: string;
}

/**
 * Quien participa en un proceso pero no es un puesto de la empresa: el cliente,
 * el agente de WhatsApp. Puede tener carril en el diagrama, nunca letra en el RACI.
 */
export interface ActorExterno {
  codigo: string;
  nombre: string;
  descripcion: string;
}

/* ── Procesos ── */

/** Los tres niveles del mapa de procesos. */
export type CodigoMacro = "EST" | "OPR" | "APO";

export interface Macroproceso {
  codigo: CodigoMacro;
  nombre: string;
  descripcion: string;
}

/** Hasta dónde está escrito un proceso. */
export type EstadoDocumento = "documentado" | "borrador" | "pendiente";

/**
 * Las letras RACI. `AR` es cuando quien aprueba es también quien lo hace:
 * pasa en equipos chicos y es válido mientras sea una sola persona.
 */
export type LetraRaci = "R" | "A" | "C" | "I" | "AR";

/** Un paso del procedimiento. Es también una caja del diagrama de carriles. */
export interface Paso {
  /** Quién lo hace: un código de puesto o de actor externo. Es su carril. */
  actor: string;
  /** Qué se hace, empezando por el verbo. Corto: es lo que va en la caja. */
  accion: string;
  /** El cómo, con el detalle que haga falta. */
  detalle?: string;
  /** `decision` se dibuja como rombo; `inicio` y `fin`, redondeados. */
  tipo?: "tarea" | "decision" | "inicio" | "fin";
  /** En una decisión: qué pasa con cada respuesta. */
  salidas?: { si: string; entonces: string }[];
  /** Dónde se hace: módulo de la app, Odoo, WhatsApp… */
  sistema?: { nombre: string; href?: string };
  /** Lo que deja escrito (cotización, pedido, comprobante). */
  registro?: string;
  /** Punto de control: lo que se verifica antes de seguir. */
  control?: string;
  porValidar?: string;
}

/** Un subproceso: un tramo del proceso con un resultado propio y su fila en el RACI. */
export interface Subproceso {
  /** `OPR-03.02` */
  codigo: string;
  nombre: string;
  objetivo: string;
  /** El RACI por código de puesto. Exactamente una A (o AR) y al menos una R (o AR). */
  raci: Record<string, LetraRaci>;
  pasos: Paso[];
}

export interface Kpi {
  nombre: string;
  /** Cómo se calcula. */
  formula: string;
  meta: string;
  frecuencia: string;
  /** De dónde sale el dato. */
  fuente: string;
  porValidar?: string;
}

export interface DocumentoProceso {
  nombre: string;
  tipo: "registro" | "formato" | "comprobante" | "referencia";
  donde: string;
  href?: string;
}

export interface CambioVersion {
  version: string;
  /** `AAAA-MM-DD` */
  fecha: string;
  cambio: string;
  autor: string;
}

/** La ficha de control documental (ISO 9001: información documentada). */
export interface ControlDocumento {
  version: string;
  vigenteDesde: string;
  proximaRevision: string;
  /** Código del puesto que aprueba el documento. */
  aprobadoPor: string;
  historial: CambioVersion[];
}

export interface Sipoc {
  proveedores: string[];
  entradas: string[];
  salidas: string[];
  clientes: string[];
}

/** El detalle completo de un proceso documentado. */
export interface DetalleProceso {
  alcance: { inicio: string; fin: string; incluye: string[]; noIncluye: string[] };
  sipoc: Sipoc;
  subprocesos: Subproceso[];
  kpis: Kpi[];
  documentos: DocumentoProceso[];
  control: ControlDocumento;
  /** Archivo de `contenido/procesos/` con las políticas y reglas en texto libre. */
  politicas?: string;
}

export interface Proceso {
  /** `OPR-03` */
  codigo: string;
  macro: CodigoMacro;
  nombre: string;
  /** Del "Marco Organizacional y Operativo". */
  objetivo: string;
  /** Código del puesto dueño del proceso: responde por él y lo mantiene al día. */
  dueno: string;
  estado: EstadoDocumento;
  /** Los módulos de la app donde se ejecuta. */
  modulosApp: { titulo: string; href: string }[];
  /** Con qué otros procesos se conecta. */
  relacionados: { codigo: string; relacion: "recibe de" | "entrega a" }[];
  detalle?: DetalleProceso;
}
