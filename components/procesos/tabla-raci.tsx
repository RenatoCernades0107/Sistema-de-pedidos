import { Fragment } from "react";
import Link from "next/link";
import { LETRAS_RACI, type FilaRaci } from "@/lib/biblioteca/consultas";
import type { LetraRaci, Puesto } from "@/lib/biblioteca/tipos";
import { cn } from "@/lib/utils";
import { LetraRaciChip } from "./comun";

/**
 * La matriz RACI: subprocesos en filas, puestos en columnas. Solo se muestran los
 * puestos que pasa en `puestos`: la ficha de un proceso pasa los que participan;
 * la matriz global, todos (o los del área filtrada).
 */
export function TablaRaci({
  filas,
  puestos,
  mostrarProceso = false,
}: {
  filas: FilaRaci[];
  puestos: Puesto[];
  mostrarProceso?: boolean;
}) {
  return (
    <div className="bg-card overflow-x-auto rounded-xl border">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b">
            <th scope="col" className="bg-card sticky left-0 z-10 min-w-48 px-3 py-2 text-left text-xs font-medium">
              Actividad
            </th>
            {puestos.map((p) => (
              <th key={p.codigo} scope="col" className="min-w-16 px-1.5 py-2 text-center align-bottom">
                <Link
                  href={`/procesos/puestos/${p.codigo}`}
                  title={p.nombre}
                  className="text-2xs hover:text-foreground text-muted-foreground block leading-tight font-medium text-balance hover:underline"
                >
                  {p.corto}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map(({ proceso, subproceso }, i) => {
            const primeraDelProceso = mostrarProceso && filas[i - 1]?.proceso.codigo !== proceso.codigo;
            return (
              <Fragment key={subproceso.codigo}>
                {primeraDelProceso && (
                  <tr className="bg-muted/50 border-b">
                    <th
                      colSpan={puestos.length + 1}
                      scope="colgroup"
                      className="px-3 py-1.5 text-left text-xs font-semibold"
                    >
                      <Link href={`/procesos/${proceso.codigo}`} className="hover:underline">
                        {proceso.codigo} · {proceso.nombre}
                      </Link>
                    </th>
                  </tr>
                )}
                <tr className="border-b last:border-b-0">
                  <th scope="row" className="bg-card sticky left-0 z-10 px-3 py-2 text-left font-normal">
                    <span className="text-muted-foreground mr-1.5 font-mono text-xs">{subproceso.codigo.slice(-5)}</span>
                    <Link href={`/procesos/${proceso.codigo}#${subproceso.codigo}`} className="hover:underline">
                      {subproceso.nombre}
                    </Link>
                  </th>
                  {puestos.map((p) => {
                    const letra = subproceso.raci[p.codigo];
                    return (
                      <td key={p.codigo} className={cn("px-1.5 py-2 text-center", !letra && "text-muted-foreground/40")}>
                        {letra ? <LetraRaciChip letra={letra} /> : "·"}
                      </td>
                    );
                  })}
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Qué significa cada letra. Va debajo de toda matriz RACI. */
export function LeyendaRaci({ className }: { className?: string }) {
  const letras: LetraRaci[] = ["R", "A", "C", "I"];
  return (
    <dl className={cn("grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4", className)}>
      {letras.map((l) => (
        <div key={l} className="flex items-start gap-2">
          <dt>
            <LetraRaciChip letra={l} />
          </dt>
          <dd>
            <span className="font-medium">{LETRAS_RACI[l].nombre}.</span>{" "}
            <span className="text-muted-foreground">{LETRAS_RACI[l].explicacion}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
