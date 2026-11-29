/**
 * Lo que un tramo del asistente necesita para lanzar el siguiente: la sesión de
 * quien lo pidió (sus cookies), cuándo vence y la URL de la app.
 */

import { clienteServidor } from "@/lib/supabase-servidor";
import type { SesionTramo } from "./ejecucion";

export async function sesionDeTramo(request: Request): Promise<SesionTramo> {
  const supabase = await clienteServidor();
  const { data } = await supabase.auth.getClaims();
  const exp = data?.claims.exp;
  return {
    cookie: request.headers.get("cookie"),
    // Detrás de un proxy, la URL de la petición puede no ser la pública: se puede fijar.
    origen: process.env.CAD_URL_INTERNA?.replace(/\/$/, "") || new URL(request.url).origin,
    expiraEn: typeof exp === "number" ? exp * 1000 : null,
  };
}
