import { expect, test, type Page } from "@playwright/test";
import { entrar, sesionDe } from "./apoyo";
import { CLAVE_AGENTE_DESARROLLO } from "@/lib/agente-whatsapp/secreto";

const BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const LOCAL = !!BASE && ["127.0.0.1", "localhost"].includes(new URL(BASE).hostname);
test.skip(!LOCAL, "Las conversaciones de esta prueba se crean en Supabase local.");

async function conversacionDePrueba() {
  const supabase = await sesionDe("administracion");
  const id = crypto.randomUUID();
  const telefono = "51900000001";
  const { error } = await supabase.from("agente_pruebas").insert({
    id, titulo: "E2E Fotos y archivos", canal: "whatsapp", estado: "necesita_atencion", telefono, phone_number_id: id,
  });
  if (error) throw error;
  return { id, telefono, supabase };
}

async function abrir(page: Page, id: string) {
  await entrar(page, "administracion");
  await page.goto(`/conversaciones?c=${id}`);
  await expect(page.getByRole("button", { name: "Adjuntar fotos o archivos" })).toBeVisible();
}

test("elimina solo mensajes propios y conserva la eliminación al recibir el eco y recargar", async ({ page }) => {
  const { id, telefono, supabase } = await conversacionDePrueba();
  try {
    const eco = {
      p_clave: CLAVE_AGENTE_DESARROLLO, p_phone_number_id: id, p_telefono: telefono, p_contacto: null,
      p_wamid: `wamid.e2e.otro.${id}`, p_rol: "asesor", p_contenido: "Mensaje enviado desde el celular",
      p_adjuntos: null, p_anuncio: null,
    };
    const otro = await supabase.rpc("wa_recibir_mensaje", eco);
    if (otro.error) throw otro.error;
    const wamid = `wamid.e2e.propio.${id}`;
    const propio = await supabase.rpc("registrar_mensaje_asesor", {
      p_conversacion: id, p_texto: "Mensaje propio para eliminar", p_wamid: wamid, p_adjuntos: null,
    }).single();
    if (propio.error) throw propio.error;
    const ajeno = await supabase.from("agente_pruebas_mensajes").select("id").eq("wamid", eco.p_wamid).single();
    if (ajeno.error) throw ajeno.error;
    const negado = await supabase.rpc("eliminar_mensaje_asesor", { p_conversacion: id, p_mensaje: ajeno.data.id });
    expect(negado.error).toBeNull();
    expect(negado.data).toBeNull();

    await abrir(page, id);
    await expect(page.getByText(eco.p_contenido, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Eliminar mensaje de la app" })).toHaveCount(1);
    await page.getByRole("button", { name: "Eliminar mensaje de la app" }).click();
    await expect(page.getByText("El cliente conservará su copia en WhatsApp.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Eliminar de la app", exact: true }).click();
    await expect(page.getByText("Mensaje eliminado de la app.")).toBeVisible();
    const repetido = await supabase.rpc("wa_recibir_mensaje", { ...eco, p_wamid: wamid, p_contenido: propio.data.contenido });
    expect(repetido.data?.[0]?.duplicado).toBe(true);
    await page.reload();
    await expect(page.getByText(eco.p_contenido, { exact: true })).toBeVisible();
    await expect(page.getByText(propio.data.contenido, { exact: true })).toHaveCount(0);
  } finally {
    await supabase.from("agente_pruebas").delete().eq("id", id);
  }
});

test("envía foto y PDF, recupera adjuntos después de recargar y conserva el historial", async ({ page }) => {
  test.skip(process.env.E2E_WHATSAPP_SIMULADO !== "1", "Requiere una simulación local de la API de WhatsApp.");
  const { id, supabase } = await conversacionDePrueba();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await abrir(page, id);
    await page.getByLabel("Elegir fotos o archivos").setInputFiles([
      {
        name: "foto-e2e.png", mimeType: "image/png",
        buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9KkAAAAASUVORK5CYII=", "base64"),
      },
      { name: "plano-e2e.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") },
    ]);
    await expect(page.getByRole("button", { name: "Quitar plano-e2e.pdf" })).toBeVisible();
    await expect(page.getByText("Borrador guardado")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Quitar foto-e2e.png" })).toBeVisible();
    await page.getByRole("button", { name: "Revisar envío" }).click();
    await expect(page.getByRole("list", { name: "Archivos que recibirá el cliente" })).toContainText("plano-e2e.pdf");
    await page.getByRole("button", { name: "Enviar por WhatsApp" }).click();
    await expect(page.getByRole("img", { name: "foto-e2e.png" })).toBeVisible();
    await expect(page.getByRole("link", { name: "plano-e2e.pdf" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("img", { name: "foto-e2e.png" })).toBeVisible();
    await expect(page.getByRole("link", { name: "plano-e2e.pdf" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Eliminar mensaje de la app" })).toHaveCount(2);
    const enlace = await page.getByRole("link", { name: "plano-e2e.pdf" }).getAttribute("href");
    expect(enlace).toBeTruthy();
    const descarga = await page.request.get(enlace!);
    expect(descarga.ok()).toBe(true);
    expect(descarga.headers()["content-type"]).toBe("application/pdf");
    await page.getByRole("button", { name: "Eliminar mensaje de la app" }).last().click();
    await page.getByRole("button", { name: "Eliminar de la app", exact: true }).click();
    await expect(page.getByRole("link", { name: "plano-e2e.pdf" })).toHaveCount(0);
    expect((await page.request.get(enlace!)).status()).toBe(404);
    await expect(page.getByRole("img", { name: "foto-e2e.png" })).toBeVisible();
  } finally {
    const { data } = await supabase.storage.from("whatsapp_asesores").list(`${(await supabase.auth.getUser()).data.user?.id}/${id}`);
    await supabase.from("agente_pruebas").delete().eq("id", id);
    const autor = (await supabase.auth.getUser()).data.user?.id;
    if (autor && data?.length) await supabase.storage.from("whatsapp_asesores").remove(data.map((a) => `${autor}/${id}/${a.name}`));
  }
});
