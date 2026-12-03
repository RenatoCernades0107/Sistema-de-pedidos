import "server-only";

/**
 * Llamadas de servidor a servidor a la API de la tienda del sistema
 * administrativo. La clave (`TIENDA_API_KEY`) vive solo en el servidor de la
 * tienda: el navegador habla con `/api/*` de la tienda, nunca con el sistema.
 */

const TIEMPO_MS = 12_000;

export class ErrorApi extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function base() {
  const url = process.env.TIENDA_API_URL?.trim().replace(/\/+$/, "");
  const clave = process.env.TIENDA_API_KEY?.trim();
  if (!url || !clave) throw new ErrorApi("Faltan TIENDA_API_URL o TIENDA_API_KEY.", 503);
  return { url, clave };
}

export async function llamar<T>(
  ruta: string,
  init: { method?: "GET" | "POST"; body?: unknown; revalidar?: number; tiempoMs?: number } = {},
): Promise<T> {
  const { url, clave } = base();
  const esForm = init.body instanceof FormData;
  let r: Response;
  try {
    r = await fetch(`${url}/api/tienda/v1${ruta}`, {
      method: init.method ?? "GET",
      // Con FormData, fetch pone el Content-Type (multipart con su boundary).
      headers: { "X-Tienda-Key": clave, ...(init.body && !esForm ? { "Content-Type": "application/json" } : {}) },
      body: esForm ? (init.body as FormData) : init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.tiempoMs ?? TIEMPO_MS),
      ...(init.revalidar ? { next: { revalidate: init.revalidar } } : { cache: "no-store" as const }),
    });
  } catch (e) {
    throw new ErrorApi(`El sistema no respondió (${(e as Error).name}).`, 504);
  }
  const datos = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok) throw new ErrorApi(datos?.error ?? `El sistema respondió ${r.status}.`, r.status);
  if (!datos) throw new ErrorApi("Respuesta vacía del sistema.", 502);
  return datos;
}
