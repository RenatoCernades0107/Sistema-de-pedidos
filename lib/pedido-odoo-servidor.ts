/**
 * Lo que un pedido le pide a Odoo después de registrarse: descontar el stock al
 * terminarlo, soltar la reserva si se anula y emitir su factura.
 *
 * Lo pide quien mueve el pedido, que puede ser el taller. El taller no lee
 * `cotizaciones` (su RLS es de Administración), así que todo pasa por las
 * funciones de ventanilla de la base: `lineas_de_pedido()` y `odoo_de_pedido()`
 * para leer, `anotar_stock_de_pedido()` y `anotar_anulacion_en_odoo()` para
 * escribir. A Odoo se va con la cuenta del servidor, como en el resto de la app.
 */

import { cache } from "react";
import { leerCorte } from "./cortes/guardado";
import { confirmarEnOdoo } from "./cotizaciones-servidor";
import { mensajeDeError } from "./errores";
import { cancelarPedidoDeVenta, validarEntrega } from "./odoo/entregas";
import { emitirFactura, pdfDeFactura, pdfTicketDeFactura, type PdfFactura, type TipoComprobanteOdoo } from "./odoo/facturas";
import { emitirNotaVentaPos } from "./odoo/punto-de-venta";
import { enlaceOdoo, ErrorOdoo, ODOO_NO_CONFIGURADO, odooConfigurado } from "./odoo/rpc";
import { cantidadesParaDescontar, type LineaDePedido, type OdooDePedido } from "./pedido-lineas";
import {
  cancelarCortesDePedido,
  cancelarTerminadosDePedido,
  cerrarCortesDePedido,
  cerrarTerminadosDePedido,
  piezasDeEntrega,
} from "./produccion-servidor";
import { leerMaterialesUsados, leerTerminado } from "./terminados/guardado";
import { clienteServidor } from "./supabase-servidor";

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Lo anotado por formato (jsonb `{codigo: planchas}`), o `null`. */
const porFormatoDe = (v: unknown): Record<string, number> | null => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const salida: Record<string, number> = {};
  for (const [codigo, n] of Object.entries(v)) if (Number.isFinite(Number(n))) salida[codigo] = Number(n);
  return Object.keys(salida).length ? salida : null;
};

export async function leerLineasDePedido(codigo: string): Promise<LineaDePedido[]> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.rpc("lineas_de_pedido", { p_codigo: codigo });
  if (error) throw new Error(`No se pudieron leer las líneas del pedido: ${error.message}`);
  return (data ?? []).map((f) => ({
    posicion: f.posicion,
    productoId: f.odoo_product_id,
    nombre: f.producto_nombre,
    codigo: f.producto_codigo,
    descripcion: f.descripcion,
    indicaciones: f.indicaciones,
    cantidad: Number(f.cantidad),
    corte: f.tipo === "corte" ? leerCorte(f.corte) : null,
    planchasUsadas: num(f.planchas_usadas),
    planchasUsadasPorFormato: porFormatoDe(f.planchas_usadas_formato),
    terminado: f.tipo === "terminado" ? leerTerminado(f.terminado) : null,
    materialesUsados: f.tipo === "terminado" ? leerMaterialesUsados(f.materiales_usados) : null,
    diseno:
      f.diseno_id && f.diseno_version ? { disenoId: f.diseno_id, version: f.diseno_version } : null,
    importe: num(f.importe),
    produccionId: f.odoo_produccion_id,
    produccionNombre: f.odoo_produccion_nombre,
    produccionCerrada: f.produccion_cerrada,
  }));
}

