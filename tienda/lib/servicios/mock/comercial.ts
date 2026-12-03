/**
 * Simulación del backend comercial: revalidación de precios, creación de
 * pedidos y de solicitudes de cotización.
 *
 * Corre en el servidor de la tienda (route handlers), nunca en el navegador, para
 * reproducir la regla que regirá en producción: el precio lo decide el backend.
 * NO crea pedidos reales: no hay base de datos, ni cobros, ni órdenes de
 * fabricación. Los códigos llevan el prefijo DEMO.
 */

import { z } from "zod";
import type {
  ConfiguracionGuardada,
  EstadoPedido,
  LineaCarrito,
  Pedido,
  SolicitudCotizacion,
} from "@/lib/dominio/tipos";
import { esquemaConfiguracion, validarEstricto } from "@/lib/configurador/motor";
import { plantillaPorId } from "@/lib/configurador/plantillas";
import { precioConfiguracion } from "@/lib/precios";
import { redondear } from "@/lib/precios/simulado/comun";
import { precioCorte } from "@/lib/precios/simulado/laser";
import { IGV } from "@/lib/precios/tipos";
import { validarDocumento } from "@/lib/validaciones";
import { precioDeLote, validarLoteEstricto } from "@/lib/laser/lote";
import type {
  LineaRevalidada,
  ServicioCotizaciones,
  ServicioPedidos,
  ServicioPrecios,
} from "../tipos";
import { PRODUCTOS } from "./datos/catalogo";
import { MATERIALES, VARIANTES_PLANCHA } from "./datos/materiales";

const ctx = { materiales: MATERIALES };

// ─── Validación de entrada ──────────────────────────────────────────────────

const esquemaArchivo = z.object({
  nombre: z.string().max(200),
  tamanoBytes: z.number().int().nonnegative().max(50 * 1024 * 1024),
  formato: z.enum(["dxf", "svg", "ai", "pdf", "imagen", "otro"]),
  referencia: z.string().max(200),
});

export const esquemaLinea = z.object({
  id: z.string().max(60),
  tipo: z.enum(["plancha", "estandar", "personalizado", "laser-figura", "laser-lote", "laser-archivo"]),
  productoId: z.string().max(80),
  nombre: z.string().max(200),
  resumen: z.array(z.string().max(300)).max(10),
  configuracion: esquemaConfiguracion.optional(),
  archivo: esquemaArchivo.optional(),
  varianteId: z.string().max(120).optional(),
  proceso: z.enum(["stock", "fabricacion", "corte-laser", "revision-tecnica"]),
  cantidad: z.number().int().min(1).max(10000),
  precioUnitario: z.number().nonnegative(),
  precioEstimado: z.boolean(),
  requiereRevision: z.boolean(),
  motivoRevision: z.string().max(300).optional(),
  plazoDias: z.number().int().nonnegative().max(90),
  tono: z.string().max(20).optional(),
  ilustracion: z.string().max(40),
  rutaEdicion: z.string().max(300).optional(),
  creadaEn: z.string().max(40),
});

export const esquemaLineas = z.array(esquemaLinea).min(1).max(50);

const esquemaCliente = z.object({
  nombre: z.string().trim().min(3).max(120),
  email: z.email().max(160),
  telefono: z.string().trim().regex(/^[+\d\s-]{7,20}$/),
  tipoDocumento: z.enum(["DNI", "RUC", "CE"]),
  numeroDocumento: z.string().trim().max(20),
  razonSocial: z.string().trim().max(160).optional(),
});

export const esquemaSolicitudPedido = z.object({
  claveIdempotencia: z.string().min(8).max(80),
  cliente: esquemaCliente,
  comprobante: z.enum(["boleta", "factura"]),
  entrega: z.discriminatedUnion("tipo", [
    z.object({ tipo: z.literal("recojo"), tienda: z.string().max(80) }),
    z.object({
      tipo: z.literal("envio"),
      direccion: z.string().trim().min(5).max(200),
      distrito: z.string().trim().min(2).max(80),
      provincia: z.string().trim().min(2).max(80),
      referencia: z.string().max(200).optional(),
    }),
  ]),
  pago: z.enum(["transferencia", "pasarela"]),
  lineas: esquemaLineas,
  notas: z.string().max(1000).optional(),
});

export const esquemaSolicitudCotizacion = z.object({
  claveIdempotencia: z.string().min(8).max(80),
  cliente: z.object({
    nombre: z.string().trim().min(3).max(120),
    email: z.email().max(160),
    telefono: z.string().trim().regex(/^[+\d\s-]{7,20}$/),
    empresa: z.string().trim().max(160).optional(),
    // Con pedidos reales se piden para buscar o crear al cliente en el sistema.
    tipoDocumento: z.enum(["DNI", "RUC", "CE"]).optional(),
    numeroDocumento: z.string().trim().max(20).optional(),
    razonSocial: z.string().trim().max(160).optional(),
  }),
  descripcion: z.string().trim().max(3000),
  lineas: z.array(esquemaLinea).max(50),
  adjuntos: z.array(esquemaArchivo).max(10),
});

