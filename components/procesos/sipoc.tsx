import { ChevronRight } from "lucide-react";
import type { Sipoc, Subproceso } from "@/lib/biblioteca/tipos";

/**
 * La ficha SIPOC: Proveedores → Entradas → Proceso → Salidas → Clientes. La
 * columna del medio son los subprocesos: así se ve el proceso entero en una mirada.
 */
export function TablaSipoc({ sipoc, subprocesos }: { sipoc: Sipoc; subprocesos: Subproceso[] }) {
  const columnas = [
    { letra: "S", titulo: "Proveedores", nota: "Quién nos da algo", items: sipoc.proveedores },
    { letra: "I", titulo: "Entradas", nota: "Qué recibimos", items: sipoc.entradas },
    {
      letra: "P",
      titulo: "Proceso",
      nota: "Qué hacemos",
      items: subprocesos.map((s) => `${s.codigo.slice(-2)}. ${s.nombre}`),
      destacada: true,
    },
    { letra: "O", titulo: "Salidas", nota: "Qué entregamos", items: sipoc.salidas },
    { letra: "C", titulo: "Clientes", nota: "A quién se lo entregamos", items: sipoc.clientes },
  ];
  return (
    <div className="grid gap-2 md:grid-cols-5 md:gap-0">
      {columnas.map((c, i) => (
        <div
          key={c.letra}
          className={
            c.destacada
              ? "border-primary/40 bg-primary/5 relative rounded-lg border p-3 md:rounded-none [print-color-adjust:exact]"
              : "bg-card relative rounded-lg border p-3 md:rounded-none md:first:rounded-l-lg md:last:rounded-r-lg md:[&:not(:first-child)]:border-l-0"
          }
        >
          {i > 0 && (
            <ChevronRight
              className="text-muted-foreground bg-background absolute top-4 -left-2.5 hidden size-4 rounded-full border md:block"
              aria-hidden
            />
          )}
          <div className="mb-2 flex items-baseline gap-1.5">
            <span className="text-primary text-lg leading-none font-bold">{c.letra}</span>
            <span className="text-sm font-semibold">{c.titulo}</span>
          </div>
          <p className="text-muted-foreground text-2xs mb-2">{c.nota}</p>
          <ul className="flex flex-col gap-1.5 text-xs">
            {c.items.map((it) => (
              <li key={it} className="text-pretty">
                {it}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
