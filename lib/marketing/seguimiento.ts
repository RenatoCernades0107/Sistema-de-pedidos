/**
 * Lógica pura del seguimiento de campañas: la secuencia de recordatorios y la
 * etapa de cada contacto en el embudo. Sin servidor: se prueba en
 * `seguimiento.test.ts`.
 *
 * La etapa de un contacto sale de dos lados:
 *   · lo automático, por sus envíos: nada salió → por contactar; salió algo →
 *     contactado; respondió → respondió;
 *   · lo que una persona fija a mano (calificado, cotizado, ganado, perdido, o
 *     cualquier etapa automática, p. ej. "respondió" si contestó por teléfono).
 * Una etapa manual del tramo de venta (calificado en adelante) manda siempre.
 * Entre etapas automáticas gana la más avanzada: si alguien lo dejó en
 * "contactado" y después respondió, pasa solo a "respondió".
 */

import {
  DIAS_ESPERA_MAX,
  ETAPAS_EMBUDO,
  ETAPAS_MANUALES,
  MOTIVOS_PERDIDA,
  PASO_MAXIMO,
  RANGO_ESTADO_ENVIO,
  type EstadoEnvio,
  type EtapaEmbudo,
  type MotivoPerdida,
  type PasoCampana,
  type ResumenCampana,
  type Resultado,
  type TarjetaSeguimiento,
} from "./tipos";
import { resumenDeEstados } from "./campanas";

const DIA_MS = 86_400_000;
export const MAX_NOTA = 2000;

/** Lo mínimo de un envío para el seguimiento. */
export type EnvioSeguimiento = {
  contactoId: string;
  paso: number;
  estado: EstadoEnvio;
  error: string | null;
  enviadoEn: string | null;
  actualizadoEn: string;
};

export type ContactoSeguimiento = {
  id: string;
  nombre: string;
  empresa: string | null;
  telefono: string;
  noContactar: boolean;
};

export type FilaSeguimiento = {
  contactoId: string;
  etapa: EtapaEmbudo;
  motivoPerdida: MotivoPerdida | null;
  nota: string | null;
  actualizadoEn: string;
};

const SALIDO: ReadonlySet<EstadoEnvio> = new Set(["enviado", "entregado", "leido", "respondio"]);
const salio = (e: EnvioSeguimiento) => SALIDO.has(e.estado);

const RANGO_AUTOMATICA: Partial<Record<EtapaEmbudo, number>> = { por_contactar: 0, contactado: 1, respondio: 2 };

/* ── Secuencia ─────────────────────────────────────────────────────────────── */

/**
 * Valida los recordatorios (en el orden dado; se numeran 2, 3…). Un paso que ya
 * tiene envíos no se puede quitar ni cambiar de plantilla (sí sus días).
 */
export function validarPasos(
  pasos: { plantillaId: string; diasEspera: number }[],
  {
    aprobadas,
    conEnvios = new Map(),
  }: { aprobadas: ReadonlySet<string>; conEnvios?: ReadonlyMap<number, string> },
): Resultado<PasoCampana[]> {
  if (pasos.length > PASO_MAXIMO - 1) {
    return { ok: false, error: `Como máximo ${PASO_MAXIMO - 1} recordatorios.` };
  }
  const salida: PasoCampana[] = [];
  for (const [i, p] of pasos.entries()) {
    const paso = i + 2;
    const dias = Number(p.diasEspera);
    if (!Number.isInteger(dias) || dias < 1 || dias > DIAS_ESPERA_MAX) {
      return { ok: false, error: `Mensaje ${paso}: los días de espera van de 1 a ${DIAS_ESPERA_MAX}.` };
    }
    const enviado = conEnvios.get(paso);
    if (enviado && enviado !== p.plantillaId) {
      return { ok: false, error: `El mensaje ${paso} ya se envió: no se puede cambiar su plantilla.` };
    }
    if (!enviado && !aprobadas.has(p.plantillaId)) {
      return { ok: false, error: `Mensaje ${paso}: elige una plantilla aprobada por Meta.` };
    }
    salida.push({ paso, plantillaId: p.plantillaId, diasEspera: dias });
  }
  for (const paso of conEnvios.keys()) {
    if (paso >= 2 && paso > salida.length + 1) {
      return { ok: false, error: `El mensaje ${paso} ya se envió: no se puede quitar.` };
    }
  }
  return { ok: true, data: salida };
}

/* ── Etapas ────────────────────────────────────────────────────────────────── */

/** La etapa que dicen los envíos de un contacto en la campaña. */
export function etapaAutomatica(envios: readonly EnvioSeguimiento[]): EtapaEmbudo {
  if (envios.some((e) => e.estado === "respondio")) return "respondio";
  if (envios.some(salio)) return "contactado";
  return "por_contactar";
}

/**
 * La etapa que se muestra. Quien pidió la baja cae en "perdido" salvo que ya
 * esté en el tramo de venta.
 */
export function etapaEfectiva(
  manual: EtapaEmbudo | null,
  automatica: EtapaEmbudo,
  noContactar = false,
): EtapaEmbudo {
  if (manual && ETAPAS_MANUALES.includes(manual)) return manual;
  if (noContactar) return "perdido";
  if (!manual) return automatica;
  return (RANGO_AUTOMATICA[manual] ?? 0) >= (RANGO_AUTOMATICA[automatica] ?? 0) ? manual : automatica;
}

/**
 * El recordatorio que le toca a un contacto y desde cuándo. Solo a quien sigue
 * en "contactado": si respondió, avanzó, se perdió o pidió la baja, la secuencia
 * se corta. Tampoco si el siguiente ya está en cola o falló.
 */
