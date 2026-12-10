import "server-only";

/**
 * Pedidos y cotizaciones REALES (Fase 2): se registran en el sistema
 * administrativo (`POST /api/tienda/v1/pedidos` y `/cotizaciones`).
 *
 * Antes de enviar, la tienda vuelve a pedir el precio de cada línea al sistema
 * y lo compara con el que vio el cliente: si cambió, no se envía nada y se le
 * pide revisar el carrito. El sistema, a su vez, recalcula todo otra vez.
 * No se cobra nada: el pago es por transferencia y lo valida el personal.
 */

import type { LineaCarrito, Pedido, SolicitudCotizacion } from "@/lib/dominio/tipos";
import { validarDocumento } from "@/lib/validaciones";
import { piezasParaCotizar } from "@/lib/laser/cotizar";
import { esquemaSolicitudCotizacion, esquemaSolicitudPedido } from "../mock/comercial";
import type { ServicioCotizaciones, ServicioPedidos } from "../tipos";
import { accesorioDeLinea, cortesApi, catalogoActual, piezasDeArchivo } from "./index";
import { ErrorApi, llamar } from "./cliente";
import type { ClienteEnvioApi, LineaEnvioApi, RespuestaEnvioApi } from "./contrato";
import { claveGrupo } from "./adaptar";

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Registrar en el sistema crea la cotización y la orden en Odoo: puede tardar. */
const TIEMPO_REGISTRO_MS = 45_000;

type Preparada = { ok: true; linea: LineaEnvioApi; precioUnitario: number } | { ok: false; error: string };

/** La línea del carrito como la entiende el sistema, con el precio de ahora. */
export async function prepararLinea(l: LineaCarrito): Promise<Preparada> {
  const cat = await catalogoActual();
  if (l.tipo === "plancha") {
    const v = cat.variantes.find((x) => x.sku === l.varianteId);
    if (!v) return { ok: false, error: `${l.nombre}: la plancha ya no está disponible.` };
    const [grupoId] = v.sku.split("|");
    const [anchoCm, largoCm] = v.formatoId.split("x").map(Number);
    return {
      ok: true,
      precioUnitario: v.precio,
      linea: { tipo: "plancha", grupoId, anchoCm, largoCm, cantidad: l.cantidad, precioUnitario: v.precio },
    };
  }
  if (l.tipo === "laser-lote" || l.tipo === "laser-archivo") {
    const comun = l.configuracion?.valores ?? {};
    const grupo = cat.grupos.get(claveGrupo(String(comun.material), Number(comun.espesor), String(comun.color)));
    if (!grupo?.laser) return { ok: false, error: `${l.nombre}: ese material ya no se corta con láser.` };
    const piezas =
      l.tipo === "laser-lote" ? piezasParaCotizar(l.configuracion?.piezas ?? [], comun, l.cantidad).piezas : piezasDeArchivo(comun, l.cantidad);
    if (!piezas?.length) return { ok: false, error: `${l.nombre}: faltan las medidas de las piezas.` };
    const r = await cortesApi.cotizar({ material: String(comun.material), espesor: Number(comun.espesor), color: String(comun.color), piezas });
    if (!r.ok) return { ok: false, error: `${l.nombre}: ${r.problema}` };
    const archivo = l.archivo ? ` · archivo ${l.archivo.nombre}` : "";
    return {
      ok: true,
      precioUnitario: r2(r.cotizacion.total / l.cantidad),
      linea: {
        tipo: "corte",
        grupoId: grupo.id,
        piezas,
        total: r.cotizacion.total,
        descripcion: `${l.nombre}${archivo}: ${l.resumen.join(" · ")}`.slice(0, 500),
        revision: l.tipo === "laser-archivo" || l.requiereRevision,
      },
    };
  }
  if (l.tipo === "estandar") {
    const v = await accesorioDeLinea(l);
    if (!v) return { ok: false, error: `${l.nombre}: ese accesorio ya no está disponible.` };
    return {
      ok: true,
      precioUnitario: v.precio,
      linea: { tipo: "accesorio", accesorioId: v.id, cantidad: l.cantidad, precioUnitario: v.precio },
    };
  }
  return { ok: false, error: `${l.nombre}: este producto aún no se vende en la tienda.` };
}

/** Prepara todas las líneas; si algún precio cambió respecto al carrito, no se envía nada. */
async function prepararTodas(lineas: LineaCarrito[]) {
  const listas: LineaEnvioApi[] = [];
  for (const l of lineas) {
    const p = await prepararLinea(l);
    if (!p.ok) return { ok: false as const, error: p.error };
    if (Math.abs(p.precioUnitario - l.precioUnitario) > 0.01) {
      return { ok: false as const, error: "Un precio cambió desde que lo agregaste. Revisa tu carrito antes de continuar." };
    }
    listas.push(p.linea);
  }
  return { ok: true as const, lineas: listas };
}

function seguimientoUrl(token: string | null) {
  const base = (process.env.TIENDA_SEGUIMIENTO_URL ?? process.env.TIENDA_API_URL)?.trim().replace(/\/+$/, "");
  return token && base ? `${base}/seguimiento/${token}` : undefined;
}

const mensajeDe = (e: unknown) =>
  e instanceof ErrorApi && e.status < 500 ? e.message : "No pudimos registrar tu solicitud ahora. Intenta en unos minutos.";

