/**
 * El PDF de una cotización, por su enlace público: es lo que se le manda al
 * cliente por WhatsApp o Gmail. No pide sesión (está en `PUBLICAS` del proxy);
 * el permiso es el token.
 *
 * Lo usa también la app para "Descargar PDF", con `?descargar`.
 */

import type { NextRequest } from "next/server";
import { cotizacionPorToken } from "@/lib/compartir-servidor";
import { generarPdfCotizacion } from "@/lib/pdf-cotizacion";
import { nombreArchivoCotizacion } from "@/lib/compartir";
import { elegirCuentas } from "@/lib/cuentas-bancarias";
import { servicio } from "@/lib/tienda/servidor";
import { CLAVE_CONFIG_EMPRESA, leerConfigEmpresa } from "@/lib/empresa-config";
import { leerLogo } from "@/lib/logo-servidor";
import { vistas3dDeCotizacion } from "@/lib/cad/vistas-3d-servidor";

/**
 * Los datos de la empresa para el encabezado. El enlace es público (sin sesión,
 * y el cliente no puede leer `configuracion`), así que se leen con la clave de
 * servicio, solo los campos que el PDF muestra. Si falla, el PDF sale sin ellos.
 */
async function datosEmpresa() {
  try {
    const { data } = await servicio().from("configuracion").select("valor").eq("clave", CLAVE_CONFIG_EMPRESA).maybeSingle();
    const { razonSocial, ruc, direccion, distrito, telefono, celular } = leerConfigEmpresa(data?.valor ?? null);
    return { razonSocial, ruc, direccion, distrito, telefono, celular };
  } catch (e) {
    console.error("[cotizacion publica] empresa:", e);
    return undefined;
  }
}

export async function GET(request: NextRequest, ctx: RouteContext<"/c/[token]/pdf">) {
  const { token } = await ctx.params;

  const leida = await cotizacionPorToken(token).catch((e) => {
    console.error("[cotizacion publica]", e);
    return undefined;
  });
  if (leida === undefined) return new Response("No se pudo generar la cotización.", { status: 500 });
  if (!leida) return new Response("Este enlace no corresponde a ninguna cotización.", { status: 404 });

  const { cotizacion, validezDias } = leida;
  // `?cuentas=id,id` (al descargar) elige cuáles; sin él, las marcadas en Configuración.
  const cuentas = elegirCuentas(leida.cuentas, request.nextUrl.searchParams.get("cuentas"));
  // El dibujo 3D de cada producto terminado. Si no se puede leer, el PDF sale sin él.
  const vistas3d = await vistas3dDeCotizacion(token, request.nextUrl.origin).catch((e) => {
    console.error("[cotizacion publica] vistas 3D:", e);
    return {};
  });
  const pdf = await generarPdfCotizacion(cotizacion, await leerLogo(), {
    validezDias,
    cuentas,
    empresa: await datosEmpresa(),
    vistas3d,
  });
  const nombre = nombreArchivoCotizacion(cotizacion, "pdf");
  const disposicion = request.nextUrl.searchParams.has("descargar") ? "attachment" : "inline";

  return new Response(pdf as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.byteLength),
      "Content-Disposition": `${disposicion}; filename="${nombre}"`,
      // Datos de un cliente: que no queden en ninguna caché de paso.
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
