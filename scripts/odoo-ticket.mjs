/**
 * Diagnóstico (solo lectura): cuál es el reporte del ticket de 80 mm en el Odoo
 * de la empresa, el del botón «Imprimir» de la factura.
 *
 *   npm run odoo:ticket              # lista los reportes que dicen «ticket»
 *   npm run odoo:ticket -- 38713     # además baja el ticket de la factura con ese id
 *                                    # (el id de account.move, el de la URL de Odoo)
 *
 * La app lo busca sola entre los reportes de la factura (account.move) que dicen
 * «ticket». Si aquí aparece más de uno, o ninguno con el modelo account.move, se
 * fija a mano en `.env`: ODOO_REPORTE_TICKET=<report_name>.
 */
const { ODOO_URL, ODOO_DB, ODOO_USERNAME, ODOO_PASSWORD } = process.env;
if (!ODOO_URL || !ODOO_DB || !ODOO_USERNAME || !ODOO_PASSWORD) {
  console.error("Faltan ODOO_URL, ODOO_DB, ODOO_USERNAME u ODOO_PASSWORD (.env.local).");
  process.exit(1);
}
const url = ODOO_URL.replace(/\/+$/, "");

async function rpc(service, method, args) {
  const r = await fetch(`${url}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", id: 1, params: { service, method, args } }),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error.data?.message ?? j.error.message);
  return j.result;
}

const uid = await rpc("common", "authenticate", [ODOO_DB, ODOO_USERNAME, ODOO_PASSWORD, {}]);
if (!uid) {
  console.error("Odoo rechazó el usuario o la contraseña.");
  process.exit(1);
}
const reportes = await rpc("object", "execute_kw", [
  ODOO_DB, uid, ODOO_PASSWORD, "ir.actions.report", "search_read", [[]],
  { fields: ["name", "model", "report_name", "report_type"] },
]);
const candidatos = reportes.filter((r) => /ticket|tiquet/i.test(`${r.name} ${r.report_name}`));
console.log(`\nReportes que dicen «ticket» (${candidatos.length} de ${reportes.length}):`);
console.table(candidatos.map((r) => ({
  nombre: r.name,
  modelo: r.model,
  report_name: r.report_name,
  tipo: r.report_type,
  laAppLoUsa: r.model === "account.move" && r.report_type === "qweb-pdf" ? "candidato" : "no (no es PDF de la factura)",
})));
if (!candidatos.length) console.log("Ninguno: el ticket del botón «Imprimir» puede ser una acción de servidor, no un reporte.");

const id = Number(process.argv[2]);
if (id) {
  const elegido = candidatos.find((r) => r.model === "account.move" && r.report_type === "qweb-pdf");
  const reporte = process.env.ODOO_REPORTE_TICKET?.trim() || elegido?.report_name;
  if (!reporte) {
    console.error("No hay reporte que probar.");
    process.exit(1);
  }
  const entrada = await fetch(`${url}/web/session/authenticate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { db: ODOO_DB, login: ODOO_USERNAME, password: ODOO_PASSWORD } }),
  });
  const cookie = entrada.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("session_id="));
  if (!cookie) {
    console.error("Odoo no dejó entrar con ese usuario: para el reporte hace falta su contraseña, no una API key.");
    process.exit(1);
  }
  const pdf = await fetch(`${url}/report/pdf/${reporte}/${id}`, { headers: { Cookie: cookie } });
  const tipo = pdf.headers.get("Content-Type");
  console.log(`\n/report/pdf/${reporte}/${id} → ${pdf.status} ${tipo}`);
  if (pdf.ok && tipo?.includes("application/pdf")) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync("ticket-odoo.pdf", Buffer.from(await pdf.arrayBuffer()));
    console.log("Guardado en ticket-odoo.pdf");
  }
}
