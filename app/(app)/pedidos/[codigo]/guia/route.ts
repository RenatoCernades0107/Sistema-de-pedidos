/**
 * El PDF de la guía de remisión electrónica de un pedido a provincia, el de SUNAT
 * con su QR, para imprimirlo y dárselo a quien lleva la carga. Con sesión, y solo
 * para quien ve los datos del envío. `?descargar` lo baja como archivo.
 */

import { ROLES } from "@/lib/dominio";
import { pdfGuiaDePedido } from "@/lib/guias-servidor";
import { bienvenidaPendiente, perfilActual } from "@/lib/sesion";

export async function GET(request: Request, ctx: RouteContext<"/pedidos/[codigo]/guia">) {
  const perfil = await perfilActual();
  if (!perfil || bienvenidaPendiente(perfil)) {
    return new Response("Tu sesión caducó. Vuelve a entrar.", { status: 401 });
  }
  if (!ROLES[perfil.rol].verEnvioCompleto) {
    return new Response("Tu rol no ve las guías de remisión.", { status: 403 });
  }

  const { codigo } = await ctx.params;
  const r = await pdfGuiaDePedido(codigo);
  if (!r.ok) return new Response(r.error, { status: r.estado, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  const archivo = `guia-${r.nombre.replace(/[^A-Za-z0-9-]+/g, "_")}.pdf`;
  const disposicion = new URL(request.url).searchParams.has("descargar") ? "attachment" : "inline";
  return new Response(r.pdf as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(r.pdf.byteLength),
      "Content-Disposition": `${disposicion}; filename="${archivo}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
