/**
 * Plantillas de marketing y su envío por Kapso (proxy de la Cloud API de Meta).
 * Solo servidor.
 *
 * Se habla con `fetch` directo (y no con el SDK) para controlar los reintentos:
 * ante un 429 se espera lo que diga `Retry-After` y se vuelve a intentar.
 *
 *   WHATSAPP_BUSINESS_ACCOUNT_ID → la WABA (crear y listar plantillas).
 *   WHATSAPP_PHONE_NUMBER_ID     → el número que envía. Si falta, el último
 *                                  `agente_pruebas.phone_number_id` de WhatsApp.
 *
 * Solo funciona con WHATSAPP_PROVEEDOR=kapso (el valor por defecto).
 */

import { clienteServidor } from "@/lib/supabase-servidor";
import { proveedorWhatsApp } from "@/lib/agente-whatsapp/canal";
import type { EstadoPlantilla, PlantillaMarketing } from "./tipos";
import { componentesEnvio, componentesPlantilla } from "./campanas";

const BASE_META = "https://api.kapso.ai/meta/whatsapp/v24.0";
const BASE_PLATAFORMA = "https://api.kapso.ai/platform/v1";
const MAX_REINTENTOS = 4;

export const pausasKapso = {
  dormir: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
};

function claveKapso(): string {
  if (proveedorWhatsApp() !== "kapso") {
    throw new Error("Las campañas de marketing solo funcionan con Kapso (WHATSAPP_PROVEEDOR=kapso).");
  }
  const clave = process.env.KAPSO_API_KEY?.trim();
  if (!clave) throw new Error("Falta la clave de Kapso (KAPSO_API_KEY).");
  return clave;
}

function wabaId(): string {
  const id = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  if (!id) throw new Error("Falta WHATSAPP_BUSINESS_ACCOUNT_ID (la cuenta de WhatsApp Business) para las plantillas.");
  return id;
}

/** El número que envía: la variable de entorno o el último número que recibió mensajes. */
export async function phoneNumberIdMarketing(): Promise<string> {
  const env = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (env) return env;
  const supabase = await clienteServidor();
  const { data } = await supabase
    .from("agente_pruebas")
    .select("phone_number_id")
    .eq("canal", "whatsapp")
    .not("phone_number_id", "is", null)
    .order("actualizado_en", { ascending: false })
    .limit(1)
    .maybeSingle();
  const id = (data as { phone_number_id: string | null } | null)?.phone_number_id;
  if (!id) throw new Error("Falta WHATSAPP_PHONE_NUMBER_ID: no se sabe desde qué número enviar.");
  return id;
}

/** Segundos de `Retry-After` (número o fecha HTTP) en ms; 2 s si no viene. */
export function esperaReintento(cabecera: string | null, intento: number): number {
  if (cabecera) {
    const n = Number(cabecera);
    if (Number.isFinite(n) && n >= 0) return Math.min(n * 1000, 60_000);
    const fecha = Date.parse(cabecera);
    if (Number.isFinite(fecha)) return Math.min(Math.max(0, fecha - Date.now()), 60_000);
  }
  return Math.min(2000 * 2 ** intento, 30_000);
}

type Obj = Record<string, unknown>;

