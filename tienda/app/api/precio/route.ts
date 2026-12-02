import { z } from "zod";
import { servicios } from "@/lib/servicios";
import { esquemaLineas } from "@/lib/servicios/mock/comercial";
import { leerJson, limitar } from "@/lib/servidor/peticion";
import type { LineaCarrito } from "@/lib/dominio/tipos";

/**
 * Revalida precios y restricciones de las líneas del carrito en el servidor.
 * El navegador muestra precios para responder rápido, pero el que vale es este.
 */
export async function POST(req: Request) {
  const limite = limitar(req);
  if (limite) return limite;
  const cuerpo = await leerJson(req);
  if (cuerpo instanceof Response) return cuerpo;
  const parsed = z.object({ lineas: esquemaLineas }).safeParse(cuerpo);
  if (!parsed.success) return Response.json({ ok: false, error: "Líneas inválidas." }, { status: 400 });
  const lineas = await servicios.precios.revalidar(parsed.data.lineas as LineaCarrito[]);
  return Response.json({ ok: true, lineas });
}
