/**
 * Las reglas del modelo, en Zod, en un solo sitio.
 *
 * Hay dos capas y no sobra ninguna:
 *
 *   - Los esquemas `Form…` validan lo que se escribe en pantalla, donde todo llega
 *     como texto y los campos vacíos son `""`. Los consume `zodResolver`.
 *   - Los esquemas de *payload* validan lo que viaja a una Server Action, ya con
 *     tipos de verdad y `null` en vez de `""`. Se vuelven a comprobar en el
 *     servidor porque una Server Action es un POST público: que el formulario haya
 *     validado no dice nada de quien manda el POST a mano.
 *
 * Las reglas comunes viven en `reglasDelPedido` y `reglaDelDocumento`, así que
 * cambiarlas una vez las cambia en las dos capas. Lo que valide Postgres después
 * es la última palabra; esto solo evita el viaje.
 */

import { z } from "zod";
import { esquemaForma } from "./cortes/figuras";
import { esquemaFijas } from "./cortes/guardado";
import { admiteDecimales, type TipoPedido } from "./dominio";
import { rucValido, soloDigitos, tipoDeDocumento } from "./busqueda-inteligente";
import { PLANCHAS_MAXIMAS, hastaDosDecimales } from "./pedido-lineas";
import { hoy } from "./fecha";
import { LARGO_MAXIMO_PASSWORD, LARGO_MINIMO_PASSWORD, evaluarPassword } from "./fortaleza-password";

/* ── Piezas sueltas ─────────────────────────────────────────────────────────── */

/** DNI peruano y carné de extranjería. Lo mismo que el CHECK de `envios_provincia`. */
export const FORMATO_DOCUMENTO = {
  DNI: { regex: /^\d{8}$/, largo: 8, ayuda: "8 dígitos" },
  CE: { regex: /^[A-Za-z0-9]{9,12}$/, largo: 12, ayuda: "9 a 12 caracteres" },
} as const;

/**
 * La numeración de la SUNAT (factura `F`, boleta `B`) más dos comprobantes internos
 * (proforma `P`, nota de venta `NV`): letra(s) del tipo, serie de 3 y correlativo de
 * hasta 8. El mismo patrón que el CHECK `pedidos_comprobante_formato`.
 */
export const FORMATO_COMPROBANTE = {
  regex: /^(?:[FBP]|NV)\d{3}-\d{1,8}$/,
  ejemplo: "F001-004512",
  ayuda:
    "Formato esperado: F001-004512 (factura), B001-004512 (boleta), P001-004512 (proforma) o NV001-004512 (nota de venta)",
} as const;

/**
 * `P2611-001` (pedido, año 26, mes 11, correlativo) o, en los pedidos anteriores,
 * `LCL_2026_H4TP`. El mismo regex que `pedidos_codigo_formato`.
 */
export const FORMATO_CODIGO =
  /^(?:P\d{4}-\d{3}|[LP](?:CL|CM|SP|PT|AC|MX)_\d{4}_[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4})$/;

/** Cuántos decimales trae un número tal como lo escribió quien lo tecleó. */
export const decimalesDe = (n: number) => (String(n).split(".")[1] ?? "").length;

const tipoPedido = z.enum(["CL", "CM", "SP", "PT", "AC"]);
const productoTerminado = z.enum([
  "cajas",
  "anforas",
  "displays",
  "porta_afiches",
  "letras",
  "letreros",
  "alzadores",
  "tarecos",
  "atriles",
  "bandejas",
  "exhibidores",
  "pivotante",
  "otro",
]);
const lugarEntrega = z.enum(["tienda", "taller", "domicilio", "agencia"]);
const ubicacion = z.enum(["tienda", "taller", "agencia"]);
const estadoPedido = z.enum([
  "registrado",
  "en_proceso",
  "observado",
  "listo",
  "en_transito",
  "entregado",
  "anulado",
]);
const tipoPago = z.enum(["contado", "a_cuenta", "credito"]);
const metodoPago = z.enum(["efectivo", "yape_plin", "transferencia", "tarjeta", "otro"]);

const tipoDocumentoVenta = z.enum(["boleta_factura", "nota_venta"], "Elige Boleta/Factura o Nota de venta");
const destinoCobroNota = z.enum(["caja", "zarela", "clever"]);

function reglasNotaVenta(v: {
  tipoDocumentoVenta: string;
  esProvincia: boolean;
  tipoPago: z.infer<typeof tipoPago>;
  cobrarDespues?: boolean;
  metodoPago: z.infer<typeof metodoPago>;
  destinoCobroNota?: z.infer<typeof destinoCobroNota> | null;
  ordenCompra?: string | null;
}, ctx: z.RefinementCtx) {
  if (v.tipoDocumentoVenta !== "nota_venta") return;

  if (v.esProvincia) {
    ctx.addIssue({ code: "custom", path: ["entrega"], message: "La nota de venta solo admite entregas en Lima." });
  }
  if (v.tipoPago !== "contado" || v.cobrarDespues) {
    ctx.addIssue({ code: "custom", path: ["tipoPago"], message: "La nota de venta se paga al contado." });
  }
  if (v.ordenCompra) {
    ctx.addIssue({ code: "custom", path: ["ordenCompra"], message: "La nota de venta no admite orden de compra." });
  }
  if (v.metodoPago !== "efectivo" && v.metodoPago !== "yape_plin") {
    ctx.addIssue({ code: "custom", path: ["metodoPago"], message: "Elige Efectivo o Yape / Plin." });
  }
  if (v.metodoPago === "yape_plin" && v.destinoCobroNota !== "zarela" && v.destinoCobroNota !== "clever") {
    ctx.addIssue({ code: "custom", path: ["destinoCobroNota"], message: "Elige si el pago entró a Zarela o Clever." });
  }
  if (v.metodoPago === "efectivo" && v.destinoCobroNota && v.destinoCobroNota !== "caja") {
    ctx.addIssue({ code: "custom", path: ["destinoCobroNota"], message: "El efectivo va a Caja." });
  }
}

/**
 * Si el método necesita que se diga a qué cuenta de la empresa entró el dinero.
 * El efectivo va a caja; Yape / Plin, a la cuenta elegida para eso en
 * Configuración (aunque se puede cambiar). Lo demás hay que elegirlo: es lo que
 * decide el diario del pago en Odoo.
 */
export const pideCuenta = (metodo: z.infer<typeof metodoPago>) =>
  metodo === "transferencia" || metodo === "tarjeta" || metodo === "otro";

const cuentaBancariaId = z.uuid("Elige la cuenta").nullable();

/**
 * Número de operación (o referencia) de una transferencia. Texto libre y
 * opcional: hay bancos, como BBVA, que no dan número, y ahí solo se escribe el
 * banco. Va en cada abono y de ahí a las observaciones de la factura.
 */
