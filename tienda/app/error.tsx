"use client";

import { Boton } from "@/components/ui/boton";

export default function ErrorPagina({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="contenedor flex flex-col items-center gap-4 py-24 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Algo salió mal</h1>
      <p className="max-w-md text-muted-foreground">Ocurrió un error inesperado al mostrar esta página. Tu carrito sigue guardado.</p>
      <Boton onClick={reset}>Reintentar</Boton>
    </div>
  );
}
