/**
 * Lo común de `POST /api/tienda/v1/cotizaciones` y `/pedidos`: clave de la
 * tienda, interruptor `TIENDA_ESCRITURA` y validación de la entrada.
 */

import type { z } from "zod";
import { registrarDesdeTienda, type CotizacionTienda } from "./escritura";
import { exigirTienda } from "./servidor";

/** Hasta que Administración lo active, la tienda no escribe en el sistema. */
export const escrituraActiva = () => process.env.TIENDA_ESCRITURA?.trim() === "1";

export async function atenderEscritura(
  request: Request,
  tipo: "cotizacion" | "pedido",
  esquema: z.ZodType<CotizacionTienda>,
): Promise<Response> {
  const cerrada = exigirTienda(request);
  if (cerrada) return cerrada;
  if (!escrituraActiva()) {
    return Response.json({ error: "La tienda todavía no registra pedidos ni cotizaciones en el sistema." }, { status: 403 });
  }

  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return Response.json({ error: "JSON inválido." }, { status: 400 });
  }
  const datos = esquema.safeParse(cuerpo);
  if (!datos.success) {
    return Response.json({ error: "Datos inválidos.", detalles: datos.error.issues.map((i) => i.path.join(".")) }, { status: 400 });
  }

  const r = await registrarDesdeTienda(tipo, datos.data);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status });
  return Response.json({ ok: true, [tipo]: r.dato }, { status: 201 });
}
