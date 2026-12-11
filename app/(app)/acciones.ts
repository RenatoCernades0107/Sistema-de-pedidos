"use server";

/**
 * Todo lo que la app escribe en la base pasa por aquí.
 *
 * Tres reglas que se repiten en las siete acciones:
 *
 *   1. **Se escribe con la sesión de quien pide el cambio**, nunca con
 *      `service_role`. Con la clave de servicio `auth.uid()` es NULL, y entonces el
 *      historial y la auditoría quedan sin firmar y el trigger que reparte columnas
 *      por rol se rinde en su primera línea. La seguridad del sistema depende de
 *      que estas escrituras vayan autenticadas.
 *   2. **Del cliente llega la referencia y el cambio, no la fila.** Una Server
 *      Action es un POST público: que el formulario haya validado no dice nada de
 *      quien manda el POST a mano. De ahí que se revalide con el mismo esquema Zod
 *      y que el permiso se compruebe aquí y no al pintar el botón.
 *   3. **Solo se envían las columnas que el rol puede tocar.** El trigger
 *      `pedidos_escritura_por_rol` compara OLD contra NEW columna a columna, y una
 *      columna fuera del GRANT da 42501 aunque lleve el mismo valor que ya tenía.
 *
 * Lo que no está aquí es a propósito: el código del pedido, el historial, la
 * auditoría, `monto_pagado` y las fechas de cierre los escribe Postgres. Los
 * archivos tienen su propio archivo, `adjuntos-acciones.ts`: el binario no pasa
 * por el servidor de Next, solo la fila que lo registra.
 */

import { refresh } from "next/cache";
import { after } from "next/server";
import { clienteServidor } from "@/lib/supabase-servidor";
import { revisarFaltantesDePedido } from "@/lib/faltantes-servidor";
import { despacharNotificaciones } from "./notificaciones-acciones";
import {
  confirmarEnOdoo,
  leerCotizacion,
  olvidarPopularidad,
  sincronizarConOdoo,
} from "@/lib/cotizaciones-servidor";
import { mensajeOdoo, registrarCotizacion } from "@/lib/cotizaciones-registro";
import { buscarClienteVarios } from "@/lib/odoo/clientes";
import { enviarNotaDePedido, prepararNotaDePedido } from "@/lib/nota-venta-pos-servidor";
import type { DestinoCobroNota } from "@/lib/nota-venta";
import { productosPorId } from "@/lib/odoo/catalogos";
import {
  cancelarVentaDePedido,
  descontarStockDePedido,
  facturarPedido,
  leerLineasDePedido,
  leerOdooDePedido,
} from "@/lib/pedido-odoo-servidor";
import { guardarSobrantesDeCorte, guardarSobrantesDeTerminado, reservarSobrantes } from "@/lib/produccion-servidor";
import { detalleDesdeLineas, referenciaDe, sumaLineas } from "@/lib/cotizaciones";
import { totalPiezas } from "@/lib/cortes/guardado";
import { etiquetaDeTipo } from "@/lib/terminados/catalogo";
import { ODOO_NO_CONFIGURADO, odooConfigurado } from "@/lib/odoo/rpc";
import { exigirCrearPedido, exigirSesion, type Perfil } from "@/lib/sesion";
import { ROLES, admiteDecimales, ofreceComprobante, requiereMotivo, tiposDeLineas, type MetodoPago } from "@/lib/dominio";
import { money } from "@/lib/formato";
import { ERROR_SIN_FILAS, mensajeDeError } from "@/lib/errores";
import { leerParaEditar } from "@/lib/pedidos-servidor";
import { avisoDeCambioAjeno, camposCambiados, esquemaFotoDatos, esquemaFotoEnvio } from "@/lib/version-edicion";
import { avisoDePagos, escribirObservaciones, observacionesDePagos, sincronizarPagosDePedido } from "@/lib/pagos-odoo-servidor";
import {
  esquemaAbono,
  esquemaCambioEstado,
  esquemaCodigo,
  esquemaComprobanteOdoo,
  esquemaPlanchasUsadas,
  esquemaMaterialesUsados,
  esquemaDatosEditables,
  esquemaEnvio,
  esquemaRegistroPedido,
  esquemaResponsable,
  esquemaUbicacion,
} from "@/lib/esquemas";
import { z } from "zod";
import type { Json, TablesUpdate } from "@/lib/supabase-tipos";

/** Las columnas de `pedidos` que se pueden mandar en un UPDATE. */
type CambiosPedido = TablesUpdate<"pedidos">;

export type Resultado =
  | {
      ok: true;
      codigo?: string;
      /** Salió bien, pero algo de fuera no: por ejemplo, Odoo no confirmó la cotización. */
      aviso?: string;
      /** Al registrar un pedido: el total con el que quedó. */
      total?: number;
    }
  | { ok: false; error: string };

const fallo = (error: string): Resultado => ({ ok: false, error });

/** El primer mensaje de Zod, que es el que el formulario ya habría enseñado. */
function falloDeEsquema(error: z.ZodError): Resultado {
  return fallo(error.issues[0]?.message ?? "Los datos no son válidos.");
}

/**
 * El uuid interno del pedido a partir del código. `id` y `codigo` están en el
 * GRANT SELECT de la tabla, así que esta consulta la puede hacer cualquier rol.
 */
