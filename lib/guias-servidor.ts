/**
 * La guía de remisión de un pedido, del lado del servidor: lo que
 * hace falta para llenarla (la entrega de Odoo, el peso, la factura, la nota y,
 * si la entrega todavía no bajó, qué falta en su almacén y dónde hay), emitirla
 * y guardar cómo quedó.
 *
 * Quien llama comprueba el rol (`emitirGuias`: Administración, Logística y Ventas); la
 * RLS de `guias_remision` lo vuelve a exigir al escribir.
 */

import type { Almacen } from "./almacenes";
import { cargarAlmacenes, odooDeAlmacen } from "./almacenes-servidor";
import { mensajeDeError } from "./errores";
import { notaDeGuia, pesoDeLineas, referenciaDeComprobante, type EstadoSunat, type PesoDeLinea } from "./guias";
import { cargarCatalogoPlanchas } from "./cortes-servidor";
import { cargarDensidades } from "./densidades-servidor";
import type { OdooDePedido } from "./pedido-lineas";
import { leerLineasDePedido, leerOdooDePedido } from "./pedido-odoo-servidor";
import type { Json } from "./supabase-tipos";
import { hoyEnLima } from "./odoo/facturas";
import { stockPorAlmacen } from "./odoo/almacenes";
import {
  direccionDeEntrega,
  emitirGuia,
  entregaDeVenta,
  leerGuia,
  movimientosDeEntrega,
  pdfDeGuia,
  type DatosGuia,
  type DatosTransporte,
  type EntregaDeVenta,
  type GuiaOdoo,
  type OrigenEntrega,
} from "./odoo/guias";
import { ErrorOdoo, ODOO_NO_CONFIGURADO, odooConfigurado } from "./odoo/rpc";
import { clienteServidor } from "./supabase-servidor";

export type Falla = { ok: false; error: string; guia?: GuiaOdoo | null };

const mensaje = (e: unknown, contexto: string) => {
  if (e instanceof ErrorOdoo) return e.message;
  console.error(`[guias] ${contexto}`, e);
  return "Algo falló al hablar con Odoo.";
};

/* ── Lo guardado ──────────────────────────────────────────────────────────── */

export interface GuiaGuardada {
  numero: string | null;
  estado: EstadoSunat;
  estadoTexto: string | null;
  respuesta: string | null;
  error: string | null;
  entrega: string | null;
  pesoBruto: number | null;
  fechaTraslado: string | null;
  actualizadoEn: string;
}

/** Lo último que se supo de la guía de un pedido. `null` si nunca se intentó. */
export async function cargarGuia(codigo: string): Promise<GuiaGuardada | null> {
  const supabase = await clienteServidor();
  const { data: pedido } = await supabase.from("pedidos").select("id").eq("codigo", codigo).maybeSingle();
  if (!pedido) return null;
  const { data, error } = await supabase.from("guias_remision").select("*").eq("pedido_id", pedido.id).maybeSingle();
  if (error) throw new Error(`No se pudo leer la guía: ${error.message}`);
  if (!data) return null;
  return {
    numero: data.numero,
    estado: data.estado as EstadoSunat,
    estadoTexto: data.estado_texto,
    respuesta: data.respuesta,
    error: data.error,
    entrega: data.entrega,
    pesoBruto: data.peso_bruto === null ? null : Number(data.peso_bruto),
    fechaTraslado: data.fecha_traslado,
    actualizadoEn: data.actualizado_en,
  };
}

async function guardar(
  pedidoId: string,
  valores: {
    entrega?: EntregaDeVenta | null;
    guia?: GuiaOdoo | null;
    error?: string | null;
    datos?: Pick<DatosGuia, "pesoBruto" | "fechaTraslado" | "modoTransporte" | "vehiculoM1" | "transporte">;
  },
): Promise<string | null> {
  const supabase = await clienteServidor();
  const fila = {
    pedido_id: pedidoId,
    ...(valores.entrega ? { odoo_picking_id: valores.entrega.pickingId, entrega: valores.entrega.nombre } : {}),
    ...(valores.guia
      ? {
          numero: valores.guia.numero,
          estado: valores.guia.estado,
          estado_texto: valores.guia.estadoTexto,
          respuesta: valores.guia.respuesta ?? valores.guia.codigoError,
        }
      : {}),
    ...(valores.datos
      ? {
          peso_bruto: valores.datos.pesoBruto,
          fecha_traslado: valores.datos.fechaTraslado,
          transporte: {
            modo: valores.datos.modoTransporte,
            vehiculoM1: valores.datos.vehiculoM1,
            ...valores.datos.transporte,
          } as unknown as Json,
        }
      : {}),
    error: valores.error ?? null,
  };
  const { error } = await supabase.from("guias_remision").upsert(fila, { onConflict: "pedido_id" });
  return error ? mensajeDeError(error) : null;
}

