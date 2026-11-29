/**
 * La rotación de inventario del lado del servidor: pasar de Odoo a las tablas
 * `rotacion_productos` y `rotacion_mensual`, y leerlas para Métricas > Productos.
 *
 * El histórico no se pide a Odoo cada vez que alguien abre la vista: se guarda y se
 * rehace desde ahí.
 *   - La primera vez (o con `completo`) se trae todo el historial: `HISTORIAL_MESES`.
 *   - Después solo se recalculan los últimos `MESES_RECALCULO`: un mes cerrado casi
 *     no cambia, salvo por una devolución o un reembolso tardío, y con dos meses de
 *     margen esos se recogen.
 *   - El stock de cierre de cada mes se rehace siempre hacia atrás desde el de hoy,
 *     para que un cambio reciente no deje desfasado lo antiguo.
 *
 * Lo corre el cron diario (`/api/cron/rotacion`, con la clave de servicio) o el botón
 * "Actualizar" de la vista (con la sesión de Administración, que la RLS permite).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { hoy } from "./fecha";
import { cargarCatalogoPlanchas } from "./cortes-servidor";
import { colorDe, medidaDe } from "./cortes/catalogo";
import { productosPorCodigo } from "./odoo/catalogos";
import { costosPorId } from "./odoo/productos";
import { movimientosExternos, stockTotalPorId } from "./odoo/rotacion";
import { ErrorOdoo, ODOO_NO_CONFIGURADO, odooConfigurado } from "./odoo/rpc";
import {
  flujoVacio,
  inicioDeMesEnOdoo,
  mesesEntre,
  primerDiaDeMes,
  reconstruirStock,
  resumirMovimientos,
  sumarMeses,
  type FilaMes,
  type ProductoRotacion,
} from "./rotacion";
import { clienteServidor } from "./supabase-servidor";
import type { Database } from "./supabase-tipos";

export const HISTORIAL_MESES = 12;
export const MESES_RECALCULO = 2;

type Cliente = SupabaseClient<Database>;

export type ResultadoSincronizacion =
  | { ok: true; productos: number; meses: number; completo: boolean; sinOdoo: string[] }
  | { ok: false; error: string };

/** Todas las filas de una consulta: Supabase corta en 1000 por petición. */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde, desde + 999);
    if (error) throw new Error(error.message);
    filas.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return filas;
}

