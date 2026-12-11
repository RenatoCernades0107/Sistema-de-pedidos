import { lineasParaOdoo, productosPieza } from "./cotizaciones-servidor";
import type { Cotizacion } from "./cotizaciones";
import { mensajeDeError } from "./errores";
import type { DestinoCobroNota } from "./nota-venta";
import { cobrarNotaPos, emitirNotaVentaPos, prepararNotaPos, recuperarNotaPos, type NotaPosPreparada } from "./odoo/punto-de-venta";
import { ejecutar, ErrorOdoo } from "./odoo/rpc";
import { reservarSobrantes } from "./produccion-servidor";
import { clienteServidor } from "./supabase-servidor";
import { sobrantesUsados } from "./cortes/guardado";

export async function prepararNotaDePedido(c: Cotizacion, destino: DestinoCobroNota) {
  if (c.odooOrderId) {
    const [venta] = await ejecutar<{ state: string }[]>("sale.order", "read", [[c.odooOrderId]], { fields: ["state"] });
    if (!venta || !["draft", "sent", "cancel"].includes(venta.state)) {
      throw new ErrorOdoo("La cotización ya tiene una venta confirmada en Odoo. Revisa esa venta antes de cobrarla en caja.");
    }
  }

  const piezas = await productosPieza(c.lineas);
  return prepararNotaPos({
    id: c.id,
    clienteId: c.cliente.id,
    destino,
    lineas: c.lineas.flatMap((linea) => lineasParaOdoo(linea, piezas.get(linea.posicion))),
  });
}

export async function enviarNotaDePedido(datos: {
  c: Cotizacion;
  codigo: string;
  total: number;
  destino: DestinoCobroNota;
  preparada?: NotaPosPreparada;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { c, codigo, total, destino } = datos;
  const supabase = await clienteServidor();
  try {
    let cobrada = datos.preparada ? null : await recuperarNotaPos(c.id, total);
    if (!cobrada) {
      const preparada = datos.preparada ?? await prepararNotaDePedido(c, destino);
      if (Math.round(preparada.total * 100) !== Math.round(total * 100)) {
        throw new ErrorOdoo("El Punto de Venta calculó un total distinto del monto ya cobrado. Revisa el pedido antes de sincronizarlo.");
      }
      const reserva = await reservarSobrantes(c.id, c.lineas, true);
      if (!reserva.ok) throw new ErrorOdoo(reserva.error);
      cobrada = await cobrarNotaPos(preparada, codigo);
    }

    for (const linea of c.lineas) {
      if (!linea.corte || !sobrantesUsados(linea.corte).length) continue;
      const { error } = await supabase.rpc("soltar_sobrantes_de_pedido", {
        p_codigo: codigo, p_consumir: true, p_posicion: linea.posicion,
      });
      if (error) throw new ErrorOdoo(mensajeDeError(error));
    }

    const { error } = await supabase.rpc("anotar_pos_de_pedido", {
      p_codigo: codigo, p_id: cobrada.id, p_referencia: cobrada.referencia,
    });
    if (error) throw new ErrorOdoo(`Odoo cobró la nota ${cobrada.referencia}, pero falta enlazarla aquí: ${mensajeDeError(error)}`);
    // La nota de venta de Odoo (NV01-…), como la emite la caja. El cobro ya está hecho:
    // si falla, se vuelve a intentar al imprimir el ticket.
    await emitirNotaVentaPos(cobrada.id).catch((e) => console.error("[pedidos] emitir nota de venta en Odoo", cobrada.id, e));
    return { ok: true };
  } catch (e) {
    if (!(e instanceof ErrorOdoo)) console.error("[pedidos] enviar nota a POS", e);
    const error = e instanceof ErrorOdoo ? e.message : "No se pudo sincronizar la nota de venta con Odoo.";
    await supabase.rpc("anotar_pos_de_pedido", { p_codigo: codigo, p_error: error });
    return { ok: false, error };
  }
}
