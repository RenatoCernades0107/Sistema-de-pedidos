import { z } from "zod";
import { leerDatos, type BorradorAbierto, type DatosBorradorCotizacion, type DatosBorradorPedido } from "@/lib/borradores";
import { clienteServidor } from "@/lib/supabase-servidor";
import type { Json } from "@/lib/supabase-tipos";
import { esquemaAdjuntosAsesor } from "./adjuntos-asesor";
import { esquemaClienteBorrador, esquemaContextoBorrador, esquemaMensajeBorrador, MAX_ENVIO_WHATSAPP, type TipoBorradorWhatsApp } from "./espacio";

export const esquemaEnvio = z.object({
  partes: z.array(z.string().min(1).max(4000)).max(100),
  archivos: esquemaAdjuntosAsesor.default([]),
  cotizaciones: z.array(z.uuid()).max(20),
  procesando: z.number().nullable().default(null),
});
export type EnvioWhatsApp = z.infer<typeof esquemaEnvio>;

export async function datosWhatsApp(conversacionId: string, tipo: TipoBorradorWhatsApp): Promise<unknown> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.from("whatsapp_borradores").select("datos")
    .eq("conversacion_id", conversacionId).eq("tipo", tipo).maybeSingle();
  if (error) throw new Error("No se pudo abrir el borrador.");
  return data?.datos;
}

export function validarDatosWhatsApp(tipo: TipoBorradorWhatsApp, datos: unknown) {
  switch (tipo) {
    case "pedido":
    case "cotizacion":
      return leerDatos(tipo, datos);
    case "cliente":
      return esquemaClienteBorrador.safeParse(datos).data;
    case "mensaje":
      return esquemaMensajeBorrador.safeParse(datos).data;
    case "contexto":
      return esquemaContextoBorrador.safeParse(datos).data;
    case "envio":
      return esquemaEnvio.safeParse(datos).data;
    default:
      return null;
  }
}

export async function escribirDatosWhatsApp(conversacionId: string, tipo: TipoBorradorWhatsApp, datos: unknown) {
  const validado = validarDatosWhatsApp(tipo, datos);
  if (!validado || JSON.stringify(validado).length > (tipo === "envio" ? MAX_ENVIO_WHATSAPP * 2 : 1_000_000)) {
    throw new Error("El borrador no es válido.");
  }
  const supabase = await clienteServidor();
  const { error } = await supabase.from("whatsapp_borradores").upsert({
    conversacion_id: conversacionId, tipo, datos: validado as unknown as Json,
  }, { onConflict: "conversacion_id,usuario_id,tipo" });
  if (error) throw new Error("No se pudo guardar el borrador.");
}

export async function quitarDatosWhatsApp(conversacionId: string, tipo: TipoBorradorWhatsApp) {
  const supabase = await clienteServidor();
  const { error } = await supabase.from("whatsapp_borradores").delete()
    .eq("conversacion_id", conversacionId).eq("tipo", tipo);
  if (error) throw new Error("No se pudo quitar el borrador.");
}

export async function abrirBorradorWhatsApp(id: string, tipo: "pedido"): Promise<BorradorAbierto<DatosBorradorPedido> | null>;
export async function abrirBorradorWhatsApp(id: string, tipo: "cotizacion"): Promise<BorradorAbierto<DatosBorradorCotizacion> | null>;
export async function abrirBorradorWhatsApp(id: string, tipo: "pedido" | "cotizacion"): Promise<BorradorAbierto | null> {
  const datos = leerDatos(tipo, await datosWhatsApp(id, tipo));
  return datos ? { id, cotizacionId: null, datos } : null;
}
