import type { LineaCarrito } from "@/lib/dominio/tipos";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { cn } from "@/lib/utils";

export function Miniatura({ linea, className }: { linea: Pick<LineaCarrito, "ilustracion" | "tono">; className?: string }) {
  return (
    <div className={cn("grid shrink-0 place-items-center rounded-xl border border-border bg-gradient-to-b from-muted/30 to-primary-soft/40 reticula p-2", className)}>
      <Ilustracion id={linea.ilustracion} tono={linea.tono} className="h-full w-auto" />
    </div>
  );
}
