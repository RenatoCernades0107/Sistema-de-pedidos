/**
 * Los dibujos 3D que acompañan a una cotización pública (el PDF que recibe el
 * cliente): por cada producto terminado que sale de un diseño CAD, el enlace
 * `/ver-diseno/<token>` y la foto del modelo.
 *
 * El PDF se pide sin sesión, y el cliente no puede leer `cad_*`, así que se lee
 * con la clave de servicio, solo por el token de la cotización y solo lo que el
 * PDF muestra. El enlace existe si alguien de la tienda ya abrió el modelo en la
 * cotización (`prepararEnlaceDiseno`); si no, esa línea sale sin 3D.
 */

import type { Vista3dPdf } from "@/lib/pdf-cotizacion";
import { urlMiniatura } from "@/lib/cad/miniatura-url";
import { servicio } from "@/lib/tienda/servidor";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESPERA_FOTO_MS = 4000;

async function descargarFoto(ruta: string | null): Promise<Uint8Array | null> {
  const url = urlMiniatura(ruta);
  if (!url) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ESPERA_FOTO_MS) });
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    return null;
  }
}

export async function vistas3dDeCotizacion(tokenCotizacion: string, origen: string): Promise<Record<number, Vista3dPdf>> {
  if (!UUID.test(tokenCotizacion)) return {};
  const db = servicio();
  const { data: cot } = await db.from("cotizaciones").select("id").eq("token_publico", tokenCotizacion).maybeSingle();
  if (!cot) return {};
  const { data: lineas } = await db
    .from("cotizacion_productos")
    .select("posicion, cad_diseno_versiones ( diseno_id, version, miniatura_path )")
    .eq("cotizacion_id", cot.id)
    .eq("tipo", "terminado")
    .not("diseno_version_id", "is", null);

  const conDiseno = (lineas ?? []).flatMap((l) => {
    const v = Array.isArray(l.cad_diseno_versiones) ? l.cad_diseno_versiones[0] : l.cad_diseno_versiones;
    return v ? [{ posicion: l.posicion, ...v }] : [];
  });
  if (!conDiseno.length) return {};

  const { data: enlaces } = await db
    .from("cad_enlaces_publicos")
    .select("token, diseno_id, version")
    .in("diseno_id", [...new Set(conDiseno.map((l) => l.diseno_id))]);

  const salida: Record<number, Vista3dPdf> = {};
  await Promise.all(
    conDiseno.map(async (l) => {
      const enlace = enlaces?.find((e) => e.diseno_id === l.diseno_id && e.version === l.version);
      if (!enlace) return;
      salida[l.posicion] = {
        url: new URL(`/ver-diseno/${enlace.token}`, origen).href,
        imagenPng: await descargarFoto(l.miniatura_path),
      };
    }),
  );
  return salida;
}
