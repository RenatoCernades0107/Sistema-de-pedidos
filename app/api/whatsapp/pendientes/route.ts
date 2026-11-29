/**
 * La red de seguridad del agente de WhatsApp: contesta lo que quedó sin contestar.
 *
 * El camino normal es que el webhook espere (si al cliente le falta otro mensaje)
 * y responda dentro de `after()`. Si esa función se corta a mitad (un deploy, un
 * tiempo agotado), el mensaje se queda sin respuesta. Un cron de la base
 * (`despachar_whatsapp_pendientes`, cada minuto) llama aquí cuando hay algo
 * vencido hace más de un minuto.
 *
 * Llega sin sesión (abierto en `proxy.ts`): lo autoriza `Authorization: Bearer
 * <AGENTE_WA_SECRETO>`, el mismo secreto que usa el agente con la base.
 */

import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { procesarPendientes } from "@/lib/agente-whatsapp/whatsapp-servidor";
import { claveDelAgente } from "@/lib/agente-whatsapp/secreto";

export const maxDuration = 300;

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(request: Request) {
  const clave = claveDelAgente();
  if (!clave) return Response.json({ error: "Agente sin configurar." }, { status: 503 });

  const recibida = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!recibida || !iguales(recibida, clave)) return Response.json({ error: "No autorizado." }, { status: 401 });

  after(() => procesarPendientes());
  return Response.json({ ok: true });
}
