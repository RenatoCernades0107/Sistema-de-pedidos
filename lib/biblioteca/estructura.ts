import type { ActorExterno, Area, CodigoArea, CodigoMacro, CodigoNivel, Macroproceso, Nivel } from "./tipos";

/**
 * Las áreas, los niveles y los macroprocesos: el esqueleto sobre el que se
 * cuelgan puestos y procesos. Sale del "Marco Organizacional y Operativo de
 * Plexiacril S.A.C." (organigrama y mapa de procesos).
 */

export const AREAS: Record<CodigoArea, Area> = {
  DIR: {
    codigo: "DIR",
    nombre: "Dirección",
    proposito: "Define el rumbo de la empresa, aprueba las políticas y responde por los resultados.",
  },
  ADF: {
    codigo: "ADF",
    nombre: "Administración y Finanzas",
    proposito: "Cuida el dinero de la empresa: caja, cobranza, pagos, comprobantes, costos y contabilidad.",
  },
  ATC: {
    codigo: "ATC",
    nombre: "Atención al Cliente",
    proposito: "Atiende, asesora y le vende al cliente, y lo acompaña después de la venta.",
  },
  IMP: {
    codigo: "IMP",
    nombre: "Importaciones",
    proposito: "Compra a proveedores del extranjero y del país y trae la mercadería a tiempo y al mejor costo.",
  },
  LOG: {
    codigo: "LOG",
    nombre: "Logística",
    proposito: "Recibe, guarda, mueve y despacha la mercadería entre almacenes y hacia el cliente.",
  },
  OPE: {
    codigo: "OPE",
    nombre: "Operaciones",
    proposito: "Corta, fabrica y prepara los pedidos en el taller con la calidad acordada.",
  },
};

/** El orden en que se muestran las áreas (el del organigrama). */
export const ORDEN_AREAS: CodigoArea[] = ["DIR", "LOG", "IMP", "OPE", "ATC", "ADF"];

export const NIVELES: Record<CodigoNivel, Nivel> = {
  N1: {
    codigo: "N1",
    nombre: "Operativo",
    titulos: ["Operario", "Auxiliar"],
    autonomia: "Sigue el procedimiento tal como está escrito. Ante una duda o un caso fuera de lo normal, consulta.",
    decide: "Cómo ordenar su propio trabajo del día.",
    supervisa: "A nadie.",
    paraSubir: "Domina los procedimientos de su área sin supervisión y propone mejoras.",
  },
  N2: {
    codigo: "N2",
    nombre: "Asistente / Analista",
    titulos: ["Asistente", "Asesor", "Analista"],
    autonomia: "Resuelve los casos normales por su cuenta, dentro de los límites que fija el procedimiento.",
    decide: "Lo que el procedimiento le permite: por ejemplo, condiciones estándar de venta.",
    supervisa: "A nadie; puede orientar a un N1.",
    paraSubir: "Resuelve casos fuera de lo normal, enseña a otros y cumple sus indicadores de forma sostenida.",
  },
  N3: {
    codigo: "N3",
    nombre: "Encargado / Supervisor",
    titulos: ["Encargado", "Supervisor", "Coordinador"],
    autonomia: "Organiza el trabajo de un equipo o de una sede y resuelve las excepciones del día a día.",
    decide: "Excepciones dentro de los límites del área (descuentos, prioridades, turnos).",
    supervisa: "A los N1 y N2 de su equipo o sede.",
    paraSubir: "Gestiona indicadores del área, mejora los procedimientos y puede reemplazar al jefe.",
  },
  N4: {
    codigo: "N4",
    nombre: "Jefatura de área",
    titulos: ["Jefe de área"],
    autonomia: "Responde por los resultados del área y es dueño de sus procesos.",
    decide: "Políticas y límites del área, presupuesto asignado, contrataciones del área (con Dirección).",
    supervisa: "A todo el personal del área.",
    paraSubir: null,
  },
  N5: {
    codigo: "N5",
    nombre: "Dirección",
    titulos: ["Gerente General (CEO)"],
    autonomia: "Total, dentro de lo que fijen los socios.",
    decide: "Estrategia, inversiones, precios generales, estructura de la organización.",
    supervisa: "A las jefaturas de área.",
    paraSubir: null,
  },
};

export const ORDEN_NIVELES: CodigoNivel[] = ["N5", "N4", "N3", "N2", "N1"];

export const MACROPROCESOS: Record<CodigoMacro, Macroproceso> = {
  EST: {
    codigo: "EST",
    nombre: "Procesos estratégicos",
    descripcion: "Dan el rumbo: planean, fijan metas y políticas y miden los resultados.",
  },
  OPR: {
    codigo: "OPR",
    nombre: "Procesos operativos",
    descripcion: "La cadena que le da valor al cliente: de la importación a la postventa.",
  },
  APO: {
    codigo: "APO",
    nombre: "Procesos de apoyo",
    descripcion: "Dan los recursos para que el resto funcione: personas, sistemas, movimiento interno, contabilidad y marca.",
  },
};

export const ORDEN_MACRO: CodigoMacro[] = ["EST", "OPR", "APO"];

/**
 * Quienes participan en un proceso sin ser un puesto de la empresa. Pueden tener
 * carril en un diagrama, pero no letra en el RACI: no se les puede pedir cuentas.
 */
export const ACTORES_EXTERNOS: Record<string, ActorExterno> = {
  CLIENTE: {
    codigo: "CLIENTE",
    nombre: "Cliente",
    descripcion: "Empresa, taller, publicista, arquitecto, diseñador o persona que compra.",
  },
  AGENTE: {
    codigo: "AGENTE",
    nombre: "Agente de WhatsApp",
    descripcion: "El asistente automático que atiende el WhatsApp de ventas y pasa a un asesor lo que necesita a una persona.",
  },
};
