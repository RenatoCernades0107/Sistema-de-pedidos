/**
 * Registra un pedido de la tienda online: como una cotización (ver
 * `../cotizaciones`) y, además, el pedido enlazado. No se cobra ni se confirma
 * la orden en Odoo: el pago por transferencia lo valida el personal. Solo con
 * `X-Tienda-Key` y `TIENDA_ESCRITURA=1`.
 */

import { esquemaPedidoTienda } from "@/lib/tienda/escritura";
import { atenderEscritura } from "@/lib/tienda/ruta-escritura";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return atenderEscritura(request, "pedido", esquemaPedidoTienda);
}
