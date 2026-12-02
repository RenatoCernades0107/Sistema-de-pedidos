/**
 * El PDF del comprobante (factura o boleta) de un pedido, tal como lo arma Odoo.
 * Con sesión, y solo para quien ve los montos. `?descargar` lo baja como
 * archivo; sin él se abre en el navegador. La app también lo pide para
 * compartirlo como adjunto.
 */

import { ROLES } from "@/lib/dominio";
import { nombreArchivoComprobante } from "@/lib/odoo/facturas-texto";
import { pdfComprobanteDePedido } from "@/lib/pedido-odoo-servidor";
import { bienvenidaPendiente, perfilActual } from "@/lib/sesion";

export async function GET(request: Request, ctx: RouteContext<"/pedidos/[codigo]/comprobante">) {
  const perfil = await perfilActual();
  if (!perfil || bienvenidaPendiente(perfil)) {
    return new Response("Tu sesión caducó. Vuelve a entrar.", { status: 401 });
  }
  if (!ROLES[perfil.rol].verMontos) {
    return new Response("Tu rol no ve los comprobantes.", { status: 403 });
  }

  const { codigo } = await ctx.params;
  const r = await pdfComprobanteDePedido(codigo);
  if (!r.ok) return new Response(r.error, { status: r.estado, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  const { nombre, pdf } = r.comprobante;
  const disposicion = new URL(request.url).searchParams.has("descargar") ? "attachment" : "inline";
  return new Response(pdf as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.byteLength),
      "Content-Disposition": `${disposicion}; filename="${nombreArchivoComprobante(nombre)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