export async function leerOdooDePedido(codigo: string): Promise<OdooDePedido | null> {
  const supabase = await clienteServidor();
  const [{ data, error }, { data: pedido, error: errorPos }] = await Promise.all([
    supabase.rpc("odoo_de_pedido", { p_codigo: codigo }),
    supabase.from("pedidos").select("pos_solicitud, odoo_pos_id, odoo_pos_referencia, odoo_pos_error").eq("codigo", codigo).maybeSingle(),
  ]);
  if (errorPos) throw new Error(`No se pudo leer la nota de venta: ${errorPos.message}`);
  if (error) throw new Error(`No se pudo leer cómo va el pedido en Odoo: ${error.message}`);
  const f = data?.[0];
  if (!f) return null;
  return {
    cotizacionId: f.cotizacion_id,
    orderId: f.odoo_order_id,
    orderName: f.odoo_order_name,
    enOdoo: f.sincronizacion === "sincronizada",
    confirmada: f.confirmada_en_odoo,
    stockDescontado: pedido?.pos_solicitud ? !!pedido.odoo_pos_id : f.stock_descontado,
    pos: pedido?.pos_solicitud ? {
      id: pedido.odoo_pos_id,
      referencia: pedido.odoo_pos_referencia,
      url: pedido.odoo_pos_id ? enlaceOdoo("pos.order", pedido.odoo_pos_id) : null,
      error: pedido.odoo_pos_error,
    } : undefined,
    errorStock: f.error_stock,
    anuladaEnOdoo: f.anulada_en_odoo,
    errorAnulacion: f.error_anulacion,
    facturaId: f.odoo_factura_id,
    facturaNombre: f.odoo_factura_nombre,
    facturaBanco: f.factura_banco,
    facturaOperacion: f.factura_operacion,
    errorFactura: f.error_factura,
  };
}

/** Las dos, una vez por petición: para la página del detalle. */
export const cargarLineasDePedido = cache(leerLineasDePedido);
export const cargarOdooDePedido = cache(leerOdooDePedido);

export type ResultadoOdoo = { ok: true; nada?: boolean } | { ok: false; error: string };

const mensaje = (e: unknown, contexto: string) => {
  if (e instanceof ErrorOdoo) return e.message;
  console.error(`[pedidos] ${contexto}`, e);
  return "Algo falló al hablar con Odoo.";
};

/**
 * Descuenta en Odoo el stock de un pedido terminado: valida la entrega con las
 * planchas que el taller anotó en cada corte o, si no anotó, las calculadas. El
 * resultado queda anotado en la cotización; si falla, con el motivo, para
 * reintentar desde el detalle del pedido.
 *
 * Se puede repetir. Un pedido sin cotización (los de antes de los productos de
 * Odoo) no tiene nada que descontar.
 */
export async function descontarStockDePedido(codigo: string): Promise<ResultadoOdoo> {
  const odoo = await leerOdooDePedido(codigo);
  if (!odoo) return { ok: true, nada: true };
  if (odoo.pos) {
    if (!odoo.stockDescontado) return { ok: false, error: "Primero sincroniza el cobro del Punto de Venta." };
    const lineas = await leerLineasDePedido(codigo);
    const cortes = await cerrarCortesDePedido(codigo, odoo.cotizacionId, null, lineas);
    const produccion = cortes.ok ? await cerrarTerminadosDePedido(codigo, odoo.cotizacionId, null, lineas) : cortes;
    const supabase = await clienteServidor();
    await supabase.rpc("anotar_stock_de_pedido", {
      p_codigo: codigo,
      p_descontado: false,
      p_error: produccion.ok ? undefined : produccion.error,
    });
    return produccion;
  }
  if (odoo.stockDescontado) return { ok: true, nada: true };

  let resultado: ResultadoOdoo;
  if (!odooConfigurado()) {
    resultado = { ok: false, error: ODOO_NO_CONFIGURADO };
  } else if (!odoo.orderId) {
    resultado = {
      ok: false,
      error: "El pedido todavía no está en Odoo. Administración tiene que crearlo desde su cotización.",
    };
  } else {
    try {
      const lineas = await leerLineasDePedido(codigo);
      /* Con el piloto, primero entran a Odoo los sobrantes que dejó cada corte (o,
         en uno con orden de fabricación de antes, se cierra la orden); después la
         entrega saca las planchas y las piezas del almacén que se vendieron. */
      const cortes = await cerrarCortesDePedido(codigo, odoo.cotizacionId, odoo.orderId, lineas);
      /* Un producto terminado también se fabrica: su orden consume lo que de
         verdad se usó y deja el producto en el almacén, listo para la entrega. */
      const terminados = cortes.ok
        ? await cerrarTerminadosDePedido(codigo, odoo.cotizacionId, odoo.orderId, lineas)
        : cortes;
      if (!cortes.ok) resultado = cortes;
      else if (!terminados.ok) resultado = terminados;
      else {
        await validarEntrega(odoo.orderId, cantidadesParaDescontar(lineas), await piezasDeEntrega(lineas));
        resultado = { ok: true };
      }
    } catch (e) {
      resultado = { ok: false, error: mensaje(e, "descontar stock") };
    }
  }

  const supabase = await clienteServidor();
  const { error } = await supabase.rpc("anotar_stock_de_pedido", {
    p_codigo: codigo,
    p_descontado: resultado.ok,
    p_error: resultado.ok ? undefined : resultado.error,
  });
  if (error && resultado.ok) {
    return { ok: false, error: `El stock bajó en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(error)}` };
  }
  return resultado;
}

