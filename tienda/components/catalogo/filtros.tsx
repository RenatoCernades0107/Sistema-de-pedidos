"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Selector } from "@/components/ui/campos";
import { cn } from "@/lib/utils";
import { MODULOS } from "@/lib/config/modulos";

const TIPOS = [
  { v: "todos", e: "Todos" },
  ...(MODULOS.terminados ? [{ v: "personalizable", e: "A medida" }] : []),
  ...(MODULOS.terminados || MODULOS.accesorios ? [{ v: "estandar", e: MODULOS.terminados ? "Estándar" : "Accesorios" }] : []),
  { v: "plancha", e: "Planchas" },
];

export function Filtros() {
  const router = useRouter();
  const ruta = usePathname();
  const sp = useSearchParams();
  const fijar = (k: string, v: string) => {
    const q = new URLSearchParams(sp.toString());
    if (!v || v === "todos" || v === "relevancia") q.delete(k);
    else q.set(k, v);
    router.push(`${ruta}${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  const tipo = sp.get("tipo") ?? "todos";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de producto">
        {TIPOS.map((t) => (
          <button
            key={t.v}
            type="button"
            role="radio"
            aria-checked={tipo === t.v}
            onClick={() => fijar("tipo", t.v)}
            className={cn("h-8 rounded-full border px-3 text-sm font-medium transition-colors", tipo === t.v ? "border-primary bg-primary text-white" : "border-border bg-card hover:border-primary/40")}
          >
            {t.e}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Ordenar
        <Selector className="h-9 w-44" value={sp.get("orden") ?? "relevancia"} onChange={(e) => fijar("orden", e.target.value)}>
          <option value="relevancia">Relevancia</option>
          <option value="precio-asc">Precio: menor a mayor</option>
          <option value="precio-desc">Precio: mayor a menor</option>
          <option value="nombre">Nombre</option>
        </Selector>
      </label>
    </div>
  );
}