async function porLotes<T>(filas: T[], escribir: (lote: T[]) => PromiseLike<{ error: { message: string } | null }>) {
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await escribir(filas.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
}

/** Los códigos de Odoo del catálogo del almacén: los formatos de plancha y los accesorios activos. */
async function codigosDelAlmacen(supabase: Cliente): Promise<Map<string, "plancha" | "accesorio">> {
  const [formatos, accesorios] = await Promise.all([
    supabase.from("formatos_plancha").select("codigo_odoo").eq("activo", true),
    supabase.from("accesorios").select("codigo_odoo").eq("activo", true),
  ]);
  if (formatos.error) throw new Error(formatos.error.message);
  if (accesorios.error) throw new Error(accesorios.error.message);
  const mapa = new Map<string, "plancha" | "accesorio">();
  for (const f of formatos.data ?? []) mapa.set(f.codigo_odoo, "plancha");
  for (const a of accesorios.data ?? []) mapa.set(a.codigo_odoo, "accesorio");
  return mapa;
}

/**
 * Trae de Odoo lo que falta y lo guarda. `supabase` es el cliente de quien lo pide:
 * el de la sesión de Administración, o el de servicio en el cron.
 */
export async function sincronizarRotacion(supabase: Cliente, opciones: { completo?: boolean } = {}): Promise<ResultadoSincronizacion> {
  if (!odooConfigurado()) return { ok: false, error: ODOO_NO_CONFIGURADO };
  try {
    const codigos = await codigosDelAlmacen(supabase);
    const productos = await productosPorCodigo([...codigos.keys()]);
    const sinOdoo = [...codigos.keys()].filter((c) => !productos.has(c));
    const ids = [...productos.values()].map((p) => p.id);

    const hayHistorial = (await supabase.from("rotacion_mensual").select("codigo", { head: true, count: "exact" })).count ?? 0;
    const completo = !!opciones.completo || hayHistorial === 0;
    const mesActual = primerDiaDeMes(hoy());
    const desdeMes = sumarMeses(mesActual, -((completo ? HISTORIAL_MESES : MESES_RECALCULO) - 1));

    const [stock, costos, movs] = await Promise.all([
      stockTotalPorId(ids),
      costosPorId(ids),
      movimientosExternos(ids, inicioDeMesEnOdoo(desdeMes), inicioDeMesEnOdoo(sumarMeses(mesActual, 1))),
    ]);
    const resumen = resumirMovimientos(movs);

    const ahora = new Date().toISOString();
    const filasProducto = [...productos.values()].flatMap((p) => {
      const codigo = p.codigo;
      const tipo = codigo ? codigos.get(codigo) : undefined;
      if (!codigo || !tipo) return [];
      return [
        {
          codigo,
          odoo_producto_id: p.id,
          nombre: p.nombre,
          tipo,
          unidad: p.unidad,
          costo: costos.get(p.id) ?? null,
          stock_actual: stock.get(p.id) ?? 0,
          actualizado_en: ahora,
        },
      ];
    });
    await porLotes(filasProducto, (lote) => supabase.from("rotacion_productos").upsert(lote));

    // Los meses de antes de la ventana se conservan tal cual; los de la ventana se rehacen.
    const guardados = await todas((d, h) =>
      supabase.from("rotacion_mensual").select("codigo, mes, ventas, produccion, ajustes, compras, ventas_n, ventas_max").lt("mes", desdeMes).order("codigo").order("mes").range(d, h),
    );
    const previos = new Map<string, (typeof guardados)[number][]>();
    for (const f of guardados) previos.set(f.codigo, [...(previos.get(f.codigo) ?? []), f]);

    const mesesVentana = mesesEntre(desdeMes, mesActual);
    const filasMes = filasProducto.flatMap((p) => {
      const flujo = resumen.get(p.odoo_producto_id);
      const nuevas = mesesVentana.map((mes) => ({ mes, ...(flujo?.get(mes) ?? flujoVacio()) }));
      const antes = (previos.get(p.codigo) ?? []).map((f) => ({ ...f, ventasN: f.ventas_n, ventasMax: f.ventas_max }));
      return reconstruirStock([...antes, ...nuevas], p.stock_actual, mesActual).map((f) => ({
        codigo: p.codigo,
        mes: f.mes,
        ventas: f.ventas,
        produccion: f.produccion,
        ajustes: f.ajustes,
        compras: f.compras,
        ventas_n: f.ventasN,
        ventas_max: f.ventasMax,
        stock_fin: f.stockFin,
        calculado_en: ahora,
      }));
    });
    await porLotes(filasMes, (lote) => supabase.from("rotacion_mensual").upsert(lote));

    return { ok: true, productos: filasProducto.length, meses: mesesVentana.length, completo, sinOdoo };
  } catch (e) {
    if (e instanceof ErrorOdoo) return { ok: false, error: e.message };
    console.error("[rotacion]", e);
    return { ok: false, error: e instanceof Error ? `No se pudo actualizar la rotación: ${e.message}` : "No se pudo actualizar la rotación." };
  }
}

/* ── Lectura ── */

export interface DatosRotacion {
  productos: ProductoRotacion[];
  mensual: Record<string, FilaMes[]>;
  /** Cuándo se sincronizó por última vez. Null: nunca. */
  actualizadoEn: string | null;
}

/** Lo guardado, para la vista. Solo lo lee Administración (la RLS lo exige). */
export async function cargarRotacion(): Promise<DatosRotacion> {
  const supabase = await clienteServidor();
  const [productos, mensual] = await Promise.all([
    todas((d, h) => supabase.from("rotacion_productos").select("*").order("codigo").range(d, h)),
    todas((d, h) => supabase.from("rotacion_mensual").select("*").order("codigo").order("mes").range(d, h)),
  ]);
  const porProducto: Record<string, FilaMes[]> = {};
  for (const f of mensual) {
    (porProducto[f.codigo] ??= []).push({
      mes: f.mes,
      ventas: f.ventas,
      produccion: f.produccion,
      ajustes: f.ajustes,
      compras: f.compras,
      ventasN: f.ventas_n,
      ventasMax: f.ventas_max,
      stockFin: f.stock_fin,
    });
  }
  // Material, color, espesor y formato salen del catálogo de planchas, por el código de Odoo.
  const atributos = new Map<string, Pick<ProductoRotacion, "material" | "color" | "espesorMm" | "formato">>();
  try {
    for (const g of await cargarCatalogoPlanchas()) {
      for (const f of g.formatos) {
        atributos.set(f.codigo, { material: g.material, color: colorDe(g), espesorMm: g.espesorMm, formato: medidaDe(f) });
      }
    }
  } catch {
    // Sin catálogo la vista funciona igual, solo sin esos filtros.
  }
  return {
    productos: productos.map((p) => ({
      codigo: p.codigo,
      nombre: p.nombre,
      tipo: p.tipo === "accesorio" ? "accesorio" : "plancha",
      unidad: p.unidad,
      costo: p.costo,
      stockActual: p.stock_actual,
      ...atributos.get(p.codigo),
    })),
    mensual: porProducto,
    actualizadoEn: productos.reduce<string | null>((m, p) => (!m || p.actualizado_en > m ? p.actualizado_en : m), null),
  };
}
