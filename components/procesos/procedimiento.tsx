import Link from "next/link";
import { BookOpenCheck, ExternalLink, FileText, ShieldCheck } from "lucide-react";
import { esExterno, nombreActor } from "@/lib/biblioteca/consultas";
import { guiaPorSlug } from "@/lib/biblioteca/guias";
import type { Paso, Subproceso } from "@/lib/biblioteca/tipos";
import { cn } from "@/lib/utils";
import { EnlacePuesto, PorValidar } from "./comun";

/**
 * El procedimiento escrito de un subproceso: los mismos pasos del diagrama, con
 * todo su detalle. Cada paso tiene ancla (`#paso-OPR-03.02-3`) para que el
 * diagrama lleve directo a él.
 */
export function Procedimiento({ subproceso }: { subproceso: Subproceso }) {
  return (
    <ol className="flex flex-col">
      {subproceso.pasos.map((p, i) => (
        <PasoProcedimiento key={i} paso={p} n={i + 1} id={`paso-${subproceso.codigo}-${i + 1}`} ultimo={i === subproceso.pasos.length - 1} />
      ))}
    </ol>
  );
}

function PasoProcedimiento({ paso, n, id, ultimo }: { paso: Paso; n: number; id: string; ultimo: boolean }) {
  const decision = paso.tipo === "decision";
  const guia = paso.guia ? guiaPorSlug(paso.guia) : undefined;
  return (
    <li id={id} className="group/paso relative flex scroll-mt-24 gap-3 break-inside-avoid target:[&>div:last-child]:bg-primary/5">
      {/* La línea que une los pasos */}
      {!ultimo && <span className="bg-border absolute top-8 bottom-0 left-[13px] w-px" aria-hidden />}
      <span
        className={cn(
          "text-2xs relative z-10 mt-1 grid size-7 shrink-0 place-items-center rounded-full font-semibold [print-color-adjust:exact]",
          decision ? "bg-st-en_transito text-white" : "bg-primary text-primary-foreground",
        )}
      >
        {n}
      </span>
      <div className="mb-3 min-w-0 flex-1 rounded-lg px-2 py-1 transition-colors">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h4 className="text-sm font-semibold">{paso.accion}</h4>
          <span className="text-muted-foreground text-xs">
            {esExterno(paso.actor) ? nombreActor(paso.actor) : <EnlacePuesto codigo={paso.actor} />}
          </span>
        </div>
        {paso.detalle && <p className="text-muted-foreground mt-0.5 text-sm text-pretty">{paso.detalle}</p>}

        {paso.salidas && (
          <ul className="mt-1.5 flex flex-col gap-1">
            {paso.salidas.map((s) => (
              <li key={s.si} className="flex gap-2 text-sm">
                <span className="bg-st-en_transito-soft text-st-en_transito text-2xs h-fit shrink-0 rounded px-1.5 py-0.5 font-semibold [print-color-adjust:exact]">
                  {s.si}
                </span>
                <span className="text-pretty">{s.entonces}</span>
              </li>
            ))}
          </ul>
        )}

        {(paso.sistema || paso.registro) && (
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {paso.sistema &&
              (paso.sistema.href ? (
                <Link href={paso.sistema.href} className="text-primary inline-flex items-center gap-1 hover:underline">
                  <ExternalLink className="size-3" aria-hidden />
                  Se hace en: {paso.sistema.nombre}
                </Link>
              ) : (
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <ExternalLink className="size-3" aria-hidden />
                  Se hace en: {paso.sistema.nombre}
                </span>
              ))}
            {paso.registro && (
              <span className="text-muted-foreground inline-flex items-center gap-1">
                <FileText className="size-3" aria-hidden />
                Deja: {paso.registro}
              </span>
            )}
          </div>
        )}

        {paso.control && (
          <p className="bg-st-entregado-soft/70 mt-1.5 flex gap-1.5 rounded-md px-2 py-1 text-xs [print-color-adjust:exact]">
            <ShieldCheck className="text-st-entregado mt-px size-3.5 shrink-0" aria-hidden />
            <span>
              <span className="font-medium">Control:</span> {paso.control}
            </span>
          </p>
        )}
        {paso.porValidar && <PorValidar className="mt-1.5">{paso.porValidar}</PorValidar>}
        {guia && (
          <Link
            href={`/procesos/guias/${guia.slug}`}
            className="bg-primary/10 text-primary hover:bg-primary/15 mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium print:hidden"
          >
            <BookOpenCheck className="size-3.5" aria-hidden />
            Ver cómo se hace en el sistema
          </Link>
        )}
      </div>
    </li>
  );
}
