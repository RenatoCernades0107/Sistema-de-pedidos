/**
 * La lógica del modo TV de pedidos: qué va en cada columna, desde cuándo se
 * trabaja un pedido y qué avisos sacar cuando llega un refresco del servidor.
 *
 * Pura y sin React, para poder probarla sin navegador.
 */

import { esTerminal, type Alcance, type Estado, type Pedido, type PermisosRol } from "@/lib/dominio";
import { hoy } from "@/lib/fecha";
import { porUrgencia } from "@/lib/formato";

/**
 * Las fechas del historial vienen ya corridas a Lima, sin zona
 * (`2026-08-19T16:05`, ver `momentoEnLima`). Lima no cambia de hora en verano:
 * siempre es UTC-5.
 */
export function instanteDeLima(fecha: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(fecha)) return null;
  const ms = Date.parse(`${fecha.slice(0, 16)}:00-05:00`);
  return Number.isNaN(ms) ? null : ms;
}

/** Cuándo entró el pedido por última vez al estado, en milisegundos. */
export function entroAEstado(p: Pedido, estado: Estado): number | null {
  for (let i = p.historial.length - 1; i >= 0; i--) {
    const h = p.historial[i];
    if (h.estado === estado) return instanteDeLima(h.fecha);
  }
  return null;
}

/** "12 min" · "1 h 48 min" · "2 d 3 h". Nunca negativo. */
export function duracionTexto(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export interface ColumnasTV {
  /** Registrados: esperan que alguien los empiece. Lo más urgente arriba. */
  cola: Pedido[];
  /** En proceso. Lo más urgente arriba. */
  trabajando: Pedido[];
  /** Listos para entregar. El último que se terminó arriba. */
  listos: Pedido[];
  /** Observados: están parados y alguien tiene que destrabarlos. */
  detenidos: Pedido[];
  /** Lo que se prometió para hoy y todavía no se entregó. */
  entregasHoy: Pedido[];
}

export function columnasTV(pedidos: Pedido[], dia = hoy()): ColumnasTV {
  const de = (e: Estado) => pedidos.filter((p) => p.estado === e).sort(porUrgencia);
  const listos = pedidos
    .filter((p) => p.estado === "listo")
    .sort((a, b) => (entroAEstado(b, "listo") ?? 0) - (entroAEstado(a, "listo") ?? 0));
  return {
    cola: de("registrado"),
    trabajando: de("en_proceso"),
    listos,
    detenidos: de("observado"),
    entregasHoy: pedidos
      .filter((p) => !esTerminal(p.estado) && p.fechaPrometida.slice(0, 10) === dia)
      .sort((a, b) => a.codigo.localeCompare(b.codigo)),
  };
}

export type TipoAviso = "nuevo" | "asignado" | "listo";

export interface AvisoTV {
  /** Único por pedido y tipo de aviso: sirve de `key` y para no repetirlo. */
  id: string;
  tipo: TipoAviso;
  pedido: Pedido;
}

/**
 * Lo que cambió entre dos refrescos y merece cortar la pantalla:
 * un pedido nuevo, un responsable asignado (los mismos avisos que llegan al
 * celular) y un pedido que pasó a Listo.
 *
 * La primera carga no se compara con nada: eso lo cuida quien llama.
 */
export function avisosEntre(antes: Map<string, Pedido>, ahora: Pedido[]): AvisoTV[] {
  const avisos: AvisoTV[] = [];
  for (const p of ahora) {
    const previo = antes.get(p.codigo);
    if (!previo) {
      if (!esTerminal(p.estado)) avisos.push({ id: `nuevo:${p.codigo}`, tipo: "nuevo", pedido: p });
      continue;
    }
    if (p.estado === "listo" && previo.estado !== "listo") {
      avisos.push({ id: `listo:${p.codigo}`, tipo: "listo", pedido: p });
    } else if (p.responsableId && p.responsableId !== previo.responsableId && !esTerminal(p.estado)) {
      avisos.push({ id: `asignado:${p.codigo}:${p.responsableId}`, tipo: "asignado", pedido: p });
    }
  }
  return avisos;
}

/**
 * Cómo se lee el código de lejos. Los códigos son `P2612-036`: P de pedido,
 * año y mes, y el correlativo del mes. En la tele basta el correlativo ("036");
 * el prefijo solo hace falta si el pedido es de otro mes, porque entonces el
 * mismo número puede repetirse. Devuelve [prefijo, correlativo], con el prefijo
 * vacío cuando sobra.
 *
 * Un código de antes de ese formato no se recorta: va entero, en el prefijo.
 */
export function codigoTV(codigo: string, dia = hoy()): [string, string] {
  const m = /^(P(\d{2})(\d{2})-)(\d{3})$/.exec(codigo);
  if (!m) return [codigo, ""];
  const [, prefijo, año, mes, correlativo] = m;
  const delMes = `${año}${mes}` === dia.slice(2, 4) + dia.slice(5, 7);
  return [delMes ? "" : prefijo, correlativo];
}

/** "Jorge Medina" → "JM"; "Ana" → "AN". */
export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[1][0]).toUpperCase();
}

/** Lo que se puede elegir en la tele: el taller, la tienda o los dos. */
export const ALCANCES_TV = ["todos", "taller", "tienda"] as const satisfies readonly Alcance[];
export type AlcanceTV = (typeof ALCANCES_TV)[number];

export const TITULO_ALCANCE_TV: Record<AlcanceTV, string> = {
  todos: "Taller y tienda",
  taller: "Taller",
  tienda: "Tienda",
};

/** Los de `ALCANCES_TV` que el rol tiene. Puede quedar uno solo: entonces no hay nada que elegir. */
export const alcancesTV = (permisos: Pick<PermisosRol, "alcances">): AlcanceTV[] =>
  ALCANCES_TV.filter((a) => permisos.alcances.includes(a));

/**
 * El `?ver=` de la URL si el rol lo tiene; si no, todos, o lo único que le toca.
 * Un rol sin taller ni tienda (logística) ve lo suyo completo.
 */
export function alcanceTV(permisos: Pick<PermisosRol, "alcances">, pedido: string | null): AlcanceTV {
  const posibles = alcancesTV(permisos);
  if (pedido && (posibles as string[]).includes(pedido)) return pedido as AlcanceTV;
  if (posibles.includes("todos") || posibles.length === 0) return "todos";
  return posibles[0];
}
