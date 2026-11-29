/**
 * El cron diario de la rotación de inventario: rehace desde Odoo el resumen
 * mensual de movimientos (`lib/rotacion-servidor.ts`). Corre a las 9:00 UTC (4:00
 * en Lima), configurado en `vercel.json`.
 *
 * Llega sin sesión: lo autoriza `CRON_SECRET`, que Vercel manda como
 * `Authorization: Bearer …`. Como no hay un usuario, escribe con la clave de
 * servicio de Supabase (`SUPABASE_SERVICE_ROLE_KEY`), que se salta la RLS; por eso
 * esa clave es un secreto de servidor y no lleva `NEXT_PUBLIC_`.
 *
 * `?completo=1` rehace todo el historial en vez de solo los últimos meses.
 */

import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sincronizarRotacion } from "@/lib/rotacion-servidor";
import type { Database } from "@/lib/supabase-tipos";

export const maxDuration = 300;

function autorizado(request: Request, secreto: string): boolean {
  const recibido = Buffer.from(request.headers.get("authorization") ?? "");
  const esperado = Buffer.from(`Bearer ${secreto}`);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET?.trim();
  if (!secreto) return Response.json({ error: "Falta CRON_SECRET." }, { status: 503 });
  if (!autorizado(request, secreto)) return Response.json({ error: "No autorizado." }, { status: 401 });

  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!clave) return Response.json({ error: "Falta SUPABASE_SERVICE_ROLE_KEY." }, { status: 503 });

  const supabase = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, clave, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const completo = new URL(request.url).searchParams.get("completo") === "1";
  const r = await sincronizarRotacion(supabase, { completo });
  return Response.json(r, { status: r.ok ? 200 : 502 });
}