async function idDePedido(codigo: string) {
  const supabase = await clienteServidor();
  const { data } = await supabase
    .from("pedidos")
    .select("id")
    .eq("codigo", codigo)
    .maybeSingle();
  return data?.id ?? null;
}

/**
 * Un UPDATE bloqueado por la RLS no lanza error: afecta a cero filas. Sin este
 * `select` la app cantaría un éxito que no ocurrió.
 */
async function actualizarPedido(codigo: string, cambios: CambiosPedido, version?: string) {
  const supabase = await clienteServidor();
  let consulta = supabase.from("pedidos").update(cambios).eq("codigo", codigo);
  // Con `version`, solo se escribe si la fila sigue como cuando se comparó.
  if (version) consulta = consulta.eq("actualizado_en", version);
  const { data, error } = await consulta.select("id");

  if (error) return fallo(mensajeDeError(error));
  if (!data || data.length === 0) {
    return version ? rechazarPorCambioAjeno([]) : fallo(ERROR_SIN_FILAS);
  }

  refresh();
  return { ok: true } as const;
}

/** Rechaza una edición hecha sobre datos viejos, y repinta la pantalla con los vigentes. */
function rechazarPorCambioAjeno(campos: string[]) {
  refresh();
  return fallo(avisoDeCambioAjeno(campos));
}

const SIN_FOTO = "Esta pantalla está desactualizada. Recarga la página y vuelve a intentarlo.";

/* ── Registrar un pedido ────────────────────────────────────────────────────── */

export async function clientePorDefectoNotaVenta() {
  const perfil = await exigirCrearPedido();
  if (!ROLES[perfil.rol].gestionarCotizaciones || !odooConfigurado()) return null;

  try {
    return await buscarClienteVarios();
  } catch (error) {
    console.error("[pedidos] Cliente Varios", error);
    return null;
  }
}

const redondear2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Registra un pedido con su cliente de Odoo y sus líneas (productos y cortes).
 *
 * Detrás de cada pedido hay una cotización: es la que guarda el cliente y las
 * líneas, y la que existe en Odoo como orden de venta. O ya existía —el pedido
 * sale de una cotización— o se crea aquí con lo que llega del formulario.
 *
 * El orden importa:
 *   1. Se guarda la cotización y se crea en Odoo. De ahí sale el total con
 *      impuestos, que es el que se le cobra al cliente.
 *   2. Se registra el pedido, enlazado en la misma transacción.
 *   3. Se confirma la orden en Odoo, que es lo que reserva el stock.
 *
 * Para las notas, el Punto de Venta calcula el total antes del alta. El cobro
 * y el movimiento de stock de la caja se sincronizan después del alta local.
 */
