/**
 * Un mensaje para el asistente de diseños: arranca un turno en segundo plano.
 *
 * `POST { disenoId | proyectoId, mensaje, referencias?, adjuntos? }` →
 * `{ ejecucionId }`. El turno es una ejecución (`lib/cad/ejecucion.ts`) que
 * corre en el servidor por tramos aunque se cierre la pestaña; lo que va
 * haciendo queda en `cad_eventos_ejecucion` y la pantalla lo lee
 * (`components/disenos/use-ejecucion.ts`). Con `proyectoId` habla con el
 * agente del proyecto, que reparte el trabajo entre sus diseños.
 *
 * Los adjuntos (imágenes y PDF) ya están en el bucket `cad_adjuntos`, en la
 * carpeta del diseño o del proyecto: los subió el navegador.
 *
 * Si ya hay un turno corriendo ahí contesta 409 con su `ejecucionId`, para que
 * la pantalla se ponga a mirarlo. Como responde a un `fetch`, la puerta contesta
 * JSON (401/403) en vez de redirigir al login.
 */

import { after } from "next/server";
import { z } from "zod";
import { bienvenidaPendiente, perfilActual, perfilConCad } from "@/lib/sesion";
import { listarMensajes, obtenerDiseno } from "@/lib/cad/disenos-servidor";
import { obtenerProyecto } from "@/lib/cad/proyectos-servidor";
import { NOMBRE_POR_DEFECTO } from "@/lib/cad/titulo";
import { esquemaReferencias } from "@/lib/cad/caras";
import { esquemaAdjuntos, rutaDeDiseno } from "@/lib/cad/adjuntos";
import { EjecucionOcupada, contextoInicial, ejecutarTramo } from "@/lib/cad/ejecucion";
import { crearEjecucion, insertarEventos, tomarEjecucion } from "@/lib/cad/ejecuciones-servidor";
import { sesionDeTramo } from "@/lib/cad/sesion-tramo";
import { LLM_NO_CONFIGURADO, llmConfigurado } from "@/lib/llm/inferhub";

/** El primer tramo corre en esta misma invocación (con `after`). */
export const maxDuration = 300;

const esquemaCuerpo = z
  .object({
    disenoId: z.uuid().optional(),
    personalizado: z.boolean().optional(),
    proyectoId: z.uuid().optional(),
    mensaje: z.string().trim().max(4000),
    /** Caras del visor 3D que la persona señaló con este mensaje. */
    referencias: esquemaReferencias.optional(),
    /** Imágenes y PDF ya subidos a `cad_adjuntos`, en la carpeta de este diseño o proyecto. */
    adjuntos: esquemaAdjuntos.optional(),
  })
  .refine((c) => !!c.disenoId !== !!c.proyectoId, { path: ["disenoId"] })
  // Un archivo sin texto es un mensaje válido ("aquí está el plano").
  .refine((c) => c.mensaje.length > 0 || (c.adjuntos?.length ?? 0) > 0, { path: ["mensaje"] })
  .refine((c) => (c.adjuntos ?? []).every((a) => rutaDeDiseno(a.ruta, (c.disenoId ?? c.proyectoId)!)), { path: ["adjuntos"] });

function error(mensaje: string, status: number, extra?: Record<string, unknown>) {
  return Response.json({ error: mensaje, ...extra }, { status });
}

export async function POST(request: Request) {
  const perfil = await perfilConCad();
  if (!perfil) {
    // Solo para decir cuál de las dos cosas pasó: sin sesión, o sin permiso.
    const actual = await perfilActual();
    return actual && !bienvenidaPendiente(actual)
      ? error("Tu rol no puede usar el asistente de diseños.", 403)
      : error("Tu sesión caducó. Recarga la página.", 401);
  }

  const cuerpo = esquemaCuerpo.safeParse(await request.json().catch(() => null));
  if (!cuerpo.success) {
    const campo = cuerpo.error.issues[0]?.path[0];
    return error(
      campo === "referencias"
        ? "Las caras señaladas no son válidas. Vuelve a señalarlas."
        : campo === "adjuntos"
          ? "Los archivos adjuntos no son válidos. Vuelve a adjuntarlos."
          : "Escribe un mensaje (hasta 4000 caracteres) o adjunta un archivo.",
      400,
    );
  }
  const { disenoId, proyectoId, mensaje } = cuerpo.data;
  const referencias = cuerpo.data.referencias ?? [];
  const adjuntos = cuerpo.data.adjuntos ?? [];

  if (!llmConfigurado()) return error(LLM_NO_CONFIGURADO, 503, { codigo: "llm_no_configurado" });

  let ponerTitulo = false;
  try {
    if (disenoId) {
      const diseno = await obtenerDiseno(disenoId);
      if (!diseno) return error("El diseño ya no está disponible. Recarga la página.", 404);
      ponerTitulo = diseno.nombre === NOMBRE_POR_DEFECTO && (await listarMensajes(disenoId, 1)).length === 0;
    } else if (!(await obtenerProyecto(proyectoId!))) {
      return error("El proyecto ya no está disponible. Recarga la página.", 404);
    }
  } catch (e) {
    console.error("[cad] chat: preparar el turno", e);
    return error("No se pudo abrir la conversación. Intenta de nuevo.", 500);
  }

  const sesion = await sesionDeTramo(request);
  let id: string;
  try {
    id = await crearEjecucion({
      ...(disenoId ? { disenoId } : { proyectoId }),
      contexto: contextoInicial({ personalizado: !!disenoId && cuerpo.data.personalizado, mensaje, referencias, adjuntos, conPrecios: perfil.rol === "administracion", ponerTitulo }),
    });
    await insertarEventos(id, [
      {
        tipo: "inicio",
        mensaje,
        ...(referencias.length ? { referencias } : {}),
        ...(adjuntos.length ? { adjuntos } : {}),
      },
    ]);
  } catch (e) {
    if (e instanceof EjecucionOcupada) return error(e.message, 409, { codigo: "ocupado", ejecucionId: e.ejecucionId });
    console.error("[cad] chat: crear el turno", e);
    return error("No se pudo empezar el turno. Intenta de nuevo.", 500);
  }

  const tomado = await tomarEjecucion(id, 0).catch(() => null);
  if (tomado !== null) after(() => ejecutarTramo(id, tomado, sesion));
  return Response.json({ ejecucionId: id });
}
