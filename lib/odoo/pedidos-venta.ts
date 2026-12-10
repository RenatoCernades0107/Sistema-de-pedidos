/**
 * Cotizaciones de Odoo (`sale.order` en borrador): crearlas, leerlas y
 * confirmarlas.
 *
 * En Odoo una cotización y un pedido de venta son el mismo registro en distinto
 * estado; aquí siempre se crea en borrador, que es la cotización, y se confirma
 * cuando de ella sale un pedido del sistema.
 */

import { nombreSinCodigo } from "./productos";
import { camposExistentes, ejecutar, ErrorOdoo, idDe, nombreDe, texto } from "./rpc";

const MODELO = "sale.order";

type Fila = Record<string, unknown>;

export interface LineaParaOdoo {
  productoId: number;
  nombreProducto: string;
  codigo: string | null;
  cantidad: number;
  precioUnitario: number;
  descripcion: string | null;
  /** Lote explícito cuando el ítem procede de un sobrante del almacén. */
  lote?: string;
}

/**
 * Las líneas en el formato de comandos de Odoo: `[0, 0, valores]` es "crear esta
 * línea". El precio va explícito porque en la pantalla se puede cambiar; si no
 * fuera, Odoo pondría el de su lista de precios.
 *
 * El nombre de la línea solo se manda si hay detalle (medidas): sin él, Odoo
 * pone la descripción de venta del producto, que es lo que se quiere.
 */
export function lineasDeVenta(lineas: LineaParaOdoo[]): unknown[] {
  return lineas.map((l) => {
    const valores: Record<string, unknown> = {
      product_id: l.productoId,
      product_uom_qty: l.cantidad,
      price_unit: l.precioUnitario,
    };
    if (l.descripcion?.trim()) {
      const producto = `${l.codigo ? `[${l.codigo}] ` : ""}${l.nombreProducto}`;
      valores.name = `${producto}\n${l.descripcion.trim()}`;
    }
    return [0, 0, valores];
  });
}

/**
 * La marca que la cotización de Odoo lleva de vuelta a la fila de la app, en el
 * campo "Documento origen". Es lo que permite reintentar sin duplicar: si la
 * primera llamada creó la orden pero la respuesta se perdió por el camino, el
 * reintento la encuentra por aquí en vez de crear otra.
 */
export const origenDe = (cotizacionId: string) => `App Plexiacril ${cotizacionId}`;

export interface ResumenVenta {
  orderId: number;
  orderName: string;
  montoSinImpuestos: number | null;
  montoImpuestos: number | null;
  montoTotal: number | null;
}

const numero = (v: unknown) => (typeof v === "number" ? v : null);

function deResumen(f: Fila): ResumenVenta {
  return {
    orderId: f.id as number,
    orderName: texto(f.name) ?? `#${f.id}`,
    montoSinImpuestos: numero(f.amount_untaxed),
    montoImpuestos: numero(f.amount_tax),
    montoTotal: numero(f.amount_total),
  };
}

const CAMPOS_RESUMEN = ["name", "amount_untaxed", "amount_tax", "amount_total"];

export async function leerResumen(orderId: number): Promise<ResumenVenta | null> {
  const filas = await ejecutar<Fila[]>(MODELO, "read", [[orderId]], { fields: CAMPOS_RESUMEN });
  return filas[0] ? deResumen(filas[0]) : null;
}

