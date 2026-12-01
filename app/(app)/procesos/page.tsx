import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { PROCESOS } from "@/lib/biblioteca/procesos";
import { PUESTOS } from "@/lib/biblioteca/puestos";
import { filasRaci } from "@/lib/biblioteca/consultas";
import { CabeceraBiblioteca } from "@/components/procesos/comun";
import { MapaProcesos } from "@/components/procesos/mapa-procesos";

export const metadata: Metadata = { title: "Procesos · Plexiacril" };

/** La puerta de la biblioteca: el mapa de procesos y cuánto hay escrito. */
export default function Page() {
  const escritos = PROCESOS.filter((p) => p.estado !== "pendiente").length;
  const actividades = filasRaci().length;
  return (
    <>
      <CabeceraBiblioteca titulo="Mapa de procesos" antetitulo="Biblioteca de procesos y puestos">
        Cómo trabaja Plexiacril, proceso por proceso: quién hace qué, con qué, en qué orden y quién aprueba. Cada
        tarjeta abre la ficha del proceso.{" "}
        <Link href="/procesos/guia" className="text-primary inline-flex items-center gap-1 hover:underline">
          <BookOpen className="size-3.5" aria-hidden />
          Cómo leer esta biblioteca
        </Link>
      </CabeceraBiblioteca>

      <dl className="mb-5 grid grid-cols-3 gap-2 sm:max-w-lg">
        <Dato valor={`${escritos} / ${PROCESOS.length}`} etiqueta="procesos escritos" />
        <Dato valor={actividades} etiqueta="actividades con RACI" />
        <Dato valor={PUESTOS.length} etiqueta="puestos definidos" href="/procesos/puestos" />
      </dl>

      <MapaProcesos procesos={PROCESOS} />
    </>
  );
}

function Dato({ valor, etiqueta, href }: { valor: React.ReactNode; etiqueta: string; href?: string }) {
  const contenido = (
    <>
      <dd className="text-lg font-semibold tabular-nums">{valor}</dd>
      <dt className="text-muted-foreground text-xs">{etiqueta}</dt>
    </>
  );
  return href ? (
    <Link href={href} className="bg-card hover:bg-muted/40 flex flex-col-reverse rounded-lg border px-3 py-2">
      {contenido}
    </Link>
  ) : (
    <div className="bg-card flex flex-col-reverse rounded-lg border px-3 py-2">{contenido}</div>
  );
}
