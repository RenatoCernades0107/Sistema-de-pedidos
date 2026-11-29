import { Suspense } from "react";
import { exigirMetricas } from "@/lib/sesion";
import { DashboardMetricas } from "@/components/metricas/dashboard";
import { cargarRotacion } from "@/lib/rotacion-servidor";

/**
 * El dashboard de Administración: ventas, cobranza, cumplimiento, clientes y rotación de productos.
 *
 * No es parte de `/pedidos`: no filtra pedidos, los resume. Se entra por "Herramientas" y
 * solo lee de la base lo de la pestaña Productos: el histórico de rotación que guarda
 * `lib/rotacion-servidor.ts`. El resto calcula sobre los pedidos que ya cargó el layout.
 * El `Suspense` es el que pide `useSearchParams` para que el build no falle.
 */
export default async function Page() {
  await exigirMetricas();
  // Si la tabla aún no existe o falla, la pestaña Productos lo dice; el resto sigue.
  const rotacion = await cargarRotacion().catch(() => null);
  return (
    <Suspense>
      <DashboardMetricas rotacion={rotacion} />
    </Suspense>
  );
}