export async function registrarPedido(entrada: unknown): Promise<Resultado> {
  const perfil = await exigirCrearPedido();
  if (!ROLES[perfil.rol].gestionarCotizaciones) return fallo("Tu rol no registra pedidos con productos.");

  const datos = esquemaRegistroPedido.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const v = datos.data;

  const esNota = v.tipoDocumentoVenta === "nota_venta";
  const destinoPos = esNota ? (v.metodoPago === "efectivo" ? "caja" : v.destinoCobroNota) : null;
  const supabase = await clienteServidor();
  const buscarNotaRegistrada = async () => {
    if (!esNota || !v.solicitudPos) return null;
    const { data } = await supabase.from("pedidos")
      .select("codigo, odoo_pos_id, odoo_pos_error").eq("pos_solicitud", v.solicitudPos).maybeSingle();
    return data ? {
      ok: true as const,
      codigo: data.codigo,
      aviso: data.odoo_pos_id ? undefined : data.odoo_pos_error ?? "Falta confirmar el cobro en el Punto de Venta.",
    } : null;
  };
  const yaRegistrada = await buscarNotaRegistrada();
  if (yaRegistrada) return yaRegistrada;

  let cotizacionId = v.cotizacionId;
  let aviso: string | undefined;
  let enOdoo = true;

  if (!cotizacionId) {
    if (!odooConfigurado()) return fallo(ODOO_NO_CONFIGURADO);
    const guardada = await registrarCotizacion({
      canal: "tienda",
      clienteId: v.clienteId!,
      contactoId: v.contactoId,
      lineas: v.lineas!,
      notas: null,
    });
    if (!guardada.ok) return fallo(guardada.error);
    cotizacionId = guardada.id;

    if (!esNota) {
      const creada = await sincronizarConOdoo(cotizacionId);
      olvidarPopularidad();
      if (!creada.ok) {
        enOdoo = false;
        aviso = `No se creó en Odoo: ${creada.error} El total del pedido quedó sin los impuestos de Odoo.`;
      }
    }
  }

  const c = await leerCotizacion(cotizacionId);
  if (!c) return fallo("Esa cotización ya no existe.");
  if (c.pedido) return fallo(`Esa cotización ya tiene el pedido ${c.pedido.codigo}.`);
  if (c.estado === "reemplazada") return fallo("Esa cotización ya fue reemplazada por una versión nueva.");
  if (c.errorEdicion) return fallo("Los últimos cambios de la cotización todavía no están en Odoo. Reintenta primero.");

  /* Las indicaciones de cada línea. Quien las escribe las ve por su posición; se
     ligan a las líneas de la cotización antes de armar el detalle, y viajan a
     `crear_pedido`, que las guarda en la misma transacción del alta. */
  const indicacionesLineas = v.indicacionesLineas.filter(
    (i) => i.texto && c.lineas.some((l) => l.posicion === i.posicion),
  );
  const lineasConIndicaciones = c.lineas.map((l) => ({
    ...l,
    indicaciones: indicacionesLineas.find((i) => i.posicion === l.posicion)?.texto ?? null,
  }));

  let preparadaPos: Awaited<ReturnType<typeof prepararNotaDePedido>> | undefined;
  if (destinoPos) {
    try {
      preparadaPos = await prepararNotaDePedido(c, destinoPos);
    } catch (error) {
      return fallo(mensajeOdoo(error));
    }
    if (c.montoTotal !== null && redondear2(c.montoTotal) !== redondear2(preparadaPos.total)) {
      return fallo("El total del Punto de Venta difiere del total cotizado en Odoo. Revisa la cotización antes de cobrar.");
    }
  }
  const total = preparadaPos?.total ?? c.montoTotal ?? sumaLineas(c.lineas);
  const unidades = c.lineas.reduce((s, l) => s + (l.corte ? totalPiezas(l.corte.piezas) : l.cantidad), 0);
  /* El tipo del pedido lo dicen las líneas. Su producto terminado es el de la
     línea ("otro" si hay de varios o es un personalizado sin tipo). */
  const tipos = tiposDeLineas(c.lineas);
  const terminados = c.lineas.flatMap((l) => (l.terminado ? [l.terminado] : []));
  const etiquetas = new Set(terminados.map((t) => etiquetaDeTipo(t.tipoCodigo)));
  const producto = terminados.length ? (etiquetas.size === 1 ? [...etiquetas][0] : "otro") : null;
  // Media plancha existe; media pieza no. Es la misma regla que el CHECK de `pedidos`.
  const cantidad = admiteDecimales(tipos) ? redondear2(unidades) : Math.max(1, Math.ceil(unidades));
  const detalle = detalleDesdeLineas(lineasConIndicaciones);

  /* Al contado se cobra el total en el acto, a cuenta lo que se haya adelantado, y
     al crédito no entra nada todavía. Si el cliente pide el comprobante antes de
     pagar (`cobrarDespues`), tampoco entra nada: el pago se registra después. Lo decide el servidor: el importe cobrado no
     es algo que deba llegar del navegador. */
  const adicionales = v.cobrarDespues || v.tipoPago === "credito" ? [] : v.pagosAdicionales;
  const sumaAdicionales = redondear2(adicionales.reduce((s, p) => s + p.monto, 0));
  /* Con varios métodos, el primero se lleva lo que falta: al contado, hasta el
     total; a cuenta, lo que se haya escrito, sin pasarse. */
  if (adicionales.length && sumaAdicionales >= total) {
    return fallo(`Los demás métodos de pago suman ${money(sumaAdicionales)}: tienen que quedar por debajo del total (${money(total)}).`);
  }
  const abono = v.cobrarDespues
    ? 0
    : v.tipoPago === "contado"
      ? redondear2(total - sumaAdicionales)
      : v.tipoPago === "a_cuenta"
        ? Math.min(v.abonoInicial, redondear2(total - sumaAdicionales))
        : 0;

  /* Los argumentos opcionales de `crear_pedido` van sin `null`: los tipos generados
     los declaran `?: T`, y en la función todos tienen `default null`. Omitir uno y
     mandarlo en null es lo mismo, así que lo que aquí no viaja se queda en null. */
  const sinValor = <T,>(valor: T | null) => valor ?? undefined;

  const { data, error } = await supabase.rpc("crear_pedido", {
    p_tipo_documento_venta: v.tipoDocumentoVenta,
    p_destino_cobro_nota: destinoPos ?? undefined,
    p_pos_solicitud: esNota ? v.solicitudPos ?? undefined : undefined,
    p_es_provincia: v.esProvincia,
    p_nombre_cliente: c.cliente.nombre,
    p_telefono_cliente: sinValor(c.cliente.telefono),
    p_tipos_pedido: tipos,
    p_tipo_producto_terminado: sinValor(tipos.includes("PT") ? producto : null),
    p_cantidad: cantidad,
    p_tipo_pago: v.tipoPago,
    p_plazo_credito_dias: sinValor(v.tipoPago === "credito" ? v.plazoCredito : null),
    p_monto_total: total,
    p_lugar_entrega: v.entrega,
    p_direccion_entrega: sinValor(v.entrega === "domicilio" ? v.direccion : null),
    // Para dónde va el pedido, tal como lo eligió quien lo registra.
    p_ubicacion_actual: v.ubicacion,
    p_fecha_prometida: v.fechaPrometida,
    p_detalle: detalle,
    p_observaciones: sinValor(v.observaciones),
    p_responsable_id: sinValor(v.responsableId),
    p_departamento_id: sinValor(v.envio?.departamentoId ?? null),
    p_provincia_id: sinValor(v.envio?.provinciaId ?? null),
    p_distrito_id: sinValor(v.envio?.provinciaId ? (v.envio.distritoId ?? null) : null),
    p_nombre_agencia: sinValor(v.envio?.agencia ?? null),
    p_nombre_persona_recoge: sinValor(v.envio?.personaQueRecoge ?? null),
    p_tipo_documento: v.envio?.tipoDocumento ?? "DNI",
    p_numero_documento: sinValor(v.envio?.numeroDocumento ?? null),
    p_telefono_persona_recoge: sinValor(v.envio?.telefono ?? null),
    p_monto_flete: v.envio?.montoFlete ?? 0,
    p_flete_pagado: v.envio?.fletePagado ?? false,
    p_observaciones_envio: sinValor(v.envio?.observacionesEnvio ?? null),
    p_abono_inicial: abono,
    p_metodo_pago: v.metodoPago,
    // `crear_pedido` la vincula en la misma transacción, o falla entera.
    p_cotizacion_id: cotizacionId,
    p_indicaciones_lineas: indicacionesLineas,
    p_notas_entrega: sinValor(v.notasEntrega),
    p_orden_compra: sinValor(v.ordenCompra || null),
    p_cuenta_bancaria_id: sinValor(esNota || v.metodoPago === "efectivo" ? null : v.cuentaAbono),
    p_operacion_abono: sinValor(v.metodoPago === "transferencia" ? v.operacionAbono : null),
    p_pagos_adicionales: adicionales.length ? pagosParaRpc(adicionales) : undefined,
  });

  if (error) {
    const repetida = await buscarNotaRegistrada();
    if (repetida) return repetida;
    // Lo cotizado no se pierde: quedó como cotización, y de ahí se puede reintentar.
    const queda = v.cotizacionId ? "" : ` Lo que armaste quedó guardado como la cotización ${referenciaDe(c)}.`;
    refresh();
    return fallo(`${mensajeDeError(error)}${queda}`);
  }

  if (destinoPos && preparadaPos && data) {
    const r = await enviarNotaDePedido({ c, codigo: data, total, destino: destinoPos, preparada: preparadaPos });
    if (v.responsableId) after(despacharNotificaciones);
    refresh();
    return { ok: true, codigo: data, total, aviso: r.ok ? undefined : `Falta sincronizar la nota con el Punto de Venta: ${r.error}` };
  }

  /* Con el piloto de sobrantes, el acomodo de cada corte se rehace con los
     sobrantes disponibles ahora, y esos quedan reservados para este pedido. */
  const reserva = await reservarSobrantes(cotizacionId, c.lineas);
  if (!reserva.ok) aviso = reserva.error;

  /* Lo que le falta al pedido donde se produce o se despacha, con el stock libre
     de ahora (antes de que la venta confirmada reserve lo suyo). Si falta algo,
     se avisa a Logística y Administración para que lo muevan. */
  let hayAvisoDeStock = false;
  if (enOdoo && data) {
    const { data: pedido } = await supabase.from("pedidos").select("id").eq("codigo", data).maybeSingle();
    if (pedido) {
      const revision = await revisarFaltantesDePedido(pedido.id, { libre: true, avisar: true });
      if (!revision.ok) aviso ??= `No se pudo revisar el stock del pedido: ${revision.error}`;
      else hayAvisoDeStock = revision.nuevos > 0;
    }
  }

  /* La cotización pasa a pedido de venta en Odoo, que es lo que reserva el stock.
     Va después del alta y no la deshace si falla: el pedido ya está, y la
     cotización se queda con el motivo para reintentar desde su detalle. */
  if (enOdoo) {
    const r = await confirmarEnOdoo(cotizacionId);
    if (!r.ok) aviso = `Odoo no confirmó la orden: ${r.error}`;
  }

  /* El trigger `pedidos_notificar` ya encoló el aviso para el responsable. Esto
     solo lo apura: after() corre cuando la respuesta ya salió, así que quien
     registra el pedido no espera al push. Si no llega a correr, el cron del
     minuto vacía la cola igual. */
  if (v.responsableId || hayAvisoDeStock) after(despacharNotificaciones);

  refresh();
  return { ok: true, codigo: data ?? undefined, aviso, total };
}

