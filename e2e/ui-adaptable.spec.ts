import { expect, test } from "@playwright/test";
import { borrarPedido, crearPedidoDePrueba, entrar } from "./apoyo";

test.describe("Pedidos en tablet vertical", () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });

  let codigo: string;

  test.beforeAll(async () => {
    codigo = await crearPedidoDePrueba("diseño adaptable");
  });

  test.afterAll(async () => {
    if (codigo) await borrarPedido(codigo);
  });

  test("el buscador tiene espacio y el detalle conserva el contexto de la lista", async ({ page }) => {
    await entrar(page, "administracion");
    await page.goto("/pedidos?ver=taller");
    await page.waitForLoadState("networkidle");

    const buscador = page.getByRole("textbox", { name: "Buscar pedidos" });
    await expect(buscador).toBeVisible();
    expect((await buscador.boundingBox())?.width).toBeGreaterThan(480);
    await expect(page.getByRole("button", { name: "Kanban" })).toHaveAttribute("aria-pressed", "true");

    await buscador.fill(codigo);
    const filtros = page.getByRole("button", { name: "Filtros", exact: true });
    await filtros.click();
    await expect(filtros).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("combobox", { name: "Rango de fechas de cierre" }).click();
    await page.getByRole("option", { name: "Cerrados: 7 días" }).click();
    await expect(page.getByRole("button", { name: "Filtros 1" })).toBeVisible();

    await page.getByRole("button", { name: "Lista", exact: true }).click();
    await page.getByRole("link", { name: codigo, exact: true }).click();
    await expect(page.getByRole("heading", { name: "E2E diseño adaptable" })).toBeVisible();

    const contenido = page.getByRole("navigation", { name: "Contenido del pedido" });
    await expect(contenido.getByRole("tablist")).toHaveAttribute("aria-orientation", "horizontal");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(768);

    await page.getByRole("button", { name: "Volver a la lista" }).click();
    await expect(page).toHaveURL(/\/pedidos\?ver=taller$/);
    await expect(buscador).toHaveValue(codigo);
    await expect(page.getByRole("button", { name: "Lista", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Filtros 1" })).toBeVisible();
  });
});

test.describe("Cotizaciones en celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("las acciones quedan debajo de la descripción y dentro de la pantalla", async ({ page }) => {
    await entrar(page, "administracion");
    await page.goto("/cotizaciones");

    const descripcion = page.getByText("Cada una tiene su cotización en Odoo.");
    const nueva = page.getByRole("button", { name: "Nueva cotización" });
    await expect(descripcion).toBeVisible();
    await expect(nueva).toBeInViewport();
    const texto = (await descripcion.boundingBox())!;
    const accion = (await nueva.boundingBox())!;
    expect(texto.width).toBeGreaterThan(300);
    expect(accion.y).toBeGreaterThan(texto.y + texto.height);
    expect(accion.x + accion.width).toBeLessThan(390);
  });
});
