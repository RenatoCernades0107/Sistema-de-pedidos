/**
 * Registra una cotización de la tienda online (canal `ecommerce`): busca o crea
 * el cliente en Odoo, recalcula los precios y crea la cotización en el sistema
 * y en Odoo. Solo con `X-Tienda-Key` y `TIENDA_ESCRITURA=1`.
 */

import { esquemaCotizacionTienda } from "@/lib/tienda/escritura";
import { atenderEscritura } from "@/lib/tienda/ruta-escritura";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return atenderEscritura(request, "cotizacion", esquemaCotizacionTienda);
}
