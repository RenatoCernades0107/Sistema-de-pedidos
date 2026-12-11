/**
 * El ticket de 80 mm de un pedido (boleta, factura o nota de venta), listo para
 * la impresora térmica. Con sesión, y solo para quien ve los montos.
 *
 * El tipo se elige al registrar el pedido. En pedidos anteriores, lo decide
 * el comprobante registrado y se puede pedir la nota con `?tipo=nota_venta`.
 * `?descargar` lo baja como archivo.
 *
 * Una boleta o factura emitida en Odoo sale con el ticket que imprime el propio
 * Odoo (el angosto, con el QR de SUNAT): es el que la empresa ya usa. Una nota de
 * venta cobrada en la caja de Odoo sale igual: con el ticket de su NV01-… (se
 * emite si aún no la tiene). Si Odoo no lo da, lo arma la app (`pdf-ticket`).
 */

import { ROLES } from "@/lib/dominio";
import { datosEmpresaParaPdf } from "@/lib/empresa-pdf-servidor";
import { comprobanteDeOdoo, textoOperaciones } from "@/lib/odoo/facturas-texto";
import { generarHtmlTicket } from "@/lib/html-ticket";
import { generarPdfTicket, type DatosTicket, type TipoTicket } from "@/lib/pdf-ticket";
import { leerLineasDePedido, leerOdooDePedido, pdfTicketDeNotaPos, pdfTicketDePedido } from "@/lib/pedido-odoo-servidor";
import { bienvenidaPendiente, perfilActual } from "@/lib/sesion";
import { momentoEnLima } from "@/lib/fecha";
import { clienteServidor } from "@/lib/supabase-servidor";

/**
 * El pedido, de la vista que le toca al rol: `pedidos` no se lee directo. La de
 * ventas también trae los montos; si no hay ninguna, el total sale de las líneas.
 */
async function leerPedido(codigo: string) {
  const supabase = await clienteServidor();
  const { data: a } = await supabase
    .from("pedidos_admin")
    .select("id, codigo, nombre_cliente, monto_total, monto_pagado, numero_comprobante, fecha_creacion, orden_compra, tipo_documento_venta")
    .eq("codigo", codigo)
    .maybeSingle();
  if (a) return a;
  const { data: v } = await supabase
    .from("pedidos_ventas")
    .select("id, codigo, nombre_cliente, monto_total, monto_pagado, numero_comprobante, fecha_creacion, orden_compra, tipo_documento_venta")
    .eq("codigo", codigo)
    .maybeSingle();
  return v;
}

const texto = { "Content-Type": "text/plain; charset=utf-8" };

export async function GET(request: Request, ctx: RouteContext<"/pedidos/[codigo]/ticket">) {
  const perfil = await perfilActual();
  if (!perfil || bienvenidaPendiente(perfil)) {
    return new Response("Tu sesión caducó. Vuelve a entrar.", { status: 401 });
  }
  if (!ROLES[perfil.rol].verMontos) {
    return new Response("Tu rol no ve los comprobantes.", { status: 403 });
  }

  const { codigo } = await ctx.params;
  const url = new URL(request.url);
  const supabase = await clienteServidor();

  const [pedido, { data: cliente }, lineas, odoo, empresa] = await Promise.all([
    leerPedido(codigo),
    supabase.rpc("cliente_de_pedido", { p_codigo: codigo }),
    leerLineasDePedido(codigo).catch(() => []),
    leerOdooDePedido(codigo).catch(() => null),
    datosEmpresaParaPdf(),
  ]);
  if (!pedido) return new Response("No existe ese pedido.", { status: 404, headers: texto });

  // El comprobante: el de Odoo y, si no hay, el que se anotó a mano en el pedido (B… o F…).
  const registrado = /^[FB]\d{3}-\d+$/.test(pedido.numero_comprobante ?? "") ? pedido.numero_comprobante : null;
  const emitido = comprobanteDeOdoo(odoo?.facturaNombre) ?? registrado;
  const forzarNota = url.searchParams.get("tipo") === "nota_venta";
  if (pedido.tipo_documento_venta === "boleta_factura" && (forzarNota || !emitido)) {
    const mensaje = forzarNota ? "Este pedido requiere boleta o factura." : "El comprobante todavía no se ha emitido.";
    return new Response(mensaje, { status: 409, headers: texto });
  }
  const tipo: TipoTicket = pedido.tipo_documento_venta === "nota_venta" || forzarNota || !emitido
    ? "nota_venta"
    : emitido.startsWith("B") ? "boleta" : "factura";
  const numero =
    tipo !== "nota_venta"
      ? emitido!
      : pedido.numero_comprobante?.startsWith("NV")
        ? pedido.numero_comprobante
        : (pedido.codigo ?? codigo);

  const cabeceras = (nombre: string, pdf: Uint8Array) => ({
    "Content-Type": "application/pdf",
    "Content-Length": String(pdf.byteLength),
    "Content-Disposition": `${url.searchParams.has("descargar") ? "attachment" : "inline"}; filename="ticket-${nombre}.pdf"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });

  // El de Odoo: el del comprobante que Odoo emitió o, en una nota de venta, el de su NV01-… de la caja.
  const deOdoo = tipo === "nota_venta"
    ? await pdfTicketDeNotaPos(odoo?.pos?.id)
    : comprobanteDeOdoo(odoo?.facturaNombre) ? await pdfTicketDePedido(odoo?.facturaId) : null;
  if (deOdoo) {
    const nombre = tipo === "nota_venta" ? (deOdoo.nombre.split(" ").pop() ?? numero) : numero;
    return new Response(deOdoo.pdf as Uint8Array<ArrayBuffer>, { headers: cabeceras(nombre, deOdoo.pdf) });
  }

  const { data: abonos } = pedido.id
    ? await supabase.from("pagos_pedido").select("cuenta, operacion, fecha").eq("pedido_id", pedido.id).order("fecha", { ascending: true })
    : { data: null };

  const datos: DatosTicket = {
    tipo,
    numero,
    pedido: pedido.codigo ?? codigo,
    ordenCompra: pedido.orden_compra,
    operaciones: textoOperaciones(abonos ?? []),
    fecha: momentoEnLima(pedido.fecha_creacion).replace("T", " ").slice(0, 16),
    cliente: pedido.nombre_cliente,
    documento: cliente?.[0]?.documento ?? null,
    lineas: lineas.map((l) => ({
      descripcion: l.nombre,
      // En un corte la cantidad son planchas: al cliente no le dice nada.
      cantidad: l.corte ? null : l.cantidad,
      importe: l.importe,
    })),
    total: pedido.monto_total ?? lineas.reduce((s, l) => s + (l.importe ?? 0), 0),
    pagado: pedido.monto_pagado ?? 0,
    empresa,
  };

  // `?formato=html`: para imprimir en la térmica como lo hace Odoo (ver `html-ticket`).
  if (url.searchParams.get("formato") === "html") {
    return new Response(generarHtmlTicket(datos), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
    });
  }

  const pdf = await generarPdfTicket(datos);
  return new Response(pdf as Uint8Array<ArrayBuffer>, { headers: cabeceras(numero, pdf) });
}
