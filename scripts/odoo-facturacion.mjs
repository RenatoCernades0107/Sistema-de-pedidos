/**
 * Diagnóstico (solo lectura): lo que la app necesita saber del Odoo para
 * facturar. No crea ni cambia nada.
 *
 *   npm run odoo:facturacion      # lee .env.local
 *
 * Muestra:
 *   - la versión y si está la facturación electrónica peruana;
 *   - los plazos de pago y sus días (la app busca el de los días del pedido);
 *   - los tipos de documento 01 (factura) y 03 (boleta);
 *   - los diarios de venta, y los de banco y efectivo (para el pendiente del contado);
 *   - los campos de la factura donde podría ir "banco y número de operación";
 *   - cómo se facturan los productos (por lo pedido o por lo entregado).
 */
const { ODOO_URL, ODOO_DB, ODOO_USERNAME, ODOO_PASSWORD } = process.env;
if (!ODOO_URL || !ODOO_DB || !ODOO_USERNAME || !ODOO_PASSWORD) {
  console.error("Faltan ODOO_URL, ODOO_DB, ODOO_USERNAME u ODOO_PASSWORD (.env.local).");
  process.exit(1);
}

async function rpc(service, method, args) {
  const r = await fetch(`${ODOO_URL.replace(/\/+$/, "")}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", id: 1, params: { service, method, args } }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.data?.message ?? j.error.message);
  return j.result;
}

const version = await rpc("common", "version", []);
const uid = await rpc("common", "authenticate", [ODOO_DB, ODOO_USERNAME, ODOO_PASSWORD, {}]);
if (!uid) {
  console.error("Odoo rechazó el usuario o la API key.");
  process.exit(1);
}
const call = (modelo, metodo, args, kw = {}) =>
  rpc("object", "execute_kw", [ODOO_DB, uid, ODOO_PASSWORD, modelo, metodo, args, kw]);
const nombre = (m) => (Array.isArray(m) ? m[1] : m);
const campos = async (modelo) => {
  try {
    return await call(modelo, "fields_get", [], { attributes: ["type", "string", "relation"] });
  } catch {
    return null;
  }
};
const titulo = (t) => console.log(`\n── ${t} ${"─".repeat(Math.max(0, 70 - t.length))}`);

titulo("Versión");
console.log(`Odoo ${version.server_version}`);
try {
  const modulos = await call("ir.module.module", "search_read", [[["name", "in", [
    "l10n_pe", "l10n_pe_edi", "account_edi", "point_of_sale", "sale_management", "account",
  ]]]], { fields: ["name", "state"] });
  console.table(modulos.map((m) => ({ modulo: m.name, estado: m.state })));
} catch {
  console.log("(El usuario no puede leer los módulos instalados.)");
}

titulo("Plazos de pago (account.payment.term)");
const camposLinea = await campos("account.payment.term.line");
const campoDias = camposLinea && ("nb_days" in camposLinea ? "nb_days" : "days" in camposLinea ? "days" : null);
const plazos = await call("account.payment.term", "search_read", [[]], { fields: ["name", "line_ids"], order: "id" });
const lineas = campoDias && plazos.flatMap((p) => p.line_ids).length
  ? await call("account.payment.term.line", "read", [plazos.flatMap((p) => p.line_ids)], { fields: [campoDias] })
  : [];
const diasDe = new Map(lineas.map((l) => [l.id, l[campoDias]]));
console.table(plazos.map((p) => ({
  id: p.id,
  nombre: p.name,
  dias: p.line_ids.map((l) => diasDe.get(l)).join(" + "),
  laAppLoUsa: p.line_ids.length === 1 ? `para ${diasDe.get(p.line_ids[0])} días` : "no (varios tramos)",
})));
console.log("La app usa los plazos de 0, 1, 7, 15, 30 y 90 días. Si falta uno, pone el vencimiento a mano.");

titulo("Tipos de documento (l10n_latam.document.type)");
if (await campos("l10n_latam.document.type")) {
  const tipos = await call("l10n_latam.document.type", "search_read", [[["code", "in", ["01", "03"]]]], {
    fields: ["code", "name", "country_id", "doc_code_prefix", "active"],
  });
  console.table(tipos.map((t) => ({ id: t.id, codigo: t.code, nombre: t.name, prefijo: t.doc_code_prefix, pais: nombre(t.country_id) })));
} else {
  console.log("No existe: la localización latinoamericana no está instalada.");
}

titulo("Diarios (account.journal)");
const diarios = await call("account.journal", "search_read", [[["type", "in", ["sale", "bank", "cash"]]]], {
  fields: ["name", "code", "type", "l10n_latam_use_documents"].filter(Boolean),
}).catch(() => call("account.journal", "search_read", [[["type", "in", ["sale", "bank", "cash"]]]], {
  fields: ["name", "code", "type"],
}));
console.table(diarios.map((d) => ({ id: d.id, nombre: d.name, codigo: d.code, tipo: d.type, documentos: d.l10n_latam_use_documents })));

titulo("Campos de la factura para banco / operación (account.move)");
const camposFactura = (await campos("account.move")) ?? {};
const candidatos = Object.entries(camposFactura)
  .filter(([c, d]) =>
    ["ref", "narration", "payment_reference"].includes(c) ||
    c.startsWith("x_") ||
    /operaci|banco|bank|deposit|voucher/i.test(`${c} ${d.string}`),
  )
  .map(([c, d]) => ({ campo: c, etiqueta: d.string, tipo: d.type, relacion: d.relation ?? "" }));
console.table(candidatos);
console.log("La app escribe la orden de compra en `ref` y los abonos (\"Efectivo S/ 200.00 | BCP Op. 123456 S/ 158.00\") en `narration`.");
const sunat = ["l10n_pe_edi_status", "edi_state"].filter((c) => c in camposFactura);
console.log(`Estado del envío a SUNAT en la factura: ${sunat.length ? sunat.join(", ") : "(no hay campo)"}`);

titulo("Ejemplo: las últimas 3 facturas de cliente publicadas");
const ejemplo = await call("account.move", "search_read", [[["move_type", "=", "out_invoice"], ["state", "=", "posted"]]], {
  fields: ["name", "invoice_date", "invoice_payment_term_id", "ref", "payment_reference", ...candidatos.filter((c) => c.campo.startsWith("x_")).map((c) => c.campo)],
  order: "id desc",
  limit: 3,
});
for (const f of ejemplo) console.log({ ...f, invoice_payment_term_id: nombre(f.invoice_payment_term_id) });
console.log("Mira en cuál de estos campos quedó el banco y el número de operación.");

titulo("Cómo se facturan los productos vendibles (invoice_policy)");
const politicas = await call("product.template", "read_group", [[["sale_ok", "=", true]], ["invoice_policy"], ["invoice_policy"]], {
  lazy: false,
}).catch(() => []);
for (const g of politicas) {
  const n = g.__count ?? g.invoice_policy_count;
  console.log(`${g.invoice_policy === "delivery" ? "Por lo entregado" : "Por lo pedido"}: ${n} productos`);
}
console.log("Por lo entregado: la factura solo sale después de validar la entrega (pedido en Listo).");
