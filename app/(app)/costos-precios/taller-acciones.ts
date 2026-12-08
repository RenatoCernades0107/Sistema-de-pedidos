"use server";

import { z } from "zod";
import { exigirCostos } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";
import { esquemaFicha, type Ficha } from "@/lib/costeo-taller";
import { perfilRapido } from "@/lib/llm/modelos-servidor";
import { transmitirChat } from "@/lib/llm/inferhub";

export async function leerFichas(tipo: Ficha["tipo"]) {
  await exigirCostos();
  if (tipo !== "laser" && tipo !== "lote") throw new Error("Tipo desconocido.");
  const db = await clienteServidor();
  const { data, error } = await db
    .from("costeos_taller")
    .select("id, creado_en, ficha")
    .eq("ficha->>tipo", tipo)
    .order("creado_en", { ascending: false })
    .limit(100);
  if (error) throw new Error("No se pudieron cargar los costeos.");
  return data.map((row) => ({ id: row.id, fecha: row.creado_en, ficha: esquemaFicha.parse(row.ficha) }));
}

export async function guardarFicha(entrada: unknown) {
  await exigirCostos();
  const ficha = esquemaFicha.parse(entrada);
  const db = await clienteServidor();
  const { error } = await db.from("costeos_taller").insert({ ficha });
  if (error) throw new Error("No se pudo guardar el costeo.");
}

export async function sugerirFactor(detalle: string) {
  await exigirCostos();
  const descripcion = z.string().trim().min(3).max(1000).parse(detalle);
  let respuesta = "";
  for await (const evento of transmitirChat({
    perfil: await perfilRapido(),
    razonamiento: false,
    senal: AbortSignal.timeout(20000),
    sistema:
      "Evalúa la complejidad de fabricar el producto descrito. Para diseños probados usa el extremo bajo, para tolerancias finas o prototipos el alto. Responde solo JSON con factor numérico entre 2 y 3 y motivo breve en español.",
    mensajes: [{ rol: "usuario", contenido: descripcion }],
  }))
    if (evento.tipo === "texto") respuesta += evento.delta;
  return z
    .object({ factor: z.number().min(2).max(3), motivo: z.string().min(1).max(500) })
    .parse(JSON.parse(respuesta));
}
