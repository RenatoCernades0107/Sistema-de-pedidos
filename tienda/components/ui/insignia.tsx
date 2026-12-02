import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const estilo = cva("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3", {
  variants: {
    tono: {
      neutro: "bg-muted text-muted-foreground",
      primario: "bg-primary-soft text-primary",
      marca: "bg-brand-soft text-brand-foreground ring-1 ring-brand/40",
      exito: "bg-success-soft text-success",
      aviso: "bg-warning-soft text-warning",
      peligro: "bg-danger-soft text-danger",
      oscuro: "bg-ink text-white",
    },
  },
  defaultVariants: { tono: "neutro" },
});

export function Insignia({ className, tono, ...props }: ComponentProps<"span"> & VariantProps<typeof estilo>) {
  return <span className={cn(estilo({ tono }), className)} {...props} />;
}
