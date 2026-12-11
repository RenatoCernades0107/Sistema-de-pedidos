import { createHash } from "node:crypto";
import { DESTINOS_COBRO_NOTA, ERROR_LIMITE_NOTA_VENTA, LIMITE_NOTA_VENTA, type DestinoCobroNota } from "../nota-venta";
import type { LineaParaOdoo } from "./pedidos-venta";
import { camposExistentes, ejecutar, ErrorOdoo, idDe, nombreDe, texto, uidOdoo } from "./rpc";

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

/**
 * Odoo 15-17 no tiene `uuid` en `pos.order`: allí la nota se identifica por su
 * referencia de caja (`pos_reference`) y se registra con `create_from_ui`.
 */
async function esLegado() {
  return !(await camposExistentes(ORDEN, ["uuid"])).includes("uuid");
}

const referenciaLegado = (uuid: string) => `Nota ${uuid}`;

async function sesionDeCaja(caja: Fila, legado: boolean) {
  const camposSesion = await camposExistentes(SESION, ["state", "cash_register_balance_start", "update_stock_at_closing", "rescue"]);
  const buscar = async () => (await ejecutar<Fila[]>(SESION, "search_read", [[
    ["config_id", "=", caja.id], ["state", "!=", "closed"],
    ...(camposSesion.includes("rescue") ? [["rescue", "=", false]] : []),
  ]], {
    fields: camposSesion.filter((c) => c !== "rescue"),
    order: "id desc", limit: 1,
  }))[0];
  let sesion: Fila | undefined = await buscar();
  if (!sesion) {
    try {
      await ejecutar(PUNTO, legado ? "open_session_cb" : "open_ui", [[caja.id]]);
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
    const nota = "Apertura desde el sistema de pedidos con el saldo esperado de Odoo.";
    const saldo = typeof sesion.cash_register_balance_start === "number" ? sesion.cash_register_balance_start : 0;
    if (legado) {
      // Odoo 15: `set_cashbox_pos`; en 16-17 ya existe `set_opening_control`.
      try {
        await ejecutar(SESION, "set_opening_control", [[sesion.id], saldo, nota]);
      } catch {
        await ejecutar(SESION, "set_cashbox_pos", [[sesion.id], saldo, nota]);
      }
    } else {
      await ejecutar(SESION, "set_opening_control", [[sesion.id], monto(saldo), nota]);
    }
    sesion = await buscar();
  }
  if (sesion?.state !== "opened") {
    throw new ErrorOdoo("La caja del Punto de Venta está cerrando o no se pudo abrir. Vuelve a intentar cuando esté disponible.");
  }
  return sesion.id as number;
}

async function metodoDeCobro(caja: Fila, destino: DestinoCobroNota) {
  // Odoo 15 no tiene `type` en los métodos de pago: allí lo que no es efectivo es banco.
  const conTipo = (await camposExistentes("pos.payment.method", ["type"])).includes("type");
  const metodos = await ejecutar<Fila[]>("pos.payment.method", "read", [ids(caja.payment_method_ids)], {
    fields: ["name", "is_cash_count", ...(conTipo ? ["type"] : [])],
  });
  const nombreDestino = DESTINOS_COBRO_NOTA[destino];
  const efectivo = destino === "caja";
  const configurado = {
    caja: process.env.ODOO_POS_METODO_EFECTIVO,
    zarela: process.env.ODOO_POS_METODO_ZARELA,
    clever: process.env.ODOO_POS_METODO_CLEVER,
  }[destino]?.trim();
  const disponibles = metodos.filter((m) => efectivo ? m.is_cash_count === true : conTipo ? m.type === "bank" : m.is_cash_count !== true);
  const nombre = (m: Fila) => normalizar(texto(m.name) ?? "");
  const propios = disponibles.filter((m) => nombre(m).includes(normalizar(nombreDestino)));
  const genericos = disponibles.filter((m) => /\byape\b|\bplin\b/.test(nombre(m)) && !/\bzarela\b|\bclever\b/.test(nombre(m)));
  // Si la caja tiene «Yape» y «Plin» por separado, el cobro se registra como Yape.
  const soloYape = genericos.filter((m) => /\byape\b/.test(nombre(m)));
  const elegibles = configurado
    ? disponibles.filter((m) => nombre(m) === normalizar(configurado))
    : efectivo ? disponibles : propios.length ? propios : genericos.length > 1 && soloYape.length === 1 ? soloYape : genericos;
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
  /** Odoo 15-17: se cobra con `create_from_ui` y se busca por `pos_reference`. */
  legado?: boolean;
}

/** Calcula impuestos en una orden virtual de Odoo y deja listos los datos del cobro. */
export async function prepararNotaPos(datos: DatosNota): Promise<NotaPosPreparada> {
  const campos = await camposExistentes(ORDEN, ["uuid", "general_note", "internal_note", "note"]);
  const legado = !campos.includes("uuid");
  const campoNota = ["internal_note", "general_note", "note"].find((c) => campos.includes(c));
  const camposLinea = legado ? await camposExistentes("pos.order.line", ["note", "customer_note", "full_product_name"]) : [];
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
  const session_id = await sesionDeCaja(caja, legado);
  const base = {
    session_id, company_id: company, config_id: caja.id, partner_id: datos.clienteId,
    pricelist_id: idDe(caja.pricelist_id) || false,
    fiscal_position_id: idDe(clientes[0].property_account_position_id) || idDe(caja.default_fiscal_position_id) || false,
    date_order: fechaOdoo(),
  };

  const requierePicking = productos.some((p) => p.type === "consu" || p.type === "product");
  if (legado) {
    return prepararLegado(datos, { caja, base, metodo, productosPorId, impuestos, context, campoNota, camposLinea, requierePicking });
  }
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
      [campoNota ?? "note"]: `Cobro: ${metodo.nota}`,
    },
  };
}