/* ── Mover el estado ────────────────────────────────────────────────────────── */

/**
 * El estado, el motivo y el comprobante viajan en un solo UPDATE, así el historial
 * los registra como un solo movimiento.
 *
 * Dos estados además tocan Odoo, después de guardar y sin deshacer nada si Odoo
 * falla (queda el motivo, y el detalle ofrece reintentar):
 *   - **Listo**: el trabajo salió del taller, y con él las planchas. Se anotan
 *     antes las que de verdad se usaron en cada corte, y se descuenta el stock.
 *   - **Anulado**: si las planchas seguían reservadas, se cancela la venta para
 *     soltarlas.
 */
export async function cambiarEstado(entrada: unknown): Promise<Resultado> {
  const perfil = await exigirSesion();

  const datos = esquemaCambioEstado.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const { codigo, estado, motivo, numeroComprobante, planchas, sobrantes, materiales } = datos.data;

  if (requiereMotivo(estado) && !motivo) {
    return fallo("Explica el motivo: queda en el historial del pedido.");
  }

  const supabaseEstado = await clienteServidor();
  const { data: actual } = await supabaseEstado
    .from("pedidos")
    .select("estado, lugar_entrega, ubicacion_actual")
    .eq("codigo", codigo)
    .maybeSingle();
  if (!actual) return fallo(ERROR_SIN_FILAS);
  // Ventas solo mueve los de tienda; la base lo vuelve a exigir.
  if (perfil.rol === "ventas" && actual.lugar_entrega !== "tienda" && actual.ubicacion_actual !== "tienda") {
    return fallo("Ventas solo mueve el estado de los pedidos en tienda.");
  }
  /* Una nota de venta puede saltar de Registrado a Entregado: el stock, que se
     descuenta al pasar a Listo, se descuenta entonces al entregar. */
  const saltaAEntregado = estado === "entregado" && actual.estado === "registrado";

  if (estado === "listo" && materiales?.length) {
    const anotados = await anotarMateriales(codigo, materiales);
    if (!anotados.ok) return anotados;
  }

  if (estado === "listo" && planchas?.length) {
    const anotadas = await anotarPlanchas(codigo, planchas);
    if (!anotadas.ok) return anotadas;
  }

  /* Los sobrantes que el taller guardó (de los cortes y de los productos
     terminados), cada uno con su almacén, se registran antes de mover el pedido:
     si algo no cuadra (un retazo), se corrige en el diálogo sin haber movido nada. */
  if (estado === "listo" && sobrantes?.length) {
    const lineas = await leerLineasDePedido(codigo);
    for (const s of sobrantes) {
      const linea = lineas.find((l) => l.posicion === s.posicion);
      if (!linea) return fallo("Una de las líneas ya no está en el pedido.");
      const r = linea.terminado
        ? await guardarSobrantesDeTerminado(codigo, linea, s.piezas)
        : await guardarSobrantesDeCorte(codigo, linea, s.piezas);
      if (!r.ok) return r;
    }
  }

  const cambios: CambiosPedido = {
    estado,
    // Salir de observado o anulado limpia el motivo: si no, se queda pegado el de
    // la vez anterior y el historial cuenta otra cosa.
    motivo: requiereMotivo(estado) ? motivo : null,
  };

  /* El comprobante solo lo escribe Administración: es la única que puede leerlo y
     la única que lo tiene en `permitidas`. Es opcional: los demás roles entregan
     sin él. */
  if (ofreceComprobante(estado) && numeroComprobante && ROLES[perfil.rol].editarTodo) {
    cambios.numero_comprobante = numeroComprobante;
  }

  const movido = await actualizarPedido(codigo, cambios);
  if (!movido.ok) return movido;

  if (estado === "listo" || saltaAEntregado) {
    const r = await descontarStockDePedido(codigo);
    if (!r.ok) return { ok: true, aviso: `No se descontó el stock en Odoo: ${r.error}` };
  }
  if (estado === "anulado") {
    // Los sobrantes que tenía reservados vuelven a estar disponibles.
    const supabase = await clienteServidor();
    await supabase.rpc("soltar_sobrantes_de_pedido", { p_codigo: codigo, p_consumir: false });
    const r = await cancelarVentaDePedido(codigo);
    if (!r.ok) return { ok: true, aviso: `No se canceló la venta en Odoo: ${r.error}` };
  }
  return movido;
}

