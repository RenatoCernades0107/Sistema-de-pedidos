import { expect, test, type Page } from "@playwright/test";
import { entrar, sesionDe } from "./apoyo";

const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const LOCAL = !!BASE && ["127.0.0.1", "localhost"].includes(new URL(BASE).hostname);
test.skip(!LOCAL, "Las conversaciones y los modelos de esta prueba se crean en Supabase local.");

async function conversacionDePrueba() {
  const supabase = await sesionDe("administracion");
  const id = crypto.randomUUID();
  const nombre = `E2E WhatsApp ${id.slice(0, 6)}`;
  const telefono = "51900000000";
  const { error } = await supabase.from("agente_pruebas").insert({
    id, titulo: nombre, canal: "whatsapp", estado: "necesita_atencion", telefono, phone_number_id: id,
  });
  if (error) throw error;
  return { id, nombre, supabase };
}

async function abrir(page: Page, conversacion: { id: string; nombre: string }) {
  await entrar(page, "administracion");
  await page.goto("/conversaciones");
  await page.getByRole("button", { name: new RegExp(conversacion.nombre) }).click();
  await expect(page).toHaveURL(new RegExp(conversacion.id));
  await expect(page.getByRole("button", { name: "Volver a conversaciones" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Filtrar por estado" })).toBeHidden();
}

test("recupera formularios y encadena cliente, cotización y plancha con stock privado", async ({ page }) => {
  const { id, nombre, supabase } = await conversacionDePrueba();
  const registros = await supabase.from("cotizaciones").insert([
    {
      odoo_partner_id: 1, cliente_nombre: "E2E José Pérez Quispe", odoo_order_id: 97001, odoo_order_name: "E2E-WA97001",
      sincronizacion: "sincronizada", monto_sin_impuestos: 30, monto_impuestos: 5.4, monto_total: 35.4,
    },
    {
      odoo_partner_id: 2, cliente_nombre: "E2E Corporación Andina SAC", odoo_order_id: 97002, odoo_order_name: "E2E-WA97002",
      sincronizacion: "sincronizada", monto_sin_impuestos: 60, monto_impuestos: 10.8, monto_total: 70.8,
    },
  ]).select("id, odoo_order_name");
  const ids = (registros.data ?? []).map((c) => c.id);
  try {
    if (registros.error) throw registros.error;
    const primera = registros.data?.find((c) => c.odoo_order_name === "E2E-WA97001");
    if (!primera) throw new Error("No se creó la cotización de prueba.");
    const linea = await supabase.from("cotizacion_productos").insert({
      cotizacion_id: primera.id, posicion: 1, odoo_product_id: 20,
      producto_nombre: "Corte de muestra", descripcion: "Con canto pulido", cantidad: 2, precio_unitario: 15,
    });
    if (linea.error) throw linea.error;
    await abrir(page, { id, nombre });
    const panel = page.getByRole("complementary", { name: "Acciones de la conversación" });
    await expect(panel.getByRole("button")).toHaveCount(6);
    await panel.getByRole("button", { name: "Crear cliente" }).click();
    await panel.getByLabel("Nombre o razón social").fill("Nombre pendiente de WhatsApp");
    await expect(panel.getByText("Borrador guardado")).toBeVisible();
    await page.reload();
    await panel.getByRole("button", { name: /Crear cliente/ }).click();
    await expect(panel.getByLabel("Nombre o razón social")).toHaveValue("Nombre pendiente de WhatsApp");
    await panel.getByRole("button", { name: "Volver a las acciones" }).click();

    const mensaje = page.getByRole("textbox", { name: "Mensaje", exact: true });
    await mensaje.fill("@cliente 45678912");
    await page.getByRole("option", { name: /E2E José Pérez Quispe/ }).click();
    await expect(mensaje).toHaveValue(/DNI 45678912/);
    await mensaje.press("End");
    await page.keyboard.type("@cotizacion E2E-WA97");
    await expect(page.getByRole("listbox", { name: "Cotizaciones de E2E José Pérez Quispe" })).toBeVisible();
    await expect(page.getByRole("option", { name: /E2E-WA97002/ })).toHaveCount(0);
    await page.getByRole("option", { name: /E2E-WA97001/ }).click();
    await mensaje.press("End");
    await page.keyboard.type("@plancha F7E024");
    await page.getByRole("option", { name: /F7E024.*Disponible/ }).click();
    await page.getByRole("button", { name: "Revisar envío" }).click();
    const previa = page.getByRole("textbox", { name: "Texto que recibirá el cliente" });
    await expect(previa).toHaveValue(/Corte de muestra[\s\S]*Con canto pulido[\s\S]*Subtotal[\s\S]*Total/);
    await expect(previa).toHaveValue(/122\s*×\s*183 cm/);
    await expect(previa).not.toHaveValue(/Disponible|Sin stock|@r\d/);
    await page.getByRole("button", { name: "Volver", exact: true }).click();
    await panel.getByRole("button", { name: "Crear cotización" }).click();
    await expect(panel.getByTestId("cliente-elegido")).toContainText("E2E José Pérez Quispe");
    await panel.getByLabel("Notas internas").fill("Retomar cotización");
    await expect(panel.getByText("Borrador guardado")).toBeVisible();
    await panel.getByRole("button", { name: "Volver a las acciones" }).click();
    await panel.getByRole("button", { name: "Crear pedido" }).click();
    await panel.getByRole("button", { name: "Boleta/Factura", exact: true }).click();
    await expect(panel.getByTestId("cliente-elegido")).toContainText("E2E José Pérez Quispe");
    await panel.getByLabel("Buscar producto").fill("AC-003");
    await panel.getByRole("option", { name: /ACRILICO F8 CRISTAL 3MM/ }).click();
    await panel.locator("input[type=file]").setInputFiles({
      name: "plano-e2e.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9KkAAAAASUVORK5CYII=", "base64"),
    });
    await expect(panel.getByText("Borrador guardado")).toBeVisible();
    await panel.getByRole("button", { name: "Volver a las acciones" }).click();
    await panel.getByRole("button", { name: /Crear cotización/ }).click();
    await expect(panel.getByLabel("Notas internas")).toHaveValue("Retomar cotización");
    await panel.getByRole("button", { name: "Volver a las acciones" }).click();
    await panel.getByRole("button", { name: /Crear pedido/ }).click();
    await expect(panel.getByRole("button", { name: "Quitar plano-e2e.png" })).toBeVisible();
    await panel.getByRole("button", { name: "Descartar borrador" }).click();
    await page.getByRole("button", { name: "Descartar", exact: true }).click();
    await expect(panel.getByRole("heading", { name: "Acciones" })).toBeVisible();
    const { data: pedido } = await supabase.from("pedidos").select("codigo").limit(1).single();
    if (!pedido) throw new Error("Se necesita un pedido del seed para comprobar el seguimiento.");
    await panel.getByRole("button", { name: "Enviar enlace de seguimiento" }).click();
    await panel.getByRole("button", { name: "Buscar en todos" }).click();
    await panel.getByLabel("Buscar pedido").fill(pedido.codigo);
    await panel.getByRole("button", { name: new RegExp(pedido.codigo) }).click();
    await page.getByRole("button", { name: "Revisar envío" }).click();
    await expect(previa).toHaveValue(/\/seguimiento\/[0-9a-f-]{36}/);
  } finally {
    if (ids.length) await supabase.from("cotizaciones").delete().in("id", ids);
    await supabase.from("agente_pruebas").delete().eq("id", id);
  }
});

test("un fallo de envío conserva el mensaje al recargar y permite reintentar", async ({ page }) => {
  test.skip(process.env.E2E_WHATSAPP_SIN_PROVEEDOR !== "1", "Se ejecuta con Meta y Kapso desconectados.");
  const { id, nombre, supabase } = await conversacionDePrueba();
  try {
    await abrir(page, { id, nombre });
    const mensaje = page.getByRole("textbox", { name: "Mensaje", exact: true });
    await mensaje.fill("Mensaje por reintentar");
    await page.getByRole("button", { name: "Enviar respuesta" }).click();
    await expect(page.getByText("Envío pendiente", { exact: true })).toBeVisible();
    await expect(page.getByText("1 mensaje pendiente")).toBeVisible();
    await page.reload();
    await expect(page.getByText("1 mensaje pendiente")).toBeVisible();
    await page.getByRole("button", { name: "Reintentar", exact: true }).click();
    await expect(page.getByText("Envío pendiente", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Cancelar envío pendiente" }).click();
    await expect(mensaje).toHaveValue("Mensaje por reintentar");
  } finally {
    await supabase.from("agente_pruebas").delete().eq("id", id);
  }
});

test("abre acciones en móvil y comparte el modelo 3D con un visitante sin sesión", async ({ page, browser }) => {
  test.skip(!process.env.CAD_API_BASE_URL?.startsWith("http://127.0.0.1:"), "Requiere el motor CAD local.");
  const { id, nombre, supabase } = await conversacionDePrueba();
  const nombreDiseno = `Caja de WhatsApp ${id.slice(0, 6)}`;
  const creado = await supabase.from("cad_disenos").insert({ nombre: nombreDiseno }).select("id").single();
  const disenoId = creado.data?.id;
  try {
    if (!disenoId) throw creado.error ?? new Error("No se creó el diseño.");
    const version = await supabase.rpc("guardar_version_diseno", {
      p_diseno_id: disenoId, p_origen: "formulario", p_plantilla: "caja", p_parametros: {},
    });
    if (version.error) throw version.error;
    await page.setViewportSize({ width: 390, height: 844 });
    await abrir(page, { id, nombre });
    await page.getByRole("button", { name: "Acciones de la conversación" }).click();
    const panel = page.getByRole("complementary", { name: "Acciones de la conversación" });
    await expect(panel.getByRole("button", { name: "Enviar enlace de seguimiento" })).toBeVisible();
    await panel.getByRole("button", { name: "Crear diseño" }).click();
    await expect(page.getByRole("dialog", { name: "Diseñador 3D" })).toBeVisible();
    await page.getByRole("dialog", { name: "Diseñador 3D" }).getByRole("button", { name: "Volver al chat" }).click();
    await page.getByRole("button", { name: "Acciones de la conversación" }).click();
    await panel.getByRole("button", { name: /Crear diseño/ }).click();
    await page.getByRole("dialog", { name: "Diseñador 3D" }).getByRole("button", { name: "Descartar borrador" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Descartar", exact: true }).click();
    const mensaje = page.getByRole("textbox", { name: "Mensaje", exact: true });
    await mensaje.fill(`@diseño ${nombreDiseno}`);
    await page.getByRole("option", { name: new RegExp(nombreDiseno) }).click();
    await page.getByRole("button", { name: "Revisar envío" }).click();
    const previa = page.getByRole("textbox", { name: "Texto que recibirá el cliente" });
    await expect(previa).toHaveValue(/\/ver-diseno\/[0-9a-f-]{36}/);
    const enlace = (await previa.inputValue()).split("\n").at(-1)!;
    const visitante = await browser.newContext();
    try {
      const web = await visitante.newPage();
      await web.goto(enlace);
      await expect(web.getByRole("heading", { name: nombreDiseno })).toBeVisible();
      await expect(web.locator("canvas")).toBeVisible();
    } finally {
      await visitante.close();
    }
  } finally {
    if (disenoId) await supabase.from("cad_disenos").delete().eq("id", disenoId);
    await supabase.from("cad_disenos").delete().eq("conversacion_id", id);
    await supabase.from("agente_pruebas").delete().eq("id", id);
  }
});
