/**
 * Anota en el log del servidor lo que falló en una pantalla (lib/errores-vista.ts).
 * Pide sesión (`proxy.ts`): lo que falle sin ella no se anota.
 */

import { leerErrorDeVista } from "@/lib/errores-vista";

export async function POST(request: Request) {
  const informe = leerErrorDeVista(await request.json().catch(() => null));
  if (informe) console.error("[vista]", JSON.stringify(informe));
  return new Response(null, { status: 204 });
}