async function anotarPlanchas(
  codigo: string,
  planchas: { posicion: number; planchas: number; porFormato?: Record<string, number> | null }[],
): Promise<Resultado> {
  const supabase = await clienteServidor();
  for (const p of planchas) {
    // Con varios formatos, el total es la suma de lo anotado en cada uno.
    const porFormato = p.porFormato && Object.keys(p.porFormato).length > 0 ? p.porFormato : null;
    const total = porFormato ? Object.values(porFormato).reduce((s, n) => s + n, 0) : p.planchas;
    const { error } = await supabase.rpc("anotar_planchas_usadas", {
      p_codigo: codigo,
      p_posicion: p.posicion,
      p_planchas: Math.round(total * 100) / 100,
      p_por_formato: porFormato,
    });
    if (error) return fallo(mensajeDeError(error));
  }
  return { ok: true };
}

/**
 * Lo que de verdad se usó en cada producto terminado. Del navegador llegan ids
 * de Odoo y cantidades; el nombre, el código y la unidad se leen de Odoo aquí.
 */
async function anotarMateriales(
  codigo: string,
  materiales: { posicion: number; usados: { productoId: number; cantidad: number }[] }[],
): Promise<Resultado> {
  let productos: Awaited<ReturnType<typeof productosPorId>>;
  try {
    productos = await productosPorId(materiales.flatMap((m) => m.usados.map((u) => u.productoId)));
  } catch (e) {
    return fallo(mensajeOdoo(e));
  }

  const supabase = await clienteServidor();
  // Los consumos históricos siguen siendo editables aunque haya cambiado el catálogo.
  const lineas = await leerLineasDePedido(codigo);
  const nuevos = new Set<string>();
  for (const m of materiales) {
    const linea = lineas.find(l => l.posicion === m.posicion);
    if (!linea?.terminado) return fallo("El producto terminado ya no está en el pedido.");
    const existentes = new Set([...linea.terminado.materiales, ...(linea.materialesUsados ?? [])].map(p => p.productoId));
    for (const u of m.usados) {
      if (existentes.has(u.productoId)) continue;
      const referencia = productos.get(u.productoId)?.codigo;
      if (!referencia) return fallo("Solo puedes agregar planchas o accesorios del catálogo.");
      nuevos.add(referencia);
    }
  }
  if (nuevos.size) {
    const referencias = [...nuevos];
    const [formatos, accesorios] = await Promise.all([
      supabase.from("formatos_plancha").select("codigo_odoo").eq("activo", true).in("codigo_odoo", referencias),
      supabase.from("accesorios").select("codigo_odoo").eq("activo", true).in("codigo_odoo", referencias),
    ]);
    if (formatos.error || accesorios.error) return fallo("No se pudo comprobar el catálogo de materiales.");
    const permitidos = new Set([...formatos.data, ...accesorios.data].map(p => p.codigo_odoo));
    if (referencias.some(ref => !permitidos.has(ref))) return fallo("Solo puedes agregar planchas o accesorios del catálogo.");
  }
  for (const m of materiales) {
    const usados = [];
    for (const u of m.usados) {
      const p = productos.get(u.productoId);
      if (!p) return fallo("Uno de los materiales usados ya no existe en Odoo. Quítalo y vuelve a buscarlo.");
      usados.push({ productoId: p.id, codigo: p.codigo, nombre: p.nombre, unidad: p.unidad, cantidad: u.cantidad });
    }
    const { error } = await supabase.rpc("anotar_materiales_de_terminado", {
      p_codigo: codigo,
      p_posicion: m.posicion,
      p_materiales: usados as unknown as Json,
    });
    if (error) return fallo(mensajeDeError(error));
  }
  return { ok: true };
}

