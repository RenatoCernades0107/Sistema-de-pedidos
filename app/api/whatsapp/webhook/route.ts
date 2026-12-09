/**
 * El webhook de Kapso: los mensajes que llegan al número de WhatsApp.
 *
 * Llega sin sesión (está abierto en `proxy.ts`): lo que lo autoriza es la firma
 * HMAC de Kapso (`X-Webhook-Signature`, con KAPSO_WEBHOOK_SECRET) sobre el cuerpo
 * crudo, que se verifica antes de leer nada. Con varios números, cada webhook de
 * Kapso tiene su propio secreto: van todos en KAPSO_WEBHOOK_SECRET separados por
 * comas, y basta con que la firma coincida con uno. Después, la base solo se toca con la
 * clave del agente (`lib/agente-whatsapp/secreto.ts`).
 *
 * Contesta 200 enseguida y procesa después (`after`): Kapso reintenta si tarda, y
 * el agente puede tardar varios segundos. Un reintento no duplica nada: cada
 * mensaje se guarda por su wamid.
 *
 * En Kapso: el número → Webhooks → URL `https://<dominio>/api/whatsapp/webhook`,
 * eventos `whatsapp.message.received` y `whatsapp.message.sent` (para ver lo que el
 * equipo responde desde la app del celular), y para las campañas de marketing
 * `whatsapp.message.delivered`, `whatsapp.message.read` y `whatsapp.message.failed`.
 * Ver lib/agente-whatsapp/webhook.ts.
 */

import { after } from "next/server";
import { verifyKapsoWebhookSignature } from "@kapso/whatsapp-cloud-api/server";
import { leerEventos, leerEventosEstado } from "@/lib/agente-whatsapp/webhook";
import { procesarEventos } from "@/lib/agente-whatsapp/whatsapp-servidor";
import { registrarEstadosMarketing } from "@/lib/marketing/respuestas-servidor";

export const maxDuration = 300;

export async function POST(request: Request) {
  const secretos = (process.env.KAPSO_WEBHOOK_SECRET ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!secretos.length) {
    console.error("[whatsapp] Falta KAPSO_WEBHOOK_SECRET: no se puede verificar el webhook.");
    return Response.json({ error: "Webhook no configurado." }, { status: 503 });
  }

  const crudo = await request.text();
  const firma = request.headers.get("x-webhook-signature") ?? undefined;
  const firmado = secretos.some((secret) =>
    verifyKapsoWebhookSignature({ secret, rawBody: crudo, signatureHeader: firma }),
  );
  if (!firmado) return Response.json({ error: "Firma inválida." }, { status: 401 });

  let cuerpo: unknown;
  try {
    cuerpo = JSON.parse(crudo);
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400 });
  }

  const tipoEvento = request.headers.get("x-webhook-event");
  const eventos = leerEventos(cuerpo, tipoEvento);
  if (eventos.length) after(() => procesarEventos(eventos));
  // Entregado / leído / falló de los mensajes de campañas de marketing.
  const estados = leerEventosEstado(cuerpo, tipoEvento);
  if (estados.length) after(() => registrarEstadosMarketing(estados));
  return Response.json({ ok: true, eventos: eventos.length });
}
