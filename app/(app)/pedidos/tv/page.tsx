import type { Metadata } from "next";
import { Suspense } from "react";
import { exigirSesion } from "@/lib/sesion";
import { PantallaTV } from "@/components/pantalla-tv";

export const metadata: Metadata = { title: "Pedidos · Modo TV" };

/**
 * El tablero de pedidos para la tele del taller. Vive dentro de la app para
 * usar los mismos pedidos y el mismo refresco; se pinta encima de todo, sin
 * menú ni cabecera. El `Suspense` es el que pide `useSearchParams` (`?ver=`).
 */
export default async function Page() {
  await exigirSesion();
  return (
    <Suspense>
      <PantallaTV />
    </Suspense>
  );
}