const operacionPago = z
  .string()
  .trim()
  .max(40, "Es muy largo (máximo 40 caracteres)")
  .nullish()
  .transform((v) => v || null);
const MENSAJE_CUENTA = "Elige la cuenta donde entró el dinero";
const tipoDocumento = z.enum(["DNI", "CE"]);
const plazoCredito = z.union([
  z.literal(1),
  z.literal(7),
  z.literal(15),
  z.literal(30),
  z.literal(90),
]);

const codigo = z.string().regex(FORMATO_CODIGO, "Código de pedido inválido");
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
/** Un `numeric(10,2)`: dos decimales y no más de 8 enteros. */
const dinero = z
  .number()
  .min(0, "No puede ser negativo")
  .max(99_999_999.99, "El monto es demasiado grande")
  .refine((n) => decimalesDe(n) <= 2, "Como máximo 2 decimales");

/** Cuántos métodos de pago caben en un mismo cobro, contando el primero. */
export const MAX_METODOS_PAGO = 5;

/**
 * Otro método con el que se pagó en el mismo cobro (una parte en efectivo y otra
 * por transferencia, por ejemplo). Es un abono más, con su cuenta y su operación.
 */
export const esquemaPagoAdicional = z
  .object({
    monto: dinero.refine((n) => n > 0, "El monto tiene que ser mayor que cero"),
    metodo: metodoPago,
    cuentaId: cuentaBancariaId.default(null),
    operacion: operacionPago,
  })
  .refine((v) => !pideCuenta(v.metodo) || !!v.cuentaId, { path: ["cuentaId"], message: MENSAJE_CUENTA });

const pagosAdicionales = z
  .array(esquemaPagoAdicional)
  .max(MAX_METODOS_PAGO - 1, `Como máximo ${MAX_METODOS_PAGO} métodos de pago`)
  .default([]);

/**
 * Una fila de pago tal como la llena el formulario: el monto es texto mientras
 * se escribe. `lib/pagos-varios.ts` la revisa y la convierte.
 */
const filaPagoForm = z.object({
  monto: z.string(),
  metodo: metodoPago,
  cuentaId: z.string().nullable(),
  operacion: z.string().max(40, "Es muy largo (máximo 40 caracteres)"),
});

/* ── Reglas compartidas por las dos capas ───────────────────────────────────── */

interface DatosDeTrabajo {
  tipos: TipoPedido[];
  producto?: string | null;
  cantidad: number;
}

/** Producto terminado y decimales: las dos reglas que dependen de `tipos`. */
function reglasDelPedido(v: DatosDeTrabajo, ctx: z.RefinementCtx) {
  if (v.tipos.includes("PT") && !v.producto) {
    ctx.addIssue({
      code: "custom",
      path: ["producto"],
      message: "Un producto terminado necesita su tipo",
    });
  }
  // Media plancha se corta; media caja no existe.
  if (!admiteDecimales(v.tipos) && !Number.isInteger(v.cantidad)) {
    ctx.addIssue({
      code: "custom",
      path: ["cantidad"],
      message: "Solo números enteros. Los decimales son para las planchas.",
    });
  }
  if (admiteDecimales(v.tipos) && decimalesDe(v.cantidad) > 2) {
    ctx.addIssue({ code: "custom", path: ["cantidad"], message: "Como máximo 2 decimales" });
  }
}

function reglaDelDocumento(
  v: { tipoDocumento: "DNI" | "CE"; numeroDocumento?: string | null },
  ctx: z.RefinementCtx,
) {
  if (v.numeroDocumento && !FORMATO_DOCUMENTO[v.tipoDocumento].regex.test(v.numeroDocumento)) {
    ctx.addIssue({
      code: "custom",
      path: ["numeroDocumento"],
      message: `El ${v.tipoDocumento} tiene ${FORMATO_DOCUMENTO[v.tipoDocumento].ayuda}`,
    });
  }
}

/* ── Capa 1: formularios ────────────────────────────────────────────────────── */

/** La orden de compra del cliente: opcional, sale en la factura. */
const MAX_ORDEN_COMPRA = 60;
const MENSAJE_ORDEN_COMPRA = `La orden de compra es muy larga (máximo ${MAX_ORDEN_COMPRA} caracteres)`;

/**
 * Registro de un pedido (`components/nuevo-pedido-form.tsx`).
 *
 * El cliente y las líneas —productos de Odoo y cortes a medida— no están aquí:
 * se arman con los buscadores, no con campos de texto, y el formulario los lleva
 * aparte. Esto es lo demás: a dónde va, cuándo y cómo se paga.
 */
export const esquemaFormNuevoPedido = z
  .object({
    tipoDocumentoVenta,
    solicitudPos: z.uuid().optional(),
    destinoCobroNota: destinoCobroNota.nullish(),
    destino: z.enum(["local", "provincia"]),
    entrega: lugarEntrega,
    // Llega sin valor a propósito: quien registra tiene que decir si va para el
    // taller o para la tienda.
    ubicacion: z.enum(["taller", "tienda"], { error: "Elige si el pedido va para el taller o para la tienda" }),
    direccion: z.string().trim().optional(),
    departamentoId: z.coerce.number().int().positive().optional(),
    provinciaId: z.coerce.number().int().positive().optional(),
    distritoId: z.coerce.number().int().positive().optional(),
    agencia: z.string().trim().optional(),
    personaQueRecoge: z.string().trim().optional(),
    tipoDocumento,
    numeroDocumento: z.string().trim().optional(),
    telefono: z.string().trim().optional(),
    flete: z.coerce.number().min(0).optional(),
    fletePagado: z.boolean().optional(),
    observacionesEnvio: z.string().trim().optional(),
    fechaPrometida: z.string().min(1, "La fecha prometida es obligatoria"),
    tipoPago,
    plazoCredito: z.coerce.number().optional(),
    metodoPago,
    abono: z.coerce.number().min(0, "No puede ser negativo").optional(),
    /** A qué cuenta entró el abono, si no fue en efectivo. */
    cuentaAbono: z.string().optional(),
    operacionAbono: z.string().trim().max(40, "Es muy largo (máximo 40 caracteres)").optional(),
    /** Los demás métodos con los que se paga en el acto, además del primero. */
    pagosAdicionales: z.array(filaPagoForm).optional(),
    /** El cliente pide el comprobante antes de pagar: no se cobra nada al registrar. */
    cobrarDespues: z.boolean().optional(),
    responsableId: z.string().optional(),
    /** Quién entrega el pedido y cómo. */
    notasEntrega: z.string().trim().max(1000, "Las notas son demasiado largas").optional(),
    ordenCompra: z.string().trim().max(MAX_ORDEN_COMPRA, MENSAJE_ORDEN_COMPRA).optional(),
    observaciones: z.string().trim().optional(),
  })
  .superRefine((v, ctx) => {
    reglasNotaVenta({ ...v, esProvincia: v.destino === "provincia" }, ctx);
    if (v.destino === "local" && v.entrega === "domicilio" && !v.direccion) {
      ctx.addIssue({ code: "custom", path: ["direccion"], message: "Falta la dirección" });
    }
    if (v.destino === "provincia" && !v.departamentoId) {
      ctx.addIssue({ code: "custom", path: ["departamentoId"], message: "Elige el departamento" });
    }
    reglaDelDocumento(v, ctx);
    if (v.tipoPago === "credito" && !v.plazoCredito) {
      ctx.addIssue({ code: "custom", path: ["plazoCredito"], message: "Elige el plazo del crédito" });
    }
    const cobra = !v.cobrarDespues && (v.tipoPago === "contado" || (v.tipoPago === "a_cuenta" && Number(v.abono ?? 0) > 0));
    if (cobra && pideCuenta(v.metodoPago) && !v.cuentaAbono) {
      ctx.addIssue({ code: "custom", path: ["cuentaAbono"], message: MENSAJE_CUENTA });
    }
    // Una promesa para ayer no ordena nada en el taller. ISO corto: se comparan como texto.
    if (v.fechaPrometida && v.fechaPrometida < hoy()) {
      ctx.addIssue({ code: "custom", path: ["fechaPrometida"], message: "La fecha prometida no puede ser anterior a hoy" });
    }
  });

