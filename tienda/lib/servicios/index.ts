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

import type { Servicios } from "./tipos";
import { catalogoMock, materialesMock } from "./mock/catalogo";
import { cotizacionesMock, pedidosMock, preciosMock } from "./mock/comercial";

function crear(): Servicios {
  const fuente = process.env.TIENDA_FUENTE_DATOS ?? "mock";
  if (fuente !== "mock") {
    throw new Error(`TIENDA_FUENTE_DATOS=${fuente} aún no está implementado (Fase 1). Usa "mock".`);
  }
  return {
    catalogo: catalogoMock,
    materiales: materialesMock,
    precios: preciosMock,
    pedidos: pedidosMock,
    cotizaciones: cotizacionesMock,
  };
}

export const servicios = crear();