// ─── Precios ────────────────────────────────────────────────────────────────

function conCantidad(conf: ConfiguracionGuardada, cantidad: number): ConfiguracionGuardada {
  return { ...conf, valores: { ...conf.valores, cantidad } };
}

function revalidarUna(l: LineaCarrito): LineaRevalidada {
  const base = { id: l.id, precioAnterior: l.precioUnitario };
  const mal = (problemas: string[]): LineaRevalidada => ({
    ...base,
    valida: false,
    precioUnitario: l.precioUnitario,
    requiereRevision: true,
    problemas,
  });

  switch (l.tipo) {
    case "personalizado":
    case "laser-figura": {
      if (!l.configuracion) return mal(["Falta la configuración del producto."]);
      const plantilla = plantillaPorId(l.configuracion.plantillaId);
      if (!plantilla) return mal(["El producto ya no está disponible."]);
      const conf = conCantidad(l.configuracion, l.cantidad);
      const r = validarEstricto(plantilla, conf, ctx);
      if (!r.ok) return mal(r.problemas.map((p) => p.mensaje));
      const precio = precioConfiguracion(plantilla, r.valores, ctx);
      const revision = r.problemas.filter((p) => p.nivel === "revision");
      return {
        ...base,
        valida: true,
        precioUnitario: precio.unitario,
        requiereRevision: revision.length > 0,
        problemas: revision.map((p) => p.mensaje),
      };
    }
    case "laser-lote": {
      const conf = l.configuracion;
      if (!conf?.piezas?.length) return mal(["Falta la lista de piezas."]);
      const r = validarLoteEstricto(conf, ctx);
      if (!r.ok) return mal(r.problemas);
      const piezas = conf.piezas.map((p) => ({ id: p.id, valores: p.valores }));
      const precio = precioDeLote(piezas, conf.valores, ctx, l.cantidad);
      return {
        ...base,
        valida: true,
        precioUnitario: Math.round((precio.total / l.cantidad) * 100) / 100,
        requiereRevision: r.revision,
        problemas: r.revision ? ["La lista requiere revisión por volumen."] : [],
      };
    }
    case "laser-archivo": {
      const v = l.configuracion?.valores ?? {};
      const m = MATERIALES.find((x) => x.id === v.material);
      if (!m || !m.laser.compatible || !m.laser.espesores.includes(Number(v.espesor)))
        return mal(["Material o espesor no compatible con corte láser."]);
      const ancho = Number(v.anchoMm), alto = Number(v.altoMm);
      if (!(ancho > 0 && alto > 0 && ancho <= 1300 && alto <= 1300)) return mal(["Medidas del diseño no válidas."]);
      const precio = precioCorte(
        { anchoMm: ancho, altoMm: alto, areaMm2: ancho * alto, perimetroMm: Number(v.perimetroMm) || 3 * 2 * (ancho + alto), inicios: Number(v.inicios) || 1 },
        { id: m.id, espesor: Number(v.espesor), color: String(v.color) },
        l.cantidad,
        { estimado: true },
      );
      return { ...base, valida: true, precioUnitario: precio.unitario, requiereRevision: true, problemas: ["Diseño propio: requiere revisión técnica del archivo."] };
    }
    case "estandar": {
      const p = PRODUCTOS.find((x) => x.id === l.productoId);
      const variante = p?.variantes?.find((x) => x.id === l.varianteId);
      if (!p || !variante) return mal(["El producto o la variante ya no está disponible."]);
      return { ...base, valida: true, precioUnitario: variante.precio, requiereRevision: false, problemas: [] };
    }
    case "plancha": {
      const variante = VARIANTES_PLANCHA.find((x) => x.sku === l.varianteId);
      if (!variante) return mal(["La plancha ya no está disponible."]);
      return { ...base, valida: true, precioUnitario: variante.precio, requiereRevision: false, problemas: [] };
    }
  }
}

export const preciosMock: ServicioPrecios = {
  async revalidar(lineas) {
    return lineas.map(revalidarUna);
  },
};

// ─── Pedidos y cotizaciones ─────────────────────────────────────────────────

/** Idempotencia: misma clave → mismo resultado (en memoria; en producción, en base). */
const procesadas = new Map<string, unknown>();