/** Corrección de los datos de un pedido ya registrado (`components/editar-pedido.tsx`). */
export const esquemaFormDatos = z
  .object({
    cliente: z.string().trim().min(3, "Escribe el nombre del cliente"),
    telefonoCliente: z.string().trim().optional(),
    tipos: z.array(tipoPedido).min(1, "Elige al menos un tipo de pedido"),
    producto: productoTerminado.optional(),
    cantidad: z.coerce.number().positive("La cantidad tiene que ser mayor que cero"),
    entrega: lugarEntrega,
    direccion: z.string().trim().optional(),
    detalle: z.string().trim().optional(),
    observaciones: z.string().trim().optional(),
    notasEntrega: z.string().trim().max(1000, "Las notas de la entrega son demasiado largas").optional(),
    ordenCompra: z.string().trim().max(MAX_ORDEN_COMPRA, MENSAJE_ORDEN_COMPRA).optional(),
    plazoCredito: z.coerce.number().optional(),
  })
  .superRefine((v, ctx) => {
    reglasDelPedido({ tipos: v.tipos, producto: v.producto, cantidad: v.cantidad }, ctx);
    if (v.entrega === "domicilio" && !v.direccion) {
      ctx.addIssue({ code: "custom", path: ["direccion"], message: "Falta la dirección" });
    }
  });

/** Datos de la agencia y de quien recoge (`components/editar-pedido.tsx`). */
export const esquemaFormEnvio = z
  .object({
    departamentoId: z.coerce.number().int().positive("Elige el departamento"),
    provinciaId: z.coerce.number().int().positive().optional(),
    distritoId: z.coerce.number().int().positive().optional(),
    agencia: z.string().trim().optional(),
    personaQueRecoge: z.string().trim().optional(),
    tipoDocumento,
    numeroDocumento: z.string().trim().optional(),
    telefono: z.string().trim().optional(),
    montoFlete: z.coerce.number().min(0, "No puede ser negativo"),
    fletePagado: z.boolean(),
    observacionesEnvio: z.string().trim().optional(),
  })
  .superRefine(reglaDelDocumento);

/**
 * Abono (`components/registrar-abono.tsx`). Es una fábrica porque el tope es el
 * saldo del pedido, que solo se conoce al pintar el diálogo.
 */
export const esquemaFormAbono = (saldo: number) =>
  z
    .object({
      monto: z.coerce
        .number()
        .positive("El monto tiene que ser mayor que cero")
        .max(saldo, `Como máximo el saldo: S/ ${saldo.toFixed(2)}`),
      metodo: metodoPago,
      cuentaId: cuentaBancariaId,
      operacion: z.string().trim().max(40, "Es muy largo (máximo 40 caracteres)").optional(),
      /** Los demás métodos de este mismo abono. */
      adicionales: z.array(filaPagoForm).optional(),
    })
    .refine((v) => !pideCuenta(v.metodo) || !!v.cuentaId, { path: ["cuentaId"], message: MENSAJE_CUENTA });

/**
 * Motivo y comprobante del diálogo de cambio de estado (`components/acciones-pedido.tsx`).
 * El campo vacío es válido aquí: el motivo lo exige el estado de destino y el
 * comprobante es siempre opcional. Sin el `or(literal(""))`, el valor inicial "" fallaría el regex y el
 * formulario no llegaría a enviarse nunca.
 */
export const esquemaFormEstado = z.object({
  motivo: z
    .string()
    .trim()
    .min(8, "Explica el motivo en al menos 8 caracteres")
    .or(z.literal(""))
    .optional(),
  numeroComprobante: z
    .string()
    .trim()
    .regex(FORMATO_COMPROBANTE.regex, FORMATO_COMPROBANTE.ayuda)
    .or(z.literal(""))
    .optional(),
});

/* ── Capa 2: lo que viaja a las Server Actions ──────────────────────────────── */

/**
 * El envío a provincia se escribe por id, no por nombre: `provincia_id` cuelga de
 * `departamento_id` con una FK compuesta, y mandar el nombre obligaría a resolverlo
 * dos veces y a confiar en que coincide.
 */
export const esquemaEnvio = z
  .object({
    departamentoId: z.number().int().positive(),
    provinciaId: z.number().int().positive().nullable(),
    /** Opcional. Sin provincia no hay distrito: la FK compuesta cuelga de ella. */
    distritoId: z.number().int().positive().nullable().optional(),
    agencia: z.string().trim().nullable(),
    personaQueRecoge: z.string().trim().nullable(),
    tipoDocumento,
    numeroDocumento: z.string().trim().nullable(),
    telefono: z.string().trim().nullable(),
    montoFlete: dinero,
    fletePagado: z.boolean(),
    observacionesEnvio: z.string().trim().nullable(),
  })
  .superRefine((v, ctx) => {
    reglaDelDocumento(v, ctx);
    if (v.distritoId && !v.provinciaId) {
      ctx.addIssue({ code: "custom", path: ["distritoId"], message: "Elige la provincia del distrito" });
    }
  });

/* El alta de un pedido (`esquemaRegistroPedido`) está al final: depende de las
   líneas de la cotización, que se definen más abajo. */

