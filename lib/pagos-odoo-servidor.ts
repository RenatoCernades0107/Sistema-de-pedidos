/**
 * Los abonos de un pedido en Odoo: cada uno se registra como pago de la factura
 * que la app emitió, en el diario de lo que entró (Efectivo, o el banco de la
 * cuenta donde se depositó). Ver `lib/odoo/pagos.ts`.
 *
 * Corre al emitir el comprobante (los abonos de antes, como el inicial) y al
 * registrar un abono en un pedido que ya tiene comprobante. Lo que falla queda
 * anotado en el abono, y el detalle ofrece reintentar.
 */

import { mensajeDeError } from "./errores";
import { METODOS, type MetodoPago } from "./dominio";
import { actualizarObservacionesFactura, hoyEnLima } from "./odoo/facturas";
import { textoPagosFactura } from "./odoo/facturas-texto";
import { diariosDeCobro, elegirDiario, registrarPagoDeFactura } from "./odoo/pagos";
import { ErrorOdoo, odooConfigurado } from "./odoo/rpc";
import { leerOdooDePedido } from "./pedido-odoo-servidor";
import { clienteServidor } from "./supabase-servidor";

export interface ResultadoPagosOdoo {
  /** Cuántos abonos se registraron ahora en Odoo. */
  registrados: number;
  /** Los que no, con el motivo: "S/ 28.00 (Transferencia): …". */
  fallos: string[];
}

const NADA: ResultadoPagosOdoo = { registrados: 0, fallos: [] };

const soles = (n: number) => `S/ ${n.toFixed(2)}`;

/** El texto del pago en Odoo. La marca (`[app 1a2b3c4d]`) es lo que evita registrarlo dos veces. */
export const marcaDeAbono = (pagoId: string) => `[app ${pagoId.slice(0, 8)}]`;

/**
 * Registra en Odoo los abonos del pedido que todavía no están y deja en las
 * observaciones de la factura las operaciones de todos los pagos. Sin
 * comprobante emitido desde la app no hace nada: no hay factura a la que pagar.
 */
export async function sincronizarPagosDePedido(codigo: string): Promise<ResultadoPagosOdoo> {
  const r = await registrarPagosPendientes(codigo);
  const fallo = await escribirObservaciones(codigo);
  return fallo ? { ...r, fallos: [...r.fallos, fallo] } : r;
}

/**
 * Copia a la factura la orden de compra del cliente (Referencia: la columna
 * «ORDEN COMPRA / PEDIDO») y cómo se pagó cada abono (Notas: «Observaciones»). Corre siempre, no solo con abonos nuevos:
 * la factura puede haber salido antes que los pagos (al crédito) o después (a
 * cuenta). Devuelve el motivo si falla.
 */
export async function escribirObservaciones(codigo: string): Promise<string | null> {
  if (!odooConfigurado()) return null;
  try {
    const odoo = await leerOdooDePedido(codigo);
    if (!odoo?.facturaId) return null;
    const supabase = await clienteServidor();
    const { data: pedido } = await supabase.from("pedidos").select("id, orden_compra").eq("codigo", codigo).maybeSingle();
    if (!pedido) return null;
    const observaciones = await observacionesDePagos(pedido.id);
    await actualizarObservacionesFactura(odoo.facturaId, { ordenCompra: pedido.orden_compra, observaciones });
    return null;
  } catch (e) {
    if (!(e instanceof ErrorOdoo)) console.error("[observaciones factura]", codigo, e);
    return `Observaciones de la factura: ${e instanceof ErrorOdoo ? e.message : "algo falló al hablar con Odoo."}`;
  }
}

/**
 * Las «Observaciones» de la factura del pedido: sus abonos, en el orden en que
 * entraron. "Efectivo S/ 200.00 | BCP Op. 04759085 S/ 158.00".
 */
export async function observacionesDePagos(pedidoId: string): Promise<string | null> {
  const supabase = await clienteServidor();
  const { data: abonos, error } = await supabase
    .from("pagos_pedido")
    .select("metodo, monto, cuenta, operacion, fecha")
    .eq("pedido_id", pedidoId)
    .order("fecha", { ascending: true });
  if (error) throw new ErrorOdoo(mensajeDeError(error));
  return textoPagosFactura(abonos ?? []);
}

