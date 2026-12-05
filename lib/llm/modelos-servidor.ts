import { cache } from "react";
import { clienteServidor } from "@/lib/supabase-servidor";
import { CLAVE_CONFIG_MODELOS, leerConfigModelos, type ConfigModelos } from "./modelos-config";
import type { PerfilLlm } from "./inferhub";

/** Los modelos que Administración eligió, o vacíos si no hay nada guardado o no se puede leer. */
export const cargarConfigModelos = cache(async (): Promise<ConfigModelos> => {
  const supabase = await clienteServidor();
  const { data } = await supabase.from("configuracion").select("valor").eq("clave", CLAVE_CONFIG_MODELOS).maybeSingle();
  return leerConfigModelos(data?.valor ?? null);
});

/**
 * El perfil del chat de diseños con los modelos elegidos en /configuracion, o
 * `undefined` para que `transmitirChat` use los del servidor. Va con la clave de
 * Inferhub del chat de diseños.
 */
export async function perfilDeDiseno(): Promise<PerfilLlm | undefined> {
  const clave = process.env.INFERHUB_API_KEY?.trim();
  if (!clave) return undefined;
  try {
    const { modelo, respaldo } = (await cargarConfigModelos()).diseno;
    return modelo ? { clave, modelo, respaldo } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * El perfil de los subagentes del chat de diseños: un modelo barato y veloz,
 * sin razonamiento. Por orden: el de /configuracion, `INFERHUB_MODELO_RAPIDO`,
 * y si no hay ninguno, el del asistente de diseños (o `undefined`: los del servidor).
 */
export async function perfilRapido(): Promise<PerfilLlm | undefined> {
  const clave = process.env.INFERHUB_API_KEY?.trim();
  if (!clave) return undefined;
  try {
    const { modelo, respaldo } = (await cargarConfigModelos()).rapido;
    if (modelo) return { clave, modelo, respaldo };
  } catch {
    // Sin poder leer la configuración, valen las variables del servidor.
  }
  const deEntorno = process.env.INFERHUB_MODELO_RAPIDO?.trim();
  if (deEntorno) return { clave, modelo: deEntorno, respaldo: [] };
  return perfilDeDiseno();
}