/**
 * Cancela en Odoo la venta de un pedido anulado, para que las planchas
 * reservadas vuelvan a estar libres. Si el stock ya se había descontado no se
 * toca: deshacerlo es una devolución, y se hace en Odoo.
 */
export async function cancelarVentaDePedido(codigo: string): Promise<ResultadoOdoo> {
  const odoo = await leerOdooDePedido(codigo);
  if (odoo?.pos) {
    return {
      ok: false,
      error: odoo.stockDescontado
        ? `La nota ya se cobró. Registra la devolución en el Punto de Venta (${odoo.pos.referencia ?? codigo}).`
        : "Revisa en el Punto de Venta si el cobro llegó antes de anularlo.",
    };
  }
  if (!odoo || odoo.anuladaEnOdoo || !odoo.orderId) return { ok: true, nada: true };

  let resultado: ResultadoOdoo;
  if (odoo.stockDescontado) {
    resultado = {
      ok: false,
      error: `Las planchas ya salieron del almacén: la devolución se hace en Odoo, en ${odoo.orderName ?? "la orden"}.`,
    };
  } else if (!odooConfigurado()) {
    resultado = { ok: false, error: ODOO_NO_CONFIGURADO };
  } else {
    try {
      const lineas = await leerLineasDePedido(codigo);
      const cortes = await cancelarCortesDePedido(lineas);
      if (!cortes.ok) throw new ErrorOdoo(`No se canceló la orden de fabricación: ${cortes.error}`);
      const terminados = await cancelarTerminadosDePedido(lineas);
      if (!terminados.ok) throw new ErrorOdoo(`No se canceló la orden de fabricación: ${terminados.error}`);
      await cancelarPedidoDeVenta(odoo.orderId);
      resultado = { ok: true };
    } catch (e) {
      resultado = { ok: false, error: mensaje(e, "cancelar venta") };
    }
  }

  const supabase = await clienteServidor();
  const { error } = await supabase.rpc("anotar_anulacion_en_odoo", {
    p_codigo: codigo,
    p_anulada: resultado.ok,
    p_error: resultado.ok ? undefined : resultado.error,
  });
  if (error && resultado.ok) {
    return { ok: false, error: `Se canceló en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(error)}` };
  }
  return resultado;
}

export interface PedidoParaFacturar {
  codigo: string;
  tipo: TipoComprobanteOdoo;
  plazoDias: number | null;
  /** La orden de compra del cliente, si el pedido tiene una: sale en la factura. */
  ordenCompra?: string | null;
  /** Orden de compra y operaciones de los abonos, para las observaciones de la factura. */
  observaciones?: string | null;
}

/**
 * Emite en Odoo la factura o boleta de un pedido y la anota: el número queda
 * como comprobante del pedido. Si falla, queda el motivo para reintentar desde
 * el detalle. Se puede repetir: una venta ya facturada no se factura otra vez.
 *
 * Una venta que Odoo todavía no confirmó (se registró con Odoo caído) se
 * confirma primero: una cotización no se factura.
 */