async function registrarPagosPendientes(codigo: string): Promise<ResultadoPagosOdoo> {
  if (!odooConfigurado()) return NADA;
  const odoo = await leerOdooDePedido(codigo);
  if (!odoo?.facturaId) return NADA;

  const supabase = await clienteServidor();
  const { data: pedido } = await supabase.from("pedidos").select("id").eq("codigo", codigo).maybeSingle();
  if (!pedido) return NADA;
  const { data: pagos, error } = await supabase
    .from("pagos")
    .select("id, monto, metodo, fecha, cuenta_bancaria_id, operacion")
    .eq("pedido_id", pedido.id)
    .is("odoo_pago_id", null)
    .order("fecha", { ascending: true });
  if (error) return { registrados: 0, fallos: [`No se pudieron leer los abonos: ${mensajeDeError(error)}`] };
  if (!pagos?.length) return NADA;

  // El número de cada cuenta (también de una ya retirada: el abono entró ahí igual).
  const idsCuenta = [...new Set(pagos.flatMap((p) => (p.cuenta_bancaria_id ? [p.cuenta_bancaria_id] : [])))];
  const { data: cuentas } = idsCuenta.length
    ? await supabase.from("cuentas_bancarias").select("id, numero").in("id", idsCuenta)
    : { data: [] };
  const numeroDe = new Map((cuentas ?? []).map((c) => [c.id, c.numero]));
  // La cuenta de Yape / Plin, para los abonos que se anotaron sin cuenta (los de antes de elegirla).
  const { data: cobro } = await supabase.rpc("cuentas_para_cobro");
  const cuentaYape = cobro?.find((c) => c.recibe_yape_plin)?.numero ?? null;
  const cuentaTarjeta = cobro?.find((c) => c.recibe_tarjeta)?.numero ?? null;

  let diarios: Awaited<ReturnType<typeof diariosDeCobro>>;
  try {
    diarios = await diariosDeCobro();
  } catch (e) {
    const motivo = e instanceof ErrorOdoo ? e.message : "Algo falló al hablar con Odoo.";
    for (const p of pagos) await anotar(p.id, null, motivo);
    return { registrados: 0, fallos: [motivo] };
  }

  const resultado: ResultadoPagosOdoo = { registrados: 0, fallos: [] };
  for (const p of pagos) {
    const metodo = p.metodo as MetodoPago;
    const monto = Number(p.monto);
    try {
      const numeroCuenta =
        (p.cuenta_bancaria_id ? numeroDe.get(p.cuenta_bancaria_id) : null) ?? (metodo === "yape_plin" ? cuentaYape : metodo === "tarjeta" ? cuentaTarjeta : null);
      if (metodo !== "efectivo" && !numeroCuenta) {
        throw new ErrorOdoo(
          metodo === "yape_plin"
            ? "Falta elegir en Configuración la cuenta donde entra Yape / Plin."
            : "Falta la cuenta donde entró el abono.",
        );
      }
      const diario = elegirDiario(diarios, metodo === "efectivo" ? { efectivo: true } : { numeroCuenta: numeroCuenta! });
      const marca = marcaDeAbono(p.id);
      const r = await registrarPagoDeFactura({
        facturaId: odoo.facturaId,
        diarioId: diario.id,
        monto,
        fecha: hoyEnLima(new Date(p.fecha)),
        memo: `${codigo} · ${METODOS[metodo]}${p.operacion ? ` · ${p.operacion}` : ""} ${marca}`,
        marca,
      });
      if (r.pagoId === null) throw new ErrorOdoo("La factura ya figura pagada en Odoo: no se registró este abono.");
      await anotar(p.id, r.pagoId, null);
      if (!r.yaEstaba) resultado.registrados++;
    } catch (e) {
      const motivo = e instanceof ErrorOdoo ? e.message : "Algo falló al hablar con Odoo.";
      if (!(e instanceof ErrorOdoo)) console.error("[pagos odoo]", codigo, e);
      await anotar(p.id, null, motivo);
      resultado.fallos.push(`${soles(monto)} (${METODOS[metodo]}): ${motivo}`);
    }
  }
  return resultado;
}

async function anotar(pagoId: string, odooPagoId: number | null, error: string | null) {
  const supabase = await clienteServidor();
  const { error: e } = await supabase.rpc("anotar_pago_en_odoo", {
    p_pago_id: pagoId,
    p_odoo_pago_id: odooPagoId as number,
    p_error: error ?? undefined,
  });
  if (e) console.error("[pagos odoo] anotar", pagoId, e.message);
}

/** Lo que se le dice a la persona cuando algo no llegó a Odoo. */
export function avisoDePagos(r: ResultadoPagosOdoo): string | undefined {
  if (!r.fallos.length) return undefined;
  return `No se registró en Odoo: ${r.fallos.join(" · ")}`;
}
