"use server";

/**
 * El modelo 3D de un producto terminado de una cotización, para verlo en la
 * pantalla y para compartirlo con el cliente.
 *
 * El enlace es el mismo de `/ver-diseno/<token>` (el de los chats): el token se
 * crea la primera vez que alguien lo pide y el GLB queda guardado con él, así
 * que el cliente lo abre sin cuenta y sin que el motor tenga que rehacerlo.
 */

import { z } from "zod";
import { exigirCotizaciones } from "@/lib/sesion";
import { prepararEnlaceDiseno } from "@/lib/cad/compartir-servidor";
import { clienteServidor } from "@/lib/supabase-servidor";

const esquema = z.object({ disenoId: z.uuid(), version: z.number().int().min(1) });

export type Modelo3dLinea =
  | { ok: true; token: string; nombre: string; modelo: string }
  | { ok: false; error: string };

/** Con `conModelo: false` solo se prepara el enlace (copiar); el GLB no viaja. */
export async function modelo3dDeLinea(disenoId: unknown, version: unknown, conModelo = true): Promise<Modelo3dLinea> {
  await exigirCotizaciones();
  const r = esquema.safeParse({ disenoId, version });
  if (!r.success) return { ok: false, error: "Este producto no tiene un modelo 3D." };
  try {
    const enlace = await prepararEnlaceDiseno(r.data.disenoId, r.data.version);
    if (!conModelo) return { ok: true, token: enlace.token, nombre: enlace.nombre, modelo: "" };
    const supabase = await clienteServidor();
    const { data } = await supabase.rpc("modelo_diseno_publico", { p_token: enlace.token }).maybeSingle();
    if (!data?.modelo) return { ok: false, error: "No se pudo leer el modelo 3D." };
    return { ok: true, token: enlace.token, nombre: enlace.nombre, modelo: data.modelo };
  } catch (e) {
    console.error("[cotizacion] modelo 3D", e);
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo preparar el modelo 3D." };
  }
}
