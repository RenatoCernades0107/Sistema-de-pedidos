"use server";

import { refresh } from "next/cache";
import { ROLES } from "@/lib/dominio";
import { sincronizarRotacion, type ResultadoSincronizacion } from "@/lib/rotacion-servidor";
import { exigirSesion } from "@/lib/sesion";
import { clienteServidor } from "@/lib/supabase-servidor";

/**
 * El botón "Actualizar" de Métricas > Productos: rehace desde Odoo el histórico de
 * movimientos. Lo puede quien ve las métricas (Administración); la RLS de las
 * tablas lo exige otra vez.
 */
export async function actualizarRotacion(completo = false): Promise<ResultadoSincronizacion> {
  const perfil = await exigirSesion();
  if (!ROLES[perfil.rol].verMetricas) return { ok: false, error: "Tu rol no ve las métricas." };
  const r = await sincronizarRotacion(await clienteServidor(), { completo });
  refresh();
  return r;
}
