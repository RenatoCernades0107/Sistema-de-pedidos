"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { exigirSesion } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";

/** Marca (o desmarca) un proyecto de la tienda como atendido. La RLS limita a administración y ventas. */
export async function marcarProyectoAtendido(id: string, atendido: boolean) {
  await exigirSesion();
  if (!z.uuid().safeParse(id).success) return { ok: false as const, error: "Proyecto inválido." };
  const supabase = await clienteServidor();
  const { error } = await supabase.from("tienda_proyectos").update({ atendido }).eq("id", id);
  if (error) return { ok: false as const, error: "No se pudo guardar." };
  refresh();
  return { ok: true as const };
}
