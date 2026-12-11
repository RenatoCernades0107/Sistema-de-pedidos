import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Clock, FileText, ListChecks, Users } from "lucide-react";
import { GUIAS, guiaPorSlug, ubicacionDeGuia } from "@/lib/biblioteca/guias";
import { fechaCorta } from "@/lib/biblioteca/consultas";
import { CabeceraBiblioteca, EnlacePuesto, SeccionFicha } from "@/components/procesos/comun";
import { ConNegritas, PartesGuia } from "@/components/procesos/guia-uso";
import { BotonImprimir } from "@/components/procesos/imprimir";
import { Button } from "@/components/ui/button";

export function generateStaticParams() {
  return GUIAS.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: PageProps<"/procesos/guias/[slug]">): Promise<Metadata> {
  const g = guiaPorSlug((await params).slug);
  return { title: g ? `${g.titulo} · Guías · Plexiacril` : "Guías · Plexiacril" };
}

/**
 * Una guía de uso: cómo se hace una tarea en la app, paso a paso y con capturas.
 * Arriba dice para quién es y qué hay que tener; abajo, los problemas comunes y
 * de qué subproceso sale, para volver a la ficha.
 */
export default async function Page({ params }: PageProps<"/procesos/guias/[slug]">) {
  const guia = guiaPorSlug((await params).slug);
  if (!guia) notFound();
  const { proceso, subproceso } = ubicacionDeGuia(guia);
  const totalPasos = guia.partes.reduce((n, p) => n + p.pasos.length, 0);
  const siguientes = (guia.siguientes ?? []).map(guiaPorSlug).filter((g) => g !== undefined);

  return (
    <article className="mx-auto max-w-3xl">
      <Link
        href="/procesos/guias"
        className="text-muted-foreground hover:text-foreground mb-3 inline-flex items-center gap-1 text-xs print:hidden"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Guías de uso
      </Link>

      <CabeceraBiblioteca
        antetitulo={
          proceso && subproceso ? (
            <Link href={`/procesos/${proceso.codigo}#${subproceso.codigo}`} className="hover:underline">
              <span className="font-mono">{subproceso.codigo}</span> · {proceso.nombre} › {subproceso.nombre}
            </Link>
          ) : (
            guia.subproceso
          )
        }
        titulo={guia.titulo}
        acciones={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              render={<Link href={`/procesos/guias/${guia.slug}/hoja`} />}
              nativeButton={false}
            >
              <FileText />
              Hoja rápida para imprimir
            </Button>
            <BotonImprimir />
          </div>
        }
      >
        {guia.resumen}
      </CabeceraBiblioteca>

      <div className="bg-card mb-6 grid gap-x-4 gap-y-3 rounded-xl border p-4 text-sm sm:grid-cols-[auto_auto_1fr]">
        <Dato icono={<Users className="size-3.5" aria-hidden />} etiqueta="Para">
          <span className="flex flex-col">
            {guia.paraQuien.map((c) => (
              <EnlacePuesto key={c} codigo={c} />
            ))}
          </span>
        </Dato>
        <Dato icono={<Clock className="size-3.5" aria-hidden />} etiqueta="Toma">
          ~{guia.minutos} min · {totalPasos} pasos
        </Dato>
        <Dato icono={<ListChecks className="size-3.5" aria-hidden />} etiqueta="Antes de empezar, ten a la mano">
          <ul className="marker:text-muted-foreground list-disc space-y-0.5 pl-4">
            {guia.antes.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Dato>
      </div>

      <nav aria-label="Partes de la guía" className="mb-6 flex flex-wrap gap-1.5 print:hidden">
        {guia.partes.map((p, i) => (
          <a
            key={p.titulo}
            href={`#parte-${i + 1}`}
            className="bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground rounded-full px-2.5 py-1 text-xs"
          >
            {i + 1}. {p.titulo}
          </a>
        ))}
      </nav>

      <PartesGuia guia={guia} />

      {guia.problemas && guia.problemas.length > 0 && (
        <SeccionFicha id="problemas" titulo="Si algo sale mal" className="mt-10 border-t pt-6">
          <dl className="flex flex-col gap-3 text-sm">
            {guia.problemas.map((p) => (
              <div key={p.problema} className="bg-card rounded-lg border p-3">
                <dt className="font-medium">{p.problema}</dt>
                <dd className="text-muted-foreground mt-0.5 text-pretty">
                  <ConNegritas texto={p.solucion} />
                </dd>
              </div>
            ))}
          </dl>
        </SeccionFicha>
      )}

      <footer className="text-muted-foreground mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-4 text-xs">
        {proceso && subproceso && (
          <Link href={`/procesos/${proceso.codigo}#${subproceso.codigo}`} className="text-primary inline-flex items-center gap-1 hover:underline">
            Ver quién hace qué en la ficha de {subproceso.codigo} {subproceso.nombre}
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        )}
        {siguientes.map((g) => (
          <Link key={g.slug} href={`/procesos/guias/${g.slug}`} className="text-primary inline-flex items-center gap-1 hover:underline">
            Sigue con: {g.titulo}
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        ))}
        <span className="ml-auto">Capturas del {fechaCorta(guia.revisada)}</span>
      </footer>
    </article>
  );
}

function Dato({ icono, etiqueta, children }: { icono: React.ReactNode; etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground mb-0.5 flex items-center gap-1 text-xs">
        {icono}
        {etiqueta}
      </p>
      <div className="text-pretty">{children}</div>
    </div>
  );
}