export const esquemaDatosEditables = z
  .object({
    cliente: z.string().trim().min(3),
    telefonoCliente: z.string().trim().nullable(),
    tipos: z
      .array(tipoPedido)
      .min(1)
      .refine((t) => new Set(t).size === t.length, "Hay un tipo repetido"),
    producto: productoTerminado.nullable(),
    cantidad: z.number().positive(),
    entrega: lugarEntrega,
    direccion: z.string().trim().nullable(),
    detalle: z.string(),
    observaciones: z.string().trim().nullable(),
    notasEntrega: z.string().trim().max(1000, "Las notas de la entrega son demasiado largas").nullable(),
    // Sin ella (un diálogo abierto antes de que existiera) no se toca.
    ordenCompra: z.string().trim().max(MAX_ORDEN_COMPRA, MENSAJE_ORDEN_COMPRA).nullish(),
    plazoCredito: plazoCredito.nullable(),
  })
  .superRefine((v, ctx) => {
    reglasDelPedido(v, ctx);
    if (v.entrega === "domicilio" && !v.direccion) {
      ctx.addIssue({ code: "custom", path: ["direccion"], message: "Falta la dirección" });
    }
  });

const planchasUsadas = z.object({
  posicion: z.number().int().min(0).max(32767),
  planchas: z
    .number({ error: "Escribe cuántas planchas se usaron" })
    .min(0, "No pueden ser menos de cero planchas")
    .max(PLANCHAS_MAXIMAS, "Son demasiadas planchas")
    .refine(hastaDosDecimales, "Hasta dos decimales"),
  /** Si el corte mezcla formatos: lo usado de cada uno, por código. `planchas` es la suma. */
  porFormato: z
    .record(
      z.string().trim().min(1).max(40),
      z
        .number({ error: "Escribe cuántas planchas se usaron" })
        .min(0, "No pueden ser menos de cero planchas")
        .max(PLANCHAS_MAXIMAS, "Son demasiadas planchas")
        .refine(hastaDosDecimales, "Hasta dos decimales"),
    )
    .nullable()
    .optional(),
});

/** Lo que se usó en un producto terminado: productos de Odoo y cuánto de cada uno. */
const materialesDeTerminado = z.object({
  posicion: z.number().int().min(0).max(32767),
  usados: z
    .array(
      z.object({
        productoId: z.number().int().positive(),
        cantidad: z
          .number({ error: "La cantidad usada tiene que ser un número" })
          .min(0, "La cantidad usada no puede ser negativa")
          .max(99_999, "Esa cantidad no es razonable")
          .refine((n) => decimalesDe(n) <= 3, "La cantidad usada admite hasta 3 decimales"),
      }),
    )
    .max(60, "Son demasiados materiales para un solo producto"),
});

export const esquemaCambioEstado = z.object({
  codigo,
  estado: estadoPedido,
  // El motivo es obligatorio según el destino, y eso lo decide la acción. El
  // comprobante es opcional; la acción solo lo guarda si quien entrega es Administración.
  motivo: z.string().trim().min(8, "Explica el motivo en al menos 8 caracteres").nullable(),
  numeroComprobante: z
    .string()
    .trim()
    .regex(FORMATO_COMPROBANTE.regex, FORMATO_COMPROBANTE.ayuda)
    .nullable(),
  /**
   * Al pasar a Listo: cuántas planchas se usaron de verdad en cada corte, por la
   * posición de su línea. Lo que se descuenta del stock en Odoo.
   */
  planchas: z.array(planchasUsadas).max(100).optional(),
  /**
   * Al pasar a Listo, en los cortes y los productos terminados: los pedazos de
   * plancha que de verdad se guardaron, y a qué almacén fue cada uno, por la
   * posición de su línea.
   */
  sobrantes: z
    .array(
      z.object({
        posicion: z.number().int().min(0).max(32767),
        piezas: z
          .array(
            z.object({
              largo: z.number().positive("Escribe el largo del sobrante").max(1000),
              ancho: z.number().positive("Escribe el ancho del sobrante").max(1000),
              ubicacion: z.string().trim().max(80).transform((v) => v || null).nullable(),
              /** A qué almacén se fue. */
              almacenId: z.uuid("Elige a qué almacén se fue cada sobrante"),
              /** En un producto terminado: de qué material es (en un corte, el del corte). */
              grupoId: z.uuid("Elige el material del sobrante").nullable().optional(),
            }),
          )
          .max(50),
      }),
    )
    .max(100)
    .optional(),
  /**
   * Al pasar a Listo: lo que de verdad se usó en cada producto terminado, por la
   * posición de su línea. Lo que se descuenta del stock en Odoo.
   */
  materiales: z.array(materialesDeTerminado).max(100).optional(),
});

export const esquemaMaterialesUsados = z.object({
  codigo,
  materiales: z.array(materialesDeTerminado).min(1).max(100),
});

export const esquemaUbicacion = z.object({ codigo, ubicacion });

export const esquemaCodigo = z.object({ codigo });

export const esquemaPlanchasUsadas = z.object({
  codigo,
  planchas: z.array(planchasUsadas).min(1).max(100),
});

export const esquemaResponsable = z.object({
  codigo,
  responsableId: z.uuid().nullable(),
});

export const esquemaAbono = z
  .object({
    codigo,
    monto: dinero.refine((n) => n > 0, "El monto tiene que ser mayor que cero"),
    /* Lo que quien registra veía como pagado: si la base tiene otra cosa, no entra. */
    pagadoVisto: z.number().min(0),
    metodo: metodoPago,
    cuentaId: cuentaBancariaId.default(null),
    operacion: operacionPago,
    /** Los demás métodos con los que se pagó en este mismo abono. */
    adicionales: pagosAdicionales,
  })
  .refine((v) => !pideCuenta(v.metodo) || !!v.cuentaId, { path: ["cuentaId"], message: MENSAJE_CUENTA });

/* ── Comprobante en Odoo ────────────────────────────────────────────────────── */

/**
 * Emitir la factura o boleta en Odoo. El número de operación ya no se pide acá:
 * va en cada abono y se copia solo a las observaciones de la factura.
 */
export const esquemaComprobanteOdoo = z.object({
  codigo,
  tipo: z.enum(["factura", "boleta"], "Elige factura o boleta"),
  plazoDias: z.coerce.number().int("Días enteros").min(0).max(365, "Hasta 365 días").nullable(),
});

/* ── Avisos ─────────────────────────────────────────────────────────────────── */

/**
 * Lo que devuelve `pushManager.subscribe()` en el navegador, ya aplanado.
 *
 * `endpoint` es una URL del servicio de push (FCM, Mozilla, Apple) y llega del
 * cliente, así que se comprueba que sea https: la fila termina en una tabla que
 * la Edge Function usa como destino de un POST.
 */
