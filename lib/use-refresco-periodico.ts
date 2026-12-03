"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Vuelve a pedir la página al servidor cada `cadaMs` mientras está a la vista,
 * y también al volver a la pestaña o recuperar la conexión. `router.refresh()`
 * conserva el estado de React: lo escrito en un formulario no se borra.
 *
 * Sin conexión no se intenta: un refresco fallido puede recargar la página
 * entera. Devuelve si hay un refresco en curso.
 */
export function useRefrescoPeriodico(cadaMs: number) {
  const router = useRouter();
  const [actualizando, iniciar] = useTransition();

  useEffect(() => {
    const refrescar = () => {
      if (document.visibilityState === "visible" && navigator.onLine) iniciar(() => router.refresh());
    };
    const intervalo = window.setInterval(refrescar, cadaMs);
    document.addEventListener("visibilitychange", refrescar);
    window.addEventListener("online", refrescar);
    return () => {
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", refrescar);
      window.removeEventListener("online", refrescar);
    };
  }, [router, cadaMs]);

  return actualizando;
}
