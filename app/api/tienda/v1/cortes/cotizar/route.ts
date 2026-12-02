/**
 * Cotiza un corte láser para la tienda online con el MISMO cálculo que el
 * sistema (`compararFormatos` → `calcularCorte`): optimizador, cobro por
 * fracciones, tarifa del láser de Configuración y precio de las planchas en
 * Odoo. Devuelve el mejor formato según la política de sugerencia. Solo para el
 * servidor de la tienda (`X-Tienda-Key`). No guarda nada.
 */

import { z } from "zod";
import { compararFormatos, MAX_PIEZAS } from "@/lib/cortes/calcular";
import { aCotizacionPublica } from "@/lib/tienda/publico";
import { configCortes, exigirTienda, grupoPublicado, preciosDe } from "@/lib/tienda/servidor";

export const dynamic = "force-dynamic";

const medida = z.number().finite().positive().max(10_000);
const esquema = z.object({
  grupoId: z.uuid(),
  piezas: z
    .array(
      z.object({
        ancho: medida,
        alto: medida,
        cantidad: z.number().int().min(1).max(MAX_PIEZAS),
        perimetroMm: z.number().finite().positive().max(1_000_000).optional(),
        inicios: z.number().int().min(1).max(500).optional(),
      }),
    )
    .min(1)
    .max(50),
});

export async function POST(request: Request) {
  const cerrada = exigirTienda(request);
  if (cerrada) return cerrada;

  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return Response.json({ error: "JSON inválido." }, { status: 400 });
  }
  const datos = esquema.safeParse(cuerpo);
  if (!datos.success) return Response.json({ error: "Datos inválidos.", detalles: datos.error.issues.map((i) => i.path.join(".")) }, { status: 400 });
  const { grupoId, piezas } = datos.data;

  try {
    const grupo = await grupoPublicado(grupoId);
    if (!grupo) return Response.json({ error: "Ese material no está disponible en la tienda." }, { status: 404 });
    if (!grupo.laser) return Response.json({ error: "Ese material no se corta con láser." }, { status: 422 });

    const [config, precios] = await Promise.all([configCortes(), preciosDe([grupo])]);
    const formatos = grupo.formatos
      .filter((f) => f.activo && precios.has(f.codigo))
      .map((f) => ({ codigo: f.codigo, ancho: f.anchoCm, alto: f.largoCm, precio: precios.get(f.codigo)!.precio }));
    if (!formatos.length) return Response.json({ error: "Ese material no tiene precio en este momento." }, { status: 503 });

    const entrada = { piezas, espesorMm: grupo.espesorMm, modalidad: "laser" as const, rotable: grupo.rotable };
    const [mejor] = compararFormatos(entrada, formatos, config);
    if (!mejor || mejor.problema) {
      return Response.json({ ok: false, problema: mejor?.problema ?? "No se pudo calcular el corte." }, { status: 200 });
    }
    return Response.json({ ok: true, cotizacion: aCotizacionPublica(mejor) });
  } catch (e) {
    console.error("[tienda] cotizar:", e);
    return Response.json({ error: "No se pudo cotizar el corte." }, { status: 502 });
  }
}