/** Los materiales usados de los productos terminados de un pedido, sin moverlo de estado. */
export async function anotarMaterialesUsados(entrada: unknown): Promise<Resultado> {
  await exigirSesion();
  const datos = esquemaMaterialesUsados.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);

  const r = await anotarMateriales(datos.data.codigo, datos.data.materiales);
  if (r.ok) refresh();
  return r;
}

/** Las planchas usadas de los cortes de un pedido, sin moverlo de estado. */
export async function anotarPlanchasUsadas(entrada: unknown): Promise<Resultado> {
  await exigirSesion();
  const datos = esquemaPlanchasUsadas.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);

  const r = await anotarPlanchas(datos.data.codigo, datos.data.planchas);
  if (r.ok) refresh();
  return r;
}

/** Vuelve a intentar lo que Odoo no hizo al mover el pedido: descontar el stock o cancelar la venta. */
export async function reintentarOdooDePedido(entrada: unknown): Promise<Resultado> {
  const perfil = await exigirSesion();
  const datos = esquemaCodigo.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const { codigo } = datos.data;

  const supabase = await clienteServidor();
  const { data } = await supabase.from("pedidos").select("estado, pos_solicitud, odoo_pos_id").eq("codigo", codigo).maybeSingle();
  if (!data) return fallo(ERROR_SIN_FILAS);

  if (data.pos_solicitud && !data.odoo_pos_id && data.estado !== "anulado") {
    if (!ROLES[perfil.rol].crearPedido) return fallo("Tu rol no registra cobros en el Punto de Venta.");
    const campos = "monto_total, destino_cobro_nota";
    const pedidoParaCobro = perfil.rol === "ventas"
      ? supabase.from("pedidos_ventas").select(campos)
      : supabase.from("pedidos_admin").select(campos);
    const [odoo, { data: pedido }] = await Promise.all([
      leerOdooDePedido(codigo),
      pedidoParaCobro.eq("codigo", codigo).maybeSingle(),
    ]);
    const c = odoo && await leerCotizacion(odoo.cotizacionId);
    if (!c || pedido?.monto_total == null || !pedido.destino_cobro_nota) return fallo(ERROR_SIN_FILAS);
    const r = await enviarNotaDePedido({
      c, codigo, total: pedido.monto_total, destino: pedido.destino_cobro_nota as DestinoCobroNota,
    });
    if (r.ok && ["listo", "en_transito", "entregado"].includes(data.estado)) {
      await descontarStockDePedido(codigo);
    }
    refresh();
    return r.ok ? { ok: true } : fallo(r.error);
  }

  let r: Awaited<ReturnType<typeof descontarStockDePedido>>;
  if (data.estado === "anulado") r = await cancelarVentaDePedido(codigo);
  else if (["listo", "en_transito", "entregado"].includes(data.estado)) r = await descontarStockDePedido(codigo);
  else return fallo("El stock se descuenta cuando el pedido pasa a Listo.");

  refresh();
  return r.ok ? { ok: true } : fallo(r.error);
}

/* ── Ubicación y responsable ────────────────────────────────────────────────── */

export async function cambiarUbicacion(entrada: unknown): Promise<Resultado> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].editarUbicacion) return fallo("Tu rol no cambia la ubicación.");

  const datos = esquemaUbicacion.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);

  return actualizarPedido(datos.data.codigo, { ubicacion_actual: datos.data.ubicacion });
}

export async function asignarResponsable(entrada: unknown): Promise<Resultado> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].asignarResponsable) return fallo("Tu rol no asigna el responsable.");

  const datos = esquemaResponsable.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);

  const resultado = await actualizarPedido(datos.data.codigo, {
    responsable_id: datos.data.responsableId,
  });

  // Quitar el responsable no avisa a nadie: dejar de serlo no es una tarea.
  if (resultado.ok && datos.data.responsableId) after(despacharNotificaciones);

  return resultado;
}

/* ── Corregir los datos del pedido ──────────────────────────────────────────── */

