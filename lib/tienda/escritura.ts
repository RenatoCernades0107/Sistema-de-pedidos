/**
 * Lo que la tienda online registra en el sistema (Fase 2): cotizaciones y
 * pedidos con canal `ecommerce`.
 *
 * No hay lógica nueva de precios ni de pedidos: se arma la misma entrada que
 * arma el formulario del personal y se pasa por las mismas funciones
 * (`registrarCotizacion` → `sincronizarConOdoo` → `crear_pedido`). Como la tienda
 * no tiene sesión, corren con el cliente de servicio fijado con `conCliente`.
 *
 * Reglas:
 *   - El precio lo vuelve a calcular el sistema. Si no coincide con el que vio
 *     el cliente, no se registra nada y se le pide revisar el carrito.
 *   - Cada envío trae una clave de idempotencia (`tienda_solicitudes`): repetirlo
 *     devuelve lo ya creado.
 *   - El cliente se busca en Odoo por DNI/RUC; si no existe, se crea.
 *   - La cotización se crea en Odoo al momento. El pedido NO se confirma en Odoo
 *     (eso reserva stock): queda esperando que el personal valide la transferencia.
 *   - No se cobra nada: el pago es por transferencia y lo registra el personal.
 */

import { z } from "zod";
import { compararFormatos, MAX_PIEZAS } from "../cortes/calcular";
import { detalleDesdeLineas, referenciaDe, sumaLineas, type Cotizacion } from "../cotizaciones";
import { registrarCotizacion } from "../cotizaciones-registro";
import { leerCotizacion, sincronizarConOdoo } from "../cotizaciones-servidor";
import { totalPiezas } from "../cortes/guardado";
import { admiteDecimales, tiposDeLineas } from "../dominio";
import { mensajeDeError } from "../errores";
import type { NuevaCotizacion } from "../esquemas";
import { revisarFaltantesDePedido } from "../faltantes-servidor";
import { buscarPorDocumento, crearCliente } from "../odoo/clientes";
import { ErrorOdoo } from "../odoo/rpc";
import { conCliente } from "../supabase-servidor";
import { accesorioPublicado, configCortes, grupoPublicado, preciosDe, servicio } from "./servidor";

/* ── Contrato de entrada ─────────────────────────────────────────────────────── */

const medida = z.number().finite().positive().max(10_000);
const precio = z.number().finite().min(0).max(1_000_000);

const esquemaLinea = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("plancha"),
    grupoId: z.uuid(),
    anchoCm: medida,
    largoCm: medida,
    cantidad: z.number().int().min(1).max(500),
    /** El precio unitario que vio el cliente (con IGV). */
    precioUnitario: precio,
  }),
  z.object({
    tipo: z.literal("corte"),
    grupoId: z.uuid(),
    piezas: z
      .array(
        z.object({
          ancho: medida,
          alto: medida,
          cantidad: z.number().int().min(1).max(MAX_PIEZAS),
          perimetroMm: z.number().finite().positive().max(1_000_000).optional(),
          inicios: z.number().int().min(1).max(500).optional(),
        }),
      )
      .min(1)
      .max(40),
    /** El total de la línea que vio el cliente (con IGV). */
    total: precio,
    /** Lo que el cliente ve de la línea: va a las notas de la cotización. */
    descripcion: z.string().trim().max(500),
    /** Diseño propio u otra línea que el equipo técnico debe revisar: solo cotización. */
    revision: z.boolean(),
  }),
  z.object({
    tipo: z.literal("accesorio"),
    /** El id del accesorio del Almacén (el que entrega `/api/tienda/v1/accesorios`). */
    accesorioId: z.uuid(),
    cantidad: z.number().int().min(1).max(1000),
    /** El precio unitario que vio el cliente (con IGV). */
    precioUnitario: precio,
  }),
]);

const esquemaCliente = z.object({
  nombre: z.string().trim().min(3).max(120),
  email: z.email().max(160),
  telefono: z.string().trim().regex(/^[+\d\s-]{7,20}$/),
  tipoDocumento: z.enum(["DNI", "RUC", "CE"]),
  numeroDocumento: z.string().trim().min(8).max(20),
  razonSocial: z.string().trim().max(160).optional(),
});

const base = {
  claveIdempotencia: z.string().min(8).max(80),
  cliente: esquemaCliente,
  lineas: z.array(esquemaLinea).min(1).max(30),
  notas: z.string().trim().max(2000).optional(),
};