export const esquemaSuscripcion = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  p256dh: z.string().min(1).max(200),
  auth: z.string().min(1).max(200),
  navegador: z.string().max(300).nullable(),
});

export const esquemaBajaSuscripcion = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
});

/** `usuarioId: null` desenlaza al trabajador; es un estado válido, no un borrado. */
export const esquemaEnlaceTrabajador = z.object({
  trabajadorId: z.uuid(),
  usuarioId: z.uuid().nullable(),
});

/* ── Contraseña ─────────────────────────────────────────────────────────────── */

/**
 * Supabase Auth se conforma con 6 caracteres. Aquí se exige una contraseña segura
 * (ver `fortaleza-password.ts`) porque la primera de una cuenta la eligió otra
 * persona y ya circuló por un chat: la que la reemplaza no puede ser débil.
 *
 * El techo no es una preferencia: bcrypt solo mira los primeros 72 bytes, y
 * GoTrue rechaza lo que pase de ahí con un error que no explica nada.
 */
export { LARGO_MINIMO_PASSWORD, LARGO_MAXIMO_PASSWORD };

export const esquemaCambioPassword = z
  .object({
    password: z
      .string()
      .max(LARGO_MAXIMO_PASSWORD, `Como máximo ${LARGO_MAXIMO_PASSWORD} caracteres`)
      .superRefine((valor, ctx) => {
        // La misma regla que pinta la barra: verde en pantalla ⇔ aceptada aquí.
        const { nivel, motivo } = evaluarPassword(valor);
        if (nivel !== "segura") {
          ctx.addIssue({ code: "custom", message: `La contraseña no es segura. ${motivo ?? ""}`.trim() });
        }
      }),
    confirmacion: z.string(),
  })
  .refine((v) => v.password === v.confirmacion, {
    path: ["confirmacion"],
    message: "Las dos contraseñas no coinciden",
  });

/** El correo real al que llega el enlace de "olvidé mi contraseña". */
export const esquemaCorreoRecuperacion = z.object({
  correo: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Escribe tu correo")
    .max(200, "Como máximo 200 caracteres")
    .pipe(z.email("Ese correo no es válido")),
});

/* ── Cuentas (vista /usuarios, solo Administración) ───────────────────────── */

/** Mismo formato que el CHECK `usuarios_usuario_formato` de la base. */
const formatoUsuario = /^[a-z0-9][a-z0-9._-]{2,29}$/;

const campoCorreo = z
  .string()
  .trim()
  .toLowerCase()
  .max(200, "Como máximo 200 caracteres");

/**
 * Alta de una cuenta. El correo es opcional: sin él la cuenta nace con uno interno
 * y la persona lo registra al entrar por primera vez. La contraseña no se escribe:
 * la genera la Edge Function y se muestra una sola vez.
 */
export const esquemaNuevoUsuario = z.object({
  usuario: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      formatoUsuario,
      "De 3 a 30 caracteres: letras minúsculas, números, punto, guion o guion bajo",
    ),
  nombre: z
    .string()
    .trim()
    .min(2, "Escribe el nombre")
    .max(80, "Como máximo 80 caracteres"),
  rol: z.enum(["administracion", "logistica", "operaciones", "ventas"], "Elige un rol"),
  correo: campoCorreo.refine(
    (v) => v === "" || z.email().safeParse(v).success,
    "Ese correo no es válido",
  ),
});

export const esquemaIdUsuario = z.object({ id: z.uuid() });

export const esquemaFijarCorreo = z.object({
  id: z.uuid(),
  correo: campoCorreo.pipe(z.email("Ese correo no es válido")),
});

/* ── Cotizaciones ───────────────────────────────────────────────────────────── */

/**
 * Lo que viaja a `crearCotizacion`. Del navegador llegan ids, cantidades y
 * precios; el nombre y el código de cada producto, y el nombre del cliente, los
 * vuelve a leer el servidor de Odoo: no se guarda lo que diga el POST.
 */
export const esquemaLineaCotizacion = z.object({
  // Opcional: una línea sin tipo es un producto, como siempre.
  tipo: z.literal("producto").optional(),
  productoId: z.number().int().positive(),
  cantidad: z
    .number({ error: "La cantidad tiene que ser un número" })
    .positive("La cantidad tiene que ser mayor que cero")
    .max(1_000_000, "Esa cantidad no es razonable")
    .refine((n) => decimalesDe(n) <= 3, "La cantidad admite hasta 3 decimales"),
  precioUnitario: z
    .number({ error: "El precio tiene que ser un número" })
    .min(0, "El precio no puede ser negativo")
    .max(10_000_000, "Ese precio no es razonable")
    .refine((n) => decimalesDe(n) <= 2, "El precio admite hasta 2 decimales"),
  descripcion: z.string().trim().max(500, "El detalle es demasiado largo").nullable(),
});

const medidaDePieza = z
  .number({ error: "Las medidas de cada pieza son números, en centímetros" })
  .positive("Las medidas de cada pieza tienen que ser mayores que cero")
  .max(2000, "Esa medida no es razonable")
  .refine((n) => decimalesDe(n) <= 2, "Las medidas admiten hasta 2 decimales");

/** De qué se corta: un formato de plancha nueva o un sobrante, por su código. */
const esquemaEleccionPlancha = z
  .object({ tipo: z.enum(["formato", "sobrante"]), codigo: z.string().trim().min(1).max(40) })
  .nullable()
  .optional();

/**
 * Un corte a medida. Del navegador llegan el material (por su grupo del
 * catálogo), las piezas y el formato de plancha elegido; el precio, las planchas
 * y el acomodo los calcula el servidor con el mismo motor (`lib/cortes/`).
 */
