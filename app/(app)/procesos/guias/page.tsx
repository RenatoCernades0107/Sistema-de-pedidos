import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Clock } from "lucide-react";
import { GUIAS, ubicacionDeGuia } from "@/lib/biblioteca/guias";
import { PROCESOS } from "@/lib/biblioteca/procesos";
import { CabeceraBiblioteca } from "@/components/procesos/comun";

export const metadata: Metadata = { title: "Guías de uso · Plexiacril" };

/**
 * El índice de las guías de uso, agrupado por proceso: aquí llega quien quiere
 * aprender a hacer algo en la app sin leerse la ficha entera.
 */
export default function Page() {
  const grupos = PROCESOS.map((proceso) => ({
    proceso,
    guias: GUIAS.filter((g) => ubicacionDeGuia(g).proceso?.codigo === proceso.codigo),
  })).filter((gr) => gr.guias.length > 0);

  return (
    <div className="mx-auto max-w-4xl">
      <CabeceraBiblioteca titulo="Guías de uso" antetitulo="Biblioteca de procesos y puestos">
        Cómo se hace cada tarea en el sistema, paso a paso y con capturas. La ficha de cada proceso dice quién hace qué y
        cuándo; la guía enseña a hacerlo en la pantalla.
      </CabeceraBiblioteca>

      <div className="flex flex-col gap-6">
        {grupos.map(({ proceso, guias }) => (
          <section key={proceso.codigo}>
            <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold">
              <span className="text-muted-foreground font-mono text-xs">{proceso.codigo}</span>
              <Link href={`/procesos/${proceso.codigo}`} className="hover:underline">
                {proceso.nombre}
              </Link>
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {guias.map((g) => {
                const { subproceso } = ubicacionDeGuia(g);
                const pasos = g.partes.reduce((n, p) => n + p.pasos.length, 0);
                return (
                  <li key={g.slug}>
                    <Link
                      href={`/procesos/guias/${g.slug}`}
                      className="bg-card hover:border-primary/50 group flex h-full flex-col rounded-xl border p-4 transition-colors"
                    >
                      <span className="text-muted-foreground text-xs">
                        <span className="font-mono">{g.subproceso}</span> {subproceso?.nombre}
                      </span>
                      <span className="mt-0.5 font-medium">{g.titulo}</span>
                      <span className="text-muted-foreground mt-1 flex-1 text-sm text-pretty">{g.resumen}</span>
                      <span className="text-muted-foreground mt-3 flex items-center gap-3 text-xs">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3" aria-hidden />~{g.minutos} min
                        </span>
                        <span>{pasos} pasos</span>
                        <ArrowRight className="text-primary ml-auto size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <p className="text-muted-foreground mt-8 text-xs text-pretty">
        Vienen más guías, proceso por proceso. Cómo escribir una nueva está en{" "}
        <Link href="/procesos/guia#agregar-una-guia-de-uso" className="text-primary hover:underline">
          Cómo leer la biblioteca
        </Link>
        .
      </p>
    </div>
  );
}