export const esquemaCotizacionTienda = z.object(base);

export const esquemaPedidoTienda = z.object({
  ...base,
  comprobante: z.enum(["boleta", "factura"]),
  entrega: z.discriminatedUnion("tipo", [
    z.object({ tipo: z.literal("recojo") }),
    z.object({
      tipo: z.literal("envio"),
      direccion: z.string().trim().min(5).max(200),
      distrito: z.string().trim().min(2).max(80),
      provincia: z.string().trim().min(2).max(80),
      referencia: z.string().trim().max(200).optional(),
    }),
  ]),
  /** Días hábiles que la tienda le prometió al cliente. */
  plazoDias: z.number().int().min(1).max(60),
});

export type CotizacionTienda = z.output<typeof esquemaCotizacionTienda>;
export type PedidoTienda = z.output<typeof esquemaPedidoTienda>;
type LineaTienda = CotizacionTienda["lineas"][number];
type LineaSistema = NuevaCotizacion["lineas"][number];

/** Lo único que vuelve a la tienda: referencias públicas y el total. */
export interface RespuestaTienda {
  tipo: "cotizacion" | "pedido";
  /** El nombre de la cotización en Odoo (S00123) o, si Odoo no respondió, una referencia interna. */
  referencia: string;
  /** El código del pedido (P2612-004). */
  pedido: string | null;
  /** Para el enlace público de seguimiento del pedido (`/seguimiento/{token}`). */
  tokenSeguimiento: string | null;
  total: number;
}

export type Resultado<T> = { ok: true; dato: T } | { ok: false; status: number; error: string };
const fallo = (status: number, error: string) => ({ ok: false as const, status, error });

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Céntimos de diferencia que se toleran entre lo que vio el cliente y lo que calcula el sistema. */
const TOLERANCIA = 0.05;

/* ── Puros (con pruebas) ─────────────────────────────────────────────────────── */

const sinTildes = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** El departamento del catálogo que nombra el cliente ("Arequipa", "AREQUIPA", "Áncash"…). */
export function departamentoDe<T extends { id: number; nombre: string }>(texto: string, departamentos: T[]): T | null {
  const t = sinTildes(texto);
  return departamentos.find((d) => sinTildes(d.nombre) === t) ?? null;
}

export const esLimaOCallao = (texto: string) => /\b(lima|callao)\b/.test(sinTildes(texto));

/** Suma días hábiles (lunes a sábado) a una fecha "AAAA-MM-DD". */
export function sumarDiasHabiles(desde: string, dias: number): string {
  const d = new Date(`${desde}T12:00:00Z`);
  let faltan = dias;
  while (faltan > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) faltan--;
  }
  return d.toISOString().slice(0, 10);
}

/** Hoy en Lima, "AAAA-MM-DD". */
export const hoyEnLima = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());

/** Lo que el personal lee del cliente y del envío en las notas de la cotización/pedido. */
export function notasDeTienda(
  tipo: "cotizacion" | "pedido",
  s: CotizacionTienda & Partial<Pick<PedidoTienda, "comprobante">>,
): string {
  const partes = [
    tipo === "pedido"
      ? "Pedido de la tienda online. Pago por transferencia: pendiente de validar (la orden de Odoo no se confirmó)."
      : "Solicitud de cotización de la tienda online.",
    `Cliente: ${s.cliente.nombre} · ${s.cliente.tipoDocumento} ${s.cliente.numeroDocumento} · ${s.cliente.telefono} · ${s.cliente.email}.`,
  ];
  if (s.comprobante) {
    partes.push(
      s.comprobante === "factura"
        ? `Comprobante: factura a ${s.cliente.razonSocial ?? s.cliente.nombre} (RUC ${s.cliente.numeroDocumento}).`
        : "Comprobante: boleta.",
    );
  }
  const revisar = s.lineas.filter((l) => l.tipo === "corte" && l.revision);
  for (const l of revisar) if (l.tipo === "corte") partes.push(`Revisar: ${l.descripcion}`);
  if (s.notas) partes.push(`Notas del cliente: ${s.notas}`);
  return partes.join("\n").slice(0, 2000);
}

/* ── Cliente en Odoo ─────────────────────────────────────────────────────────── */

const soloDigitos = (s: string) => s.replace(/\D/g, "");

