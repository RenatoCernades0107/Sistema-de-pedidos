/**
 * Consulta de DNI en openruc.com (datos de RENIEC). Solo se llama desde el
 * servidor: el navegador pregunta a `/api/clientes/dni/{dni}`.
 */

export interface RespuestaDni {
  dni: string;
  nombre: string;
  source: string;
}

export class ErrorDni extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const URL_BASE = "https://openruc.com/api/dni";
const TIEMPO_MAXIMO_MS = 8000;

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** El nombre completo, venga entero o repartido en nombres y apellidos. */
function nombreDe(j: Record<string, unknown>): string {
  const entero = texto(j.nombre_completo) || texto(j.nombre) || texto(j.razon_social);
  if (entero) return entero;
  return [j.apellido_paterno, j.apellido_materno, j.nombres]
    .map(texto)
    .filter(Boolean)
    .join(" ");
}

/** Pregunta por el DNI. Lanza `ErrorDni` con un mensaje apto para mostrar. */
export async function consultarDni(dni: string): Promise<RespuestaDni> {
  let r: Response;
  try {
    r = await fetch(`${URL_BASE}/${encodeURIComponent(dni)}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
  } catch {
    throw new ErrorDni("No se pudo consultar el DNI ahora. Completa los datos a mano.", 502);
  }
  if (r.status === 404) throw new ErrorDni("No se encontró ese DNI en RENIEC.", 404);
  if (!r.ok) throw new ErrorDni("El servicio de consulta de DNI no respondió. Completa los datos a mano.", 502);

  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  const nombre = j ? nombreDe(j) : "";
  if (!j || !nombre) throw new ErrorDni("La consulta de DNI devolvió una respuesta inesperada.", 502);
  return { dni: texto(j.dni) || dni, nombre, source: texto(j.source) };
}
