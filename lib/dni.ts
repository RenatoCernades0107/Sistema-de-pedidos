/**
 * Consulta de DNI en Decolecta (apis.net.pe, datos públicos de RENIEC): solo
 * nombres y apellidos. Solo se llama desde el servidor, con el token en
 * `DECOLECTA_TOKEN`: el navegador pregunta a `/api/clientes/dni/{dni}`.
 */

export interface RespuestaDni {
  dni: string;
  nombre: string;
}

export class ErrorDni extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const URL_BASE = "https://api.decolecta.com/v1/reniec/dni";
const TIEMPO_MAXIMO_MS = 8000;

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** El nombre completo, venga entero o repartido en nombres y apellidos. */
function nombreDe(j: Record<string, unknown>): string {
  return (
    texto(j.full_name) ||
    [j.first_last_name, j.second_last_name, j.first_name].map(texto).filter(Boolean).join(" ")
  );
}

/** Pregunta por el DNI. Lanza `ErrorDni` con un mensaje apto para mostrar. */
export async function consultarDni(dni: string): Promise<RespuestaDni> {
  const token = process.env.DECOLECTA_TOKEN?.trim();
  if (!token) throw new ErrorDni("La consulta de DNI no está configurada. Completa los datos a mano.", 503);

  let r: Response;
  try {
    r = await fetch(`${URL_BASE}?numero=${encodeURIComponent(dni)}`, {
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
  } catch {
    throw new ErrorDni("No se pudo consultar el DNI ahora. Completa los datos a mano.", 502);
  }
  if (r.status === 404 || r.status === 422) throw new ErrorDni("No se encontró ese DNI en RENIEC.", 404);
  if (!r.ok) {
    console.error("[dni] Decolecta respondió", r.status);
    throw new ErrorDni("El servicio de consulta de DNI no respondió. Completa los datos a mano.", 502);
  }

  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  const nombre = j ? nombreDe(j) : "";
  if (!j || !nombre) throw new ErrorDni("La consulta de DNI devolvió una respuesta inesperada.", 502);
  return { dni: texto(j.document_number) || dni, nombre };
}