async function clienteDeTienda(c: CotizacionTienda["cliente"]) {
  const documento = c.tipoDocumento === "CE" ? c.numeroDocumento.trim() : soloDigitos(c.numeroDocumento);
  const existente = await buscarPorDocumento(documento);
  if (existente) return { clienteId: existente.id, contactoId: null as number | null };

  const empresa = c.tipoDocumento === "RUC" && documento.startsWith("20");
  const creado = await crearCliente({
    nombre: empresa ? (c.razonSocial || c.nombre) : c.nombre,
    documento,
    telefono: c.telefono,
    email: c.email,
    contacto: empresa ? { nombre: c.nombre, telefono: c.telefono, email: c.email } : null,
  });
  return { clienteId: creado.cliente.id, contactoId: creado.contacto?.id ?? null };
}

/* ── Líneas: el sistema recalcula el precio ──────────────────────────────────── */

async function lineaDelSistema(l: LineaTienda): Promise<{ ok: true; linea: LineaSistema } | { ok: false; error: string }> {
  if (l.tipo === "accesorio") {
    const a = await accesorioPublicado(l.accesorioId);
    if (!a) return { ok: false, error: "Un accesorio del carrito ya no está disponible en la tienda." };
    if (Math.abs(a.precio - l.precioUnitario) > TOLERANCIA) {
      return { ok: false, error: "El precio de un accesorio cambió. Revisa tu carrito." };
    }
    return {
      ok: true,
      linea: { tipo: "producto", productoId: a.productoId, cantidad: l.cantidad, precioUnitario: a.precio, descripcion: null },
    };
  }

  const grupo = await grupoPublicado(l.grupoId);
  if (!grupo) return { ok: false, error: "Un material del carrito ya no está disponible en la tienda." };
  const precios = await preciosDe([grupo]);

  if (l.tipo === "plancha") {
    const formato = grupo.formatos.find(
      (f) => f.activo && f.anchoCm === l.anchoCm && f.largoCm === l.largoCm && precios.has(f.codigo),
    );
    if (!formato) return { ok: false, error: "Una plancha del carrito ya no está disponible en ese formato." };
    const p = precios.get(formato.codigo)!;
    if (Math.abs(p.precio - l.precioUnitario) > TOLERANCIA) {
      return { ok: false, error: "El precio de una plancha cambió. Revisa tu carrito." };
    }
    return {
      ok: true,
      linea: { tipo: "producto", productoId: p.productoId, cantidad: l.cantidad, precioUnitario: p.precio, descripcion: null },
    };
  }

  if (!grupo.laser) return { ok: false, error: "Un material del carrito ya no se corta con láser." };
  const config = await configCortes();
  const formatos = grupo.formatos
    .filter((f) => f.activo && precios.has(f.codigo))
    .map((f) => ({ codigo: f.codigo, ancho: f.anchoCm, alto: f.largoCm, precio: precios.get(f.codigo)!.precio }));
  const entrada = { piezas: l.piezas, espesorMm: grupo.espesorMm, modalidad: "laser" as const, rotable: grupo.rotable };
  // El mismo cálculo que `/api/tienda/v1/cortes/cotizar`: el mejor formato según la política.
  const [mejor] = compararFormatos(entrada, formatos, config);
  if (!mejor || mejor.problema) return { ok: false, error: mejor?.problema ?? "No se pudo calcular un corte." };
  if (Math.abs(mejor.total - l.total) > TOLERANCIA) {
    return { ok: false, error: "El precio de un corte cambió. Revisa tu carrito." };
  }
  return {
    ok: true,
    linea: {
      tipo: "corte",
      grupoId: grupo.id,
      modalidad: "laser",
      lugar: "taller",
      piezas: l.piezas,
      formatoCodigo: mejor.formato.codigo,
      mezclaDesde: null,
      formatosPermitidos: null,
      // El formato que eligió el cálculo, sin sobrantes: así el precio es el que vio el cliente.
      eleccion: { tipo: "formato", codigo: mejor.formato.codigo },
      totalMostrado: mejor.total,
      precioFinal: null,
    },
  };
}

/* ── Idempotencia ────────────────────────────────────────────────────────────── */

async function respuestaDe(tipo: "cotizacion" | "pedido", c: Cotizacion, pedido: string | null): Promise<RespuestaTienda> {
  let tokenSeguimiento: string | null = null;
  if (pedido) {
    const { data } = await servicio().from("pedidos").select("token_seguimiento").eq("codigo", pedido).maybeSingle();
    tokenSeguimiento = data?.token_seguimiento ?? null;
  }
  return { tipo, referencia: referenciaDe(c), pedido, tokenSeguimiento, total: c.montoTotal ?? sumaLineas(c.lineas) };
}