function mensajeError(json: unknown, status: number): string {
  const e = (json as Obj | null)?.error;
  if (e && typeof e === "object") {
    const o = e as Obj;
    const msg = [o.error_user_msg, o.message].find((x) => typeof x === "string" && x) as string | undefined;
    return `Kapso respondió ${status}${o.code ? ` (#${o.code})` : ""}: ${msg ?? "error"}`;
  }
  if (typeof e === "string") return `Kapso respondió ${status}: ${e}`;
  return `Kapso respondió ${status}`;
}

async function pedir<T = Obj>(metodo: string, url: string, cuerpo?: unknown): Promise<T> {
  const clave = claveKapso();
  for (let intento = 0; ; intento++) {
    const r = await fetch(url, {
      method: metodo,
      headers: { "X-API-Key": clave, ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 429 && intento < MAX_REINTENTOS) {
      await pausasKapso.dormir(esperaReintento(r.headers.get("retry-after"), intento));
      continue;
    }
    const json = (await r.json().catch(() => null)) as unknown;
    if (!r.ok) throw new Error(mensajeError(json, r.status));
    return json as T;
  }
}

/**
 * Sube el archivo de la cabecera a Meta (subida reanudable) desde una URL pública
 * y devuelve el `header_handle` que pide la creación de la plantilla.
 * API de plataforma de Kapso: POST /platform/v1/whatsapp/media, delivery `meta_resumable_asset`.
 */
async function handleDeCabecera(mediaUrlPublica: string): Promise<string> {
  const phoneNumberId = await phoneNumberIdMarketing();
  // Docs: body { media_ingest: { phone_number_id, source, delivery } } →
  // respuesta { data: { target: { kind: "meta_resumable_asset", handle } } }.
  const r = await pedir<Obj>("POST", `${BASE_PLATAFORMA}/whatsapp/media`, {
    media_ingest: { phone_number_id: phoneNumberId, source: mediaUrlPublica, delivery: "meta_resumable_asset" },
  });
  const datos = (r.data && typeof r.data === "object" ? r.data : r) as Obj;
  const target = (datos.target && typeof datos.target === "object" ? datos.target : {}) as Obj;
  const handle = [target.handle, datos.handle, datos.header_handle].find((x) => typeof x === "string" && x);
  if (typeof handle !== "string") throw new Error("Kapso no devolvió el identificador del archivo de la cabecera.");
  return handle;
}

/** Estado de Meta → el nuestro. */
export function estadoDeMeta(status: unknown): EstadoPlantilla {
  const s = typeof status === "string" ? status.toUpperCase() : "";
  if (s === "APPROVED") return "APPROVED";
  if (s === "REJECTED" || s === "DISABLED" || s === "PAUSED") return "REJECTED";
  return "PENDING";
}

export async function crearPlantillaEnKapso(
  p: PlantillaMarketing,
  mediaUrlPublica: string | null,
): Promise<{ id: string; estado: EstadoPlantilla }> {
  claveKapso();
  const waba = wabaId();
  let handle: string | null = null;
  if (p.headerTipo !== "NONE") {
    if (!mediaUrlPublica) throw new Error("La plantilla necesita el archivo de la cabecera.");
    handle = await handleDeCabecera(mediaUrlPublica);
  }
  const r = await pedir<Obj>("POST", `${BASE_META}/${waba}/message_templates`, {
    name: p.nombre,
    language: p.idioma,
    category: "MARKETING",
    parameter_format: "NAMED",
    components: componentesPlantilla(p, handle),
  });
  const id = typeof r.id === "string" ? r.id : String(r.id ?? "");
  if (!id) throw new Error("Kapso no devolvió el ID de la plantilla.");
  return { id, estado: estadoDeMeta(r.status) };
}

export async function listarPlantillasKapso(): Promise<
  { nombre: string; id: string; estado: EstadoPlantilla; motivo: string | null }[]
> {
  claveKapso();
  const waba = wabaId();
  const salida: { nombre: string; id: string; estado: EstadoPlantilla; motivo: string | null }[] = [];
  let despues: string | null = null;
  for (let pagina = 0; pagina < 20; pagina++) {
    const qs = new URLSearchParams({ limit: "100", fields: "id,name,status,rejected_reason,language" });
    if (despues) qs.set("after", despues);
    const r = await pedir<Obj>("GET", `${BASE_META}/${waba}/message_templates?${qs}`);
    for (const t of Array.isArray(r.data) ? (r.data as Obj[]) : []) {
      if (typeof t.name !== "string") continue;
      const motivo = typeof t.rejected_reason === "string" && t.rejected_reason !== "NONE" ? t.rejected_reason : null;
      salida.push({ nombre: t.name, id: String(t.id ?? ""), estado: estadoDeMeta(t.status), motivo });
    }
    const cursores = ((r.paging as Obj | undefined)?.cursors ?? {}) as Obj;
    const siguiente = (r.paging as Obj | undefined)?.next;
    if (!siguiente || typeof cursores.after !== "string") break;
    despues = cursores.after;
  }
  return salida;
}

export async function enviarPlantillaKapso({
  telefono,
  plantilla,
  nombreContacto,
  mediaLink,
}: {
  telefono: string;
  plantilla: Pick<PlantillaMarketing, "nombre" | "idioma" | "headerTipo">;
  nombreContacto: string;
  mediaLink: string | null;
}): Promise<{ wamid: string }> {
  claveKapso();
  const phoneNumberId = await phoneNumberIdMarketing();
  const r = await pedir<Obj>("POST", `${BASE_META}/${phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: telefono,
    type: "template",
    template: {
      name: plantilla.nombre,
      language: { code: plantilla.idioma },
      components: componentesEnvio(plantilla.headerTipo, nombreContacto, mediaLink),
    },
  });
  const mensajes = Array.isArray(r.messages) ? (r.messages as Obj[]) : [];
  const wamid = mensajes[0]?.id;
  if (typeof wamid !== "string" || !wamid) throw new Error("Kapso no devolvió el ID del mensaje.");
  return { wamid };
}
