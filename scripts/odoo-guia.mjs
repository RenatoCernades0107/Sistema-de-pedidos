/**
 * Diagnóstico (solo lectura): la guía de remisión electrónica en este Odoo. No
 * crea ni cambia nada.
 *
 *   npm run odoo:guia            # lee .env.local
 *   npm run odoo:guia -- A2/OUT/00369   # y muestra los valores de esa entrega
 *
 * Muestra:
 *   - los campos de la entrega (`stock.picking`) de la pestaña «Personalización
 *     Peruana»: nombre técnico, tipo, etiqueta y opciones;
 *   - los campos de las líneas de «Documento de Referencia»;
 *   - los botones del formulario de la entrega (Generar Guía, Enviar a SUNAT,
 *     Generar PDF) con su método;
 *   - los valores de una guía ya hecha, para comparar con lo que llena la app.
 *
 * Si la app no reconoce un campo o un botón por su etiqueta, se fija su nombre
 * técnico en ODOO_GUIA_CAMPOS / ODOO_GUIA_BOTONES (ver .env.example).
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
const titulo = (t) => console.log(`\n── ${t} ${"─".repeat(Math.max(0, 70 - t.length))}`);
const norm = (s) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const INTERESA = /guia|entrega|fecha|sunat|peso|traslad|transport|modalidad|referencia|m1|emision|respuesta|error|nota|vehicul|conductor|chofer|licencia|placa|mtc|ruc|programad|motivo|electronic|cpe|pdf|xml|cdr|qr|llegada|destino|ubigeo/;

titulo("Versión");
console.log(`Odoo ${version.server_version}`);

const meta = await call("stock.picking", "fields_get", [], { attributes: ["type", "string", "relation", "selection", "readonly"] });

titulo("Campos de la entrega (stock.picking) que parecen de la guía");
const filas = Object.entries(meta)
  .filter(([n, c]) => INTERESA.test(norm(`${n} ${c.string}`)) || n === "note")
  .map(([n, c]) => ({
    tecnico: n,
    tipo: c.type,
    etiqueta: c.string,
    relacion: c.relation ?? "",
    opciones: (c.selection ?? []).map(([k, e]) => `${k}=${e}`).join(" | ").slice(0, 120),
  }));
console.table(filas);

for (const [n, c] of Object.entries(meta)) {
  if (!["one2many", "many2many", "many2one"].includes(c.type) || !c.relation) continue;
  if (!/referencia|guia|sunat/.test(norm(`${n} ${c.string}`))) continue;
  titulo(`Campos de ${c.relation} (de «${c.string}», ${n})`);
  try {
    const m = await call(c.relation, "fields_get", [], { attributes: ["type", "string", "relation", "selection"] });
    console.table(
      Object.entries(m)
        .filter(([x]) => !/^(create_|write_|__|message_|activity_|website_)/.test(x))
        .map(([x, d]) => ({
          tecnico: x,
          tipo: d.type,
          etiqueta: d.string,
          relacion: d.relation ?? "",
          opciones: (d.selection ?? []).map(([k, e]) => `${k}=${e}`).join(" | ").slice(0, 100),
        })),
    );
    if (c.type === "many2one") {
      const arch = await formulario(c.relation).catch(() => "");
      console.log("Botones del formulario:");
      console.table(botones(arch));
    }
  } catch (e) {
    console.log(`(No se pudo leer: ${e.message})`);
  }
}

async function formulario(modelo) {
  try {
    const r = await call(modelo, "get_views", [[[false, "form"]]]);
    return r.views?.form?.arch ?? "";
  } catch {
    const r = await call(modelo, "fields_view_get", [], { view_type: "form" });
    return r.arch ?? "";
  }
}

function botones(arch) {
  return [...arch.matchAll(/<button\b([^>]*)>/g)].map((m) => {
    const a = Object.fromEntries([...m[1].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((x) => [x[1], x[2]]));
    return { metodo: a.name ?? "", texto: a.string ?? "", tipo: a.type ?? "" };
  }).filter((b) => b.metodo);
}

titulo("Botones del formulario de la entrega");
console.table(botones(await formulario("stock.picking")));

titulo("Una guía ya hecha");
const nombre = process.argv[2];
const campoGuia = Object.entries(meta).find(([, c]) => c.type === "boolean" && /guia/.test(norm(c.string)))?.[0];
const dominio = nombre
  ? [["name", "=", nombre]]
  : [["picking_type_code", "=", "outgoing"], ["state", "=", "done"], ...(campoGuia ? [[campoGuia, "=", true]] : [])];
const [picking] = await call("stock.picking", "search_read", [dominio], {
  fields: ["name", ...filas.map((f) => f.tecnico).filter((n) => meta[n].type !== "binary")],
  order: "id desc",
  limit: 1,
});
if (!picking) console.log("No se encontró ninguna.");
else {
  console.log(`Entrega ${picking.name ?? picking.id}:`);
  for (const [k, v] of Object.entries(picking)) {
    if (k === "id") continue;
    console.log(`  ${k} = ${JSON.stringify(v)}`);
  }
}
console.log("\nCopia esta salida y pásala para fijar los nombres de la guía en la app.");
