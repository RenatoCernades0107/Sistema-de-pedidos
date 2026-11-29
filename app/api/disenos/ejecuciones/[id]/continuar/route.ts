/**
 * `POST { tramo? }`: corre el tramo siguiente de una ejecución del asistente
 * (`lib/cad/ejecucion.ts`). Lo pide el tramo anterior antes de que se le acabe
 * el tiempo, o la pantalla cuando ve una ejecución pausada o sin señales.
 *
 * Contesta enseguida (202) y el tramo corre después, con `after`: quien lo
 * pidió no espera. Si no le toca (otro tramo ya la tomó, o ya terminó),
 * contesta `{ tomado: false }`.
 */

import { after } from "next/server";
import { z } from "zod";
import { perfilConCad } from "@/lib/sesion";
import { ejecutarTramo } from "@/lib/cad/ejecucion";
import { tomarEjecucion } from "@/lib/cad/ejecuciones-servidor";
import { sesionDeTramo } from "@/lib/cad/sesion-tramo";

export const maxDuration = 300;

const esquema = z.object({ tramo: z.number().int().min(0).optional() });

export async function POST(request: Request, ctx: RouteContext<"/api/disenos/ejecuciones/[id]/continuar">) {
  if (!(await perfilConCad())) return Response.json({ error: "Tu sesión caducó. Recarga la página." }, { status: 401 });
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "Ejecución inválida." }, { status: 400 });
  const cuerpo = esquema.safeParse(await request.json().catch(() => ({})));
  // Sin número de tramo (la pantalla): solo se toma si está pausada o sin señales.
  const tramo = cuerpo.success ? (cuerpo.data.tramo ?? -1) : -1;

  const sesion = await sesionDeTramo(request);
  let tomado: number | null;
  try {
    tomado = await tomarEjecucion(id, tramo);
  } catch (e) {
    console.error("[cad] continuar", e);
    return Response.json({ error: "No se pudo retomar el asistente." }, { status: 500 });
  }
  if (tomado === null) return Response.json({ tomado: false });

  after(() => ejecutarTramo(id, tomado, sesion));
  return Response.json({ tomado: true }, { status: 202 });
}
