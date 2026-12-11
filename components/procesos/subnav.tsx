"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const SECCIONES = [
  { href: "/procesos", titulo: "Mapa de procesos", activa: (p: string) => p === "/procesos" || /^\/procesos\/[A-Z]{3}-\d/.test(p) },
  { href: "/procesos/puestos", titulo: "Puestos", activa: (p: string) => p.startsWith("/procesos/puestos") },
  { href: "/procesos/raci", titulo: "Matriz RACI", activa: (p: string) => p.startsWith("/procesos/raci") },
  { href: "/procesos/guias", titulo: "Guías de uso", activa: (p: string) => p.startsWith("/procesos/guias") },
  { href: "/procesos/guia", titulo: "Cómo leer la biblioteca", activa: (p: string) => p === "/procesos/guia" },
];

/** Las partes de la biblioteca. Se desplaza de lado en el celular en vez de partirse. */
export function SubnavProcesos() {
  const pathname = decodeURIComponent(usePathname());
  return (
    <nav aria-label="Biblioteca de procesos" className="border-b print:hidden">
      <div className="flex gap-1 overflow-x-auto px-4 md:px-6 [scrollbar-width:none]">
        {SECCIONES.map((s) => {
          const activa = s.activa(pathname);
          return (
            <Link
              key={s.href}
              href={s.href}
              aria-current={activa ? "page" : undefined}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-2.5 py-2.5 text-sm whitespace-nowrap transition-colors",
                activa
                  ? "border-primary text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {s.titulo}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