export async function crearPedidoDeVenta(datos: {
  cotizacionId: string;
  clienteId: number;
  lineas: LineaParaOdoo[];
  /**
   * El almacén del que sale (`stock.warehouse`). Sin él, Odoo usa el primero de
   * la compañía, que es el almacén anterior a los de la app.
   */
  warehouseId?: number | null;
  /**
   * El plazo de pago (`account.payment.term`). `false` lo deja vacío; sin él,
   * Odoo pone el del cliente.
   */
  plazoPagoId?: number | false;
}): Promise<ResumenVenta & { yaExistia: boolean }> {
  const origen = origenDe(datos.cotizacionId);

  const previas = await ejecutar<Fila[]>(MODELO, "search_read", [[["origin", "=", origen]]], {
    fields: CAMPOS_RESUMEN,
    limit: 1,
  });
  if (previas[0]) return { ...deResumen(previas[0]), yaExistia: true };

  // `warehouse_id` es de Ventas con Inventario: sin ese módulo la venta no lleva almacén.
  const conAlmacen = !!datos.warehouseId && (await camposExistentes(MODELO, ["warehouse_id"])).length > 0;
  const id = await ejecutar<number>(MODELO, "create", [
    {
      partner_id: datos.clienteId,
      origin: origen,
      order_line: lineasDeVenta(datos.lineas),
      ...(conAlmacen ? { warehouse_id: datos.warehouseId } : {}),
      ...(datos.plazoPagoId !== undefined ? { payment_term_id: datos.plazoPagoId } : {}),
    },
  ]);

  const resumen = await leerResumen(id);
  if (!resumen) throw new ErrorOdoo("Odoo creó la cotización pero no la devolvió.");
  return { ...resumen, yaExistia: false };
}

/**
 * Pone en la cotización de Odoo lo que quedó en la app tras editarla: el cliente
 * y TODAS las líneas (se borran las que había y se crean las nuevas: el comando
 * `[5, 0, 0]` es "desvincular todo").
 *
 * Solo mientras en Odoo siga siendo cotización (`draft`/`sent`): una orden ya
 * confirmada tiene entregas y facturas colgando y no se reescribe desde aquí.
 */
export async function actualizarPedidoDeVenta(
  orderId: number,
  datos: { clienteId: number; lineas: LineaParaOdoo[]; warehouseId?: number | null; plazoPagoId?: number | false },
): Promise<ResumenVenta> {
  const filas = await ejecutar<Fila[]>(MODELO, "read", [[orderId]], { fields: ["state"] });
  if (!filas[0]) throw new ErrorOdoo("La cotización ya no existe en Odoo.");
  const estado = texto(filas[0].state);
  if (estado !== "draft" && estado !== "sent") {
    throw new ErrorOdoo("En Odoo ya no es una cotización (se confirmó o se canceló): no se puede actualizar desde aquí.");
  }

  const conAlmacen = !!datos.warehouseId && (await camposExistentes(MODELO, ["warehouse_id"])).length > 0;
  await ejecutar(MODELO, "write", [
    [orderId],
    {
      partner_id: datos.clienteId,
      order_line: [[5, 0, 0], ...lineasDeVenta(datos.lineas)],
      ...(conAlmacen ? { warehouse_id: datos.warehouseId } : {}),
      ...(datos.plazoPagoId !== undefined ? { payment_term_id: datos.plazoPagoId } : {}),
    },
  ]);

  const resumen = await leerResumen(orderId);
  if (!resumen) throw new ErrorOdoo("Odoo actualizó la cotización pero no la devolvió.");
  return resumen;
}

/**
 * Confirma la cotización: en Odoo pasa de borrador a pedido de venta (`sale`).
 *
 * Se puede repetir. Odoo rechaza confirmar una orden que ya no está en borrador,
 * así que primero se mira el estado: si alguien ya la confirmó (desde aquí o
 * desde Odoo), no hay nada que hacer.
 */
export async function confirmarPedidoDeVenta(orderId: number): Promise<void> {
  const filas = await ejecutar<Fila[]>(MODELO, "read", [[orderId]], { fields: ["state"] });
  if (!filas[0]) throw new ErrorOdoo("La cotización ya no existe en Odoo.");
  const estado = texto(filas[0].state);
  if (estado === "cancel") throw new ErrorOdoo("La cotización está cancelada en Odoo.");
  if (estado !== "draft" && estado !== "sent") return;

  await ejecutar(MODELO, "action_confirm", [[orderId]]);
}