export const pedidosReales: ServicioPedidos = {
  async crear(entrada) {
    const parsed = esquemaSolicitudPedido.safeParse(entrada);
    if (!parsed.success)
      return { ok: false, error: "Revisa los datos del formulario.", detalles: parsed.error.issues.map((i) => i.path.join(".")) };
    const s = parsed.data as typeof entrada;
    if (s.pago !== "transferencia") return { ok: false, error: "Por ahora solo aceptamos pago por transferencia." };
    const doc = validarDocumento(s.cliente.tipoDocumento, s.cliente.numeroDocumento);
    if (doc) return { ok: false, error: doc };
    if (s.comprobante === "factura" && (s.cliente.tipoDocumento !== "RUC" || !s.cliente.razonSocial))
      return { ok: false, error: "Para factura se necesita RUC y razón social." };
    if (s.lineas.some((l) => l.requiereRevision))
      return { ok: false, error: "Algunos productos requieren revisión técnica: deben solicitarse como cotización." };

    try {
      const prep = await prepararTodas(s.lineas);
      if (!prep.ok) return { ok: false, error: prep.error };
      const r = await llamar<{ pedido: RespuestaEnvioApi }>("/pedidos", {
        method: "POST",
        tiempoMs: TIEMPO_REGISTRO_MS,
        body: {
          claveIdempotencia: s.claveIdempotencia,
          cliente: s.cliente satisfies ClienteEnvioApi,
          lineas: prep.lineas,
          notas: s.notas,
          comprobante: s.comprobante,
          entrega:
            s.entrega.tipo === "recojo"
              ? { tipo: "recojo" }
              : { tipo: "envio", direccion: s.entrega.direccion, distrito: s.entrega.distrito, provincia: s.entrega.provincia, referencia: s.entrega.referencia },
          plazoDias: Math.max(1, ...s.lineas.map((l) => l.plazoDias)),
        },
      });
      const total = r2(r.pedido.total);
      const base = r2(total / 1.18);
      const ahora = new Date().toISOString();
      const pedido: Pedido = {
        codigo: r.pedido.pedido ?? r.pedido.referencia,
        canal: "e-commerce",
        demo: false,
        referencia: r.pedido.referencia,
        seguimientoUrl: seguimientoUrl(r.pedido.tokenSeguimiento),
        creadoEn: ahora,
        cliente: s.cliente,
        comprobante: s.comprobante,
        entrega: s.entrega,
        pago: s.pago,
        lineas: s.lineas,
        // El envío se coordina aparte: no está en el total.
        totales: { total, baseImponible: base, igv: r2(total - base), envio: 0 },
        estado: "pago-pendiente",
        seguimiento: [
          { estado: "recibido", fecha: ahora, nota: "Pedido registrado." },
          { estado: "pago-pendiente", fecha: ahora, nota: "Esperando tu transferencia. Te escribiremos para confirmarla." },
        ],
      };
      return { ok: true, dato: pedido };
    } catch (e) {
      console.error("[tienda] registrar pedido:", (e as Error).message);
      return { ok: false, error: mensajeDe(e) };
    }
  },
};

export const cotizacionesReales: ServicioCotizaciones = {
  async crear(entrada) {
    const parsed = esquemaSolicitudCotizacion.safeParse(entrada);
    if (!parsed.success)
      return { ok: false, error: "Revisa los datos del formulario.", detalles: parsed.error.issues.map((i) => i.path.join(".")) };
    const s = parsed.data as typeof entrada;
    if (!s.lineas.length)
      return { ok: false, error: "Por ahora cotizamos desde el carrito o el editor de corte. Para otros proyectos, escríbenos por WhatsApp." };
    const c = s.cliente;
    if (!c.tipoDocumento || !c.numeroDocumento) return { ok: false, error: "Ingresa tu DNI o RUC." };
    const doc = validarDocumento(c.tipoDocumento, c.numeroDocumento);
    if (doc) return { ok: false, error: doc };

    try {
      const prep = await prepararTodas(s.lineas);
      if (!prep.ok) return { ok: false, error: prep.error };
      const adjuntos = s.adjuntos.length ? `Archivos que el cliente enviará aparte: ${s.adjuntos.map((a) => a.nombre).join(", ")}.` : "";
      const r = await llamar<{ cotizacion: RespuestaEnvioApi }>("/cotizaciones", {
        method: "POST",
        tiempoMs: TIEMPO_REGISTRO_MS,
        body: {
          claveIdempotencia: s.claveIdempotencia,
          cliente: {
            nombre: c.nombre,
            email: c.email,
            telefono: c.telefono,
            tipoDocumento: c.tipoDocumento,
            numeroDocumento: c.numeroDocumento,
            razonSocial: c.razonSocial || c.empresa,
          } satisfies ClienteEnvioApi,
          lineas: prep.lineas,
          notas: [s.descripcion, adjuntos].filter(Boolean).join("\n").slice(0, 2000) || undefined,
        },
      });
      const ahora = new Date().toISOString();
      const cot: SolicitudCotizacion = {
        codigo: r.cotizacion.referencia,
        canal: "e-commerce",
        demo: false,
        creadaEn: ahora,
        cliente: s.cliente,
        descripcion: s.descripcion,
        lineas: s.lineas,
        adjuntos: s.adjuntos,
        estado: "solicitada",
        seguimiento: [{ estado: "solicitada", fecha: ahora, nota: "Solicitud registrada. Un asesor la revisará." }],
      };
      return { ok: true, dato: cot };
    } catch (e) {
      console.error("[tienda] registrar cotización:", (e as Error).message);
      return { ok: false, error: mensajeDe(e) };
    }
  },
};
