import { servicios } from "@/lib/servicios";
import type { SolicitudPedido } from "@/lib/servicios/tipos";
import { leerJson, limitar } from "@/lib/servidor/peticion";

/** Crea un pedido: de demostración, o real en el sistema con NEXT_PUBLIC_PEDIDOS_REALES=1. Nunca cobra. */
export async function POST(req: Request) {
  const limite = limitar(req, { grupo: "pedidos", max: 10 });
  if (limite) return limite;
  const cuerpo = await leerJson(req);
  if (cuerpo instanceof Response) return cuerpo;
  const r = await servicios.pedidos.crear(cuerpo as SolicitudPedido);
  return Response.json(r, { status: r.ok ? 201 : 422 });
}
