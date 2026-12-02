import { FlaskConical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Franja superior: deja claro en todas las páginas que esto es una demostración. */
export function BannerDemo() {
  return (
    <div className="bg-brand text-brand-foreground">
      <div className="contenedor flex items-center justify-center gap-2 py-1.5 text-center text-xs font-medium">
        <FlaskConical className="size-3.5 shrink-0" aria-hidden />
        <span>
          Tienda de demostración: precios, stock y pedidos son simulados. No se realizan cobros ni pedidos reales.
        </span>
      </div>
    </div>
  );
}

/** Sello pequeño junto a precios y confirmaciones. */
export function SelloDemo({ className, texto = "Precio demo" }: { className?: string; texto?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-brand/60 bg-brand-soft px-1.5 py-px text-[10px] font-semibold tracking-wide text-brand-foreground uppercase",
        className,
      )}
      title="Dato de demostración: no corresponde a precios ni stock reales"
    >
      {texto}
    </span>
  );
}
