/**
 * Los archivos de WhatsApp de Conversaciones se leen con la sesión del asesor.
 * Los recibidos vienen de Kapso y los enviados desde la app, de Storage privado.
 */

import { z } from "zod";
import { bienvenidaPendiente, perfilActual, perfilConConversaciones } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";
import { leerAdjuntosWhatsapp } from "@/lib/agente-whatsapp/webhook";
import { BUCKET_ADJUNTOS_ASESOR, leerAdjuntosAsesor } from "@/lib/agente-whatsapp/adjuntos-asesor";

/** Solo se pide a Kapso: nunca a una URL cualquiera guardada en un mensaje. */
const ORIGEN_KAPSO = /^https:\/\/([a-z0-9-]+\.)*kapso\.ai\//i;

export async function GET(_request: Request, ctx: RouteContext<"/api/whatsapp/media/[mensajeId]/[indice]">) {
  const perfil = await perfilConConversaciones();
  if (!perfil) {
    const actual = await perfilActual();
    return Response.json(
      { error: actual && !bienvenidaPendiente(actual) ? "Tu rol no atiende conversaciones." : "Tu sesión caducó." },
      { status: actual ? 403 : 401 },
    );
  }

  const { mensajeId, indice } = await ctx.params;
  const i = Number(indice);
  if (!z.uuid().safeParse(mensajeId).success || !Number.isInteger(i) || i < 0) {
    return Response.json({ error: "Archivo no válido." }, { status: 400 });
  }

  const supabase = await clienteServidor();
  const { data } = await supabase.from("agente_pruebas_mensajes").select("rol, adjuntos")
    .eq("id", mensajeId).is("eliminado_en", null).maybeSingle();
  const local = data?.rol === "asesor" ? leerAdjuntosAsesor(data.adjuntos)[i] : undefined;
  if (local) {
    const firma = await supabase.storage.from(BUCKET_ADJUNTOS_ASESOR).createSignedUrl(local.ruta, 60);
    if (!firma.data) return Response.json({ error: "No existe." }, { status: 404 });
    const respuesta = await fetch(firma.data.signedUrl, { cache: "no-store" });
    if (!respuesta.ok || !respuesta.body) return Response.json({ error: "No existe." }, { status: 404 });
    return new Response(respuesta.body, {
      headers: {
        "Content-Type": local.mime,
        "Content-Disposition": `inline; filename="${encodeURIComponent(local.nombre)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const adjunto = leerAdjuntosWhatsapp(data?.adjuntos)[i];
  if (!adjunto || !ORIGEN_KAPSO.test(adjunto.url)) return Response.json({ error: "No existe." }, { status: 404 });

  const respuesta = await fetch(adjunto.url, {
    headers: { "X-API-Key": process.env.KAPSO_API_KEY?.trim() ?? "" },
    cache: "no-store",
  });
  if (!respuesta.ok || !respuesta.body) return Response.json({ error: "Kapso no lo entregó." }, { status: 502 });
  return new Response(respuesta.body, {
    headers: {
      "Content-Type": adjunto.mime,
      "Content-Disposition": `inline; filename="${encodeURIComponent(adjunto.nombre)}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
