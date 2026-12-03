/**
 * El backend de la tienda online, del lado del sistema (`/api/tienda/v1`).
 *
 * La tienda no tiene usuarios del sistema: llega de servidor a servidor con la
 * cabecera `X-Tienda-Key` (= `TIENDA_API_KEY`). Como no hay sesión, se lee con
 * la clave de servicio de Supabase, que se salta la RLS; por eso aquí solo hay
 * `select` de columnas concretas, y lo que sale pasa por `publico.ts`.
 *
 * Odoo, solo lectura: precios por código y stock libre. Nada de esto crea ni
 * cambia registros (por eso no se usa `odooDeAlmacen`, que crea el almacén en
 * Odoo si falta: aquí, un almacén sin ubicación simplemente no suma stock).
 */

import { timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../supabase-tipos";
import { leerConfigCortes, type ConfigCortes } from "../cortes/config";
import type { GrupoPlancha } from "../cortes/catalogo";
import { productosPorCodigo } from "../odoo/catalogos";
import { stockPorAlmacen } from "../odoo/almacenes";
import { aMaterialPublico, type MaterialPublico } from "./publico";

/* ── Acceso ───────────────────────────────────────────────────────────────── */

/** `null` si la petición puede pasar; si no, la respuesta que corresponde. */
export function exigirTienda(request: Request): Response | null {
  const secreto = process.env.TIENDA_API_KEY?.trim();
  if (!secreto) return Response.json({ error: "La API de la tienda no está configurada." }, { status: 503 });
  const recibido = Buffer.from(request.headers.get("x-tienda-key") ?? "");
  const esperado = Buffer.from(secreto);
  if (recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) {
    return Response.json({ error: "No autorizado." }, { status: 401 });
  }
  return null;
}

let cliente: SupabaseClient<Database> | null = null;

/**
 * Cliente de servicio. Aquí solo se lee; las escrituras de la tienda están en
 * `escritura.ts` y pasan por las mismas funciones que usa el personal.
 */
export function servicio(): SupabaseClient<Database> {
  if (cliente) return cliente;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!clave) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY.");
  cliente = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, clave, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cliente;
}

/* ── Lecturas ─────────────────────────────────────────────────────────────── */

interface FilaGrupoTienda {
  id: string;
  material: string;
  variante: string;
  detalle: string;
  espesor_mm: number;
  rotable: boolean;
  laser: boolean;
  formatos_plancha: { id: string; codigo_odoo: string; ancho_cm: number; largo_cm: number; activo: boolean }[];
}

/**
 * Los grupos marcados para la tienda (`publicar_en_tienda`), con sus formatos.
 * Si la base aún no tiene la migración `20270104000100`, no hay nada publicado.
 */
export async function gruposPublicados(): Promise<GrupoPlancha[]> {
  const { data, error } = await servicio()
    .from("grupos_plancha")
    .select("id, material, variante, detalle, espesor_mm, rotable, laser, formatos_plancha ( id, codigo_odoo, ancho_cm, largo_cm, activo )")
    .eq("publicar_en_tienda", true)
    .order("material")
    .order("variante")
    .order("detalle")
    .order("espesor_mm");
  if (error?.code === "42703") {
    console.warn("[tienda] La base no tiene las columnas de la tienda (falta la migración 20270104000100): catálogo vacío.");
    return [];
  }
  if (error) throw new Error(`No se pudo leer el catálogo: ${error.message}`);
  return ((data ?? []) as unknown as FilaGrupoTienda[]).map((g) => ({
    id: g.id,
    material: g.material,
    variante: g.variante,
    detalle: g.detalle,
    espesorMm: Number(g.espesor_mm),
    rotable: g.rotable,
    sobrantesActivo: false,
    laser: g.laser,
    publicarEnTienda: true,
    formatos: (g.formatos_plancha ?? [])
      .map((f) => ({
        id: f.id,
        codigo: f.codigo_odoo,
        anchoCm: Number(f.ancho_cm),
        largoCm: Number(f.largo_cm),
        porVerificar: false,
        nota: null,
        activo: f.activo,
      }))
      .sort((a, b) => a.anchoCm * a.largoCm - b.anchoCm * b.largoCm),
  }));
}

export async function grupoPublicado(id: string): Promise<GrupoPlancha | null> {
  return (await gruposPublicados()).find((g) => g.id === id) ?? null;
}

/** La configuración de cortes que usa el sistema (con sus defectos). */
export async function configCortes(): Promise<ConfigCortes> {
  const { data } = await servicio().from("configuracion").select("valor").eq("clave", "cortes").maybeSingle();
  return leerConfigCortes(data?.valor ?? null);
}

/** Precio de venta de Odoo por código de formato. */
export async function preciosDe(grupos: GrupoPlancha[]) {
  const codigos = grupos.flatMap((g) => g.formatos.filter((f) => f.activo).map((f) => f.codigo));
  const productos = await productosPorCodigo(codigos);
  return new Map([...productos].map(([codigo, p]) => [codigo, { precio: p.precio, productoId: p.id }]));
}

/**
 * Stock libre (`free_qty`) sumado entre la tienda y el taller, que es lo que la
 * tienda online puede vender sin traer de un depósito.
 */
export async function stockLibre(productoIds: number[]): Promise<Map<number, number>> {
  const { data, error } = await servicio()
    .from("almacenes")
    .select("id, tipo, activo, odoo_ubicacion_id")
    .in("tipo", ["tienda", "taller"])
    .eq("activo", true);
  if (error) throw new Error(`No se pudieron leer los almacenes: ${error.message}`);
  const ubicaciones = (data ?? [])
    .filter((a) => a.odoo_ubicacion_id)
    .map((a) => ({ almacenId: a.id, ubicacionId: a.odoo_ubicacion_id! }));
  const salida = new Map<number, number>();
  if (!ubicaciones.length) return salida;
  const stock = await stockPorAlmacen(productoIds, ubicaciones, { libre: true });
  for (const [id, s] of stock) {
    salida.set(id, ubicaciones.reduce((t, u) => t + (s.porAlmacen[u.almacenId] ?? 0), 0));
  }
  return salida;
}

/** El catálogo público: grupos publicados con precio y disponibilidad. */
export async function catalogoPublico(): Promise<MaterialPublico[]> {
  const grupos = await gruposPublicados();
  if (!grupos.length) {
    console.info("[tienda] Catálogo vacío: ningún grupo marcado \"En tienda online\".");
    return [];
  }
  const precios = await preciosDe(grupos);
  let stock = new Map<number, number>();
  try {
    stock = await stockLibre([...precios.values()].map((p) => p.productoId));
  } catch {
    // Sin stock no se cae el catálogo: la disponibilidad queda "desconocida".
  }
  const publicos = grupos.map((g) => aMaterialPublico(g, precios, stock)).filter((m): m is MaterialPublico => m !== null);
  // Solo cuentas, sin nombres ni precios: para saber por qué falta algo en la tienda.
  console.info(
    `[tienda] Catálogo: ${grupos.length} grupos marcados, ${publicos.length} con precio en Odoo, ${publicos.filter((m) => m.laser).length} con láser.`,
  );
  return publicos;
}
