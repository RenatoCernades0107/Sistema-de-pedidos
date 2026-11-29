/**
 * ¿Al cliente le falta mandar otro mensaje? Hay quien escribe partido:
 *
 *   "Buen día" · "Policarbonato sólido de 4mm" · "El precio por favor" · "Transparente"
 *
 * Contestar al primero ("¿en qué le ayudo?") y otra vez al segundo hace pasar por
 * tonto al agente. Antes de responder, una llamada corta al modelo decide si lo
 * que lleva escrito el cliente ya se puede contestar o si lo más probable es que
 * siga. Si falta, el servidor espera (`esperaSegundos`) al siguiente.
 *
 * Es una ayuda, no una puerta: ante cualquier duda o fallo (modelo caído, tiempo
 * agotado, respuesta ilegible) devuelve `false` y el agente responde ya. Mejor
 * contestar de más que dejar a un cliente sin respuesta.
 */

import { transmitirChat, type EventoLlm, type PerfilLlm, type PeticionChat } from "@/lib/llm/inferhub";
import type { TurnoHistorial } from "./tipos";

/** Cuánto espera al siguiente mensaje cuando falta uno. */
export function esperaSegundos(): number {
  return enteroDeEntorno("AGENTE_WA_ESPERA_SEGUNDOS", 40);
}

/** Lo máximo que una ráfaga puede estar esperando, por más mensajes "incompletos" que lleguen. */
export function topeEsperaSegundos(): number {
  return enteroDeEntorno("AGENTE_WA_TOPE_ESPERA_SEGUNDOS", 120);
}

function enteroDeEntorno(nombre: string, porDefecto: number): number {
  const n = Number(process.env[nombre]?.trim());
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : porDefecto;
}

/** Lo que tarda como mucho la clasificación antes de rendirse y responder. */
const TIEMPO_MAXIMO_MS = 8000;
/** Cuántos mensajes de la ráfaga se le enseñan. */
const MAX_MENSAJES = 8;

const SISTEMA = `Eres un filtro dentro de un chat de ventas por WhatsApp de una empresa que vende planchas de acrílico, policarbonato y similares.
Te paso lo que el cliente lleva escrito en su ráfaga actual (mensajes seguidos sin respuesta del negocio) y, si la hay, la última respuesta del negocio.
Decide si lo escrito YA se puede contestar con sentido o si es muy probable que el cliente esté a punto de mandar otro mensaje para completarlo (la gente escribe partido, en varios mensajes cortos).

Falta otro mensaje cuando, por ejemplo:
- solo hay un saludo ("Buen día", "Hola");
- nombra un producto o medida pero aún no pregunta ni pide nada ("Policarbonato sólido de 4mm");
- la frase está cortada o termina en coma, "y", "con", "de", "para";
- avisa que va a escribir más ("te paso la lista", "ya te digo").

NO falta cuando hay una pregunta o pedido que ya se puede atender ("¿Qué precio tiene el acrílico de 3mm?", "El precio por favor" después de nombrar un producto), cuando responde a lo que el negocio acaba de preguntar, cuando manda un archivo o imagen, o cuando se despide o agradece.

Responde SOLO con JSON: {"falta": true} o {"falta": false}. Si dudas, {"falta": false}.`;

/** Los mensajes del cliente desde la última respuesta del negocio, y esa respuesta. */
export function rafagaDelCliente(historial: TurnoHistorial[]): { previo: TurnoHistorial | null; mensajes: TurnoHistorial[] } {
  let i = historial.length;
  while (i > 0 && historial[i - 1].rol === "cliente") i--;
  return {
    previo: i > 0 ? historial[i - 1] : null,
    mensajes: historial.slice(i).slice(-MAX_MENSAJES),
  };
}

function textoDe(t: TurnoHistorial): string {
  const archivos = (t.adjuntosCliente?.length ?? 0) > 0 ? " [adjuntó un archivo]" : "";
  return `${t.contenido.trim()}${archivos}`.trim() || "[mensaje vacío]";
}

/** Lee `{"falta": true|false}`, aunque venga envuelto en texto. Sin entenderlo: `false`. */
export function leerVeredicto(texto: string): boolean {
  const m = texto.match(/\{[^{}]*\}/);
  if (!m) return false;
  try {
    const v = JSON.parse(m[0]) as { falta?: unknown };
    return v.falta === true;
  } catch {
    return false;
  }
}

export interface OpcionesCompletitud {
  perfil: PerfilLlm;
  /** Para las pruebas: por defecto, el modelo de verdad. */
  transmitir?: (p: PeticionChat) => AsyncIterable<EventoLlm>;
  tiempoMaximoMs?: number;
}

/** `true` si lo más probable es que el cliente siga escribiendo. Nunca lanza. */
export async function faltaOtroMensaje(historial: TurnoHistorial[], opciones: OpcionesCompletitud): Promise<boolean> {
  const { previo, mensajes } = rafagaDelCliente(historial);
  if (mensajes.length === 0) return false;

  const contenido = [
    previo ? `Última respuesta del negocio: ${textoDe(previo).slice(0, 400)}` : "Es el inicio de la conversación.",
    "Mensajes del cliente, en orden:",
    ...mensajes.map((m, n) => `${n + 1}. ${textoDe(m)}`),
  ].join("\n");

  const transmitir = opciones.transmitir ?? transmitirChat;
  const perfil: PerfilLlm = {
    ...opciones.perfil,
    modelo: process.env.AGENTE_WA_MODELO_CLASIFICADOR?.trim() || opciones.perfil.modelo,
  };
  try {
    let texto = "";
    const senal = AbortSignal.timeout(opciones.tiempoMaximoMs ?? TIEMPO_MAXIMO_MS);
    for await (const e of transmitir({ sistema: SISTEMA, mensajes: [{ rol: "usuario", contenido }], perfil, senal })) {
      if (e.tipo === "texto") texto += e.delta;
    }
    return leerVeredicto(texto);
  } catch (e) {
    console.error("[whatsapp] clasificar mensaje", e instanceof Error ? e.message : e);
    return false;
  }
}
