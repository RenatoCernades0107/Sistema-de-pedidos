"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, Search, ShoppingBag, User, X } from "lucide-react";
import { useCarrito } from "@/lib/carrito/carrito";
import { cn } from "@/lib/utils";
import { MODULOS } from "@/lib/config/modulos";
import { Logo } from "./logo";

export const NAVEGACION = [
  { href: "/corte-laser", etiqueta: "Corte láser" },
  { href: "/materiales", etiqueta: "Planchas" },
  ...(MODULOS.accesorios ? [{ href: "/catalogo/accesorios", etiqueta: "Accesorios" }] : []),
  ...(MODULOS.terminados
    ? [
        { href: "/catalogo", etiqueta: "Productos" },
        { href: "/personalizar", etiqueta: "Diseña a medida" },
      ]
    : []),
  { href: "/cotizacion", etiqueta: "Cotizar" },
  { href: "/empresa", etiqueta: "Nosotros" },
];

function Buscador({ className, alBuscar }: { className?: string; alBuscar?: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `/catalogo?q=${encodeURIComponent(q.trim())}` : "/catalogo");
        alBuscar?.();
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar acrílico 3 mm, MDF, separadores…"
        aria-label="Buscar productos"
        className="h-10 w-full rounded-full border border-border bg-muted/60 pr-4 pl-9 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-ring focus:bg-card"
      />
    </form>
  );
}

export function Cabecera() {
  const lineas = useCarrito();
  const cantidad = lineas.length;
  const ruta = usePathname();
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    document.body.style.overflow = abierto ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [abierto]);

  const activo = (href: string) => ruta === href || ruta.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-card/90 backdrop-blur-md">
      <div className="contenedor flex h-16 items-center gap-4">
        <button
          type="button"
          className="-ml-2 inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted lg:hidden"
          aria-label="Abrir menú"
          aria-expanded={abierto}
          onClick={() => setAbierto(true)}
        >
          <Menu className="size-5" />
        </button>
        <Link href="/" aria-label="Plexiacril, inicio" className="shrink-0">
          <Logo className="h-8 sm:h-9" />
        </Link>
        <nav aria-label="Principal" className="ml-4 hidden items-center gap-1 lg:flex">
          {NAVEGACION.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "rounded-lg px-3 py-2 text-sm font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground",
                activo(n.href) && "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
              )}
            >
              {n.etiqueta}
            </Link>
          ))}
        </nav>
        <Buscador className="ml-auto hidden w-72 md:block xl:w-80" />
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <Link href="/cuenta" className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted" aria-label="Mi cuenta">
            <User className="size-5" />
          </Link>
          <Link
            href="/carrito"
            className="relative inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
            aria-label={`Carrito, ${cantidad} producto${cantidad === 1 ? "" : "s"}`}
          >
            <ShoppingBag className="size-5" />
            {cantidad > 0 && (
              <span className="absolute top-1 right-0.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] leading-5 font-semibold text-primary-foreground">
                {cantidad > 99 ? "99+" : cantidad}
              </span>
            )}
          </Link>
        </div>
      </div>

      {abierto && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú">
          <div className="absolute inset-0 bg-ink/40 animate-aparecer" onClick={() => setAbierto(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[min(22rem,88vw)] flex-col gap-6 bg-card p-5 shadow-float animate-aparecer">
            <div className="flex items-center justify-between">
              <Logo className="h-8" />
              <button type="button" className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted" aria-label="Cerrar menú" onClick={() => setAbierto(false)}>
                <X className="size-5" />
              </button>
            </div>
            <Buscador alBuscar={() => setAbierto(false)} />
            <nav aria-label="Principal móvil" className="flex flex-col">
              {[...NAVEGACION, { href: "/cuenta", etiqueta: "Mi cuenta" }, { href: "/contacto", etiqueta: "Contacto" }].map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  onClick={() => setAbierto(false)}
                  className={cn("rounded-lg px-3 py-3 text-base font-medium hover:bg-muted", activo(n.href) && "text-primary")}
                >
                  {n.etiqueta}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
