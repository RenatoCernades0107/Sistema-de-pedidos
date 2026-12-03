/**
 * Consulta de RUC (datos de SUNAT) en Decolecta, con openruc.com de respaldo.
 * Solo se llama desde el servidor: el navegador pregunta a `/api/clientes/ruc/{ruc}`.
 */

export interface RespuestaRuc {
  ruc: string;
  razon_social: string;
  estado: string;
  condicion: string;
  direccion: string;
  ubigeo: string;
  source: string;
  as_of: string;
}

export class ErrorRuc extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const URL_DECOLECTA = "https://api.decolecta.com/v1/sunat/ruc";
const URL_OPENRUC = "https://openruc.com/api/ruc";
const TIEMPO_MAXIMO_MS = 8000;

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const NO_RESPONDIO = "El servicio de consulta de RUC no respondió. Completa los datos a mano.";

async function pedir(url: string, headers: Record<string, string>): Promise<Response> {
  try {
    return await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
  } catch {
    throw new ErrorRuc("No se pudo consultar el RUC ahora. Completa los datos a mano.", 502);
  }
}

/** Decolecta (apis.net.pe), con el mismo `DECOLECTA_TOKEN` que la consulta de DNI. */
async function deDecolecta(ruc: string, token: string): Promise<RespuestaRuc> {
  const r = await pedir(`${URL_DECOLECTA}?numero=${encodeURIComponent(ruc)}`, { Authorization: `Bearer ${token}` });
  if (r.status === 404 || r.status === 422) throw new ErrorRuc("No se encontró ese RUC en SUNAT.", 404);
  if (!r.ok) {
    console.error("[ruc] Decolecta respondió", r.status);
    throw new ErrorRuc(NO_RESPONDIO, 502);
  }
  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  const razon = texto(j?.razon_social);
  if (!j || !razon) throw new ErrorRuc("La consulta de RUC devolvió una respuesta inesperada.", 502);
  return {
    ruc: texto(j.numero_documento) || ruc,
    razon_social: razon,
    estado: texto(j.estado),
    condicion: texto(j.condicion),
    direccion: texto(j.direccion),
    ubigeo: texto(j.ubigeo),
    source: "SUNAT (Decolecta)",
    as_of: "",
  };
}

/** openruc.com: gratuito y sin token, pero a veces pausa las consultas. */
async function deOpenruc(ruc: string): Promise<RespuestaRuc> {
  const r = await pedir(`${URL_OPENRUC}/${encodeURIComponent(ruc)}`, {});
  if (r.status === 404) throw new ErrorRuc("No se encontró ese RUC en SUNAT.", 404);
  if (!r.ok) {
    console.error("[ruc] openruc respondió", r.status);
    throw new ErrorRuc(NO_RESPONDIO, 502);
  }

  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  const razon = texto(j?.razon_social);
  if (!j || !razon) throw new ErrorRuc("La consulta de RUC devolvió una respuesta inesperada.", 502);
  return {
    ruc: texto(j.ruc) || ruc,
    razon_social: razon,
    estado: texto(j.estado),
    condicion: texto(j.condicion),
    direccion: texto(j.direccion),
    ubigeo: texto(j.ubigeo),
    source: texto(j.source),
    as_of: texto(j.as_of),
  };
}

/**
 * Pregunta por el RUC: primero a Decolecta si hay `DECOLECTA_TOKEN`, y si falla
 * (salvo un "no encontrado") a openruc. Lanza `ErrorRuc` con un mensaje apto para mostrar.
 */
export async function consultarRuc(ruc: string): Promise<RespuestaRuc> {
  const token = process.env.DECOLECTA_TOKEN?.trim();
  if (token) {
    try {
      return await deDecolecta(ruc, token);
    } catch (e) {
      if (e instanceof ErrorRuc && e.status === 404) throw e;
    }
  }
  return deOpenruc(ruc);
}

/** `true` si SUNAT lo da por activo y habido; si no, conviene avisar. */
export const rucEnRegla = (r: Pick<RespuestaRuc, "estado" | "condicion">) =>
  r.estado.toUpperCase() === "ACTIVO" && r.condicion.toUpperCase() === "HABIDO";
