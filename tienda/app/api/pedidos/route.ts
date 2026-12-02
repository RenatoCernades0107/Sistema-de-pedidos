import { servicios } from "@/lib/servicios";
import type { SolicitudPedido } from "@/lib/servicios/tipos";
import { leerJson, limitar } from "@/lib/servidor/peticion";

/** Crea un pedido de DEMOSTRACIÓN: valida, revalida precios y devuelve un código. No cobra ni registra nada real. */
export async function POST(req: Request) {
  const limite = limitar(req);
  if (limite) return limite;
  const cuerpo = await leerJson(req);
  if (cuerpo instanceof Response) return cuerpo;
  const r = await servicios.pedidos.crear(cuerpo as SolicitudPedido);
  return Response.json(r, { status: r.ok ? 201 : 422 });
}