type Contexto = {
  caja: Fila; base: Fila & { date_order: string; session_id: number };
  metodo: { id: number; nota: string }; productosPorId: Map<unknown, Fila>;
  impuestos: number[]; context: Fila; campoNota?: string; camposLinea: string[]; requierePicking: boolean;
};

/** Odoo 15-17: los importes se calculan con `account.tax.compute_all`. */
async function prepararLegado(datos: DatosNota, c: Contexto): Promise<NotaPosPreparada> {
  const lineas: Crear[] = [];
  let total = 0;
  let sinImpuestos = 0;
  for (let desde = 0; desde < datos.lineas.length; desde += 8) {
    const bloque = await Promise.all(datos.lineas.slice(desde, desde + 8).map(async (l) => {
      const p = c.productosPorId.get(l.productoId);
      if (!p) throw new ErrorOdoo(`El producto «${l.nombreProducto}» ya no existe en Odoo.`);
      if (p.tracking && p.tracking !== "none" && !l.lote) {
        throw new ErrorOdoo(`El producto «${l.nombreProducto}» necesita un lote o número de serie para descontarlo en la caja.`);
      }
      const taxIds = ids(p.taxes_id).filter((id) => c.impuestos.includes(id));
      let excl = Math.round(l.precioUnitario * l.cantidad * 100) / 100;
      let incl = excl;
      if (taxIds.length) {
        const r = await ejecutar<{ total_excluded: number; total_included: number }>(
          "account.tax", "compute_all", [taxIds, l.precioUnitario, false, l.cantidad], { context: c.context },
        );
        excl = monto(r.total_excluded);
        incl = monto(r.total_included);
      }
      const notaLinea = c.camposLinea.find((x) => x === "customer_note" || x === "note");
      return { excl, incl, linea: crear({
        product_id: l.productoId, qty: l.cantidad, price_unit: l.precioUnitario, discount: 0,
        tax_ids: [[6, 0, taxIds]], price_subtotal: excl, price_subtotal_incl: incl,
        ...(c.camposLinea.includes("full_product_name") && { full_product_name: l.nombreProducto }),
        ...(l.descripcion && notaLinea && { [notaLinea]: l.descripcion }),
        pack_lot_ids: l.lote ? [crear({ lot_name: l.lote })] : [],
      }) };
    }));
    for (const b of bloque) { total += b.incl; sinImpuestos += b.excl; lineas.push(b.linea); }
  }
  total = centimos(total) / 100;
  if (total <= 0) throw new ErrorOdoo("El total de la nota de venta debe ser mayor que cero.");
  if (centimos(total) > centimos(LIMITE_NOTA_VENTA)) throw new ErrorOdoo(ERROR_LIMITE_NOTA_VENTA);
  const uuid = uuidDe(datos.id, "orden");
  const fecha = c.base.date_order;
  return {
    total, uuid, legado: true, requierePicking: c.requierePicking,
    valores: {
      name: referenciaLegado(uuid), uid: uuid, server_id: false,
      pos_session_id: c.base.session_id, user_id: await uidOdoo(), sequence_number: 0,
      creation_date: fecha.replace(" ", "T"), partner_id: datos.clienteId,
      fiscal_position_id: c.base.fiscal_position_id, pricelist_id: c.base.pricelist_id,
      amount_total: total, amount_tax: centimos(total - sinImpuestos) / 100, amount_paid: total, amount_return: 0,
      to_invoice: false, is_tipped: false, tip_amount: 0,
      lines: lineas,
      statement_ids: [crear({ name: fecha, payment_method_id: c.metodo.id, amount: total })],
      ...(c.campoNota && { [c.campoNota]: `Cobro: ${c.metodo.nota}` }),
    },
  };
}

async function buscarNota(uuid: string, legado = false) {
  const campos = legado
    ? await camposExistentes(ORDEN, ["name", "pos_reference", "state", "amount_total", "amount_paid", "picking_ids", "failed_pickings"])
    : ["name", "pos_reference", "state", "amount_total", "amount_paid", "picking_ids", "failed_pickings"];
  const dominio = legado ? [["pos_reference", "=", referenciaLegado(uuid)]] : [["uuid", "=", uuid]];
  const [orden] = await ejecutar<Fila[]>(ORDEN, "search_read", [dominio], { fields: campos, limit: 1 });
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
  const orden = await buscarNota(uuidDe(id, "orden"), await esLegado());
  return orden ? notaCobrada(orden, total) : null;
}

