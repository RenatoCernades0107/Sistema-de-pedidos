import "server-only";

/**
 * Fábrica de servicios. Solo se usa en el servidor (componentes de servidor y
 * route handlers): así, cuando se conecte la API real, sus credenciales nunca
 * llegarán al navegador.
 *
 * TIENDA_FUENTE_DATOS:
 *   mock  → datos de demostración (única opción en la Fase 0)
 *   api   → API del sistema administrativo (Fase 1, pendiente)
 */

import { CATEGORIAS_VISIBLES } from "@/lib/config/modulos";
import type { ServicioCatalogo, Servicios } from "./tipos";
import { catalogoMock, materialesMock } from "./mock/catalogo";
import { cotizacionesMock, pedidosMock, preciosMock } from "./mock/comercial";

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

function crear(): Servicios {
  const fuente = process.env.TIENDA_FUENTE_DATOS ?? "mock";
  if (fuente !== "mock") {
    throw new Error(`TIENDA_FUENTE_DATOS=${fuente} aún no está implementado (Fase 1). Usa "mock".`);
  }
  return {
    catalogo: soloVisibles(catalogoMock),
    materiales: materialesMock,
    precios: preciosMock,
    pedidos: pedidosMock,
    cotizaciones: cotizacionesMock,
  };
}

export const servicios = crear();
