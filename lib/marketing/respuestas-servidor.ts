/**
 * Lo que el webhook de WhatsApp le cuenta a marketing. Llega sin sesión: las
 * funciones `marketing_registrar_*` (SECURITY DEFINER) piden la clave del agente.
 *
 *   · Estados de los mensajes salientes (enviado / entregado / leído / falló) →
 *     `marketing_registrar_estado`. Nunca retroceden.
 *   · Mensajes del cliente → `marketing_registrar_respuesta`: si ese número
 *     recibió una campaña hace poco, el envío pasa a `respondio` y la conversación
 *     la atiende una persona (el agente no cotiza los precios de liquidación).
 *     "BAJA" y similares marcan el contacto como no contactar.
 *
 * Usa un cliente anónimo propio (sin cookies): no depende de la petición y sirve
 * igual dentro de `after()`. Nunca lanza.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { claveDelAgente } from "@/lib/agente-whatsapp/secreto";
import { pideBaja, type EventoEstadoMensaje } from "./tipos";

const log = (...args: unknown[]) => console.error("[marketing]", ...args);

/** El motivo con el que la conversación pasa a una persona. */
export const MOTIVO_RESPUESTA_CAMPANA = "Respondió a una campaña de marketing (liquidación): atiende una persona.";

/** El cliente de la base para el webhook. En un objeto para poder cambiarlo en pruebas. */
export const conexionMarketing = {
  cliente: (): SupabaseClient | null => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const clave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    if (!url || !clave) return null;
    return createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });
  },
};

/** Guarda los estados de los mensajes de campaña. Los wamid que no son de marketing se ignoran. */
export async function registrarEstadosMarketing(eventos: EventoEstadoMensaje[]): Promise<void> {
  if (eventos.length === 0) return;
  const clave = claveDelAgente();
  const db = conexionMarketing.cliente();
  if (!clave || !db) return;
  for (const e of eventos) {
    try {
      const { error } = await db.rpc("marketing_registrar_estado", {
        p_clave: clave,
        p_wamid: e.wamid,
        p_estado: e.estado,
        p_error: e.error,
      });
      if (error) log("registrar estado", e.wamid, error.message);
    } catch (err) {
      log("registrar estado", e.wamid, err instanceof Error ? err.message : err);
    }
  }
}

/**
 * Registra los mensajes del cliente para marketing. `true` si el número recibió
 * una campaña en los últimos 14 días: la conversación debe pasar a una persona.
 */
export async function registrarRespuestasMarketing(
  mensajes: { telefono: string; texto: string }[],
): Promise<boolean> {
  if (mensajes.length === 0) return false;
  const clave = claveDelAgente();
  const db = conexionMarketing.cliente();
  if (!clave || !db) return false;
  let deCampana = false;
  for (const m of mensajes) {
    try {
      const { data, error } = await db.rpc("marketing_registrar_respuesta", {
        p_clave: clave,
        p_telefono: m.telefono,
        p_baja: pideBaja(m.texto),
      });
      if (error) log("registrar respuesta", error.message);
      else if (data === true) deCampana = true;
    } catch (err) {
      log("registrar respuesta", err instanceof Error ? err.message : err);
    }
  }
  return deCampana;
}
