/**
 * `POST { respuesta }`: la persona contesta la pregunta del asistente. La
 * respuesta queda en la ejecución y se lanza el tramo que sigue con ella.
 */

import { after } from "next/server";
import { z } from "zod";
import { perfilConCad } from "@/lib/sesion";
import { ejecutarTramo } from "@/lib/cad/ejecucion";
import { responderEjecucion, tomarEjecucion } from "@/lib/cad/ejecuciones-servidor";
import { sesionDeTramo } from "@/lib/cad/sesion-tramo";

export const maxDuration = 300;

const esquema = z.object({ respuesta: z.string().trim().min(1).max(4000) });

export async function POST(request: Request, ctx: RouteContext<"/api/disenos/ejecuciones/[id]/responder">) {
  if (!(await perfilConCad())) return Response.json({ error: "Tu sesión caducó. Recarga la página." }, { status: 401 });
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "Ejecución inválida." }, { status: 400 });
  const cuerpo = esquema.safeParse(await request.json().catch(() => null));
  if (!cuerpo.success) return Response.json({ error: "Escribe una respuesta." }, { status: 400 });

  try {
    if (!(await responderEjecucion(id, cuerpo.data.respuesta))) {
      return Response.json({ error: "Esa pregunta ya no espera respuesta." }, { status: 409 });
    }
    const sesion = await sesionDeTramo(request);
    const tomado = await tomarEjecucion(id, -1);
    if (tomado !== null) after(() => ejecutarTramo(id, tomado, sesion));
    return Response.json({ ok: true });
  } catch (e) {
    console.error("[cad] responder", e);
    return Response.json({ error: "No se pudo enviar la respuesta. Intenta de nuevo." }, { status: 500 });
  }
}