/**
 * Se mandan todos los campos editables, cambien o no: el trigger de auditoría ya
 * compara OLD contra NEW columna a columna y solo deja una fila por lo que de
 * verdad cambió.
 *
 * Mandar todo exige que lo del formulario siga vigente: `alAbrir` es lo que
 * mostraba, y si ya no coincide con la base no se guarda.
 */
export async function editarDatos(
  codigo: string,
  entrada: unknown,
  alAbrir: unknown,
): Promise<Resultado> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].editarTodo) return fallo("Solo Administración corrige los datos.");

  const datos = esquemaDatosEditables.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const v = datos.data;

  const foto = esquemaFotoDatos.safeParse(alAbrir);
  if (!foto.success) return fallo(SIN_FOTO);
  const vigente = await leerParaEditar(codigo, "pedidos_admin");
  if (!vigente) return fallo(ERROR_SIN_FILAS);
  if (vigente.tipoDocumentoVenta === "nota_venta" && v.ordenCompra) {
    return fallo("La nota de venta no admite orden de compra.");
  }
  const ajenos = camposCambiados(foto.data, vigente.datos);
  if (ajenos.length > 0) return rechazarPorCambioAjeno(ajenos);

  const resultado = await actualizarPedido(codigo, {
    nombre_cliente: v.cliente,
    telefono_cliente: v.telefonoCliente,
    tipos_pedido: v.tipos,
    tipo_producto_terminado: v.tipos.includes("PT") ? v.producto : null,
    cantidad: v.cantidad,
    lugar_entrega: v.entrega,
    direccion_entrega: v.entrega === "domicilio" ? v.direccion : null,
    detalle: v.detalle,
    observaciones: v.observaciones,
    notas_entrega: v.notasEntrega || null,
    ...(v.ordenCompra !== undefined ? { orden_compra: v.ordenCompra || null } : {}),
    plazo_credito_dias: v.plazoCredito,
  }, vigente.version);
  if (!resultado.ok) return resultado;

  // Con la factura ya emitida, la orden de compra corregida se pasa también a Odoo.
  if (v.ordenCompra !== undefined && (v.ordenCompra || null) !== (vigente.datos.ordenCompra ?? null)) {
    const falloOdoo = await escribirObservaciones(codigo);
    if (falloOdoo) return { ok: true, aviso: falloOdoo };
  }
  return resultado;
}

/* ── Envío a provincia ──────────────────────────────────────────────────────── */

export async function editarEnvio(
  codigo: string,
  entrada: unknown,
  alAbrir: unknown,
): Promise<Resultado> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].editarEnvio) return fallo("Tu rol no edita los datos del envío.");

  const datos = esquemaEnvio.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const v = datos.data;

  const foto = esquemaFotoEnvio.safeParse(alAbrir);
  if (!foto.success) return fallo(SIN_FOTO);
  const vigente = await leerParaEditar(codigo, "pedidos_logistica");
  if (!vigente) return fallo(ERROR_SIN_FILAS);
  if (vigente.tipoDocumentoVenta === "nota_venta") return fallo("La nota de venta solo admite entregas en Lima.");
  const ajenos = camposCambiados(foto.data, vigente.envio);
  if (ajenos.length > 0) return rechazarPorCambioAjeno(ajenos);
  const pedidoId = vigente.id;

  const supabase = await clienteServidor();
  /* `upsert` y no `update`: la fila de envío nace con el pedido, pero un pedido a
     provincia importado o creado antes de la Fase 4 puede no tenerla, y entonces
     un UPDATE no fallaría, simplemente no haría nada. */
  const { error } = await supabase.from("envios_provincia").upsert(
    {
      pedido_id: pedidoId,
      departamento_id: v.departamentoId,
      provincia_id: v.provinciaId,
      distrito_id: v.provinciaId ? (v.distritoId ?? null) : null,
      nombre_agencia: v.agencia,
      nombre_persona_recoge: v.personaQueRecoge,
      tipo_documento: v.tipoDocumento,
      numero_documento: v.numeroDocumento,
      telefono_persona_recoge: v.telefono,
      monto_flete: v.montoFlete,
      flete_pagado: v.fletePagado,
      observaciones_envio: v.observacionesEnvio,
    },
    { onConflict: "pedido_id" },
  );

  if (error) return fallo(mensajeDeError(error));

  refresh();
  return { ok: true };
}

/* ── Abonos ─────────────────────────────────────────────────────────────────── */

/** Los pagos como los lee `insertar_pagos` en la base. */
function pagosParaRpc(pagos: readonly { monto: number; metodo: MetodoPago; cuentaId: string | null; operacion: string | null }[]) {
  return pagos.map((p) => ({
    monto: p.monto,
    metodo: p.metodo,
    cuenta_bancaria_id: p.metodo === "efectivo" ? null : p.cuentaId,
    operacion: p.metodo === "transferencia" ? p.operacion : null,
  }));
}

/**
 * El sobrepago no lo rechaza `pagos`, lo rechaza `pedidos`: el trigger recalcula
 * `monto_pagado` y ahí choca contra `monto_pagado <= monto_total`. Llega como un
 * 23514 de otra tabla, y por eso `errores.ts` lo traduce por nombre de constraint
 * (`pedidos_check3`).
 *
 * Lo que no pasa del total pero se hizo sobre una pantalla vieja lo rechaza el
 * trigger de `pagos` comparando `pagado_previo` con lo pagado de verdad.
 */
