import { z } from "zod";
import { servicios } from "@/lib/servicios";
import { leerJson, limitar } from "@/lib/servidor/peticion";

/**
 * Cotiza un corte láser con el cálculo del sistema administrativo. El navegador
 * llama aquí; esta ruta llama al sistema con la clave de la tienda. Solo con
 * `TIENDA_FUENTE_DATOS=api` (con datos de demostración el editor calcula solo).
 */

const medida = z.number().finite().positive().max(10_000);
const esquema = z.object({
  material: z.string().min(1).max(80),
  espesor: z.number().finite().positive().max(100),
  color: z.string().min(1).max(120),
  piezas: z
    .array(
      z.object({
        ancho: medida,
        alto: medida,
        cantidad: z.number().int().min(1).max(5000),
        perimetroMm: z.number().finite().positive().max(1_000_000).optional(),
        inicios: z.number().int().min(1).max(500).optional(),
      }),
    )
    .min(1)
    .max(50),
});

export async function POST(req: Request) {
  const cortes = servicios.cortes;
  if (!cortes) return Response.json({ ok: false, problema: "Cotización en línea no disponible." }, { status: 404 });
  // El editor cotiza mientras se escribe (con retardo): más margen que el resto.
  const limite = limitar(req, { grupo: "cotizar", max: 120 });
  if (limite) return limite;
  const cuerpo = await leerJson(req);
  if (cuerpo instanceof Response) return cuerpo;
  const datos = esquema.safeParse(cuerpo);
  if (!datos.success) return Response.json({ ok: false, problema: "Medidas no válidas." }, { status: 400 });
  try {
    return Response.json(await cortes.cotizar(datos.data));
  } catch (e) {
    console.error("[tienda] cotizar corte:", (e as Error).message);
    return Response.json({ ok: false, problema: "No pudimos calcular el precio ahora. Intenta en unos segundos." }, { status: 502 });
  }
}
