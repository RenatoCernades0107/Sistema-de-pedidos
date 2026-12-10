/**
 * Los accesorios de la tienda online: los activos del Almacén con el nombre y
 * el precio de venta de Odoo, y si hay stock libre entre la tienda y el taller.
 * Solo para el servidor de la tienda (`X-Tienda-Key`).
 */

import { accesoriosPublicos, exigirTienda } from "@/lib/tienda/servidor";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cerrada = exigirTienda(request);
  if (cerrada) return cerrada;
  try {
    const accesorios = await accesoriosPublicos();
    return Response.json({ accesorios, actualizadoEn: new Date().toISOString() }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (e) {
    console.error("[tienda] accesorios:", e);
    return Response.json({ error: "No se pudieron leer los accesorios." }, { status: 502 });
  }
}
