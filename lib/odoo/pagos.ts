/**
 * Los abonos de un pedido como pagos de su factura en Odoo (`account.payment`).
 *
 * Se registran con el asistente "Registrar pago" de la factura
 * (`account.payment.register`), como el botón de Odoo: el pago queda conciliado
 * con la factura y ella pasa a "Pagado" (o "En proceso de pago" si el diario es
 * de banco y falta conciliar el extracto).
 *
 * El diario es el de lo que entró: el de Efectivo, o el del banco de la cuenta
 * donde se depositó. El diario de un banco se reconoce por el número de la
 * cuenta, sin guiones: en el nombre del diario ("1912401358040") o en su cuenta
 * bancaria. Así no hace falta configurar nada más.
 */

import { camposExistentes, ejecutar, ErrorOdoo, registrarReinicio, texto } from "./rpc";

type Fila = Record<string, unknown>;

export interface Diario {
  id: number;
  nombre: string;
  tipo: "bank" | "cash";
  /** Los dígitos del nombre y de la cuenta bancaria del diario. */
  digitos: string[];
}

const soloDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

let diarios: Promise<Diario[]> | null = null;
registrarReinicio(() => {
  diarios = null;
});

async function leerDiarios(): Promise<Diario[]> {
  const extra = await camposExistentes("account.journal", ["bank_acc_number", "code"]);
  const filas = await ejecutar<Fila[]>("account.journal", "search_read", [[["type", "in", ["bank", "cash"]]]], {
    fields: ["name", "type", ...extra],
    order: "id",
  });
  return filas.map((f) => ({
    id: f.id as number,
    nombre: texto(f.name) ?? `#${f.id}`,
    tipo: f.type === "cash" ? "cash" : "bank",
    digitos: [soloDigitos(texto(f.name)), soloDigitos(texto(f.bank_acc_number))].filter((d) => d.length >= 6),
  }));
}

export async function diariosDeCobro(): Promise<Diario[]> {
  if (!diarios) {
    diarios = leerDiarios();
    diarios.catch(() => {
      diarios = null;
    });
  }
  return diarios;
}

/**
 * El diario de un cobro: el de Efectivo, o el del banco con ese número de
 * cuenta. Un error que dice qué falta si no hay uno.
 */
export function elegirDiario(lista: Diario[], cobro: { efectivo: true } | { numeroCuenta: string }): Diario {
  if ("efectivo" in cobro) {
    const efectivo = lista.filter((d) => d.tipo === "cash");
    const elegido = efectivo.find((d) => /efectivo|caja|cash/i.test(d.nombre)) ?? efectivo[0];
    if (!elegido) throw new ErrorOdoo("Odoo no tiene un diario de Efectivo.");
    return elegido;
  }
  const numero = soloDigitos(cobro.numeroCuenta);
  const elegido = lista.find((d) => d.tipo === "bank" && d.digitos.includes(numero));
  if (!elegido) {
    throw new ErrorOdoo(
      `Odoo no tiene un diario de banco para la cuenta ${cobro.numeroCuenta}. Su nombre o su cuenta bancaria tiene que ser ese número.`,
    );
  }
  return elegido;
}

/* ── Registrar el pago ─────────────────────────────────────────────────────── */

export interface DatosPago {
  facturaId: number;
  diarioId: number;
  monto: number;
  /** AAAA-MM-DD. */
  fecha: string;
  /** El texto del pago en Odoo. Lleva la marca del abono, que es lo que evita registrarlo dos veces. */
  memo: string;
  /** Lo que identifica al abono en el memo: "[app 1a2b3c4d]". */
  marca: string;
}

export interface ResultadoPago {
  /** El `account.payment`. `null` si la factura ya estaba pagada y no se registró nada. */
  pagoId: number | null;
  /** Lo que se registró: el abono, o lo que le faltaba a la factura si era menos. */
  monto: number;
  /** Ya estaba registrado (por un intento anterior): no se tocó. */
  yaEstaba: boolean;
}

/** El campo del texto del pago: `memo` desde la 18, `ref` antes. */
async function campoMemo(): Promise<string | null> {
  const [campo] = await camposExistentes("account.payment", ["memo", "ref"]);
  return campo ?? null;
}

/** Un pago que ya lleva la marca de este abono, si un intento anterior llegó a crearlo. */
async function pagoConMarca(marca: string): Promise<number | null> {
  const campo = await campoMemo();
  if (!campo) return null;
  const ids = await ejecutar<number[]>(
    "account.payment",
    "search",
    [[[campo, "ilike", marca], ["state", "!=", "cancel"]]],
    { limit: 1 },
  );
  return ids[0] ?? null;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/**
 * Registra el abono como pago de la factura. Se puede repetir: un abono que ya
 * está en Odoo (por su marca) no se registra otra vez. Si la factura ya no
 * debe nada, no registra nada; si debe menos que el abono, registra lo que debe.
 */
export async function registrarPagoDeFactura(datos: DatosPago): Promise<ResultadoPago> {
  const previo = await pagoConMarca(datos.marca);
  if (previo) return { pagoId: previo, monto: datos.monto, yaEstaba: true };

  const [factura] = await ejecutar<Fila[]>("account.move", "read", [[datos.facturaId]], {
    fields: ["state", "amount_residual"],
  });
  if (!factura) throw new ErrorOdoo("El comprobante ya no existe en Odoo.");
  if (factura.state !== "posted") throw new ErrorOdoo("El comprobante no está publicado en Odoo.");
  const debe = redondear(Number(factura.amount_residual ?? 0));
  if (debe <= 0) return { pagoId: null, monto: 0, yaEstaba: false };
  const monto = redondear(Math.min(datos.monto, debe));

  const contexto = { active_model: "account.move", active_ids: [datos.facturaId], active_id: datos.facturaId };
  const [campoTexto] = await camposExistentes("account.payment.register", ["communication"]);
  const valores: Record<string, unknown> = {
    journal_id: datos.diarioId,
    amount: monto,
    payment_date: datos.fecha,
  };
  if (campoTexto) valores[campoTexto] = datos.memo;

  const asistente = await ejecutar<number>("account.payment.register", "create", [valores], { context: contexto });
  const accion = await ejecutar<unknown>("account.payment.register", "action_create_payments", [[asistente]], {
    context: contexto,
  });

  // Odoo devuelve la acción para abrir el pago (con su id); si no, se busca por la marca.
  const desdeAccion = accion && typeof accion === "object" ? (accion as Fila).res_id : null;
  const pagoId = typeof desdeAccion === "number" && desdeAccion > 0 ? desdeAccion : await pagoConMarca(datos.marca);
  if (!pagoId) throw new ErrorOdoo("Odoo no dijo qué pago creó. Revisa la factura en Odoo antes de reintentar.");
  return { pagoId, monto, yaEstaba: false };
}

/** El estado de pago de la factura, como lo dice Odoo: `not_paid`, `partial`, `in_payment`, `paid`… */
export async function estadoDePago(facturaId: number): Promise<string | null> {
  const [f] = await ejecutar<Fila[]>("account.move", "read", [[facturaId]], { fields: ["payment_state"] });
  return texto(f?.payment_state);
}