export const esquemaLineaCorte = z.object({
  tipo: z.literal("corte"),
  grupoId: z.uuid("Elige el material del corte"),
  modalidad: z.enum(["laser", "manual"]),
  /** Dónde se corta un manual. El láser va siempre al taller, diga lo que diga. */
  lugar: z.enum(["taller", "tienda"]).default("tienda"),
  piezas: z
    .array(
      z.object({
        ancho: medidaDePieza,
        alto: medidaDePieza,
        cantidad: z
          .number({ error: "La cantidad de piezas tiene que ser un número" })
          .int("La cantidad de piezas es un número entero")
          .positive("La cantidad de piezas tiene que ser mayor que cero")
          .max(2000, "Son demasiadas piezas de una misma medida"),
        /** El contorno real y los inicios de corte de una forma que no es rectángulo (tienda online). */
        perimetroMm: z.number().finite().positive().max(1_000_000).optional(),
        inicios: z.number().int().min(1).max(500).optional(),
        /** La figura de la pieza (círculo, anillo…): el servidor rehace con ella su caja y su contorno. */
        forma: esquemaForma.optional(),
      }),
    )
    .min(1, "Un corte necesita al menos una pieza")
    .max(40, "Son demasiadas medidas distintas para un solo corte")
    .refine(
      (ps) => ps.reduce((s, p) => s + (p.forma?.dibujo?.trazos.reduce((t, x) => t + x.length, 0) ?? 0), 0) <= 20_000,
      "Los dibujos cargados traen demasiado detalle para un solo corte",
    ),
  formatoCodigo: z.string().trim().min(1, "Elige el formato de plancha").max(40),
  /**
   * Si la sugerencia mezcla formatos: el formato del que partió la mezcla
   * (`calcularMezcla`). El servidor la rehace desde ahí con todos los formatos
   * del material. `null`: un solo formato.
   */
  mezclaDesde: z.string().trim().min(1).max(40).nullable().optional(),
  /**
   * Los formatos con que se dejó calcular (y combinar) al optimizador. El
   * servidor rehace la mezcla solo con ellos. `null`: todos los del material.
   */
  formatosPermitidos: z.array(z.string().trim().min(1).max(40)).min(1).max(40).nullable().optional(),
  /** La plancha o el sobrante elegidos a mano. `null`: la sugerencia. */
  eleccion: esquemaEleccionPlancha,
  /**
   * Las piezas que quien cotiza movió a mano en el plano, sobre planchas nuevas
   * del formato elegido (`eleccion` de tipo formato). El servidor las respeta al
   * rehacer el acomodo. `null`: todo lo acomoda el optimizador.
   */
  fijas: esquemaFijas.nullable().optional(),
  /**
   * El total que la pantalla le enseñó a quien cotiza. Si el servidor calcula
   * otro —cambió un precio mientras tanto—, no se guarda a ciegas.
   */
  totalMostrado: z.number().min(0),
  /**
   * El precio que quien cotiza dejó en lugar del calculado. `null`: el calculado.
   * No puede bajar del mínimo que fija la configuración; eso lo revisa el servidor.
   */
  precioFinal: z.number().positive("El precio del corte tiene que ser mayor que cero").max(10_000_000).nullable().optional(),
});

const medidaDeTerminado = z
  .number({ error: "Las medidas son números, en centímetros" })
  .positive("Las medidas tienen que ser mayores que cero")
  .max(2000, "Esa medida no es razonable")
  .refine((n) => decimalesDe(n) <= 2, "Las medidas admiten hasta 2 decimales")
  .nullable();

/**
 * Un producto terminado. Del navegador llegan referencias y lo que decidió
 * quien cotiza: qué producto del catálogo (o ninguno, si es personalizado),
 * medidas, material, opciones, cantidad y el precio final. El nombre, los
 * extras, el material estimado y el precio sugerido los rehace el servidor.
 */
export const esquemaLineaTerminado = z
  .object({
    tipo: z.literal("terminado"),
    /** "CAJ-001". `null`: es un personalizado. */
    productoCodigo: z.string().trim().max(20).nullable(),
    /** Solo en un personalizado: cómo se llama y, si se sabe, de qué tipo es. */
    nombre: z.string().trim().max(160, "El nombre es demasiado largo").nullable(),
    tipoCodigo: z.string().trim().max(5).nullable(),
    medidas: z.object({
      m1: medidaDeTerminado,
      m2: medidaDeTerminado,
      m3: medidaDeTerminado,
      diametro: medidaDeTerminado,
      altura: medidaDeTerminado,
      letras: z.number().int().positive().max(500, "Son demasiadas letras").nullable(),
    }),
    /** El material del catálogo de planchas. Un personalizado puede no llevarlo. */
    grupoId: z.uuid("Elige el material").nullable(),
    /** Los ids de las personalizaciones, acabados y complementos elegidos. */
    opciones: z.array(z.number().int().positive()).max(80),
    /** La plancha o el sobrante elegidos a mano. `null`: la sugerencia. */
    eleccion: esquemaEleccionPlancha,
    texto: z.string().trim().max(300, "El texto es demasiado largo").nullable(),
    notas: z.string().trim().max(1000, "Las notas son demasiado largas").nullable(),
    /** El área de una unidad corregida a mano (m²). `null`: la que dé la forma. */
    areaM2: z
      .number()
      .positive("El área tiene que ser mayor que cero")
      .max(500, "Esa área no es razonable")
      .nullable(),
    /** Lo demás que se estima usar, para toda la línea. */
    accesorios: z
      .array(
        z.object({
          productoId: z.number().int().positive(),
          cantidad: z
            .number({ error: "La cantidad de un material tiene que ser un número" })
            .positive("La cantidad de un material tiene que ser mayor que cero")
            .max(100_000, "Esa cantidad no es razonable"),
        }),
      )
      .max(40, "Son demasiados materiales para un solo producto"),
    cantidad: z
      .number({ error: "La cantidad tiene que ser un número" })
      .int("La cantidad de productos es un número entero")
      .positive("La cantidad tiene que ser mayor que cero")
      .max(100_000, "Esa cantidad no es razonable"),
    precioUnitario: z
      .number({ error: "El precio tiene que ser un número" })
      .min(0, "El precio no puede ser negativo")
      .max(10_000_000, "Ese precio no es razonable")
      .refine((n) => decimalesDe(n) <= 2, "El precio admite hasta 2 decimales"),
    /** Si lo estimado se reserva en Odoo al confirmar el pedido. */
    reservar: z.boolean(),
    /** La versión del diseño CAD del que sale la línea (`cad_diseno_versiones`). */
    disenoVersionId: z.uuid().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.productoCodigo) {
      if (!v.grupoId) ctx.addIssue({ code: "custom", path: ["grupoId"], message: "Elige el material del producto" });
    } else if (!v.nombre) {
      ctx.addIssue({ code: "custom", path: ["nombre"], message: "Escribe qué producto es" });
    }
  });

const lineaDeCotizacion = z.union([esquemaLineaCorte, esquemaLineaTerminado, esquemaLineaCotizacion]);

export const esquemaNuevaCotizacion = z.object({
  // `ecommerce` lo pone la tienda online; se acepta para poder editar esas cotizaciones.
  canal: z.enum(["tienda", "whatsapp", "ecommerce"]),
  clienteId: z.number({ error: "Elige el cliente" }).int().positive("Elige el cliente"),
  /** Quién atiende por la empresa (un contacto suyo en Odoo). Opcional. */
  contactoId: z.number().int().positive().nullish(),
  lineas: z
    .array(lineaDeCotizacion)
    .min(1, "Agrega al menos un producto")
    .max(100, "Son demasiados productos para una cotización"),
  notas: z.string().trim().max(2000, "Las notas son demasiado largas").nullable(),
  /** Texto para el cliente: sale en el PDF. */
  observaciones: z.string().trim().max(2000, "Las observaciones son demasiado largas").nullish(),
  /** Al contado o al crédito. Al crédito pide el plazo (lo revisa `formaPagoDe`). */
  formaPago: z.enum(["contado", "credito"]).optional(),
  plazoCreditoDias: plazoCredito.nullish(),
});

