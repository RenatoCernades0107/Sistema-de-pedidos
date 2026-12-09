/**
 * El dibujo de un archivo de diseño (PDF o DXF) ya subido al bucket
 * `cortes_archivos`: sus contornos cerrados en mm, listos para ser una pieza de
 * corte a medida (figura "archivo").
 *
 * El navegador sube el archivo directo a Storage (un plano pesa más de lo que
 * admite el cuerpo de una petición) y aquí se baja con la sesión de quien lo
 * pidió. El PDF se lee con pdf.js en el servidor (`serverExternalPackages`); el
 * DXF, con el lector de `lib/cortes/archivo-dibujo.ts`.
 */

import { z } from "zod";
import { dibujoDeTrazos, leerDxf, MM_POR_UNIDAD, type UnidadDibujo } from "@/lib/cortes/archivo-dibujo";
import { BUCKET_CORTES_ARCHIVOS, formatoArchivoCorte, rutaArchivoCorteValida } from "@/lib/cortes/archivos";
import type { DibujoArchivo } from "@/lib/cortes/figuras";
import { ErrorContorno, extraerTrazosPdf } from "@/lib/pdf-vector";
import { perfilActual } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";

export const maxDuration = 60;

export interface RespuestaContorno {
  dibujo: DibujoArchivo;
  /** Páginas del PDF (1 en un DXF). */
  paginas: number;
  /** La unidad con que se leyó el DXF, y si el archivo la declara. */
  unidad: UnidadDibujo;
  unidadDeclarada: boolean;
  avisos: string[];
}

const esquema = z.object({
  ruta: z.string().refine(rutaArchivoCorteValida, "Ruta inválida."),
  nombre: z.string().min(1).max(200),
  pagina: z.number().int().min(1).max(500).default(1),
  unidad: z.enum(["mm", "cm", "in"]).optional(),
});

const error = (mensaje: string, status: number) => Response.json({ error: mensaje }, { status });

export async function POST(request: Request) {
  const perfil = await perfilActual();
  if (!perfil) return error("Tu sesión terminó. Recarga la página.", 401);

  const cuerpo = esquema.safeParse(await request.json().catch(() => null));
  if (!cuerpo.success) return error("Faltan datos del archivo.", 400);
  const { ruta, nombre, pagina } = cuerpo.data;
  const formato = formatoArchivoCorte(nombre);
  if (!formato) return error("Solo se pueden cargar archivos PDF o DXF.", 400);

  const supabase = await clienteServidor();
  const { data, error: e } = await supabase.storage.from(BUCKET_CORTES_ARCHIVOS).download(ruta);
  if (e || !data) return error("No se pudo leer el archivo subido.", 404);
  const bytes = new Uint8Array(await data.arrayBuffer());

  try {
    if (formato === "pdf") {
      const t = await extraerTrazosPdf(bytes, { pagina });
      const { dibujo, abiertos } = dibujoDeTrazos(t, 1, { ruta, nombre, formato }, false);
      const avisos = abiertos
        ? [`${abiertos} trazo${abiertos > 1 ? "s" : ""} abierto${abiertos > 1 ? "s" : ""} (líneas sueltas, cotas) no se cortan.`]
        : [];
      return Response.json({ dibujo, paginas: t.paginas, unidad: "mm", unidadDeclarada: true, avisos } satisfies RespuestaContorno);
    }

    const leidos = leerDxf(new TextDecoder("utf-8").decode(bytes));
    const unidad = cuerpo.data.unidad ?? leidos.unidad;
    const { dibujo } = dibujoDeTrazos(leidos, MM_POR_UNIDAD[unidad], { ruta, nombre, formato });
    return Response.json({
      dibujo,
      paginas: 1,
      unidad,
      unidadDeclarada: leidos.unidadDeclarada,
      avisos: leidos.avisos,
    } satisfies RespuestaContorno);
  } catch (x) {
    // El mensaje se toma antes de mirar si es un ErrorContorno: tiene la misma forma que Error y,
    // según la versión de TypeScript, la rama de «no es ErrorContorno» deja `x` como `never`.
    const mensaje = x instanceof Error ? x.message : null;
    if (mensaje === null) return error("No se pudo leer el archivo.", 500);
    const propio = x instanceof ErrorContorno;
    if (!propio) console.error("[cortes] contorno", x);
    return error(propio || /DXF|contorno|dibujo|detalle|tamaño|líneas/i.test(mensaje) ? mensaje : "No se pudo leer el archivo.", 422);
  }
}
