/**
 * Con qué clave y qué modelo clasifica los contactos de marketing. Tiene su propia
 * clave de Inferhub (`MARKETING_INFERHUB_API_KEY`), separada de la del chat de
 * diseños y de la del agente de WhatsApp, para que su consumo se vea aparte. Sin
 * ella no clasifica: nunca cae en la clave compartida.
 */

import type { PerfilLlm } from "@/lib/llm/inferhub";
import { cargarConfigModelos } from "@/lib/llm/modelos-servidor";

const MODELO_POR_DEFECTO = "ag/gemini-3.8-flash-high";

export const MARKETING_NO_CONFIGURADO =
  "La clasificación no está configurada: falta su clave de Inferhub (MARKETING_INFERHUB_API_KEY).";

function clave(): string {
  return process.env.MARKETING_INFERHUB_API_KEY?.trim() ?? "";
}

export function marketingConfigurado(): boolean {
  return clave() !== "";
}

const lista = (valor: string | undefined) =>
  (valor ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

/**
 * La clave de marketing con, por orden: `MARKETING_INFERHUB_MODELO`, el modelo
 * rápido de /configuracion, `INFERHUB_MODELO_RAPIDO` o uno barato fijo.
 */
export async function perfilDeMarketing(): Promise<PerfilLlm> {
  const propio = process.env.MARKETING_INFERHUB_MODELO?.trim();
  if (propio) {
    return { clave: clave(), modelo: propio, respaldo: lista(process.env.MARKETING_INFERHUB_MODELOS_RESPALDO) };
  }
  try {
    const { modelo, respaldo } = (await cargarConfigModelos()).rapido;
    if (modelo) return { clave: clave(), modelo, respaldo };
  } catch {
    // Sin poder leer la configuración, valen las variables del servidor.
  }
  return {
    clave: clave(),
    modelo: process.env.INFERHUB_MODELO_RAPIDO?.trim() || MODELO_POR_DEFECTO,
    respaldo: [],
  };
}
