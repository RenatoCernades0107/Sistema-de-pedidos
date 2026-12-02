/**
 * Nombre de una persona a partir de su DNI (openruc.com / RENIEC), para autocompletar
 * el formulario de "Nuevo cliente". Siempre JSON, también en los errores.
 */

import type { NextRequest } from "next/server";
import { perfilConCotizaciones } from "@/lib/sesion";
import { soloDigitos } from "@/lib/busqueda-inteligente";
import { consultarDni, ErrorDni } from "@/lib/dni";

const error = (mensaje: string, status: number) => Response.json({ error: mensaje }, { status });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ dni: string }> }) {
  if (!(await perfilConCotizaciones())) return error("Tu sesión no puede consultar DNI. Recarga la página.", 401);

  const dni = soloDigitos((await params).dni);
  if (dni.length !== 8) return error("Ese DNI no es válido: debe tener 8 dígitos.", 400);

  try {
    return Response.json(await consultarDni(dni));
  } catch (e) {
    if (e instanceof ErrorDni) return error(e.message, e.status);
    console.error("[dni] consulta", e);
    return error("La consulta de DNI falló. Completa los datos a mano.", 500);
  }
}