/** `null`: la clave es nueva y quedó apartada. Si no, lo que ya se creó con ella. */
async function apartar(clave: string, tipo: "cotizacion" | "pedido"): Promise<Resultado<RespuestaTienda> | null> {
  const db = servicio();
  const { error } = await db.from("tienda_solicitudes").insert({ clave, tipo });
  if (!error) return null;
  if (error.code !== "23505") return fallo(500, "No se pudo registrar la solicitud.");

  const { data } = await db.from("tienda_solicitudes").select("tipo, cotizacion_id, pedido_codigo").eq("clave", clave).maybeSingle();
  if (!data?.cotizacion_id) return fallo(409, "Tu solicitud se está procesando. Espera unos segundos.");
  if (tipo === "pedido" && !data.pedido_codigo) return fallo(409, "Tu solicitud se está procesando. Espera unos segundos.");
  const c = await conCliente(db, () => leerCotizacion(data.cotizacion_id!));
  if (!c) return fallo(410, "Esa solicitud ya no existe.");
  return { ok: true, dato: await respuestaDe(data.tipo as "cotizacion" | "pedido", c, data.pedido_codigo) };
}

/** Si falló antes de crear algo, la clave se libera para poder reintentar. */
const liberar = (clave: string) => servicio().from("tienda_solicitudes").delete().eq("clave", clave).is("cotizacion_id", null);

/* ── Registrar ───────────────────────────────────────────────────────────────── */

export async function registrarDesdeTienda(
  tipo: "cotizacion" | "pedido",
  s: CotizacionTienda | PedidoTienda,
): Promise<Resultado<RespuestaTienda>> {
  if (tipo === "pedido" && s.lineas.some((l) => l.tipo === "corte" && l.revision)) {
    return fallo(422, "Algunos productos requieren revisión técnica: deben solicitarse como cotización.");
  }
  const ya = await apartar(s.claveIdempotencia, tipo);
  if (ya) return ya;

  const db = servicio();
  let cotizacionId: string | null = null;
  try {
    return await conCliente(db, async () => {
      // 1. Precios: todo se recalcula antes de tocar Odoo.
      const lineas: LineaSistema[] = [];
      for (const l of s.lineas) {
        const r = await lineaDelSistema(l);
        if (!r.ok) return fallo(409, r.error);
        lineas.push(r.linea);
      }

      // 2. Cliente en Odoo (se busca por documento y, si no está, se crea).
      const { clienteId, contactoId } = await clienteDeTienda(s.cliente);

      // 3. Cotización en el sistema y, al momento, en Odoo.
      const notas = notasDeTienda(tipo, s as PedidoTienda);
      const guardada = await registrarCotizacion({ canal: "ecommerce", clienteId, contactoId, lineas, notas });
      if (!guardada.ok) return fallo(422, guardada.error);
      cotizacionId = guardada.id;
      await db.from("tienda_solicitudes").update({ cotizacion_id: guardada.id }).eq("clave", s.claveIdempotencia);
      const enOdoo = await sincronizarConOdoo(guardada.id);
      if (!enOdoo.ok) console.warn("[tienda] la cotización quedó sin crear en Odoo:", enOdoo.error);

      const c = await leerCotizacion(guardada.id);
      if (!c) return fallo(500, "No se pudo leer la cotización recién creada.");
      if (tipo === "cotizacion") return { ok: true as const, dato: await respuestaDe(tipo, c, null) };

      // 4. El pedido, enlazado a la cotización en la misma transacción.
      const codigo = await crearPedido(c, s as PedidoTienda);
      if (!codigo.ok) return codigo;
      await db.from("tienda_solicitudes").update({ pedido_codigo: codigo.dato }).eq("clave", s.claveIdempotencia);
      return { ok: true as const, dato: await respuestaDe(tipo, c, codigo.dato) };
    });
  } catch (e) {
    console.error("[tienda] registrar", tipo, e instanceof ErrorOdoo ? e.message : e);
    return fallo(502, "No pudimos registrar tu solicitud ahora. Intenta en unos minutos.");
  } finally {
    if (!cotizacionId) await liberar(s.claveIdempotencia);
  }
}

/** El total que vio el cliente en la tienda (con IGV). */
export const totalMostrado = (lineas: CotizacionTienda["lineas"]) =>
  r2(lineas.reduce((t, l) => t + (l.tipo === "corte" ? l.total : l.precioUnitario * l.cantidad), 0));

