import type { Metadata } from "next";
import Link from "next/link";
import { AREAS, NIVELES, ORDEN_AREAS, ORDEN_NIVELES } from "@/lib/biblioteca/estructura";
import { PUESTOS } from "@/lib/biblioteca/puestos";
import { responsabilidadesDe } from "@/lib/biblioteca/consultas";
import type { CodigoArea, CodigoNivel, Puesto } from "@/lib/biblioteca/tipos";
import { CabeceraBiblioteca } from "@/components/procesos/comun";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Puestos · Plexiacril" };

/**
 * El organigrama como cuadrícula Área × Nivel. Las casillas vacías no son un
 * error: muestran dónde cabría un puesto nuevo y en qué nivel. Debajo, la escala
 * de niveles que da sentido a la cuadrícula.
 */
export default function Page() {
  const areas = ORDEN_AREAS.filter((a) => a !== "DIR");
  const niveles = ORDEN_NIVELES.filter((n) => n !== "N5");
  const direccion = PUESTOS.filter((p) => p.area === "DIR");

  return (
    <>
      <CabeceraBiblioteca titulo="Puestos" antetitulo="Biblioteca de procesos y puestos">
        Cada puesto es un <strong className="text-foreground font-medium">área</strong> más un{" "}
        <strong className="text-foreground font-medium">nivel</strong>. El nivel dice cuánta autonomía tiene, qué
        decide y a quién supervisa; lo que hace sale de la matriz RACI. Así un puesto nuevo se arma con la misma
        regla que los demás.{" "}
        <Link href="/procesos/guia#agregar-un-puesto" className="text-primary hover:underline">
          Cómo agregar un puesto
        </Link>
      </CabeceraBiblioteca>

      <section aria-labelledby="organigrama" className="mb-8">
        <h2 id="organigrama" className="mb-2.5 text-base font-semibold tracking-tight">
          Organigrama
        </h2>

        <div className="mb-3 flex justify-center">
          {direccion.map((p) => (
            <TarjetaPuesto key={p.codigo} puesto={p} className="w-full max-w-xs" />
          ))}
        </div>

        {/* Escritorio: cuadrícula Área × Nivel */}
        <div className="bg-card hidden overflow-x-auto rounded-xl border lg:block">
          <table className="w-full table-fixed border-collapse text-sm">
            <thead>
              <tr className="border-b">
                <th className="w-36 px-3 py-2 text-left text-xs font-medium">Nivel</th>
                {areas.map((a) => (
                  <th key={a} className="px-2 py-2 text-left">
                    <span className="block text-xs font-semibold">{AREAS[a].nombre}</span>
                    <span className="text-muted-foreground font-mono text-2xs">{a}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {niveles.map((n) => (
                <tr key={n} className="border-b align-top last:border-b-0">
                  <th scope="row" className="px-3 py-2 text-left font-normal">
                    <span className="font-mono text-xs font-semibold">{n}</span>
                    <span className="text-muted-foreground block text-xs">{NIVELES[n].nombre}</span>
                  </th>
                  {areas.map((a) => (
                    <td key={a} className="px-2 py-2">
                      <Casilla area={a} nivel={n} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Celular y tablet: una tarjeta por área */}
        <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
          {areas.map((a) => (
            <div key={a} className="bg-card rounded-xl border p-3">
              <h3 className="mb-2 text-sm font-semibold">
                {AREAS[a].nombre} <span className="text-muted-foreground font-mono text-xs font-normal">· {a}</span>
              </h3>
              <div className="flex flex-col gap-2">
                {niveles
                  .flatMap((n) => PUESTOS.filter((p) => p.area === a && p.nivel === n))
                  .map((p) => (
                    <TarjetaPuesto key={p.codigo} puesto={p} />
                  ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="niveles">
        <h2 id="niveles" className="mb-1 text-base font-semibold tracking-tight">
          Escala de niveles
        </h2>
        <p className="text-muted-foreground mb-2.5 text-xs">La misma para todas las áreas.</p>
        <div className="bg-card overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-left text-xs">
                <th className="px-3 py-2 font-medium">Nivel</th>
                <th className="px-3 py-2 font-medium">Autonomía</th>
                <th className="px-3 py-2 font-medium">Decide</th>
                <th className="px-3 py-2 font-medium">Supervisa</th>
                <th className="px-3 py-2 font-medium">Para subir de nivel</th>
              </tr>
            </thead>
            <tbody>
              {ORDEN_NIVELES.map((n) => {
                const nv = NIVELES[n];
                return (
                  <tr key={n} className="border-b align-top last:border-b-0">
                    <td className="px-3 py-2">
                      <span className="font-mono text-xs font-semibold">{n}</span>
                      <span className="block font-medium">{nv.nombre}</span>
                      <span className="text-muted-foreground text-xs">{nv.titulos.join(", ")}</span>
                    </td>
                    <td className="px-3 py-2">{nv.autonomia}</td>
                    <td className="px-3 py-2">{nv.decide}</td>
                    <td className="px-3 py-2">{nv.supervisa}</td>
                    <td className="text-muted-foreground px-3 py-2">{nv.paraSubir ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Casilla({ area, nivel }: { area: CodigoArea; nivel: CodigoNivel }) {
  const puestos = PUESTOS.filter((p) => p.area === area && p.nivel === nivel);
  if (puestos.length === 0)
    return (
      <span className="text-muted-foreground/50 block rounded-md border border-dashed px-2 py-3 text-center text-2xs">
        Libre
      </span>
    );
  return (
    <div className="flex flex-col gap-1.5">
      {puestos.map((p) => (
        <TarjetaPuesto key={p.codigo} puesto={p} />
      ))}
    </div>
  );
}

function TarjetaPuesto({ puesto, className }: { puesto: Puesto; className?: string }) {
  const actividades = responsabilidadesDe(puesto.codigo).length;
  return (
    <Link
      href={`/procesos/puestos/${puesto.codigo}`}
      className={cn(
        "hover:border-primary/50 hover:bg-muted/40 block rounded-lg border px-2.5 py-2 transition-colors",
        puesto.area === "DIR" && "bg-primary/5 border-primary/40",
        className,
      )}
    >
      <span className="text-muted-foreground block font-mono text-2xs">{puesto.codigo}</span>
      <span className="block text-sm leading-snug font-medium text-balance">{puesto.nombre}</span>
      <span className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-2 text-2xs">
        <span>{actividades} {actividades === 1 ? "actividad" : "actividades"}</span>
        {puesto.porValidar && <span className="text-st-en_transito font-medium">· por validar</span>}
      </span>
    </Link>
  );
}