export async function registrarAbono(entrada: unknown): Promise<Resultado> {
  const perfil: Perfil = await exigirSesion();
  if (!ROLES[perfil.rol].editarTodo) return fallo("Solo Administración registra abonos.");

  const datos = esquemaAbono.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const { codigo, monto, metodo, cuentaId, operacion, pagadoVisto, adicionales } = datos.data;

  const pedidoId = await idDePedido(codigo);
  if (!pedidoId) return fallo(ERROR_SIN_FILAS);

  const supabase = await clienteServidor();
  // Con varios métodos van todos en una transacción: entran todos o ninguno.
  const { error } = adicionales.length
    ? await supabase.rpc("registrar_abonos", {
        p_pedido_id: pedidoId,
        p_pagado_visto: pagadoVisto,
        p_pagos: pagosParaRpc([{ monto, metodo, cuentaId, operacion }, ...adicionales]),
      })
    : await supabase.from("pagos").insert({
        pedido_id: pedidoId,
        monto,
        metodo,
        registrado_por: perfil.id,
        cuenta_bancaria_id: metodo === "efectivo" ? null : cuentaId,
        operacion: metodo === "transferencia" ? operacion : null,
        pagado_previo: pagadoVisto,
      });

  if (error) {
    // Un rechazo suele ser pantalla vieja: se devuelve ya con los datos al día.
    refresh();
    return fallo(mensajeDeError(error));
  }

  // Si el pedido ya tiene comprobante, el abono va a Odoo como pago de la factura.
  const enOdoo = await sincronizarPagosDePedido(codigo);

  refresh();
  return { ok: true, aviso: avisoDePagos(enOdoo) };
}

/* ── Comprobante en Odoo ────────────────────────────────────────────────────── */

/**
 * Emite en Odoo la factura o boleta del pedido, con su plazo. Las
 * operaciones de los abonos van a las observaciones de la factura. El número que da Odoo queda como comprobante del pedido. Se puede
 * repetir: si ya está facturado, devuelve la misma factura.
 */
export async function emitirComprobante(
  entrada: unknown,
): Promise<Resultado & { nombre?: string; direccionRellenada?: boolean }> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].emitirComprobantes) return fallo("Tu rol no emite comprobantes.");

  const datos = esquemaComprobanteOdoo.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);

  const supabase = await clienteServidor();
  const { data } = await supabase
    .from("pedidos")
    .select("id, estado, orden_compra, tipo_documento_venta")
    .eq("codigo", datos.data.codigo)
    .maybeSingle();
  if (!data) return fallo(ERROR_SIN_FILAS);
  if (data.estado === "anulado") return fallo("Un pedido anulado no se factura.");
  if (data.tipo_documento_venta === "nota_venta") return fallo("Este pedido se registró como nota de venta.");

  // Los abonos de antes salen ya en el PDF de SUNAT (Observaciones): se escriben antes de publicar.
  let observaciones: string | null = null;
  try {
    observaciones = await observacionesDePagos(data.id);
  } catch (e) {
    console.error("[emitir comprobante] observaciones", datos.data.codigo, e);
  }

  const r = await facturarPedido({ ...datos.data, ordenCompra: data.orden_compra, observaciones });
  if (!r.ok) {
    refresh();
    return fallo(r.error);
  }
  // Los abonos que ya tenía (el inicial, al menos) se registran como pagos de la factura.
  const pagos = await sincronizarPagosDePedido(datos.data.codigo);
  refresh();
  return { ok: true, nombre: r.nombre, direccionRellenada: r.direccionRellenada, aviso: avisoDePagos(pagos) };
}

const esquemaCuentaDeAbono = z.object({ codigo: z.string().min(1), pagoId: z.uuid(), cuentaId: z.uuid() });

/**
 * Dice a qué cuenta entró un abono que no la tiene (los anotados antes de que se
 * pidiera) y lo registra en Odoo. Solo mientras no esté en Odoo: después, la
 * cuenta es la del pago de allá.
 */
export async function asignarCuentaAAbono(entrada: unknown): Promise<Resultado> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].editarTodo) return fallo("Solo Administración corrige los abonos.");
  const datos = esquemaCuentaDeAbono.safeParse(entrada);
  if (!datos.success) return falloDeEsquema(datos.error);
  const { codigo, pagoId, cuentaId } = datos.data;

  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("pagos")
    .update({ cuenta_bancaria_id: cuentaId, error_odoo: null })
    .eq("id", pagoId)
    .is("odoo_pago_id", null)
    .neq("metodo", "efectivo")
    .select("id");
  if (error) return fallo(mensajeDeError(error));
  if (!data?.length) return fallo("Ese abono ya está en Odoo o es en efectivo: no lleva cuenta.");

  const r = await sincronizarPagosDePedido(codigo);
  refresh();
  const aviso = avisoDePagos(r);
  return aviso ? fallo(aviso) : { ok: true };
}

/** Reintenta registrar en Odoo los abonos del pedido que no llegaron. */
export async function reintentarPagosEnOdoo(codigo: string): Promise<Resultado> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].editarTodo) return fallo("Solo Administración registra pagos en Odoo.");
  const r = await sincronizarPagosDePedido(codigo);
  refresh();
  const aviso = avisoDePagos(r);
  return aviso ? fallo(aviso) : { ok: true };
}
