import { createHash } from "node:crypto";
import { DESTINOS_COBRO_NOTA, ERROR_LIMITE_NOTA_VENTA, LIMITE_NOTA_VENTA, type DestinoCobroNota } from "../nota-venta";
import type { LineaParaOdoo } from "./pedidos-venta";
import { camposExistentes, ejecutar, ErrorOdoo, idDe, nombreDe, texto } from "./rpc";

type Fila = Record<string, unknown>;
type Crear = [0, 0, Fila];
type LineaPos = LineaParaOdoo & { lote?: string };
type DatosNota = { id: string; clienteId: number; destino: DestinoCobroNota; lineas: LineaPos[] };

const ORDEN = "pos.order";
const SESION = "pos.session";
const PUNTO = "pos.config";
const centimos = (n: number) => Math.round(n * 100);
const ids = (valor: unknown): number[] => Array.isArray(valor) ? valor : [];
const crear = (valores: Fila): Crear => [0, 0, valores];
const fechaOdoo = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();

function monto(valor: unknown) {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new ErrorOdoo("Odoo no devolvió un total válido para la nota de venta.");
  }
  return valor;
}

/** Los mismos UUID se usan al volver a sincronizar una respuesta perdida. */
function uuidDe(id: string, clave: string) {
  const h = createHash("sha256").update(`${id}:${clave}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function cajaDeNotas() {
  const nombre = process.env.ODOO_POS_NOTAS?.trim() || "Caja Andahuaylas";
  const cajas = await ejecutar<Fila[]>(PUNTO, "search_read", [[["name", "=ilike", nombre]]], {
    fields: ["name", "company_id", "currency_id", "payment_method_ids", "pricelist_id", "default_fiscal_position_id"],
    limit: 2,
  });
  const caja = cajas[0];
  if (!caja || cajas.length !== 1) throw new ErrorOdoo(`Odoo debe tener un único Punto de Venta activo llamado «${nombre}».`);
  if (nombreDe(caja.currency_id) !== "PEN") throw new ErrorOdoo(`El Punto de Venta «${nombre}» debe operar en soles.`);
  return caja;
}

async function sesionDeCaja(caja: Fila) {
  const buscar = async () => (await ejecutar<Fila[]>(SESION, "search_read", [[
    ["config_id", "=", caja.id], ["state", "!=", "closed"], ["rescue", "=", false],
  ]], {
    fields: ["state", "cash_register_balance_start", "update_stock_at_closing"],
    order: "id desc", limit: 1,
  }))[0];
  let sesion: Fila | undefined = await buscar();
  if (!sesion) {
    try {
      await ejecutar(PUNTO, "open_ui", [[caja.id]]);
    } catch (error) {
      // Otro registro o un cajero pudo abrirla entre la lectura y el intento.
      sesion = await buscar();
      if (!sesion) throw error;
    }
    sesion ??= await buscar();
  }

  if (sesion?.update_stock_at_closing) {
    throw new ErrorOdoo("Caja Andahuaylas está configurada para descontar stock al cerrar sesión. En Odoo, cambia la actualización de inventario a tiempo real y vuelve a abrir la caja.");
  }
  if (sesion?.state === "opening_control") {
    await ejecutar(SESION, "set_opening_control", [[sesion.id], monto(sesion.cash_register_balance_start), "Apertura desde el sistema de pedidos con el saldo esperado de Odoo."]);
    sesion = await buscar();
  }
  if (sesion?.state !== "opened") {
    throw new ErrorOdoo("La caja del Punto de Venta está cerrando o no se pudo abrir. Vuelve a intentar cuando esté disponible.");
  }
  return sesion.id as number;
}

async function metodoDeCobro(caja: Fila, destino: DestinoCobroNota) {
  const metodos = await ejecutar<Fila[]>("pos.payment.method", "read", [ids(caja.payment_method_ids)], {
    fields: ["name", "is_cash_count", "type"],
  });
  const nombreDestino = DESTINOS_COBRO_NOTA[destino];
  const efectivo = destino === "caja";
  const configurado = {
    caja: process.env.ODOO_POS_METODO_EFECTIVO,
    zarela: process.env.ODOO_POS_METODO_ZARELA,
    clever: process.env.ODOO_POS_METODO_CLEVER,
  }[destino]?.trim();
  const disponibles = metodos.filter((m) => efectivo ? m.is_cash_count === true : m.type === "bank");
  const nombre = (m: Fila) => normalizar(texto(m.name) ?? "");
  const propios = disponibles.filter((m) => nombre(m).includes(normalizar(nombreDestino)));
  const genericos = disponibles.filter((m) => /\byape\b|\bplin\b/.test(nombre(m)) && !/\bzarela\b|\bclever\b/.test(nombre(m)));
  const elegibles = configurado
    ? disponibles.filter((m) => nombre(m) === normalizar(configurado))
    : efectivo ? disponibles : propios.length ? propios : genericos;
  if (elegibles.length !== 1) {
    throw new ErrorOdoo(`Configura un método de pago de ${efectivo ? "efectivo" : `Yape/Plin para ${nombreDestino}`} en el Punto de Venta «${caja.name}».`);
  }
  return { id: elegibles[0].id as number, nota: `${efectivo ? "Efectivo" : "Yape/Plin"} · ${nombreDestino}` };
}

export interface NotaPosPreparada {
  total: number;
  valores: Fila;
  uuid: string;
  requierePicking: boolean;
}

/** Calcula impuestos en una orden virtual de Odoo y deja listos los datos del cobro. */
export async function prepararNotaPos(datos: DatosNota): Promise<NotaPosPreparada> {
  const campos = await camposExistentes(ORDEN, ["uuid", "general_note", "internal_note"]);
  const campoNota = campos.includes("internal_note") ? "internal_note" : "general_note";
  if (!campos.includes("uuid") || !campos.includes(campoNota)) {
    throw new ErrorOdoo("Se necesita Odoo 18 o posterior para sincronizar notas de venta con el Punto de Venta.");
  }
  if (!datos.lineas.length) throw new ErrorOdoo("La nota de venta necesita al menos un producto.");

  const caja = await cajaDeNotas();
  const company = idDe(caja.company_id);
  if (!company) throw new ErrorOdoo("La caja no tiene compañía configurada.");
  const context = { allowed_company_ids: [company] };
  const [metodo, productos, clientes] = await Promise.all([
    metodoDeCobro(caja, datos.destino),
    ejecutar<Fila[]>("product.product", "read", [[...new Set(datos.lineas.map((l) => l.productoId))]], {
      fields: ["taxes_id", "type", "tracking"], context,
    }),
    ejecutar<Fila[]>("res.partner", "read", [[datos.clienteId]], { fields: ["property_account_position_id"], context }),
  ]);
  if (!clientes.length) throw new ErrorOdoo("El cliente de la nota ya no existe en Odoo.");
  const impuestos = await ejecutar<number[]>("account.tax", "search", [[
    ["id", "in", [...new Set(productos.flatMap((p) => ids(p.taxes_id)))]], ["company_id", "parent_of", company],
  ]], { context });
  const productosPorId = new Map(productos.map((p) => [p.id, p]));
  const session_id = await sesionDeCaja(caja);
  const base = {
    session_id, company_id: company, config_id: caja.id, partner_id: datos.clienteId,
    pricelist_id: idDe(caja.pricelist_id) || false,
    fiscal_position_id: idDe(clientes[0].property_account_position_id) || idDe(caja.default_fiscal_position_id) || false,
    date_order: fechaOdoo(),
  };

  const requierePicking = productos.some((p) => p.type === "consu" || p.type === "product");
  const lineas: Crear[] = [];
  // Un número acotado de llamadas por vez para los pedidos con muchos ítems.
  for (let desde = 0; desde < datos.lineas.length; desde += 8) {
    const bloque = await Promise.all(datos.lineas.slice(desde, desde + 8).map(async (l, i) => {
      const p = productosPorId.get(l.productoId);
      if (!p) throw new ErrorOdoo(`El producto «${l.nombreProducto}» ya no existe en Odoo.`);
      if (p.tracking && p.tracking !== "none" && !l.lote) {
        throw new ErrorOdoo(`El producto «${l.nombreProducto}» necesita un lote o número de serie para descontarlo en la caja.`);
      }
      const valores = {
        product_id: l.productoId,
        qty: l.cantidad,
        price_unit: l.precioUnitario,
        discount: 0,
        tax_ids: [[6, 0, ids(p.taxes_id).filter((id) => impuestos.includes(id))]],
      };
      const { value } = await ejecutar<{ value: Fila }>("pos.order.line", "onchange", [
        [], { ...valores, order_id: base }, ["price_unit"],
        { price_unit: {}, price_subtotal: {}, price_subtotal_incl: {} },
      ], { context });
      const sinImpuesto = value.price_subtotal ?? 0;
      const conImpuesto = value.price_subtotal_incl ?? 0;
      if (l.precioUnitario > 0 && value.price_subtotal === undefined && value.price_subtotal_incl === undefined) {
        throw new ErrorOdoo(`Odoo no calculó los importes de «${l.nombreProducto}».`);
      }
      return crear({
        ...valores,
        uuid: uuidDe(datos.id, `linea:${desde + i}`),
        price_subtotal: monto(sinImpuesto),
        price_subtotal_incl: monto(conImpuesto),
        full_product_name: l.nombreProducto,
        ...(l.descripcion && { note: l.descripcion }),
        ...(l.lote && { pack_lot_ids: [crear({ lot_name: l.lote })] }),
      });
    }));
    lineas.push(...bloque);
  }

  const { value } = await ejecutar<{ value: Fila }>(ORDEN, "onchange", [
    [], { ...base, lines: lineas }, ["lines"], { lines: {}, amount_total: {}, amount_tax: {} },
  ], { context });
  const total = monto(value.amount_total ?? 0);
  if (total <= 0) throw new ErrorOdoo("El total de la nota de venta debe ser mayor que cero.");
  if (centimos(total) > centimos(LIMITE_NOTA_VENTA)) throw new ErrorOdoo(ERROR_LIMITE_NOTA_VENTA);
  const uuid = uuidDe(datos.id, "orden");

  return {
    total,
    uuid,
    requierePicking,
    valores: {
      ...base, uuid, state: "paid", to_invoice: false,
      amount_total: total, amount_tax: monto(value.amount_tax ?? 0), amount_paid: total, amount_return: 0,
      lines: lineas,
      payment_ids: [crear({ uuid: uuidDe(datos.id, "pago"), payment_method_id: metodo.id, payment_date: base.date_order, amount: total, name: metodo.nota })],
      [campoNota]: `Cobro: ${metodo.nota}`,
    },
  };
}

async function buscarNota(uuid: string) {
  const [orden] = await ejecutar<Fila[]>(ORDEN, "search_read", [[["uuid", "=", uuid]]], {
    fields: ["name", "pos_reference", "state", "amount_total", "amount_paid", "picking_ids", "failed_pickings"], limit: 1,
  });
  return orden;
}

async function notaCobrada(orden: Fila, total: number, requierePicking?: boolean) {
  const referencia = texto(orden.pos_reference) ?? texto(orden.name) ?? `#${orden.id}`;
  if (!["paid", "done", "invoiced"].includes(String(orden.state))) {
    throw new ErrorOdoo(`Odoo tiene la nota ${referencia}, pero el cobro todavía no está confirmado. Revisa esa venta en la caja antes de volver a cobrar.`);
  }
  if (centimos(monto(orden.amount_total)) !== centimos(total) || centimos(monto(orden.amount_paid)) !== centimos(total)) {
    throw new ErrorOdoo(`Revisa la nota ${referencia} en Odoo. Su total o su pago difiere del pedido.`);
  }
  if (requierePicking === undefined && !ids(orden.picking_ids).length) {
    requierePicking = (await ejecutar<number>("pos.order.line", "search_count", [[
      ["order_id", "=", orden.id], ["product_id.type", "in", ["consu", "product"]],
    ]])) > 0;
  }
  if (orden.failed_pickings || (requierePicking && !ids(orden.picking_ids).length)) {
    throw new ErrorOdoo(`Odoo registró el cobro de ${referencia}, pero el movimiento de stock quedó pendiente. Revisa la transferencia de esa nota en Odoo.`);
  }
  return { id: orden.id as number, referencia };
}

export async function recuperarNotaPos(id: string, total: number) {
  const orden = await buscarNota(uuidDe(id, "orden"));
  return orden ? notaCobrada(orden, total) : null;
}

export async function cobrarNotaPos(preparada: NotaPosPreparada, codigo: string) {
  const existente = await buscarNota(preparada.uuid);
  if (existente) return notaCobrada(existente, preparada.total, preparada.requierePicking);
  let errorDeCobro: unknown;
  try {
    await ejecutar(ORDEN, "sync_from_ui", [[{
      ...preparada.valores,
      name: `Pedido ${codigo}`,
    }]]);
  } catch (error) {
    errorDeCobro = error;
  }
  const orden = await buscarNota(preparada.uuid);
  if (orden) return notaCobrada(orden, preparada.total, preparada.requierePicking);
  if (errorDeCobro) throw errorDeCobro;
  throw new ErrorOdoo("Odoo no devolvió la nota cobrada. Reintenta desde el pedido.");
}
