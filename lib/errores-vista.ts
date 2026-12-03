/**
 * Los errores de las pantallas "no se pudo mostrar". Los que nacen en el
 * navegador (un JavaScript que falla, una pestaña anterior a un despliegue) no
 * dejan rastro en el servidor: la pantalla los manda a `/api/errores-vista`, que
 * los escribe en el log.
 */

const MAXIMOS = { vista: 40, nombre: 80, mensaje: 500, digest: 80, ruta: 200, pila: 2000, navegador: 200 };

export type ErrorDeVistaInformado = Partial<Record<keyof typeof MAXIMOS, string>>;

/** Solo los campos conocidos, como texto y recortados. `null` si no hay nada que anotar. */
export function leerErrorDeVista(cuerpo: unknown): ErrorDeVistaInformado | null {
  if (!cuerpo || typeof cuerpo !== "object") return null;
  const salida: ErrorDeVistaInformado = {};
  for (const [campo, maximo] of Object.entries(MAXIMOS) as [keyof typeof MAXIMOS, number][]) {
    const valor = (cuerpo as Record<string, unknown>)[campo];
    if (typeof valor === "string" && valor) salida[campo] = valor.slice(0, maximo);
  }
  return salida.mensaje || salida.nombre || salida.digest ? salida : null;
}

/** Desde el navegador. Nunca lanza: ya se está mostrando un error. */
export function informarErrorDeVista(vista: string, error: Error & { digest?: string }): void {
  void fetch("/api/errores-vista", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      vista,
      nombre: error.name,
      mensaje: error.message?.slice(0, 500),
      digest: error.digest,
      // Sin la consulta: puede llevar datos.
      ruta: window.location.pathname,
      pila: error.stack?.slice(0, 2000),
      navegador: navigator.userAgent,
    }),
  }).catch(() => {});
}
