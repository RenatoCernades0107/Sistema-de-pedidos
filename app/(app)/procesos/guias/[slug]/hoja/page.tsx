import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { GUIAS, guiaPorSlug, rutaCaptura, ubicacionDeGuia } from "@/lib/biblioteca/guias";
import { fechaCorta } from "@/lib/biblioteca/consultas";
import { ConNegritas } from "@/components/procesos/guia-uso";
import { BotonImprimir } from "@/components/procesos/imprimir";

export function generateStaticParams() {
  return GUIAS.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: PageProps<"/procesos/guias/[slug]/hoja">): Promise<Metadata> {
  const g = guiaPorSlug((await params).slug);
  return { title: g ? `Hoja rápida: ${g.titulo} · Plexiacril` : "Guías · Plexiacril" };
}

/**
 * La hoja rápida de una guía: para imprimir y pegar junto a la caja o la
 * computadora. Cada paso en una línea (`corto`), en dos columnas, con solo las
 * capturas marcadas `enHoja`. Cabe en una o dos hojas A4; el detalle y todas las
 * capturas siguen en la guía completa.
 */
export default async function Page({ params }: PageProps<"/procesos/guias/[slug]/hoja">) {
  const guia = guiaPorSlug((await params).slug);
  if (!guia) notFound();
  const { subproceso } = ubicacionDeGuia(guia);
  const inicios = guia.partes.map((_, i) => guia.partes.slice(0, i).reduce((n, p) => n + p.pasos.length, 0));
  const conCaptura = guia.partes
    .flatMap((p, i) => p.pasos.map((paso, j) => ({ paso, n: inicios[i] + j + 1 })))
    .filter(({ paso }) => paso.enHoja && paso.captura);
  const cuidados = guia.partes.flatMap((p) => p.pasos).filter((p) => p.cuidado);

  return (
    <div className="mx-auto max-w-[210mm]">
      <div className="mb-3 flex items-center gap-2 print:hidden">
        <Link
          href={`/procesos/guias/${guia.slug}`}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          Guía completa
        </Link>
        <span className="ml-auto" />
        <BotonImprimir />
      </div>

      <article className="bg-card rounded-xl border p-6 text-[12px] leading-snug shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="mb-3 flex items-end gap-4 border-b pb-2">
          <div className="min-w-0 flex-1">
            <p className="text-muted-foreground text-[10px] tracking-wide uppercase">
              Hoja rápida · {subproceso ? `${subproceso.codigo} ${subproceso.nombre}` : guia.subproceso}
            </p>
            <h1 className="text-lg font-semibold tracking-tight">{guia.titulo}</h1>
          </div>
          <p className="text-muted-foreground shrink-0 text-right text-[10px]">
            ~{guia.minutos} min
            <br />
            Revisada el {fechaCorta(guia.revisada)}
          </p>
        </header>

        <p className="mb-3">
          <span className="font-semibold">Ten a la mano: </span>
          {guia.antes.join(" · ")}
        </p>

        <div className="columns-2 gap-6">
          {guia.partes.map((parte, i) => (
            <section key={parte.titulo} className="mb-2.5 break-inside-avoid">
              <h2 className="text-primary mb-1 text-[11px] font-semibold tracking-wide uppercase [print-color-adjust:exact]">
                {parte.titulo}
              </h2>
              <ol className="flex flex-col gap-1">
                {parte.pasos.map((paso, j) => (
                  <li key={paso.titulo} className="flex gap-1.5">
                    <span className="bg-primary text-primary-foreground mt-px grid size-4 shrink-0 place-items-center rounded-full text-[9px] font-semibold [print-color-adjust:exact]">
                      {inicios[i] + j + 1}
                    </span>
                    <span className="text-pretty">
                      <ConNegritas texto={paso.corto} />
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>

        {conCaptura.length > 0 && (
          <div className="mt-2 grid grid-cols-3 items-start gap-3 break-inside-avoid">
            {conCaptura.map(({ paso, n }) => (
              <figure key={paso.titulo} className="min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element -- captura estática de public/, cada una con su propio tamaño */}
                <img
                  src={rutaCaptura(guia, paso.captura!)}
                  alt={paso.capturaAlt ?? paso.titulo}
                  className="mx-auto block h-auto max-h-[44mm] w-auto max-w-full rounded border"
                />
                <figcaption className="text-muted-foreground mt-0.5 text-center text-[10px]">
                  Paso {n}: {paso.titulo}
                </figcaption>
              </figure>
            ))}
          </div>
        )}

        {cuidados.length > 0 && (
          <section className="bg-st-en_transito-soft/60 mt-3 rounded-md px-3 py-2 break-inside-avoid [print-color-adjust:exact]">
            <h2 className="mb-0.5 text-[11px] font-semibold">Cuidado</h2>
            <ul className="list-disc space-y-0.5 pl-4">
              {cuidados.map((p) => (
                <li key={p.titulo} className="text-pretty">
                  <ConNegritas texto={p.cuidado!} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {guia.problemas && guia.problemas.length > 0 && (
          <section className="mt-3 break-inside-avoid">
            <h2 className="mb-1 text-[11px] font-semibold">Si algo sale mal</h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
              {guia.problemas.map((p) => (
                <div key={p.problema}>
                  <dt className="font-medium">{p.problema}</dt>
                  <dd className="text-muted-foreground text-pretty">
                    <ConNegritas texto={p.solucion} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <footer className="text-muted-foreground mt-3 border-t pt-1.5 text-[10px]">
          Guía completa, con todas las capturas: Procesos → Guías de uso → {guia.titulo}.
        </footer>
      </article>
    </div>
  );
}
