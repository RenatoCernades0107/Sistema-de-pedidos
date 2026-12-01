import { z } from "zod";
import { tipoDeDocumento } from "@/lib/busqueda-inteligente";
import { MAX_TEXTO, esquemaReferencias, type Referencia } from "@/lib/chat/tipos";
import type { FormNuevoClienteOdoo } from "@/lib/esquemas";
import { esquemaAdjuntosAsesor } from "./adjuntos-asesor";

export const esquemaClienteBorrador = z.object({
  nombre: z.string().max(300),
  documento: z.string().max(40),
  direccion: z.string().max(500),
  telefono: z.string().max(80),
  email: z.string().max(320),
  contacto: z.object({
    nombre: z.string().max(300),
    cargo: z.string().max(300),
    telefono: z.string().max(80),
    email: z.string().max(320),
  }),
});

export const esquemaMensajeBorrador = z.object({
  texto: z.string().max(MAX_TEXTO),
  referencias: esquemaReferencias,
  archivos: esquemaAdjuntosAsesor.optional(),
});
export type MensajeBorrador = z.infer<typeof esquemaMensajeBorrador>;
export type DatosClienteBorrador = FormNuevoClienteOdoo;

export const esquemaContextoBorrador = z.object({
  clienteId: z.number().int().positive(),
  cliente: z.object({
    id: z.number().int().positive(),
    nombre: z.string(),
    documento: z.string().nullable(),
    telefono: z.string().nullable(),
    email: z.string().nullable(),
    ciudad: z.string().nullable(),
    esEmpresa: z.boolean(),
    empresa: z.string().nullable(),
    empresaId: z.number().nullable().optional(),
  }).optional(),
});
export type TipoBorradorWhatsApp = "cliente" | "pedido" | "cotizacion" | "mensaje" | "contexto" | "diseno" | "envio";

export const MAX_TEXTO_WHATSAPP = 4000;
export const MAX_ENVIO_WHATSAPP = 240_000;

export function textoReferenciaWhatsApp(r: Referencia): string | null {
  const datos = r.datos;
  if (r.tipo === "cliente") {
    const documento = typeof datos?.documento === "string" ? datos.documento.trim() : "";
    const tipo = tipoDeDocumento(documento);
    return [datos?.nombre || r.etiqueta, documento ? [tipo, documento].filter(Boolean).join(" ") : null].filter(Boolean).join(" · ");
  }
  if (r.tipo === "pedido") return r.id;
  if (r.tipo === "accesorio") return typeof datos?.nombre === "string" ? datos.nombre : r.etiqueta;
  if (r.tipo === "plancha" && r.id.startsWith("f:") && datos?.medida) {
    return [datos.material, datos.color, typeof datos.espesorMm === "number" && `${datos.espesorMm} mm`, `${datos.medida} cm`]
      .filter(Boolean).join(" · ");
  }
  return null;
}

export const fichaWhatsApp = (r: Referencia) =>
  r.tipo === "pedido" && r.datos?.seguimiento === true
    ? `Seguimiento de ${r.id}`
    : textoReferenciaWhatsApp(r) ?? `@${r.etiqueta}`;

/** Respeta saltos y espacios cuando puede, y evita cortar un par UTF-16. */
export function partesWhatsApp(texto: string): string[] {
  const partes: string[] = [];
  let pendiente = texto.trim();
  while (pendiente.length > MAX_TEXTO_WHATSAPP) {
    const salto = pendiente.lastIndexOf("\n", MAX_TEXTO_WHATSAPP);
    const espacio = pendiente.lastIndexOf(" ", MAX_TEXTO_WHATSAPP);
    let corte = salto > MAX_TEXTO_WHATSAPP * 0.7 ? salto : espacio > MAX_TEXTO_WHATSAPP * 0.7 ? espacio : MAX_TEXTO_WHATSAPP;
    if (/[\uD800-\uDBFF]/.test(pendiente[corte - 1])) corte--;
    partes.push(pendiente.slice(0, corte).trimEnd());
    pendiente = pendiente.slice(corte).trimStart();
  }
  if (pendiente) partes.push(pendiente);
  return partes;
}