export async function facturarPedido(
  datos: PedidoParaFacturar,
): Promise<ResultadoOdoo & { nombre?: string; direccionRellenada?: boolean }> {
  const odoo = await leerOdooDePedido(datos.codigo);
  if (!odoo) return { ok: false, error: "Este pedido no tiene una venta en Odoo que facturar." };

  let resultado:
    | { ok: true; id: number; nombre: string; direccionRellenada: boolean }
    | { ok: false; error: string };
  if (!odooConfigurado()) {
    resultado = { ok: false, error: ODOO_NO_CONFIGURADO };
  } else if (!odoo.orderId) {
    resultado = {
      ok: false,
      error: "El pedido todavía no está en Odoo. Administración tiene que crearlo desde su cotización.",
    };
  } else if (odoo.anuladaEnOdoo) {
    resultado = { ok: false, error: "La venta está cancelada en Odoo: no se puede facturar." };
  } else {
    try {
      if (!odoo.confirmada) {
        const confirmada = await confirmarEnOdoo(odoo.cotizacionId);
        if (!confirmada.ok) throw new ErrorOdoo(`No se confirmó la venta en Odoo: ${confirmada.error}`);
      }
      const f = await emitirFactura({
        orderId: odoo.orderId,
        tipo: datos.tipo,
        plazoDias: datos.plazoDias,
        ordenCompra: datos.ordenCompra,
        observaciones: datos.observaciones,
      });
      resultado = { ok: true, id: f.id, nombre: f.nombre, direccionRellenada: f.direccionRellenada ?? false };
    } catch (e) {
      resultado = { ok: false, error: mensaje(e, "facturar") };
    }
  }

  const supabase = await clienteServidor();
  const { error } = await supabase.rpc("anotar_factura_de_pedido", {
    p_codigo: datos.codigo,
    p_factura_id: resultado.ok ? resultado.id : (null as unknown as number),
    p_nombre: resultado.ok ? resultado.nombre : (null as unknown as string),
    p_error: resultado.ok ? undefined : resultado.error,
  });
  if (error && resultado.ok) {
    return {
      ok: false,
      error: `Se emitió ${resultado.nombre} en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(error)}`,
    };
  }
  return resultado.ok
    ? { ok: true, nombre: resultado.nombre, direccionRellenada: resultado.direccionRellenada }
    : resultado;
}

/**
 * El PDF del comprobante emitido de un pedido, tal como lo arma Odoo. Lee la
 * factura con la sesión de quien lo pide: `odoo_de_pedido` solo responde a un
 * rol con sesión.
 */
export async function pdfComprobanteDePedido(
  codigo: string,
): Promise<{ ok: true; comprobante: PdfFactura } | { ok: false; error: string; estado: number }> {
  if (!odooConfigurado()) return { ok: false, error: ODOO_NO_CONFIGURADO, estado: 503 };
  const odoo = await leerOdooDePedido(codigo);
  if (!odoo?.facturaId) return { ok: false, error: "Este pedido no tiene un comprobante emitido desde la app.", estado: 404 };
  try {
    return { ok: true, comprobante: await pdfDeFactura(odoo.facturaId) };
  } catch (e) {
    return { ok: false, error: mensaje(e, "pdf comprobante"), estado: 502 };
  }
}

/**
 * El ticket de 80 mm del comprobante emitido de un pedido, el que imprime Odoo.
 * `null` si no hay (el pedido no tiene factura de Odoo, este Odoo no tiene ese
 * reporte o no lo entrega): quien llama arma el ticket de la app, así que aquí
 * un fallo se anota y no se propaga.
 */
export async function pdfTicketDePedido(facturaId: number | null | undefined): Promise<PdfFactura | null> {
  if (!facturaId || !odooConfigurado()) return null;
  try {
    return await pdfTicketDeFactura(facturaId);
  } catch (e) {
    console.error("[odoo] ticket del comprobante", facturaId, mensaje(e, "ticket comprobante"));
    return null;
  }
}

/**
 * El ticket de la nota de venta tal como lo imprime Odoo: el de su comprobante
 * NV01-… (si la venta de caja todavía no lo tiene, se emite ahora). `null` si no
 * se puede; quien llama arma entonces el ticket de la app.
 */
export async function pdfTicketDeNotaPos(posId: number | null | undefined): Promise<PdfFactura | null> {
  if (!posId || !odooConfigurado()) return null;
  try {
    const nota = await emitirNotaVentaPos(posId);
    return nota ? await pdfTicketDeFactura(nota.id) : null;
  } catch (e) {
    console.error("[odoo] ticket de la nota de venta", posId, mensaje(e, "ticket nota de venta"));
    return null;
  }
}