/* ── Lo que hace falta para llenarla ──────────────────────────────────────── */

export interface FaltanteDeEntrega {
  productoId: number;
  producto: string;
  /** Lo que pide la entrega. */
  cantidad: number;
  /** Lo que hay en el almacén de la entrega. */
  enOrigen: number;
  falta: number;
  /** Dónde sí hay (libre), de más a menos. */
  dondeHay: { almacenId: string; almacen: string; cantidad: number }[];
}

export type TransporteGuardado = DatosTransporte & { modo?: string; vehiculoM1?: boolean };

export interface TransportistaGuardado {
  ruc: string;
  razonSocial: string;
  registroMtc: string | null;
}

/** Un transportista que ya se escribió antes en una guía, por su RUC. */
export async function transportistaPorRuc(ruc: string): Promise<TransportistaGuardado | null> {
  const supabase = await clienteServidor();
  const { data } = await supabase
    .from("transportistas")
    .select("ruc, razon_social, registro_mtc")
    .eq("ruc", ruc)
    .maybeSingle();
  return data ? { ruc: data.ruc, razonSocial: data.razon_social, registroMtc: data.registro_mtc } : null;
}

/**
 * Guarda el transportista la primera vez que se escribe y lo completa después:
 * un MTC vacío no borra el que ya estaba.
 */
async function guardarTransportista(t: DatosTransporte["transportista"]): Promise<void> {
  if (!t) return;
  const supabase = await clienteServidor();
  const previo = await transportistaPorRuc(t.ruc);
  const { error } = await supabase.from("transportistas").upsert(
    { ruc: t.ruc, razon_social: t.razonSocial, registro_mtc: t.registroMtc ?? previo?.registroMtc ?? null },
    { onConflict: "ruc" },
  );
  if (error) console.error("[guias] transportista", error.message);
}

/** El transporte de la última guía que se emitió (de cualquier pedido). */
async function ultimoTransporte(): Promise<TransporteGuardado | null> {
  const supabase = await clienteServidor();
  const { data } = await supabase
    .from("guias_remision")
    .select("transporte")
    .not("transporte", "is", null)
    .order("actualizado_en", { ascending: false })
    .limit(1)
    .maybeSingle();
  const t = data?.transporte as Partial<TransporteGuardado> | null | undefined;
  if (!t || typeof t !== "object") return null;
  return {
    modo: t.modo,
    vehiculoM1: t.vehiculoM1,
    transportista: t.transportista ?? null,
    conductor: t.conductor ?? null,
    placa: t.placa ?? null,
  };
}

export interface PreparacionGuia {
  ok: true;
  pedidoId: string;
  entrega: { nombre: string; validada: boolean; ubicacion: string | null } | null;
  /** El almacén de la app de donde sale la entrega (para transferirle lo que falta). */
  almacenEntregaId: string | null;
  /** Solo si la entrega no está validada: lo que no alcanza en su almacén. */
  faltantes: FaltanteDeEntrega[];
  errorStock: string | null;
  /** espesor × ancho × largo × densidad de lo que sale, más el peso en Odoo de lo demás. */
  pesoSugerido: number;
  /** Cómo se llegó al peso, línea por línea. */
  detallePeso: PesoDeLinea[];
  /** Lo que no tiene ni medidas con densidad ni peso en Odoo: el peso sugerido no lo cuenta. */
  sinPeso: string[];
  /** Materiales del pedido sin densidad configurada. */
  sinDensidad: string[];
  /** El transporte de la última guía emitida, para no escribirlo de nuevo. */
  transporteAnterior: TransporteGuardado | null;
  referencia: DatosGuia["referencia"];
  direccionLlegada: string | null;
  nota: string;
  hoy: string;
  guia: GuiaOdoo | null;
}

async function ubicacionesDe(almacenes: Almacen[]) {
  const salida: { almacenId: string; ubicacionId: number }[] = [];
  for (const a of almacenes.filter((x) => x.activo)) {
    try {
      salida.push({ almacenId: a.id, ubicacionId: (await odooDeAlmacen(a)).ubicacionId });
    } catch {
      // Un almacén que no está en Odoo no tiene stock que ofrecer.
    }
  }
  return salida;
}

