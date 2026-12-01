"use server";

import { z } from "zod";
import { datosWhatsApp, escribirDatosWhatsApp, quitarDatosWhatsApp, validarDatosWhatsApp } from "@/lib/agente-whatsapp/espacio-servidor";
import { exigirConversaciones } from "@/lib/sesion";

const tipoEditable = z.enum(["cliente", "cotizacion", "pedido", "mensaje"]);
const tipoEliminable = z.enum(["cliente", "cotizacion", "pedido", "mensaje", "contexto", "diseno"]);

export async function guardarBorradorWhatsApp(conversacionId: string, tipo: string, datos: unknown) {
  await exigirConversaciones();
  const id = z.uuid().safeParse(conversacionId);
  const t = tipoEditable.safeParse(tipo);
  if (!id.success || !t.success) return { ok: false as const, error: "Borrador inválido." };
  try {
    await escribirDatosWhatsApp(id.data, t.data, datos);
    return { ok: true as const, id: id.data };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "No se pudo guardar el borrador." };
  }
}

export async function eliminarBorradorWhatsApp(conversacionId: string, tipo: string) {
  await exigirConversaciones();
  const id = z.uuid().safeParse(conversacionId);
  const t = tipoEliminable.safeParse(tipo);
  if (!id.success || !t.success) return { ok: false, error: "Borrador inválido." };
  try {
    await quitarDatosWhatsApp(id.data, t.data);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo quitar el borrador." };
  }
}

export async function cargarBorradorWhatsApp(conversacionId: string, tipo: string) {
  await exigirConversaciones();
  const id = z.uuid().safeParse(conversacionId);
  const t = tipoEditable.safeParse(tipo);
  if (!id.success || !t.success) throw new Error("Borrador inválido.");
  return validarDatosWhatsApp(t.data, await datosWhatsApp(id.data, t.data)) ?? null;
}
