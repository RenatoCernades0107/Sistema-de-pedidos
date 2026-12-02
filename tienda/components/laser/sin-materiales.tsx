import Link from "next/link";
import { FileQuestion } from "lucide-react";

/**
 * Cuando ningún material está publicado con corte láser (o el sistema no
 * respondió): en vez de un editor vacío, se ofrece cotizar.
 */
export function SinMateriales() {
  return (
    <div className="contenedor py-16">
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-card">
        <FileQuestion className="size-8 text-primary" />
        <h1 className="text-xl font-semibold">El cotizador en línea no está disponible en este momento</h1>
        <p className="text-sm text-muted-foreground">Cuéntanos qué piezas necesitas y te enviamos el precio.</p>
        <Link href="/cotizacion" className="inline-flex h-11 items-center rounded-xl bg-primary px-5 text-sm font-medium text-white">
          Solicitar cotización
        </Link>
      </div>
    </div>
  );
}