/**
 * La forma de pago como se guarda: el plazo solo al crédito. `null` si es al
 * crédito sin plazo, que no se acepta.
 */
export function formaPagoDe(v: { formaPago?: "contado" | "credito"; plazoCreditoDias?: PlazoCreditoValido | null }) {
  if (v.formaPago !== "credito") return { forma_pago: "contado" as const, plazo_credito_dias: null };
  return v.plazoCreditoDias ? { forma_pago: "credito" as const, plazo_credito_dias: v.plazoCreditoDias } : null;
}
type PlazoCreditoValido = z.infer<typeof plazoCredito>;

/**
 * Una línea de la cotización que se queda tal cual está guardada (un corte o un
 * producto terminado, que no se rehacen desde la edición): solo su posición.
 */
const esquemaLineaConservada = z.object({
  tipo: z.literal("conservar"),
  posicion: z.number().int().positive(),
});

/**
 * Los cambios a un borrador: lo mismo que una cotización nueva, y cada línea
 * puede ser una nueva o `conservar` una de las que ya había.
 */
export const esquemaEdicionCotizacion = esquemaNuevaCotizacion.extend({
  lineas: z
    .array(z.union([esquemaLineaConservada, lineaDeCotizacion]))
    .min(1, "Agrega al menos un producto")
    .max(100, "Son demasiados productos para una cotización"),
});

/**
 * Un cliente nuevo, creado desde el buscador. El documento es opcional —hay quien
 * cotiza sin dar RUC—, pero si viene tiene que ser un DNI de 8 dígitos o un RUC
 * que pase el dígito verificador: un número mal tecleado en Odoo es un cliente
 * duplicado más adelante.
 */
export const esquemaNuevoClienteOdoo = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, "Escribe el nombre o la razón social")
    .max(200, "El nombre es demasiado largo"),
  documento: z
    .string()
    .trim()
    .transform((d) => soloDigitos(d))
    .refine(
      (d) => d === "" || tipoDeDocumento(d) !== null,
      "El documento es un DNI (8 dígitos) o un RUC (11 dígitos)",
    )
    .refine((d) => tipoDeDocumento(d) !== "RUC" || rucValido(d), "Ese RUC no es válido: revisa los dígitos")
    .transform((d) => d || null),
  direccion: z
    .string()
    .trim()
    .max(200, "La dirección es demasiado larga")
    .optional()
    .transform((d) => d || null),
  ubigeo: z
    .string()
    .trim()
    .refine((codigo) => codigo === "" || /^\d{6}$/.test(codigo), "El ubigeo debe tener seis dígitos")
    .optional()
    .transform((codigo) => codigo || null),
  telefono: z
    .string()
    .trim()
    .max(30, "El teléfono es demasiado largo")
    .transform((t) => t || null),
  email: z
    .union([z.literal(""), z.email("Ese correo no es válido").max(200)])
    .transform((e) => e || null),
  /**
   * La persona que atiende, solo para una empresa (RUC 20): el teléfono y el correo
   * de una empresa son de quien la representa. Todo vacío es "sin contacto".
   */
  contacto: z
    .object({
      nombre: z.string().trim().max(200, "El nombre del contacto es demasiado largo"),
      cargo: z.string().trim().max(100, "El cargo es demasiado largo"),
      telefono: z.string().trim().max(30, "El teléfono es demasiado largo"),
      email: z.union([z.literal(""), z.email("Ese correo no es válido").max(200)]),
    })
    .superRefine((c, ctx) => {
      if (!c.nombre && (c.cargo || c.telefono || c.email)) {
        ctx.addIssue({ code: "custom", path: ["nombre"], message: "Escribe el nombre del contacto" });
      }
    })
    .transform((c) =>
      c.nombre
        ? { nombre: c.nombre, cargo: c.cargo || null, telefono: c.telefono || null, email: c.email || null }
        : null,
    )
    .optional(),
}).superRefine(({ direccion, ubigeo }, ctx) => {
  if (direccion && !ubigeo) {
    ctx.addIssue({ code: "custom", path: ["ubigeo"], message: "Ingresa el ubigeo del distrito de la dirección" });
  }
  if (ubigeo && !direccion) {
    ctx.addIssue({ code: "custom", path: ["direccion"], message: "Ingresa la calle y el número de la dirección" });
  }
});

/** Una persona más de una empresa que ya existe: se agrega desde la cotización. */
export const esquemaNuevoContacto = z.object({
  empresaId: z.number().int().positive(),
  nombre: z.string().trim().min(2, "Escribe el nombre del contacto").max(200, "El nombre es demasiado largo"),
  cargo: z
    .string()
    .trim()
    .max(100, "El cargo es demasiado largo")
    .transform((c) => c || null),
  telefono: z
    .string()
    .trim()
    .max(30, "El teléfono es demasiado largo")
    .transform((t) => t || null),
  email: z
    .union([z.literal(""), z.email("Ese correo no es válido").max(200)])
    .transform((e) => e || null),
});
export type FormNuevoContacto = z.input<typeof esquemaNuevoContacto>;

/* ── Registrar un pedido ────────────────────────────────────────────────────── */

const lineasDePedido = z
  .array(lineaDeCotizacion)
  .min(1, "Agrega al menos un producto o un corte")
  .max(100, "Son demasiados productos para un pedido");

/**
 * Lo que viaja a `registrarPedido`.
 *
 * Un pedido es una cotización más lo propio del pedido: a dónde va, cuándo y
 * cómo se paga. O llega la cotización de la que sale (`cotizacionId`), o llegan
 * el cliente y las líneas para crearla aquí mismo. El nombre del cliente, la
 * cantidad, el detalle y el total no vienen: salen de las líneas, y los pone el
 * servidor.
 */
