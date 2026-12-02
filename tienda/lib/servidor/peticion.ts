import "server-only";

/**
 * Utilidades de los route handlers: límite de tamaño, límite de frecuencia
 * (en memoria, por instancia: suficiente para la demo; en producción va en el
 * borde o en un almacén compartido) y lectura segura de JSON.
 */

const MAX_BYTES = 256 * 1024;
const VENTANA_MS = 60_000;
const MAX_POR_VENTANA = 30;
const contadores = new Map<string, { n: number; desde: number }>();

export function limitar(req: Request, { grupo = "general", max = MAX_POR_VENTANA } = {}): Response | null {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const clave = `${grupo}|${ip}`;
  const ahora = Date.now();
  const c = contadores.get(clave);
  if (!c || ahora - c.desde > VENTANA_MS) contadores.set(clave, { n: 1, desde: ahora });
  else if (++c.n > max) return Response.json({ ok: false, error: "Demasiadas solicitudes. Intenta en un minuto." }, { status: 429 });
  return null;
}

export async function leerJson(req: Request): Promise<unknown | Response> {
  const largo = Number(req.headers.get("content-length") ?? 0);
  if (largo > MAX_BYTES) return Response.json({ ok: false, error: "Solicitud demasiado grande." }, { status: 413 });
  const tipo = req.headers.get("content-type") ?? "";
  if (!tipo.includes("application/json")) return Response.json({ ok: false, error: "Se esperaba JSON." }, { status: 415 });
  try {
    const texto = await req.text();
    if (texto.length > MAX_BYTES) return Response.json({ ok: false, error: "Solicitud demasiado grande." }, { status: 413 });
    return JSON.parse(texto);
  } catch {
    return Response.json({ ok: false, error: "JSON inválido." }, { status: 400 });
  }
}
