/**
 * `POST`: detiene el turno del asistente. El tramo que corre se entera en su
 * próximo latido, corta el modelo y guarda lo que hubiera.
 */

import { z } from "zod";
import { perfilConCad } from "@/lib/sesion";
import { detenerEjecucion, insertarEventos, leerEjecucion } from "@/lib/cad/ejecuciones-servidor";

export async function POST(_request: Request, ctx: RouteContext<"/api/disenos/ejecuciones/[id]/detener">) {
  if (!(await perfilConCad())) return Response.json({ error: "Tu sesión caducó. Recarga la página." }, { status: 401 });
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "Ejecución inválida." }, { status: 400 });
  try {
    const antes = await leerEjecucion(id);
    const detenida = await detenerEjecucion(id);
    // Pausada o esperando respuesta no hay tramo corriendo que lo cierre: se cierra aquí.
    if (detenida && antes && antes.estado !== "corriendo") await insertarEventos(id, [{ tipo: "fin" }]);
    return Response.json({ ok: detenida });
  } catch (e) {
    console.error("[cad] detener", e);
    return Response.json({ error: "No se pudo detener el asistente." }, { status: 500 });
  }
}