export const esquemaRegistroPedido = z
  .object({
    tipoDocumentoVenta,
    solicitudPos: z.uuid().nullish(),
    destinoCobroNota: destinoCobroNota.nullish(),
    cotizacionId: z.uuid().nullable(),
    clienteId: z.number().int().positive().nullable(),
    contactoId: z.number().int().positive().nullish(),
    lineas: lineasDePedido.nullable(),
    esProvincia: z.boolean(),
    entrega: lugarEntrega,
    direccion: z.string().trim().nullable(),
    envio: esquemaEnvio.nullable(),
    fechaPrometida: fecha,
    tipoPago,
    plazoCredito: plazoCredito.nullable(),
    abonoInicial: dinero,
    metodoPago,
    /** A qué cuenta entró el abono inicial, si no fue en efectivo. */
    cuentaAbono: cuentaBancariaId.default(null),
    operacionAbono: operacionPago,
    /**
     * Los demás métodos con los que se paga al registrar, además del primero
     * (`metodoPago`). Al contado, el primero se lleva lo que falta del total.
     */
    pagosAdicionales,
    /** Contado o a cuenta sin cobrar nada al registrar: el pago entra después. */
    cobrarDespues: z.boolean().default(false),
    responsableId: z.uuid().nullable(),
    // Para dónde va: lo que lo pone en la vista del taller o en la de la tienda.
    ubicacion,
    /** Quién entrega el pedido y cómo (en mano, con movilidad, por agencia…). */
    notasEntrega: z.string().trim().max(1000, "Las notas de la entrega son demasiado largas").nullable(),
    /** La orden de compra del cliente. Si está, sale en la factura. */
    ordenCompra: z.string().trim().max(MAX_ORDEN_COMPRA, MENSAJE_ORDEN_COMPRA).nullish(),
    /** Lo que el taller tiene que saber de cada línea, por su posición (1 = la primera). */
    indicacionesLineas: z
      .array(
        z.object({
          posicion: z.number().int().min(1).max(100),
          texto: z.string().trim().max(500, "Las indicaciones de un ítem son demasiado largas"),
        }),
      )
      .max(100),
    observaciones: z.string().trim().nullable(),
  })
  .superRefine((v, ctx) => {
    reglasNotaVenta(v, ctx);
    if (v.tipoDocumentoVenta === "nota_venta" && !v.solicitudPos) {
      ctx.addIssue({ code: "custom", path: ["solicitudPos"], message: "Vuelve a abrir el formulario para registrar la nota en caja." });
    }
    if (!v.cotizacionId) {
      if (!v.clienteId) ctx.addIssue({ code: "custom", path: ["clienteId"], message: "Elige el cliente" });
      if (!v.lineas) {
        ctx.addIssue({ code: "custom", path: ["lineas"], message: "Agrega al menos un producto o un corte" });
      }
    }
    // Los mismos CHECK de `pedidos`, para no gastar un viaje a Postgres.
    if ((v.entrega === "agencia") !== v.esProvincia) {
      ctx.addIssue({
        code: "custom",
        path: ["entrega"],
        message: "Un pedido a provincia se entrega en agencia, y solo esos",
      });
    }
    if (v.entrega === "domicilio" && !v.direccion) {
      ctx.addIssue({ code: "custom", path: ["direccion"], message: "Falta la dirección" });
    }
    if (v.esProvincia && !v.envio) {
      ctx.addIssue({ code: "custom", path: ["envio"], message: "Faltan los datos del envío" });
    }
    if (v.plazoCredito !== null && v.tipoPago !== "credito") {
      ctx.addIssue({ code: "custom", path: ["plazoCredito"], message: "Solo un pedido al crédito tiene plazo" });
    }
    if (v.tipoPago === "credito" && v.plazoCredito === null) {
      ctx.addIssue({ code: "custom", path: ["plazoCredito"], message: "Elige el plazo del crédito" });
    }
    if (v.cobrarDespues && v.tipoPago === "credito") {
      ctx.addIssue({ code: "custom", path: ["cobrarDespues"], message: "Un pedido al crédito ya queda sin cobrar" });
    }
    if (v.cobrarDespues && v.abonoInicial > 0) {
      ctx.addIssue({ code: "custom", path: ["abonoInicial"], message: "Si se cobra después, no hay abono al registrar" });
    }
    const cobra = !v.cobrarDespues && (v.tipoPago === "contado" || (v.tipoPago === "a_cuenta" && v.abonoInicial > 0));
    if (cobra && pideCuenta(v.metodoPago) && !v.cuentaAbono) {
      ctx.addIssue({ code: "custom", path: ["cuentaAbono"], message: MENSAJE_CUENTA });
    }
    if (v.tipoPago === "credito" && v.abonoInicial > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["abonoInicial"],
        message: "Un pedido al crédito no cobra nada al registrarse",
      });
    }
    if (v.pagosAdicionales.length) {
      if (v.tipoDocumentoVenta === "nota_venta") {
        ctx.addIssue({ code: "custom", path: ["pagosAdicionales"], message: "La nota de venta se paga con un solo método." });
      } else if (!cobra) {
        ctx.addIssue({ code: "custom", path: ["pagosAdicionales"], message: "Sin cobro al registrar no hay métodos de pago." });
      }
    }
  });

export type NuevaCotizacion = z.output<typeof esquemaNuevaCotizacion>;
export type EdicionCotizacion = z.output<typeof esquemaEdicionCotizacion>;
export type NuevaLineaCorte = z.output<typeof esquemaLineaCorte>;
export type NuevaLineaTerminado = z.output<typeof esquemaLineaTerminado>;
export type NuevoClienteOdoo = z.output<typeof esquemaNuevoClienteOdoo>;
export type FormNuevoClienteOdoo = z.input<typeof esquemaNuevoClienteOdoo>;

export type RegistroPedido = z.output<typeof esquemaRegistroPedido>;
export type DatosEditables = z.output<typeof esquemaDatosEditables>;
export type DatosEnvio = z.output<typeof esquemaEnvio>;
export type CambioEstado = z.output<typeof esquemaCambioEstado>;
export type FormNuevoUsuario = z.input<typeof esquemaNuevoUsuario>;
export type NuevoUsuario = z.output<typeof esquemaNuevoUsuario>;
export type CorreoRecuperacion = z.output<typeof esquemaCorreoRecuperacion>;
export type CambioPassword = z.output<typeof esquemaCambioPassword>;

/* ── Sobrantes ──────────────────────────────────────────────────────────────── */

const ladoSobrante = z
  .number({ error: "Escribe la medida en centímetros" })
  .positive("La medida tiene que ser mayor que cero")
  .max(1000, "Esa medida es más grande que cualquier plancha");

const ubicacionSobrante = z
  .string()
  .trim()
  .max(80, "La ubicación es muy larga")
  .transform((v) => v || null)
  .nullable();

export const esquemaSobrante = z.object({
  grupoId: z.uuid("Elige el material"),
  almacenId: z.uuid("Elige el almacén"),
  largo: ladoSobrante,
  ancho: ladoSobrante,
  ubicacion: ubicacionSobrante,
});

export const esquemaUbicacionSobrante = z.object({
  codigo: z.string().trim().min(1).max(60),
  ubicacion: ubicacionSobrante,
});

export type NuevoSobrante = z.output<typeof esquemaSobrante>;