/* ── Leer lo que creó el asistente ─────────────────────────────────────────── */

export interface LineaLeida {
  productoId: number;
  nombre: string;
  codigo: string | null;
  cantidad: number;
  precioUnitario: number;
  descripcion: string | null;
}

export interface VentaLeida extends ResumenVenta {
  clienteId: number;
  lineas: LineaLeida[];
}

/**
 * Una línea de `sale.order.line` en el idioma de la app. `null` para las que no
 * son productos: secciones y notas (`display_type`) no van a la tabla.
 *
 * La descripción que vale guardar es lo que Odoo tiene *además* del nombre del
 * producto: el asistente escribe ahí las medidas ("5 piezas 30x50cm").
 */
export function deLineaVenta(f: Fila): LineaLeida | null {
  if (texto(f.display_type)) return null;
  const productoId = idDe(f.product_id);
  if (!productoId) return null;

  const etiqueta = nombreDe(f.product_id) ?? "";
  const codigo = etiqueta.match(/^\[([^\]]+)\]/)?.[1]?.trim() ?? null;
  const nombre = nombreSinCodigo(etiqueta, codigo) || "(sin nombre)";

  const lineasNombre = (texto(f.name) ?? "").split("\n");
  if (lineasNombre[0]?.trim() === etiqueta.trim() || lineasNombre[0]?.trim() === nombre.trim()) {
    lineasNombre.shift();
  }
  const descripcion = lineasNombre.join("\n").trim() || null;

  return {
    productoId,
    nombre,
    codigo,
    cantidad: numero(f.product_uom_qty) ?? 0,
    precioUnitario: numero(f.price_unit) ?? 0,
    descripcion,
  };
}

export async function leerPedidoDeVenta(orderId: number): Promise<VentaLeida | null> {
  const filas = await ejecutar<Fila[]>(MODELO, "read", [[orderId]], {
    fields: [...CAMPOS_RESUMEN, "partner_id", "order_line"],
  });
  const orden = filas[0];
  if (!orden) return null;

  const clienteId = idDe(orden.partner_id);
  if (!clienteId) return null;

  const idsLineas = Array.isArray(orden.order_line) ? (orden.order_line as number[]) : [];
  const lineas = idsLineas.length
    ? await ejecutar<Fila[]>("sale.order.line", "read", [idsLineas], {
        fields: ["product_id", "name", "product_uom_qty", "price_unit", "display_type", "sequence"],
      })
    : [];

  return {
    ...deResumen(orden),
    clienteId,
    lineas: lineas
      .sort((a, b) => ((a.sequence as number) ?? 0) - ((b.sequence as number) ?? 0))
      .map(deLineaVenta)
      .filter((l): l is LineaLeida => l !== null && l.cantidad > 0),
  };
}

/**
 * Cambia el almacén del que sale una venta que todavía es cotización. Una vez
 * confirmada, Odoo ya armó la entrega desde el almacén que tenía: no se toca.
 */
export async function cambiarAlmacenDeVenta(orderId: number, warehouseId: number): Promise<boolean> {
  const filas = await ejecutar<Fila[]>(MODELO, "read", [[orderId]], { fields: ["state"] });
  const estado = texto(filas[0]?.state);
  if (estado !== "draft" && estado !== "sent") return false;
  if ((await camposExistentes(MODELO, ["warehouse_id"])).length === 0) return false;
  await ejecutar(MODELO, "write", [[orderId], { warehouse_id: warehouseId }]);
  return true;
}

/** El almacén (`stock.warehouse`) del que sale una venta. */
export async function almacenDeVenta(orderId: number): Promise<number | null> {
  if ((await camposExistentes(MODELO, ["warehouse_id"])).length === 0) return null;
  const filas = await ejecutar<Fila[]>(MODELO, "read", [[orderId]], { fields: ["warehouse_id"] });
  return idDe(filas[0]?.warehouse_id);
}
