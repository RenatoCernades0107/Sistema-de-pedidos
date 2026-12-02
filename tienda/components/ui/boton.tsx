import Link from "next/link";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const estiloBoton = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/40 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variante: {
        primario: "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
        marca: "bg-brand text-brand-foreground shadow-sm hover:bg-brand/90",
        secundario: "border border-border bg-card text-foreground hover:bg-muted",
        suave: "bg-primary-soft text-primary hover:bg-primary/10",
        fantasma: "text-foreground hover:bg-muted",
        oscuro: "bg-ink text-white hover:bg-ink/90",
        enlace: "text-primary underline-offset-4 hover:underline px-0 h-auto",
        peligro: "text-danger hover:bg-danger-soft",
      },
      tamano: {
        sm: "h-8 px-3 text-sm",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-6 text-base",
        icono: "size-10",
        "icono-sm": "size-8",
      },
    },
    defaultVariants: { variante: "primario", tamano: "md" },
  },
);

type Variantes = VariantProps<typeof estiloBoton>;

export function Boton({ className, variante, tamano, type = "button", ...props }: ComponentProps<"button"> & Variantes) {
  return <button type={type} className={cn(estiloBoton({ variante, tamano }), className)} {...props} />;
}

export function BotonEnlace({ className, variante, tamano, ...props }: ComponentProps<typeof Link> & Variantes) {
  return <Link className={cn(estiloBoton({ variante, tamano }), className)} {...props} />;
}
