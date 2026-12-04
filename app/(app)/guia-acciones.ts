"use server";

/**
 * La guía de remisión electrónica de un pedido a provincia, desde el detalle del
 * pedido. La emiten Administración y Logística (`editarEnvio`), los mismos que
 * corrigen los datos de la agencia; la RLS de `guias_remision` lo vuelve a exigir.
 */

import { refresh } from "next/cache";
import { z } from "zod";
import { ROLES } from "@/lib/dominio";
import {
  actualizarGuiaDePedido,
  emitirGuiaDePedido,
  prepararGuia as preparar,
  type PreparacionGuia,
  type ResultadoGuia,
} from "@/lib/guias-servidor";
import { exigirSesion } from "@/lib/sesion";

type Falla = { ok: false; error: string };

const codigo = z.string().trim().min(1).max(40);

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida");

const esquemaGuia = z.object({
  codigo,
  pesoBruto: z.coerce.number().positive("El peso bruto tiene que ser mayor que cero").max(100_000),
  fechaTraslado: fecha,
  fechaEmision: fecha,
  modalidad: z.string().trim().min(1).max(40),
  modoTransporte: z.enum(["Transporte privado", "Transporte público"]),
  vehiculoM1: z.boolean(),
  nota: z.string().trim().max(1000, "La nota es muy larga"),
  referencia: z
    .object({
      tipo: z.enum(["FACTURA", "BOLETA"]),
      numero: z.string().trim().regex(/^[FB][A-Z0-9]{3}-\d{1,8}$/, "El comprobante no tiene el formato F001-00000001"),
    })
    .nullable(),
});

export type EntradaGuia = z.input<typeof esquemaGuia>;

async function permitido(): Promise<Falla | null> {
  const perfil = await exigirSesion();
  return ROLES[perfil.rol].editarEnvio ? null : { ok: false, error: "Tu rol no emite guías de remisión." };
}

export async function prepararGuia(entrada: unknown): Promise<PreparacionGuia | Falla> {
  const sin = await permitido();
  if (sin) return sin;
  const c = codigo.safeParse(entrada);
  if (!c.success) return { ok: false, error: "Pedido no válido." };
  return preparar(c.data);
}

export async function emitirGuia(entrada: unknown): Promise<ResultadoGuia> {
  const sin = await permitido();
  if (sin) return sin;
  const datos = esquemaGuia.safeParse(entrada);
  if (!datos.success) return { ok: false, error: datos.error.issues[0]?.message ?? "Los datos no son válidos." };
  const { codigo: c, ...guia } = datos.data;
  const r = await emitirGuiaDePedido(c, guia);
  refresh();
  return r;
}

export async function actualizarGuia(entrada: unknown): Promise<ResultadoGuia> {
  const sin = await permitido();
  if (sin) return sin;
  const c = codigo.safeParse(entrada);
  if (!c.success) return { ok: false, error: "Pedido no válido." };
  const r = await actualizarGuiaDePedido(c.data);
  refresh();
  return r;
}
