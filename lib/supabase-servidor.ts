import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase-tipos";

/**
 * Un cliente fijado para lo que corre dentro de `conCliente`. Solo lo usa la
 * tienda online (`lib/tienda/escritura.ts`), que no tiene sesión de personal:
 * así reutiliza las mismas funciones de cotizaciones y pedidos sin copiarlas.
 * Fuera de `conCliente` no cambia nada: se usa la sesión de las cookies.
 */
const fijado = new AsyncLocalStorage<SupabaseClient<Database>>();

export function conCliente<T>(cliente: SupabaseClient<Database>, fn: () => Promise<T>): Promise<T> {
  return fijado.run(cliente, fn);
}

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 *
 * Se crea uno por petición y nunca se comparte: la sesión vive en las cookies de
 * quien pidió la página, y reutilizar el cliente serviría la sesión de una
 * persona a otra.
 */
export async function clienteServidor(): Promise<SupabaseClient<Database>> {
  const elFijado = fijado.getStore();
  if (elFijado) return elFijado;
  const galleta = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => galleta.getAll(),
        setAll: (nuevas) => {
          try {
            nuevas.forEach(({ name, value, options }) => galleta.set(name, value, options));
          } catch {
            // Un Server Component no puede escribir cookies. No es un problema:
            // el proxy ya refrescó la sesión antes de llegar hasta aquí.
          }
        },
      },
    },
  );
}