export function siguienteRecordatorio(
  envios: readonly EnvioSeguimiento[],
  pasos: readonly PasoCampana[],
  etapa: EtapaEmbudo,
  noContactar: boolean,
): { paso: number; desde: string } | null {
  if (etapa !== "contactado" || noContactar) return null;
  const salidos = envios.filter((e) => salio(e) && e.enviadoEn);
  if (salidos.length === 0) return null;
  const ultimo = salidos.reduce((a, b) => (b.paso > a.paso ? b : a));
  const sig = ultimo.paso + 1;
  if (envios.some((e) => e.paso === sig)) return null;
  const def = pasos.find((p) => p.paso === sig);
  if (!def) return null;
  const desde = new Date(new Date(ultimo.enviadoEn!).getTime() + def.diasEspera * DIA_MS);
  return { paso: sig, desde: desde.toISOString() };
}

/* ── Tablero ───────────────────────────────────────────────────────────────── */

/**
 * Una tarjeta por contacto que entró en la campaña (tiene al menos un envío),
 * con su etapa, por dónde va la secuencia y cuántos ya pueden recibir el
 * siguiente recordatorio a la fecha `ahora`.
 */
export function armarTablero(
  {
    contactos,
    envios,
    seguimientos,
    pasos,
  }: {
    contactos: readonly ContactoSeguimiento[];
    envios: readonly EnvioSeguimiento[];
    seguimientos: readonly FilaSeguimiento[];
    pasos: readonly PasoCampana[];
  },
  ahora = new Date(),
): { tarjetas: TarjetaSeguimiento[]; listos: TarjetaSeguimiento[]; proximo: string | null } {
  const porContacto = new Map<string, EnvioSeguimiento[]>();
  for (const e of envios) {
    const lista = porContacto.get(e.contactoId);
    if (lista) lista.push(e);
    else porContacto.set(e.contactoId, [e]);
  }
  const manual = new Map(seguimientos.map((s) => [s.contactoId, s]));
  const tarjetas: TarjetaSeguimiento[] = [];
  const listos: TarjetaSeguimiento[] = [];

  for (const c of contactos) {
    const propios = porContacto.get(c.id);
    if (!propios?.length) continue;
    const ultimo = propios.reduce((a, b) => (b.paso > a.paso ? b : a));
    const fila = manual.get(c.id) ?? null;
    const etapa = etapaEfectiva(fila?.etapa ?? null, etapaAutomatica(propios), c.noContactar);
    const sig = siguienteRecordatorio(propios, pasos, etapa, c.noContactar);
    const pasoEnviado = Math.max(0, ...propios.filter(salio).map((e) => e.paso));
    const listo = !!sig && new Date(sig.desde).getTime() <= ahora.getTime();
    const motivo =
      etapa === "perdido" ? (fila?.etapa === "perdido" ? fila.motivoPerdida : c.noContactar ? "pidio_baja" : null) : null;
    const t: TarjetaSeguimiento = {
      contactoId: c.id,
      nombre: c.nombre,
      empresa: c.empresa,
      telefono: c.telefono,
      etapa,
      motivoPerdida: motivo,
      nota: fila?.nota ?? null,
      pasoEnviado,
      ultimoEstado: ultimo.estado,
      ultimoError: ultimo.error,
      siguientePaso: sig?.paso ?? null,
      siguienteDesde: sig?.desde ?? null,
      listo,
      noContactar: c.noContactar,
      actualizadoEn: [fila?.actualizadoEn, ...propios.map((e) => e.actualizadoEn)]
        .filter((x): x is string => !!x)
        .reduce((a, b) => (b > a ? b : a)),
    };
    tarjetas.push(t);
    if (listo) listos.push(t);
  }
  const proximo =
    tarjetas
      .filter((t) => t.siguienteDesde && !t.listo)
      .map((t) => t.siguienteDesde!)
      .sort()[0] ?? null;
  return { tarjetas, listos, proximo };
}

/** Normaliza un cambio de etapa hecho a mano. Perdido exige motivo. */
export function validarMovimiento(e: {
  etapa: string;
  motivoPerdida?: string | null;
  nota?: string | null;
}): Resultado<{ etapa: EtapaEmbudo; motivoPerdida: MotivoPerdida | null; nota: string | null }> {
  if (!(ETAPAS_EMBUDO as readonly string[]).includes(e.etapa)) return { ok: false, error: "Etapa inválida." };
  const etapa = e.etapa as EtapaEmbudo;
  const nota = e.nota?.trim() || null;
  if (nota && nota.length > MAX_NOTA) return { ok: false, error: `La nota no puede pasar de ${MAX_NOTA} caracteres.` };
  if (etapa !== "perdido") return { ok: true, data: { etapa, motivoPerdida: null, nota } };
  if (!e.motivoPerdida || !(MOTIVOS_PERDIDA as readonly string[]).includes(e.motivoPerdida)) {
    return { ok: false, error: "Elige el motivo de la pérdida." };
  }
  return { ok: true, data: { etapa, motivoPerdida: e.motivoPerdida as MotivoPerdida, nota } };
}

/**
 * El resumen de la campaña por contacto (no por mensaje): con recordatorios, un
 * contacto tiene varios envíos y cuenta una vez, con el más avanzado.
 */
export function resumenPorContacto(envios: readonly { contactoId: string; estado: string }[]): ResumenCampana {
  const mejor = new Map<string, EstadoEnvio>();
  for (const e of envios) {
    if (!(e.estado in RANGO_ESTADO_ENVIO)) continue;
    const estado = e.estado as EstadoEnvio;
    const actual = mejor.get(e.contactoId);
    if (!actual || RANGO_ESTADO_ENVIO[estado] > RANGO_ESTADO_ENVIO[actual]) mejor.set(e.contactoId, estado);
  }
  return resumenDeEstados(mejor.values());
}
