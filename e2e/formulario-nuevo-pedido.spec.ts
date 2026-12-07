/**
 * Registrar un pedido rellenando el formulario, como en mostrador: el cliente y
 * los productos se buscan en Odoo, un corte se calcula, y lo demás —a dónde va,
 * cuándo, cómo se paga— se elige por etiqueta.
 *
 * Odoo es el falso de `e2e/odoo-falso.mts` (ver `playwright.config.ts`). Los
 * pedidos y cotizaciones de prueba son de clientes `E2E…` y se borran al final.
 */

import { expect, test, type Page } from "@playwright/test";
import { borrarCotizacionesDePrueba, entrar, sesionDe } from "./apoyo";

const ODOO = process.env.E2E_ODOO_FALSO ?? "http://127.0.0.1:8069";

interface Orden {
  origin: string;
  state: string;
  amount_total: number;
  lineas: { product_id: [number, string]; product_uom_qty: number; price_unit: number }[];
}

const estado = async () => (await (await fetch(`${ODOO}/__estado`)).json()) as { ordenes: Orden[] };
const manana = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

test.describe.configure({ mode: "serial" });

test.skip(!!process.env.E2E_URL, "Contra un despliegue la app habla con el Odoo de la empresa.");

test.beforeAll(async () => {
  await fetch(`${ODOO}/__reiniciar`, { method: "POST" });
  await borrarCotizacionesDePrueba();
});

test.afterAll(async () => {
  await borrarCotizacionesDePrueba();
});

async function elegirCliente(page: Page, texto: string, nombre: RegExp) {
  const buscador = page.getByLabel("Buscar cliente");
  await buscador.fill(texto);
  await expect(page.getByRole("option", { name: nombre })).toHaveAttribute("aria-selected", "true");
  await buscador.press("Enter");
  await expect(page.getByTestId("cliente-elegido")).toContainText(nombre);
}