/** El pedido y la nota sugerida a partir de los datos de su envío. */
async function pedidoParaGuia(codigo: string) {
  const supabase = await clienteServidor();
  const columnas = "id, es_provincia, nombre_agencia, departamento, provincia, distrito, nombre_persona_recoge, tipo_documento, numero_documento, telefono_persona_recoge";
  // Administración y Logística leen `pedidos_logistica`; Ventas, `pedidos_ventas`.
  // Cada vista solo devuelve filas a su rol.
  const logistica = await supabase.from("pedidos_logistica").select(columnas).eq("codigo", codigo).maybeSingle();
  const data = logistica.data ?? (await supabase.from("pedidos_ventas").select(columnas).eq("codigo", codigo).maybeSingle()).data;
  if (!data?.id) return null;
  return {
    id: data.id,
    nota: data.es_provincia ? notaDeGuia({
      agencia: data.nombre_agencia,
      departamento: data.departamento ?? "",
      provincia: data.provincia,
      distrito: data.distrito,
      personaQueRecoge: data.nombre_persona_recoge,
      tipoDocumento: (data.tipo_documento ?? "DNI") as "DNI" | "CE",
      numeroDocumento: data.numero_documento,
      telefono: data.telefono_persona_recoge,
    }) : "",
  };
}

function origenDeEntrega(odoo: OdooDePedido | null): OrigenEntrega | null {
  if (odoo?.pos) return odoo.pos.id ? { tipo: "pos", id: odoo.pos.id } : null;
  return odoo?.orderId ? { tipo: "venta", id: odoo.orderId } : null;
}

/** Todo lo que el diálogo de la guía necesita, leído de Odoo al abrirlo. */
export async function prepararGuia(codigo: string): Promise<PreparacionGuia | Falla> {
  if (!odooConfigurado()) return { ok: false, error: ODOO_NO_CONFIGURADO };
  const pedido = await pedidoParaGuia(codigo);
  if (!pedido) return { ok: false, error: "No se encontró el pedido." };
  const odoo = await leerOdooDePedido(codigo);
  const origen = origenDeEntrega(odoo);
  if (!odoo || !origen) return { ok: false, error: "El pedido todavía no tiene su venta en Odoo." };

  try {
    const entrega = await entregaDeVenta(origen);
    const movimientos = entrega ? await movimientosDeEntrega(entrega) : [];
    const validada = entrega?.estado === "done";
    const almacenes = await cargarAlmacenes();
    const almacenEntrega = entrega?.ubicacionId
      ? (almacenes.find((a) => a.odooUbicacionId === entrega.ubicacionId) ?? null)
      : null;

    let faltantes: FaltanteDeEntrega[] = [];
    const cortos = validada ? [] : movimientos.filter((m) => m.enOrigen + 1e-6 < m.cantidad);
    if (cortos.length) {
      const otros = almacenes.filter((a) => a.id !== almacenEntrega?.id);
      const stock = await stockPorAlmacen(cortos.map((m) => m.productoId), await ubicacionesDe(otros), { libre: true });
      faltantes = cortos.map((m) => ({
        productoId: m.productoId,
        producto: m.producto,
        cantidad: m.cantidad,
        enOrigen: m.enOrigen,
        falta: Math.round((m.cantidad - Math.max(0, m.enOrigen)) * 1e4) / 1e4,
        dondeHay: Object.entries(stock.get(m.productoId)?.porAlmacen ?? {})
          .filter(([, q]) => q > 0)
          .map(([almacenId, cantidad]) => ({
            almacenId,
            almacen: almacenes.find((a) => a.id === almacenId)?.nombre ?? "otro almacén",
            cantidad,
          }))
          .sort((a, b) => b.cantidad - a.cantidad),
      }));
    }

    /* El peso: lo que tiene medidas (cortes y planchas enteras) por espesor × ancho ×
       largo × densidad; lo demás, por el peso del producto en Odoo. */
    const [lineas, catalogo, densidades, transporteAnterior, guia, direccionLlegada] = await Promise.all([
      leerLineasDePedido(codigo),
      cargarCatalogoPlanchas(),
      cargarDensidades(),
      ultimoTransporte(),
      entrega ? leerGuia(entrega.pickingId) : null,
      entrega ? direccionDeEntrega(entrega.pickingId) : null,
    ]);
    const { detalle, sinMedidas } = pesoDeLineas(lineas, catalogo, densidades);
    const pesoOdoo = new Map(movimientos.map((m) => [m.productoId, m.pesoUnitario]));
    const sinPeso: string[] = [];
    for (const l of sinMedidas) {
      const unitario = pesoOdoo.get(l.productoId) ?? 0;
      if (unitario > 0) {
        detalle.push({ descripcion: `${l.nombre} · ${l.cantidad} × ${unitario} kg (Odoo)`, kg: Math.round(unitario * l.cantidad * 100) / 100, origen: "odoo" });
      } else sinPeso.push(l.nombre);
    }
    const sinDensidad = [...new Set(sinMedidas.map((l) => l.faltaDensidad).filter((m): m is string => !!m))];

    return {
      ok: true,
      pedidoId: pedido.id,
      entrega: entrega ? { nombre: entrega.nombre, validada, ubicacion: entrega.ubicacion } : null,
      almacenEntregaId: almacenEntrega?.id ?? null,
      faltantes,
      errorStock: odoo.stockDescontado ? null : odoo.errorStock,
      pesoSugerido: Math.round(detalle.reduce((t, d) => t + d.kg, 0) * 100) / 100,
      detallePeso: detalle,
      sinPeso,
      sinDensidad,
      transporteAnterior,
      referencia: referenciaDeComprobante(odoo.facturaNombre),
      direccionLlegada,
      nota: pedido.nota,
      hoy: hoyEnLima(),
      guia,
    };
  } catch (e) {
    return { ok: false, error: mensaje(e, "preparar") };
  }
}

