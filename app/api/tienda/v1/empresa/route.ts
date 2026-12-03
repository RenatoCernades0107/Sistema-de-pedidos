/**
 * Los datos de contacto de la empresa para la tienda online (página Contacto):
 * los mismos de Configuración → Empresa, que ya son públicos (el agente de
 * WhatsApp los da a cualquiera). Solo con `X-Tienda-Key`.
 */

import { CLAVE_CONFIG_EMPRESA, leerConfigEmpresa } from "@/lib/empresa-config";
import { exigirTienda, servicio } from "@/lib/tienda/servidor";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const cerrada = exigirTienda(request);
  if (cerrada) return cerrada;
  try {
    const { data } = await servicio().from("configuracion").select("valor").eq("clave", CLAVE_CONFIG_EMPRESA).maybeSingle();
    const e = leerConfigEmpresa(data?.valor ?? null);
    // Campo por campo: si mañana se guarda algo interno en la misma fila, no sale.
    return Response.json({
      empresa: {
        direccion: e.direccion,
        referencia: e.referencia,
        distrito: e.distrito,
        mapsUrl: e.mapsUrl,
        horario: e.horario,
        telefono: e.telefono,
        whatsapp: e.whatsapp,
        email: e.email,
      },
    });
  } catch (e) {
    console.error("[tienda] empresa:", e);
    return Response.json({ error: "No se pudieron leer los datos de la empresa." }, { status: 502 });
  }
}
