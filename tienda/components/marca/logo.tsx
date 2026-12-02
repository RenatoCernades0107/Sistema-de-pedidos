import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <Image
      src="/logo-plexiacril.webp"
      alt="Plexiacril — Acrílicos de calidad"
      width={759}
      height={206}
      priority
      className={cn("h-9 w-auto", className)}
    />
  );
}

/** Isotipo (las dos piezas amarillas del logotipo), para fondos oscuros. */
export function Isotipo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 56 94" className={cn("h-8 w-auto", className)} aria-hidden>
      <path d="M4 13 L27 0 L56 16.5 L56 51 L33 64 L33 29 Z" fill="#E2CB01" />
      <path d="M0 46 L23 33 L23 94 L0 81 Z" fill="#E2CB01" />
    </svg>
  );
}