test("Administración registra un pedido con un producto y un corte, y Odoo lo reserva", async ({ page }) => {
  await entrar(page, "administracion");
  await page.goto("/pedidos/nuevo");
  await page.getByRole("button", { name: "Boleta/Factura", exact: true }).click();

  await elegirCliente(page, "jose", /E2E José Pérez Quispe/);

  // Un producto de Odoo, por código.
  const producto = page.getByLabel("Buscar producto");
  await producto.fill("ac 003");
  await expect(page.getByRole("option", { name: /ACRILICO F8 CRISTAL 3MM/ }).first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await producto.press("Enter");

  // Y un corte: 10 piezas de 60×80.
  await page.getByRole("button", { name: "Corte a medida" }).click();
  await page.getByLabel("Buscar material").fill("eco cristal 3");
  await expect(page.getByRole("option", { name: /Acrílico ECO.*Cristal.*3 mm/ }).first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByLabel("Buscar material").press("Enter");
  await page.getByLabel("Ancho de la pieza 1").fill("60");
  await page.getByLabel("Alto de la pieza 1").fill("80");
  await page.getByLabel("Cantidad de la pieza 1").fill("10");
  await expect(page.getByText("Elegida la más pequeña con stock.")).toBeVisible();
  await page.getByRole("button", { name: "Agregar corte" }).click();

  // Ya no se elige el tipo de pedido: lo dicen las líneas.
  await expect(page.getByRole("group", { name: "Tipo de pedido" })).toHaveCount(0);

  // 120 + 545, sin impuestos: el total con IGV lo pone Odoo al registrar.
  await expect(page.getByTestId("total-pedido")).toHaveText("S/ 665.00");

  // Sin elegir taller o tienda no se registra.
  await page.getByLabel("Fecha prometida").fill(manana());
  await page.getByRole("button", { name: "Registrar pedido" }).click();
  await expect(page.getByText("Elige si el pedido va para el taller o para la tienda")).toBeVisible();

  await page.getByRole("group", { name: "Área que lo atiende" }).getByRole("button", { name: /Taller/ }).click();
  // El responsable solo se elige si lo atiende el taller.
  await expect(page.getByText("Responsable en taller")).toBeVisible();
  await page.getByLabel("Notas de la entrega").fill("Lo lleva Juan en la movilidad");
  await page.getByLabel("Abono inicial").fill("100");
  await page.getByRole("button", { name: "Registrar pedido" }).click();

  await page.waitForURL(/\/pedidos\/P\d{4}-\d{3}$/);
  const codigo = page.url().split("/").pop()!;
  // P, año, mes y correlativo del mes: P2611-001.
  expect(codigo).toMatch(/^P\d{4}-\d{3}$/);
  await expect(page.getByRole("heading", { name: "E2E José Pérez Quispe" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Ubicación actual" })).toContainText("En taller");
  await expect(page.getByText("Lo lleva Juan en la movilidad")).toBeVisible();
  // 665 × 1.18 = 784.70, menos el abono.
  await expect(page.getByText("S/ 684.70").first()).toBeVisible();

  // En Odoo: la orden confirmada (eso reserva el stock). Los sobrantes van para todos
  // los materiales: el corte se vende como "Corte a medida" en m², por el mismo total.
  const orden = (await estado()).ordenes.at(-1)!;
  expect(orden.state).toBe("sale");
  expect(orden.amount_total).toBe(784.7);
  const deLinea = (l: (typeof orden.lineas)[number]) =>
    String(l.product_id[1]).startsWith("[CAM-F7E024]") ? "CAM-F7E024" : l.product_id[0];
  expect(orden.lineas.map((l) => [deLinea(l), l.product_uom_qty, l.price_unit])).toEqual([
    [10, 1, 120],
    ["CAM-F7E024", 4.8, 108.33],
    [31, 1, 25.02],
  ]);

  // El pedido está enlazado a su cotización, y el detalle sale de las líneas.
  const supabase = await sesionDe("administracion");
  const { data } = await supabase
    .from("pedidos_admin")
    .select("id, tipos_pedido, monto_total, detalle")
    .eq("codigo", codigo)
    .single();
  expect(data).toMatchObject({ tipos_pedido: ["CL", "SP"], monto_total: 784.7 });
  expect(data!.detalle).toContain("Corte láser · Acrílico ECO · Cristal · 3 mm: 10 piezas");
  const { data: cot } = await supabase.from("cotizaciones").select("pedido_id").eq("pedido_id", data!.id!).single();
  expect(cot?.pedido_id).toBe(data!.id);
});

test("al contado con \"Cobrar después\" se registra sin pagos y deja el total como saldo", async ({ page }) => {
  await entrar(page, "administracion");
  await page.goto("/pedidos/nuevo");
  await page.getByRole("button", { name: "Boleta/Factura", exact: true }).click();

  await elegirCliente(page, "jose", /E2E José Pérez Quispe/);
  const producto = page.getByLabel("Buscar producto");
  await producto.fill("ac 003");
  await expect(page.getByRole("option", { name: /ACRILICO F8 CRISTAL 3MM/ }).first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await producto.press("Enter");

  await page.getByLabel("Fecha prometida").fill(manana());
  await page.getByRole("group", { name: "Área que lo atiende" }).getByRole("button", { name: /Taller/ }).click();

  // Al contado se cobra todo, salvo que la empresa pida el comprobante primero.
  await page.getByRole("group", { name: "Tipo de pago" }).getByRole("button", { name: /Al contado/ }).click();
  await expect(page.getByLabel("Método de pago")).toBeVisible();
  await page.getByRole("checkbox", { name: /Cobrar después/ }).click();
  await expect(page.getByLabel("Método de pago")).toHaveCount(0);

  // Al crédito la casilla no aparece.
  await page.getByRole("group", { name: "Tipo de pago" }).getByRole("button", { name: /Al crédito/ }).click();
  await expect(page.getByRole("checkbox", { name: /Cobrar después/ })).toHaveCount(0);
  await page.getByRole("group", { name: "Tipo de pago" }).getByRole("button", { name: /Al contado/ }).click();

  await page.getByRole("button", { name: "Registrar pedido" }).click();
  await page.waitForURL(/\/pedidos\/P\d{4}-\d{3}$/);
  const codigo = page.url().split("/").pop()!;

  const supabase = await sesionDe("administracion");
  const { data } = await supabase
    .from("pedidos_admin")
    .select("tipo_pago, monto_total, monto_pagado")
    .eq("codigo", codigo)
    .single();
  expect(data).toMatchObject({ tipo_pago: "contado", monto_pagado: 0 });
  expect(data!.monto_total).toBeGreaterThan(0);
});

test("sin cliente ni productos no se registra, y dice qué falta", async ({ page }) => {
  await entrar(page, "administracion");
  await page.goto("/pedidos/nuevo");
  await page.getByRole("button", { name: "Boleta/Factura", exact: true }).click();
  await page.getByRole("group", { name: "Área que lo atiende" }).getByRole("button", { name: /Tienda/ }).click();
  await page.getByLabel("Fecha prometida").fill(manana());

  await page.getByRole("button", { name: "Registrar pedido" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Elige el cliente." })).toBeVisible();
  await expect(page.getByLabel("Buscar cliente")).toBeFocused();

  await elegirCliente(page, "jose", /E2E José Pérez Quispe/);
  await page.getByRole("button", { name: "Registrar pedido" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Agrega al menos un producto o un corte." })).toBeVisible();
  await expect(page).toHaveURL(/\/pedidos\/nuevo$/);
});

test("la nota de venta usa Cliente Varios y limita el total con impuestos", async ({ page }) => {
  await entrar(page, "administracion");
  await page.goto("/pedidos/nuevo");
  await expect(page.getByLabel("Buscar cliente")).toHaveCount(0);
  await page.getByRole("button", { name: "Nota de venta", exact: true }).click();
  await expect(page.getByTestId("cliente-elegido")).toContainText("Cliente Varios");
  await expect(page.getByText("Efectivo · Caja", { exact: true })).toBeVisible();

  // Un cliente identificado también se puede elegir.
  await page.getByTestId("cliente-elegido").getByRole("button", { name: "Cambiar" }).click();
  await elegirCliente(page, "jose", /E2E José Pérez Quispe/);
  const producto = page.getByLabel("Buscar producto");
  await producto.fill("ac 003");
  await page.getByRole("option", { name: /ACRILICO F8 CRISTAL 3MM/ }).first().click();

  await page.getByLabel("Fecha prometida").fill(manana());
  await page.getByRole("group", { name: "Área que lo atiende" }).getByRole("button", { name: /Tienda/ }).click();
  await expect(page.getByLabel("Orden de compra")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Destino del envío" })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Tipo de pago" })).toHaveCount(0);
  await page.getByLabel("Método de pago").click();
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.getByRole("option", { name: /Yape/ }).click();
  await page.getByRole("button", { name: "Zarela", exact: true }).click();

  const cantidad = page.getByLabel(/Cantidad de ACRILICO F8 CRISTAL 3MM/);
  await cantidad.fill("8");
  await expect(page.getByTestId("total-pedido")).toHaveText("S/ 960.00");
  const cantidadOrdenes = (await estado()).ordenes.length;
  await page.getByRole("button", { name: "Registrar nota de venta" }).click();
  await expect(page.getByText(/El total de la nota de venta no puede superar/).first()).toBeVisible();
  await expect(page).toHaveURL(/\/pedidos\/nuevo$/);

  await cantidad.fill("1");
  await page.getByRole("button", { name: "Registrar nota de venta" }).click();
  await page.waitForURL(/\/pedidos\/P\d{4}-\d{3}$/);
  const codigo = page.url().split("/").pop()!;
  const supabase = await sesionDe("administracion");
  const { data } = await supabase
    .from("pedidos_admin")
    .select("tipo_documento_venta, destino_cobro_nota, monto_total, monto_pagado")
    .eq("codigo", codigo)
    .single();
  expect(data).toEqual({
    tipo_documento_venta: "nota_venta",
    destino_cobro_nota: "zarela",
    monto_total: 141.60,
    monto_pagado: 141.60,
  });
  expect((await page.request.get(`/pedidos/${codigo}/ticket`)).headers()["content-type"]).toBe("application/pdf");
  const odoo = await (await fetch(`${ODOO}/__estado`)).json();
  expect(odoo.ordenes).toHaveLength(cantidadOrdenes);
  expect(odoo.notasPos).toHaveLength(1);
  expect(odoo.notasPos[0]).toMatchObject({ state: "paid", to_invoice: false });
  expect(odoo.cobrosPos[0]).toMatchObject({ name: "Yape/Plin · Zarela", amount: 141.60 });
  expect(odoo.notasPos[0].picking_ids).toHaveLength(1);
});
