"use client";

import type { LineaCarrito } from "@/lib/dominio/tipos";
import type { LineaRevalidada } from "@/lib/servicios/tipos";

/** Pide al servidor que valide y valore las líneas (el servidor es la autoridad del precio). */
export async function revalidarEnServidor(lineas: LineaCarrito[]): Promise<LineaRevalidada[]> {
  if (!lineas.length) return [];
  const r = await fetch("/api/precio", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lineas }) });
  const j = await r.json();
  if (!r.ok || !j.ok) throw new Error(j.error ?? "No se pudo validar el carrito.");
  return j.lineas;
}