/** Las notas de la cotización y, si Odoo calculó otro total, el aviso para revisarlo antes de cobrar. */
function observaciones(c: Cotizacion, s: PedidoTienda, total: number) {
  const mostrado = totalMostrado(s.lineas);
  const aviso =
    Math.abs(total - mostrado) > 0.5
      ? `\nRevisar antes de cobrar: el cliente vio S/ ${mostrado.toFixed(2)} y Odoo calculó S/ ${total.toFixed(2)}.`
      : "";
  return ((c.notas ?? "") + aviso).trim() || undefined;
}

async function crearPedido(c: Cotizacion, s: PedidoTienda): Promise<Resultado<string>> {
  const db = servicio();
  const total = c.montoTotal ?? sumaLineas(c.lineas);
  const tipos = tiposDeLineas(c.lineas);
  const unidades = c.lineas.reduce((t, l) => t + (l.corte ? totalPiezas(l.corte.piezas) : l.cantidad), 0);
  const cantidad = admiteDecimales(tipos) ? r2(unidades) : Math.max(1, Math.ceil(unidades));

  // Entrega: recojo en tienda, a domicilio (Lima y Callao) o por agencia (provincia).
  let entrega: {
    p_es_provincia: boolean;
    p_lugar_entrega: "tienda" | "domicilio" | "agencia";
    p_direccion_entrega?: string;
    p_departamento_id?: number;
    p_nombre_persona_recoge?: string;
    p_tipo_documento?: "DNI" | "CE";
    p_numero_documento?: string;
    p_telefono_persona_recoge?: string;
    p_observaciones_envio?: string;
  } = { p_es_provincia: false, p_lugar_entrega: "tienda" };
  if (s.entrega.tipo === "envio") {
    const e = s.entrega;
    const direccion = [e.direccion, e.distrito, e.provincia].join(", ") + (e.referencia ? ` (ref.: ${e.referencia})` : "");
    const { data: departamentos } = await db.from("departamentos").select("id, nombre");
    const dep = esLimaOCallao(e.provincia) ? null : departamentoDe(e.provincia, departamentos ?? []);
    entrega = dep
      ? {
          p_es_provincia: true,
          p_lugar_entrega: "agencia",
          p_departamento_id: dep.id,
          p_nombre_persona_recoge: s.cliente.nombre,
          ...(s.cliente.tipoDocumento !== "RUC" && {
            p_tipo_documento: s.cliente.tipoDocumento,
            p_numero_documento: s.cliente.numeroDocumento,
          }),
          p_telefono_persona_recoge: s.cliente.telefono,
          p_observaciones_envio: `Dirección que dio el cliente: ${direccion}. Agencia por coordinar.`,
        }
      : { p_es_provincia: false, p_lugar_entrega: "domicilio", p_direccion_entrega: direccion };
  }

  const { data: codigo, error } = await db.rpc("crear_pedido", {
    ...entrega,
    p_tipo_documento_venta: "boleta_factura",
    p_nombre_cliente: c.cliente.nombre,
    p_telefono_cliente: s.cliente.telefono,
    p_tipos_pedido: tipos,
    p_cantidad: cantidad,
    // Sin abono: el pago es por transferencia y lo registra el personal al validarlo.
    p_tipo_pago: "contado",
    p_abono_inicial: 0,
    p_metodo_pago: "transferencia",
    p_monto_total: total,
    // Un corte láser se hace en el taller; unas planchas salen de la tienda.
    p_ubicacion_actual: tipos.includes("CL") ? "taller" : "tienda",
    p_fecha_prometida: sumarDiasHabiles(hoyEnLima(), s.plazoDias),
    p_detalle: detalleDesdeLineas(c.lineas),
    p_observaciones: observaciones(c, s, total),
    p_cotizacion_id: c.id,
  });
  if (error || !codigo) return fallo(422, `No se pudo registrar el pedido: ${mensajeDeError(error)}`);

  // Lo que falta en el almacén, para que Logística lo sepa. No frena el pedido.
  try {
    const { data: pedido } = await db.from("pedidos").select("id").eq("codigo", codigo).maybeSingle();
    if (pedido) await revisarFaltantesDePedido(pedido.id, { libre: true, avisar: true });
  } catch (e) {
    console.warn("[tienda] revisar faltantes:", e);
  }
  return { ok: true, dato: codigo };
}
