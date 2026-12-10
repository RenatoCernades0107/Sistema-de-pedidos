/**
 * Filtros de la lista de contactos y su correo. Puro: lo usan la vista y la
 * importación.
 */

import { SEGMENTOS, type ContactoMarketing, type Segmento, type TipoContacto } from "./tipos";

export type FiltroTipo = TipoContacto | "todos";
export type FiltroSegmento = Segmento | "todos" | "por_revisar" | "sin_analizar" | "error";
export type FiltroCanal = "todos" | "con_telefono" | "sin_telefono" | "con_correo" | "sin_correo" | "telefono_y_correo";
export type FiltroPersoneria = "todos" | "negocios" | "empresas" | "personas";

export const ETIQUETA_FILTRO_CANAL: Record<FiltroCanal, string> = {
  todos: "Con o sin teléfono/correo",
  con_telefono: "Con teléfono",
  sin_telefono: "Sin teléfono",
  con_correo: "Con correo",
  sin_correo: "Sin correo",
  telefono_y_correo: "Con teléfono y correo",
};

export const ETIQUETA_FILTRO_PERSONERIA: Record<FiltroPersoneria, string> = {
  todos: "Negocios y personas",
  negocios: "Negocios (con RUC)",
  empresas: "Empresas (RUC 20)",
  personas: "Personas (sin RUC)",
};

export type FiltrosContacto = {
  tipo: FiltroTipo;
  segmento: FiltroSegmento;
  canal: FiltroCanal;
  personeria: FiltroPersoneria;
  busqueda: string;
  /** Ocultar a quien pidió no ser contactado. */
  soloContactables: boolean;
};

export const FILTROS_INICIALES: FiltrosContacto = {
  tipo: "todos",
  segmento: "todos",
  canal: "todos",
  personeria: "todos",
  busqueda: "",
  soloContactables: false,
};

const sinTildes = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const CORREO = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[a-z]{2,}$/;

/**
 * El primer correo válido de lo que venga (Odoo a veces guarda varios separados
 * por coma o punto y coma, o "Nombre <correo>"), en minúsculas; o null.
 */
export function normalizarCorreo(valor: string | null | undefined): string | null {
  for (const parte of (valor ?? "").split(/[,;\s]+/)) {
    const c = parte.replace(/^<|>$/g, "").trim().toLowerCase();
    if (CORREO.test(c)) return c;
  }
  return null;
}

function pasaCanal(c: ContactoMarketing, canal: FiltroCanal): boolean {
  switch (canal) {
    case "con_telefono":
      return !!c.telefono;
    case "sin_telefono":
      return !c.telefono;
    case "con_correo":
      return !!c.email;
    case "sin_correo":
      return !c.email;
    case "telefono_y_correo":
      return !!c.telefono && !!c.email;
    default:
      return true;
  }
}

function pasaPersoneria(c: ContactoMarketing, p: FiltroPersoneria): boolean {
  switch (p) {
    case "negocios":
      return !!c.ruc;
    case "empresas":
      return !!c.ruc?.startsWith("20");
    case "personas":
      return !c.ruc;
    default:
      return true;
  }
}

function pasaSegmento(c: ContactoMarketing, s: FiltroSegmento): boolean {
  if (s === "todos") return true;
  if (s === "por_revisar") return c.clasificacionEstado === "sugerido";
  if (s === "sin_analizar" || s === "error") return c.clasificacionEstado === s;
  return (SEGMENTOS as readonly string[]).includes(s) && c.segmento === s;
}

export function filtrarContactos(contactos: ContactoMarketing[], f: FiltrosContacto): ContactoMarketing[] {
  const q = sinTildes(f.busqueda.trim());
  const qDigitos = f.busqueda.replace(/\D/g, "");
  return contactos.filter((c) => {
    if (f.tipo !== "todos" && c.tipo !== f.tipo) return false;
    if (f.soloContactables && c.noContactar) return false;
    if (!pasaSegmento(c, f.segmento) || !pasaCanal(c, f.canal) || !pasaPersoneria(c, f.personeria)) return false;
    if (!q) return true;
    return (
      sinTildes(`${c.nombre} ${c.empresa ?? ""} ${c.notas ?? ""} ${c.email ?? ""}`).includes(q) ||
      (qDigitos.length >= 3 && `${c.telefono ?? ""} ${c.ruc ?? ""}`.includes(qDigitos))
    );
  });
}

/** Cuántos filtros (además de la búsqueda) no están en su valor inicial. */
export function filtrosActivos(f: FiltrosContacto): number {
  return (["tipo", "segmento", "canal", "personeria", "soloContactables"] as const).filter(
    (k) => f[k] !== FILTROS_INICIALES[k],
  ).length;
}

const celda = (v: string | number | null | undefined) => {
  const s = v == null ? "" : String(v);
  // Evita que Excel interprete una celda como fórmula.
  const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
};

/**
 * CSV para una herramienta de correo (Mailchimp, Brevo…): solo quien tiene
 * correo y no pidió no ser contactado, sin correos repetidos.
 */
export function csvDeCorreos(contactos: ContactoMarketing[], etiquetaSegmento: (s: Segmento) => string): string {
  const vistos = new Set<string>();
  const filas = [["correo", "nombre", "empresa", "ruc", "telefono", "segmento", "ciudad"].join(",")];
  for (const c of contactos) {
    if (!c.email || c.noContactar || vistos.has(c.email)) continue;
    vistos.add(c.email);
    filas.push(
      [
        c.email,
        c.nombre,
        c.empresa,
        c.ruc,
        c.telefono,
        c.segmento && c.clasificacionEstado === "confirmado" ? etiquetaSegmento(c.segmento) : null,
        c.ciudad,
      ]
        .map(celda)
        .join(","),
    );
  }
  return filas.join("\r\n") + "\r\n";
}
