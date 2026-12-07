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
  transportistaPorRuc,
  type TransportistaGuardado,
  type PreparacionGuia,
  type ResultadoGuia,
} from "@/lib/guias-servidor";
import { exigirSesion } from "@/lib/sesion";
import { rucValido, soloDigitos } from "@/lib/busqueda-inteligente";
import { consultarRuc, ErrorRuc } from "@/lib/ruc";

type Falla = { ok: false; error: string };

const codigo = z.string().trim().min(1).max(40);

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida");

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const esquemaTransportista = z.object({
  ruc: z.string().trim().refine((r) => /^\d{11}$/.test(r) && rucValido(r), "El RUC del transportista no es válido"),
  razonSocial: z.string().trim().min(3, "Escribe la razón social del transportista").max(200),
  registroMtc: opcional(30),
});

const esquemaConductor = z
  .object({
    tipoDocumento: z.enum(["DNI", "CE"]),
    numero: z.string().trim(),
    nombres: z.string().trim().min(2, "Escribe los nombres del conductor").max(100),
    apellidos: z.string().trim().min(2, "Escribe los apellidos del conductor").max(100),
    licencia: opcional(20),
  })
  .superRefine((v, ctx) => {
    const ok = v.tipoDocumento === "DNI" ? /^\d{8}$/.test(v.numero) : /^[A-Za-z0-9]{9,12}$/.test(v.numero);
    if (!ok) ctx.addIssue({ code: "custom", path: ["numero"], message: "El documento del conductor no tiene el formato del DNI o del CE" });
  });

const esquemaTransporte = z.object({
  transportista: esquemaTransportista.nullable(),
  conductor: esquemaConductor.nullable(),
  placa: z
    .string()
    .trim()
    .toUpperCase()
    .nullish()
    .transform((v) => v || null)
    .refine((v) => v === null || /^[A-Z0-9]{3}-?[A-Z0-9]{3,4}$/.test(v), "La placa no es válida (ej. ABC-123)"),
});

const esquemaGuia = z.object({
  codigo,
  pesoBruto: z.coerce.number().positive("El peso bruto tiene que ser mayor que cero").max(100_000),
  fechaTraslado: fecha,
  fechaEmision: fecha,
  modalidad: z.string().trim().min(1).max(40),
  modoTransporte: z.enum(["Transporte privado", "Transporte público"]),
  vehiculoM1: z.boolean(),
  nota: z.string().trim().max(1000, "La nota es muy larga"),
  llegada: z.object({
    direccion: z.string().trim().min(1, "Escribe la dirección de llegada").max(250, "La dirección de llegada es muy larga"),
    ubigeo: z.string().trim().regex(/^\d{6}$/, "El ubigeo de llegada debe tener seis dígitos"),
  }).nullish(),
  referencia: z
    .object({
      tipo: z.enum(["FACTURA", "BOLETA"]),
      numero: z.string().trim().regex(/^[FB][A-Z0-9]{3}-\d{1,8}$/, "El comprobante no tiene el formato F001-00000001"),
    })
    .nullable(),
  transporte: esquemaTransporte,
}).superRefine((v, ctx) => {
  // Lo que SUNAT exige según el modo: la empresa de transporte, o el conductor y
  // la placa (salvo vehículos M1 o L).
  if (v.modoTransporte === "Transporte público" && !v.transporte.transportista) {
    ctx.addIssue({ code: "custom", path: ["transporte", "transportista"], message: "Con transporte público hay que poner el RUC y la razón social del transportista" });
  }
  if (v.modoTransporte === "Transporte privado" && !v.vehiculoM1) {
    if (!v.transporte.conductor) ctx.addIssue({ code: "custom", path: ["transporte", "conductor"], message: "Con transporte privado hay que poner al conductor" });
    else if (!v.transporte.conductor.licencia) ctx.addIssue({ code: "custom", path: ["transporte", "conductor", "licencia"], message: "Falta la licencia del conductor" });
    if (!v.transporte.placa) ctx.addIssue({ code: "custom", path: ["transporte", "placa"], message: "Falta la placa del vehículo" });
  }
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

/** La razón social de un transportista por su RUC (SUNAT), para no escribirla. */
export async function consultarRucTransportista(entrada: unknown): Promise<{ ok: true; razonSocial: string } | Falla> {
  const sin = await permitido();
  if (sin) return sin;
  const ruc = soloDigitos(String(entrada ?? ""));
  if (ruc.length !== 11 || !rucValido(ruc)) return { ok: false, error: "Ese RUC no es válido: revisa los dígitos." };
  try {
    const r = await consultarRuc(ruc);
    return { ok: true, razonSocial: r.razon_social };
  } catch (e) {
    if (e instanceof ErrorRuc) return { ok: false, error: e.message };
    console.error("[guias] RUC", e);
    return { ok: false, error: "La consulta de RUC falló. Escribe la razón social a mano." };
  }
}

/**
 * El transportista de un RUC que ya se escribió en una guía (razón social y N° de
 * registro MTC). `null` si es la primera vez.
 */
export async function buscarTransportista(entrada: unknown): Promise<TransportistaGuardado | null> {
  const sin = await permitido();
  if (sin) return null;
  const ruc = soloDigitos(String(entrada ?? ""));
  if (ruc.length !== 11) return null;
  return transportistaPorRuc(ruc);
}
