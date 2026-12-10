import Link from "next/link";
import { Suspense } from "react";
import { SearchX } from "lucide-react";
import type { Categoria, Producto } from "@/lib/dominio/tipos";
import { cn } from "@/lib/utils";
import { RUTA_A_MEDIDA } from "@/lib/config/rutas";
import { Filtros } from "./filtros";
import { TarjetaProducto } from "./tarjeta-producto";

export function Listado({
  categorias,
  productos,
  actual,
  q,
}: {
  categorias: Categoria[];
  productos: Producto[];
  actual?: string;
  q?: string;
}) {
  return (
    <div className="contenedor grid grid-cols-1 gap-8 pt-6 lg:grid-cols-[220px_1fr]">
      <aside aria-label="Categorías" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <p className="mb-2 hidden text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase lg:block">Categorías</p>
        <nav className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
          <Link href="/catalogo" className={cn("shrink-0 rounded-lg px-3 py-2 text-sm whitespace-nowrap hover:bg-muted", !actual && "bg-primary-soft font-medium text-primary")}>
            Todo
          </Link>
          {categorias.map((c) => (
            <Link key={c.id} href={c.id === "corte-laser" ? "/corte-laser" : `/catalogo/${c.slug}`} className={cn("shrink-0 rounded-lg px-3 py-2 text-sm whitespace-nowrap hover:bg-muted", actual === c.id && "bg-primary-soft font-medium text-primary")}>
              {c.nombre}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex flex-col gap-5">
        <Suspense>
          <Filtros />
        </Suspense>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {productos.length} producto{productos.length === 1 ? "" : "s"}
          {q ? ` para “${q}”` : ""}
        </p>
        {productos.length ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            {productos.map((p) => (
              <TarjetaProducto key={p.id} p={p} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border py-16 text-center">
            <SearchX className="size-8 text-muted-foreground" />
            <p className="font-medium">No encontramos productos con esos filtros.</p>
            <p className="max-w-sm text-sm text-muted-foreground">Prueba con otra búsqueda o diseña tu producto a medida.</p>
            <div className="flex gap-2">
              <Link href="/catalogo" className="text-sm font-medium text-primary hover:underline">
                Ver todo
              </Link>
              <span className="text-muted-foreground">·</span>
              <Link href={RUTA_A_MEDIDA} className="text-sm font-medium text-primary hover:underline">
                Diseñar a medida
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
