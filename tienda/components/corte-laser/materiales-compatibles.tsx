import Link from "next/link";
import { ArrowRight, Ban, ChevronRight, Zap } from "lucide-react";
import type { Material } from "@/lib/dominio/tipos";
import { Insignia } from "@/components/ui/insignia";
import { Muestra } from "@/components/configurador/controles";

const MAX_MUESTRAS = 6;
const mm = (e: number) => String(e).replace(".", ",");

/** Lista de materiales con sus colores y los espesores que admite el corte láser. */
export function MaterialesCompatibles({ materiales }: { materiales: Material[] }) {
  // Primero los aptos para láser; dentro de cada grupo se respeta el orden del catálogo.
  const orden = [...materiales].sort((a, b) => Number(b.laser.compatible) - Number(a.laser.compatible));
  const aptos = orden.filter((m) => m.laser.compatible).length;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className="grid size-7 place-items-center rounded-lg bg-primary-soft text-primary">
            <Zap className="size-4" />
          </span>
          {aptos} de {materiales.length} materiales aptos para láser
        </p>
        <span className="hidden text-xs text-muted-foreground sm:inline">Espesores en mm</span>
      </div>
      <ul className="divide-y divide-border">
        {orden.map((m) => {
          const colores = m.colores.filter((c, i, arr) => arr.findIndex((o) => o.hex === c.hex) === i);
          const extra = colores.length - MAX_MUESTRAS;
          return (
            <li key={m.id} className={"flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-5 " + (m.laser.compatible ? "" : "bg-muted/30")}>
              <div className="flex min-w-0 flex-col gap-1.5 sm:w-52 sm:shrink-0">
                <Link href={`/materiales/${m.id}`} className="group inline-flex items-center gap-0.5 self-start font-medium hover:text-primary">
                  {m.nombre}
                  <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
                {colores.length > 0 && (
                  <div className="flex items-center">
                    <div className={"flex -space-x-1.5 " + (m.laser.compatible ? "" : "opacity-50 grayscale")}>
                      {colores.slice(0, MAX_MUESTRAS).map((c) => (
                        <span key={c.id} title={c.nombre} className="rounded-full ring-2 ring-card">
                          <Muestra hex={c.hex} acabado={c.acabado} className="size-5 border border-black/10" />
                        </span>
                      ))}
                    </div>
                    {extra > 0 && <span className="ml-2 text-xs text-muted-foreground tabular-nums">+{extra}</span>}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                {m.laser.compatible ? (
                  <ul className="flex flex-wrap gap-1.5" aria-label={`Espesores láser de ${m.nombre}`}>
                    {m.laser.espesores.map((e) => (
                      <li key={e} className="rounded-full border border-primary/15 bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary tabular-nums">
                        {mm(e)} mm
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col items-start gap-1.5">
                    <Insignia tono="peligro">
                      <Ban /> No apto para láser
                    </Insignia>
                    {m.laser.nota && <p className="text-xs text-muted-foreground">{m.laser.nota}</p>}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {aptos > 0 && (
        <Link href="/corte-laser/figuras" className="group flex items-center justify-between gap-2 border-t border-border px-5 py-3 text-sm font-medium text-primary hover:bg-primary-soft/60">
          Cotizar piezas a medida en estos materiales
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </div>
  );
}