function codigo(prefijo: string) {
  const d = new Date();
  const aamm = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}`;
  const azar = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `DEMO-${prefijo}${aamm}-${azar}`;
}

export function costoEnvio(entrega: Pedido["entrega"]) {
  if (entrega.tipo === "recojo") return 0;
  return /lima|callao/i.test(entrega.provincia) ? 15 : 35;
}

/** Pedidos de demostración, validados con el servicio de precios que se le pase. */
export const pedidosDemo = (precios: ServicioPrecios): ServicioPedidos => ({
  async crear(entrada) {
    const parsed = esquemaSolicitudPedido.safeParse(entrada);
    if (!parsed.success)
      return { ok: false, error: "Revisa los datos del formulario.", detalles: parsed.error.issues.map((i) => i.path.join(".")) };
    const s = parsed.data as typeof entrada;
    const previa = procesadas.get(s.claveIdempotencia);
    if (previa) return { ok: true, dato: previa as Pedido };

    const doc = validarDocumento(s.cliente.tipoDocumento, s.cliente.numeroDocumento);
    if (doc) return { ok: false, error: doc };
    if (s.comprobante === "factura" && (s.cliente.tipoDocumento !== "RUC" || !s.cliente.razonSocial))
      return { ok: false, error: "Para factura se necesita RUC y razón social." };

    const revisadas = await precios.revalidar(s.lineas);
    const invalidas = revisadas.filter((r) => !r.valida);
    if (invalidas.length) return { ok: false, error: "Hay productos que no pudieron validarse.", detalles: invalidas.flatMap((r) => r.problemas) };
    if (revisadas.some((r) => r.requiereRevision))
      return { ok: false, error: "Algunos productos requieren revisión técnica: deben solicitarse como cotización." };

    const lineas = s.lineas.map((l) => ({ ...l, precioUnitario: revisadas.find((r) => r.id === l.id)!.precioUnitario }));
    const subtotal = redondear(lineas.reduce((t, l) => t + l.precioUnitario * l.cantidad, 0));
    const envio = costoEnvio(s.entrega);
    const total = redondear(subtotal + envio);
    const baseImponible = redondear(total / (1 + IGV));
    const ahora = new Date().toISOString();
    const estado: EstadoPedido = s.pago === "transferencia" ? "pago-pendiente" : "pago-confirmado";
    const pedido: Pedido = {
      codigo: codigo("P"),
      canal: "e-commerce",
      demo: true,
      creadoEn: ahora,
      cliente: s.cliente,
      comprobante: s.comprobante,
      entrega: s.entrega,
      pago: s.pago,
      lineas,
      totales: { total, baseImponible, igv: redondear(total - baseImponible), envio },
      estado,
      seguimiento: [
        { estado: "recibido", fecha: ahora, nota: "Pedido de demostración registrado (no se generó un pedido real)." },
        { estado, fecha: ahora, nota: s.pago === "transferencia" ? "Esperando la transferencia (simulado)." : "Pago simulado confirmado." },
      ],
    };
    procesadas.set(s.claveIdempotencia, pedido);
    return { ok: true, dato: pedido };
  },
});

export const pedidosMock = pedidosDemo(preciosMock);

/** Solicitudes de cotización de demostración (no llegan a ventas). */
export const cotizacionesDemo = (precios: ServicioPrecios): ServicioCotizaciones => ({
  async crear(entrada) {
    const parsed = esquemaSolicitudCotizacion.safeParse(entrada);
    if (!parsed.success)
      return { ok: false, error: "Revisa los datos del formulario.", detalles: parsed.error.issues.map((i) => i.path.join(".")) };
    const s = parsed.data as typeof entrada;
    const previa = procesadas.get(s.claveIdempotencia);
    if (previa) return { ok: true, dato: previa as SolicitudCotizacion };
    if (!s.lineas.length && !s.descripcion.trim() && !s.adjuntos.length)
      return { ok: false, error: "Cuéntanos qué necesitas o adjunta un archivo." };

    const revisadas = s.lineas.length ? await precios.revalidar(s.lineas) : [];
    const lineas = s.lineas.map((l) => ({ ...l, precioUnitario: revisadas.find((r) => r.id === l.id)?.precioUnitario ?? l.precioUnitario }));
    const ahora = new Date().toISOString();
    const cot: SolicitudCotizacion = {
      codigo: codigo("C"),
      canal: "e-commerce",
      demo: true,
      creadaEn: ahora,
      cliente: s.cliente,
      descripcion: s.descripcion,
      lineas,
      adjuntos: s.adjuntos,
      estado: "solicitada",
      seguimiento: [{ estado: "solicitada", fecha: ahora, nota: "Solicitud de demostración registrada (no se envió a ventas)." }],
    };
    procesadas.set(s.claveIdempotencia, cot);
    return { ok: true, dato: cot };
  },
});

export const cotizacionesMock = cotizacionesDemo(preciosMock);
