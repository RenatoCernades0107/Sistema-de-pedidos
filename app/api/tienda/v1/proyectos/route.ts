/**
 * «Cotiza un proyecto» desde la tienda: multipart con `datos` (JSON) y hasta 6
 * `archivos`. Solo con `X-Tienda-Key` y con TIENDA_ESCRITURA=1.
 */

import { exigirTienda } from "@/lib/tienda/servidor";
import { escrituraActiva } from "@/lib/tienda/ruta-escritura";
import { esquemaProyectoTienda, registrarProyecto } from "@/lib/tienda/proyectos";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const cerrada = exigirTienda(request);
  if (cerrada) return cerrada;
  if (!escrituraActiva()) return Response.json({ error: "La tienda todavía no registra solicitudes en el sistema." }, { status: 403 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Formulario inválido." }, { status: 400 });
  }
  let cuerpo: unknown;
  try {
    cuerpo = JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return Response.json({ error: "Datos inválidos." }, { status: 400 });
  }
  const datos = esquemaProyectoTienda.safeParse(cuerpo);
  if (!datos.success) {
    return Response.json({ error: "Datos inválidos.", detalles: datos.error.issues.map((i) => i.path.join(".")) }, { status: 400 });
  }
  const archivos = form.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0);
  const r = await registrarProyecto(datos.data, archivos);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ ok: true, proyecto: { codigo: r.codigo } }, { status: 201 });
}
