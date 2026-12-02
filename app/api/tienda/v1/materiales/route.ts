/**
 * El catálogo de planchas de la tienda online: los grupos marcados "En tienda
 * online" en Configuración, con el precio de venta de Odoo y si hay stock libre
 * entre la tienda y el taller. Solo para el servidor de la tienda (`X-Tienda-Key`).
 */

import { exigirTienda, catalogoPublico } from "@/lib/tienda/servidor";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cerrada = exigirTienda(request);
  if (cerrada) return cerrada;
  try {
    const materiales = await catalogoPublico();
    return Response.json({ materiales, actualizadoEn: new Date().toISOString() }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (e) {
    console.error("[tienda] materiales:", e);
    return Response.json({ error: "No se pudo leer el catálogo." }, { status: 502 });
  }
}