export async function cobrarNotaPos(preparada: NotaPosPreparada, codigo: string) {
  const legado = !!preparada.legado;
  const existente = await buscarNota(preparada.uuid, legado);
  if (existente) return notaCobrada(existente, preparada.total, preparada.requierePicking);
  let errorDeCobro: unknown;
  try {
    if (legado) {
      // La referencia queda fija para poder recuperar la nota; el pedido va en la nota interna.
      const valores = { ...preparada.valores };
      for (const c of ["internal_note", "general_note", "note"]) {
        if (typeof valores[c] === "string") valores[c] = `Pedido ${codigo} · ${valores[c]}`;
      }
      await ejecutar(ORDEN, "create_from_ui", [[{ id: valores.uid, to_invoice: false, data: valores }], false]);
    } else {
      await ejecutar(ORDEN, "sync_from_ui", [[{
        ...preparada.valores,
        name: `Pedido ${codigo}`,
      }]]);
    }
  } catch (error) {
    errorDeCobro = error;
  }
  const orden = await buscarNota(preparada.uuid, legado);
  if (orden) return notaCobrada(orden, preparada.total, preparada.requierePicking);
  if (errorDeCobro) throw errorDeCobro;
  throw new ErrorOdoo("Odoo no devolvió la nota cobrada. Reintenta desde el pedido.");
}

/* ── La nota de venta (NV01-…) que emite Odoo ─────────────────────────────── */

/** El tipo de documento «(00) Otros»: con él, la caja emite la nota de venta (NV01-…). */
const CODIGO_NOTA_VENTA = "00";

export interface NotaVentaOdoo {
  /** El `account.move` de la nota: su ticket es el que imprime Odoo. */
  id: number;
  nombre: string;
}

/** Un many2one leído (`[id, nombre]`) o ya como id. */
const idM2o = (m: unknown) => (typeof m === "number" ? m : idDe(m));

async function tipoNotaVenta(caja: Fila | undefined) {
  const dominio: unknown[] = [["code", "=", CODIGO_NOTA_VENTA]];
  // La caja dice qué documentos emite; si lo dice, la nota sale de esos.
  const permitidos = ids(caja?.documento_venta_ids);
  if (permitidos.length) dominio.push(["id", "in", permitidos]);
  const [tipo] = await ejecutar<number[]>("l10n_latam.document.type", "search", [dominio], { limit: 1 });
  return tipo ?? null;
}

/**
 * La nota de venta de una venta de caja, como la emite el Punto de Venta de la
 * empresa: la orden se factura con el tipo «(00) Otros» y Odoo le da su número
 * (NV01-…), que no va a SUNAT. Si ya la tiene, la devuelve. `null` si este Odoo
 * no emite notas así (sin tipos de documento en la caja).
 */
export async function emitirNotaVentaPos(posId: number): Promise<NotaVentaOdoo | null> {
  const campos = await camposExistentes(ORDEN, ["account_move", "l10n_latam_document_type_id", "config_id", "company_id"]);
  if (!campos.includes("account_move") || !campos.includes("l10n_latam_document_type_id")) return null;
  const leer = async () => (await ejecutar<Fila[]>(ORDEN, "read", [[posId]], { fields: ["state", ...campos] }))[0];
  let orden = await leer();
  if (!orden) throw new ErrorOdoo("La venta de caja ya no existe en Odoo.");

  if (!idM2o(orden.account_move)) {
    if (!["paid", "done"].includes(String(orden.state))) {
      throw new ErrorOdoo("La venta de caja no está cobrada en Odoo: no se puede emitir su nota de venta.");
    }
    const camposCaja = await camposExistentes(PUNTO, ["documento_venta_ids"]);
    const caja = idM2o(orden.config_id) && camposCaja.length
      ? (await ejecutar<Fila[]>(PUNTO, "read", [[idM2o(orden.config_id)]], { fields: camposCaja }))[0]
      : undefined;
    const tipo = await tipoNotaVenta(caja);
    if (!tipo) return null;
    const company = idM2o(orden.company_id);
    // El tipo va en la orden (de ahí lo toma la localización) y, por si acaso, como valor por defecto del comprobante.
    const context = { ...(company && { allowed_company_ids: [company] }), default_l10n_latam_document_type_id: tipo };
    await ejecutar(ORDEN, "write", [[posId], { l10n_latam_document_type_id: tipo }], { context });
    await ejecutar(ORDEN, "action_pos_order_invoice", [[posId]], { context });
    orden = await leer();
  }

  const moveId = idM2o(orden?.account_move);
  if (!moveId) throw new ErrorOdoo("Odoo no emitió la nota de venta de la venta de caja. Revísala en el Punto de Venta.");
  const [move] = await ejecutar<Fila[]>("account.move", "read", [[moveId]], { fields: ["name", "state", "l10n_latam_document_type_id"] });
  const nombre = texto(move?.name) ?? `#${moveId}`;
  if (move?.state !== "posted") throw new ErrorOdoo(`La nota de venta ${nombre} no está publicada en Odoo.`);
  return { id: moveId, nombre };
}
