import { Fragment } from "react";
import { Lightbulb, TriangleAlert } from "lucide-react";
import { rutaCaptura } from "@/lib/biblioteca/guias";
import type { Guia, PasoGuia } from "@/lib/biblioteca/tipos";
import { cn } from "@/lib/utils";

/**
 * El cuerpo de una guía de uso: sus partes, con los pasos numerados de corrido
 * (paso 1 a N en toda la guía, para poder decir «ve al paso 7»), cada uno con su
 * captura, su consejo y su cuidado.
 */
export function PartesGuia({ guia }: { guia: Guia }) {
  // El número del primer paso de cada parte: los pasos se cuentan de corrido.
  const inicios = guia.partes.map((_, i) => guia.partes.slice(0, i).reduce((n, p) => n + p.pasos.length, 0));
  return (
    <div className="flex flex-col gap-8">
      {guia.partes.map((parte, i) => (
        <section key={parte.titulo} id={`parte-${i + 1}`} className="scroll-mt-20">
          <h2 className="mb-3 flex items-baseline gap-2 text-base font-semibold tracking-tight">
            <span className="text-muted-foreground font-mono text-xs">{String(i + 1).padStart(2, "0")}</span>
            {parte.titulo}
          </h2>
          <ol className="flex flex-col gap-5">
            {parte.pasos.map((paso, j) => (
              <PasoDeGuia key={paso.titulo} guia={guia} paso={paso} n={inicios[i] + j + 1} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function PasoDeGuia({ guia, paso, n }: { guia: Guia; paso: PasoGuia; n: number }) {
  return (
    <li id={`paso-${n}`} className="flex scroll-mt-20 gap-3 break-inside-avoid">
      <span className="bg-primary text-primary-foreground mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold [print-color-adjust:exact]">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">{paso.titulo}</h3>
        <p className="mt-0.5 text-sm text-pretty">
          <ConNegritas texto={paso.texto} />
        </p>
        {paso.consejo && (
          <Aviso icono={<Lightbulb className="text-st-entregado size-3.5" aria-hidden />} clase="bg-st-entregado-soft/70">
            <span className="font-medium">Consejo:</span> <ConNegritas texto={paso.consejo} />
          </Aviso>
        )}
        {paso.cuidado && (
          <Aviso
            icono={<TriangleAlert className="text-st-en_transito size-3.5" aria-hidden />}
            clase="bg-st-en_transito-soft/70"
          >
            <span className="font-medium">Cuidado:</span> <ConNegritas texto={paso.cuidado} />
          </Aviso>
        )}
        {paso.captura && (
          <a
            href={rutaCaptura(guia, paso.captura)}
            target="_blank"
            rel="noreferrer"
            className="mt-2.5 block w-fit max-w-full overflow-hidden rounded-lg border shadow-sm"
            title="Abrir la captura en grande"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- captura estática de public/, cada una con su propio tamaño */}
            <img
              src={rutaCaptura(guia, paso.captura)}
              alt={paso.capturaAlt ?? paso.titulo}
              loading="lazy"
              className="block h-auto max-h-[520px] w-auto max-w-full"
            />
          </a>
        )}
      </div>
    </li>
  );
}

function Aviso({ icono, clase, children }: { icono: React.ReactNode; clase: string; children: React.ReactNode }) {
  return (
    <p className={cn("mt-1.5 flex gap-1.5 rounded-md px-2 py-1 text-xs [print-color-adjust:exact]", clase)}>
      <span className="mt-px shrink-0">{icono}</span>
      <span className="text-pretty">{children}</span>
    </p>
  );
}

/** `**Crear cotización**` → <strong>: los nombres de botones y campos resaltan sin escribir Markdown entero. */
export function ConNegritas({ texto }: { texto: string }) {
  return texto.split(/\*\*(.+?)\*\*/g).map((trozo, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {trozo}
      </strong>
    ) : (
      <Fragment key={i}>{trozo}</Fragment>
    ),
  );
}
