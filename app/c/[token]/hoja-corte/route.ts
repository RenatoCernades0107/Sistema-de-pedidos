/**
 * La hoja de corte de una cotización, por su enlace público: es lo que se le
 * manda al cliente (o al taller) por WhatsApp o Gmail cuando se envía sola. No
 * pide sesión (está en `ABIERTAS` del proxy); el permiso es el token.
 *
 * Lleva el mismo token que el PDF de la cotización. Para mandarla junta con la
 * cotización está `/c/<token>/pdf?hoja=1`.
 */

import type { NextRequest } from "next/server";
import { cotizacionPorToken } from "@/lib/compartir-servidor";
import { datosEmpresaParaPdf } from "@/lib/empresa-pdf-servidor";
import { leerLogo } from "@/lib/logo-servidor";
import { generarPdfHojaCorte, nombreArchivoHoja, tieneHojaDeCorte } from "@/lib/pdf-hoja-corte";

export async function GET(request: NextRequest, ctx: RouteContext<"/c/[token]/hoja-corte">) {
  const { token } = await ctx.params;

  const leida = await cotizacionPorToken(token).catch((e) => {
    console.error("[hoja de corte publica]", e);
    return undefined;
  });
  if (leida === undefined) return new Response("No se pudo generar la hoja de corte.", { status: 500 });
  if (!leida) return new Response("Este enlace no corresponde a ninguna cotización.", { status: 404 });

  const { cotizacion } = leida;
  if (!tieneHojaDeCorte(cotizacion)) return new Response("Esta cotización no tiene cortes.", { status: 404 });

  const pdf = await generarPdfHojaCorte(cotizacion, await leerLogo(), { empresa: await datosEmpresaParaPdf() });
  const disposicion = request.nextUrl.searchParams.has("descargar") ? "attachment" : "inline";

  return new Response(pdf as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.byteLength),
      "Content-Disposition": `${disposicion}; filename="${nombreArchivoHoja(cotizacion)}"`,
      // Datos de un cliente: que no queden en ninguna caché de paso.
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
