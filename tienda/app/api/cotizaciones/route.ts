import { servicios } from "@/lib/servicios";
import type { SolicitudNuevaCotizacion } from "@/lib/servicios/tipos";
import { leerJson, limitar } from "@/lib/servidor/peticion";

/** Registra una solicitud de cotización (demo, o real con NEXT_PUBLIC_PEDIDOS_REALES=1). Los archivos no se suben: solo sus nombres. */
export async function POST(req: Request) {
  const limite = limitar(req, { grupo: "cotizaciones", max: 10 });
  if (limite) return limite;
  const cuerpo = await leerJson(req);
  if (cuerpo instanceof Response) return cuerpo;
  const r = await servicios.cotizaciones.crear(cuerpo as SolicitudNuevaCotizacion);
  return Response.json(r, { status: r.ok ? 201 : 422 });
}
