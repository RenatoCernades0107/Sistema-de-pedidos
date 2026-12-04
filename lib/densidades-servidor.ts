/**
 * La densidad de cada material de plancha (g/cm³), para el peso bruto de la guía
 * de remisión. La lee cualquier rol con sesión; la cambia Administración en
 * /configuracion.
 */

import { cache } from "react";
import type { Densidades } from "./guias";
import { clienteServidor } from "./supabase-servidor";

export const cargarDensidades = cache(async (): Promise<Densidades> => {
  const supabase = await clienteServidor();
  const { data, error } = await supabase.from("densidades_material").select("material, densidad_g_cm3");
  if (error) throw new Error(`No se pudieron leer las densidades: ${error.message}`);
  return Object.fromEntries((data ?? []).map((f) => [f.material, Number(f.densidad_g_cm3)]));
});
