import "server-only";

/**
 * Fábrica de servicios. Solo se usa en el servidor (componentes de servidor y
 * route handlers): así, cuando se conecte la API real, sus credenciales nunca
 * llegarán al navegador.
 *
 * TIENDA_FUENTE_DATOS:
 *   mock  → datos de demostración
 *   api   → catálogo, precios y cotización de corte del sistema administrativo
 *           (TIENDA_API_URL + TIENDA_API_KEY). Pedidos y cotizaciones son de
 *           demostración salvo con NEXT_PUBLIC_PEDIDOS_REALES=1 (Fase 2).
 */

import { CATEGORIAS_VISIBLES, PEDIDOS_REALES } from "@/lib/config/modulos";
import type { ServicioCatalogo, Servicios } from "./tipos";
import { catalogoMock, materialesMock } from "./mock/catalogo";
import { cotizacionesDemo, cotizacionesMock, pedidosDemo, pedidosMock, preciosMock } from "./mock/comercial";
import { catalogoApi, cortesApi, materialesApi, preciosApi } from "./api";
import { cotizacionesReales, pedidosReales } from "./api/comercial";

/** Filtra el catálogo según los módulos visibles (ver `lib/config/modulos.ts`). */
function soloVisibles(c: ServicioCatalogo): ServicioCatalogo {
  const ok = (categoriaId: string) => CATEGORIAS_VISIBLES.has(categoriaId);
  return {
    categorias: async () => (await c.categorias()).filter((x) => ok(x.id)),
    categoria: async (slug) => {
      const x = await c.categoria(slug);
      return x && ok(x.id) ? x : null;
    },
    productos: async (f) => (await c.productos(f)).filter((p) => ok(p.categoriaId)),
    producto: async (slug) => {
      const p = await c.producto(slug);
      return p && ok(p.categoriaId) ? p : null;
    },
    productoPorId: async (id) => {
      const p = await c.productoPorId(id);
      return p && ok(p.categoriaId) ? p : null;
    },
    destacados: async () => (await c.destacados()).filter((p) => ok(p.categoriaId)),
  };
}

export function fuenteDatos(): "mock" | "api" {
  const f = process.env.TIENDA_FUENTE_DATOS ?? "mock";
  if (f !== "mock" && f !== "api") throw new Error(`TIENDA_FUENTE_DATOS=${f} no existe. Usa "mock" o "api".`);
  return f;
}

function crear(): Servicios {
  const fuente = fuenteDatos();
  if (fuente === "api") {
    return {
      // Planchas y accesorios vienen del sistema; los terminados (demo) están ocultos en esta etapa.
      catalogo: soloVisibles(catalogoApi),
      materiales: materialesApi,
      precios: preciosApi,
      pedidos: PEDIDOS_REALES ? pedidosReales : pedidosDemo(preciosApi),
      cotizaciones: PEDIDOS_REALES ? cotizacionesReales : cotizacionesDemo(preciosApi),
      cortes: cortesApi,
    };
  }
  return {
    catalogo: soloVisibles(catalogoMock),
    materiales: materialesMock,
    precios: preciosMock,
    pedidos: pedidosMock,
    cotizaciones: cotizacionesMock,
    cortes: null,
  };
}

export const servicios = crear();