/* ── Emitir, consultar y descargar ────────────────────────────────────────── */

export type ResultadoGuia = { ok: true; guia: GuiaOdoo; aviso?: string } | Falla;

export async function emitirGuiaDePedido(codigo: string, datos: DatosGuia): Promise<ResultadoGuia> {
  if (!odooConfigurado()) return { ok: false, error: ODOO_NO_CONFIGURADO };
  const pedido = await pedidoParaGuia(codigo);
  if (!pedido) return { ok: false, error: "No se encontró el pedido." };
  const origen = origenDeEntrega(await leerOdooDePedido(codigo));
  if (!origen) return { ok: false, error: "El pedido todavía no tiene su venta en Odoo." };

  // Se guarda al escribirlo, salga o no la guía: la próxima vez ya está.
  await guardarTransportista(datos.transporte.transportista);

  let entrega: EntregaDeVenta | null = null;
  try {
    entrega = await entregaDeVenta(origen);
    if (!entrega) return { ok: false, error: "La venta no tiene una entrega en Odoo." };
    const guia = await emitirGuia(entrega, datos);
    const fallo = await guardar(pedido.id, { entrega, guia, datos });
    return {
      ok: true,
      guia,
      aviso: fallo ? `La guía quedó en Odoo, pero no se pudo anotar aquí: ${fallo}` : undefined,
    };
  } catch (e) {
    const error = mensaje(e, "emitir");
    // Lo que haya quedado en Odoo (pudo generarse y fallar solo el envío).
    const guia = entrega ? await leerGuia(entrega.pickingId).catch(() => null) : null;
    await guardar(pedido.id, { entrega, guia, error, datos });
    return { ok: false, error, guia };
  }
}

/** Vuelve a preguntarle a Odoo cómo va la guía (SUNAT puede tardar en responder). */
export async function actualizarGuiaDePedido(codigo: string): Promise<ResultadoGuia> {
  if (!odooConfigurado()) return { ok: false, error: ODOO_NO_CONFIGURADO };
  const pedido = await pedidoParaGuia(codigo);
  if (!pedido) return { ok: false, error: "No se encontró el pedido." };
  const origen = origenDeEntrega(await leerOdooDePedido(codigo));
  if (!origen) return { ok: false, error: "El pedido todavía no tiene su venta en Odoo." };
  try {
    const entrega = await entregaDeVenta(origen);
    if (!entrega) return { ok: false, error: "La venta no tiene una entrega en Odoo." };
    const guia = await leerGuia(entrega.pickingId);
    await guardar(pedido.id, { entrega, guia });
    return { ok: true, guia };
  } catch (e) {
    return { ok: false, error: mensaje(e, "actualizar") };
  }
}

export async function pdfGuiaDePedido(
  codigo: string,
): Promise<{ ok: true; nombre: string; pdf: Uint8Array } | { ok: false; error: string; estado: number }> {
  if (!odooConfigurado()) return { ok: false, error: ODOO_NO_CONFIGURADO, estado: 503 };
  const origen = origenDeEntrega(await leerOdooDePedido(codigo));
  if (!origen) return { ok: false, error: "El pedido todavía no tiene su venta en Odoo.", estado: 404 };
  try {
    const entrega = await entregaDeVenta(origen);
    if (!entrega) return { ok: false, error: "La venta no tiene una entrega en Odoo.", estado: 404 };
    const { nombre, pdf } = await pdfDeGuia(entrega.pickingId);
    return { ok: true, nombre, pdf };
  } catch (e) {
    return { ok: false, error: mensaje(e, "pdf"), estado: 502 };
  }
}
