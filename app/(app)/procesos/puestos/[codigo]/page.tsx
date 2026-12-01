import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ROLES } from "@/lib/dominio";
import { AREAS, NIVELES } from "@/lib/biblioteca/estructura";
import { puestoPorCodigo } from "@/lib/biblioteca/puestos";
import {
  LETRAS_RACI,
  aprueba,
  hace,
  procesosDeDueno,
  responsabilidadesDe,
  subordinadosDe,
  type Responsabilidad,
} from "@/lib/biblioteca/consultas";
import {
  CabeceraBiblioteca,
  EnlacePuesto,
  LetraRaciChip,
  PorValidar,
  SeccionFicha,
} from "@/components/procesos/comun";
import { BotonImprimir } from "@/components/procesos/imprimir";

export async function generateMetadata({ params }: PageProps<"/procesos/puestos/[codigo]">): Promise<Metadata> {
  const p = puestoPorCodigo(decodeURIComponent((await params).codigo));
  return { title: p ? `${p.nombre} · Plexiacril` : "Puestos · Plexiacril" };
}

/**
 * La ficha de un puesto (MOF). Lo que es fijo del puesto (propósito, competencias)
 * está escrito en `lib/biblioteca/puestos.ts`; lo que hace se calcula del RACI de
 * los procesos documentados, así que no puede quedar desactualizado.
 */
export default async function Page({ params }: PageProps<"/procesos/puestos/[codigo]">) {
  const puesto = puestoPorCodigo(decodeURIComponent((await params).codigo));
  if (!puesto) notFound();

  const nivel = NIVELES[puesto.nivel];
  const responsabilidades = responsabilidadesDe(puesto.codigo);
  const hacer = responsabilidades.filter((r) => hace(r.letra));
  const aprobar = responsabilidades.filter((r) => aprueba(r.letra) && !hace(r.letra));
  const participar = responsabilidades.filter((r) => r.letra === "C" || r.letra === "I");
  const duenoDe = procesosDeDueno(puesto.codigo);
  const supervisa = subordinadosDe(puesto.codigo);
  const rol = puesto.rolSistema ? ROLES[puesto.rolSistema] : null;

  return (
    <article className="mx-auto max-w-4xl">
      <Link
        href="/procesos/puestos"
        className="text-muted-foreground hover:text-foreground mb-3 inline-flex items-center gap-1 text-xs print:hidden"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Puestos
      </Link>

      <CabeceraBiblioteca
        antetitulo={<span className="font-mono">{puesto.codigo}</span>}
        titulo={puesto.nombre}
        acciones={<BotonImprimir />}
      >
        {puesto.proposito}
      </CabeceraBiblioteca>

      {puesto.porValidar && <PorValidar className="mb-5">{puesto.porValidar}</PorValidar>}

      <div className="flex flex-col gap-7">
        <div className="bg-card grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border p-4 text-sm sm:grid-cols-4">
          <Campo etiqueta="Área">{AREAS[puesto.area].nombre}</Campo>
          <Campo etiqueta="Nivel">
            {puesto.nivel} · {nivel.nombre}
          </Campo>
          <Campo etiqueta="Reporta a">{puesto.reportaA ? <EnlacePuesto codigo={puesto.reportaA} /> : "Socios"}</Campo>
          <Campo etiqueta="Rol en la app">
            {rol ? (
              <span title={rol.descripcion}>{rol.nombre}</span>
            ) : (
              <span className="text-muted-foreground">No usa la app</span>
            )}
          </Campo>
        </div>

        <SeccionFicha id="nivel" titulo={`Lo que implica el nivel ${puesto.nivel}`}>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <Def titulo="Autonomía">{nivel.autonomia}</Def>
            <Def titulo="Decide">{nivel.decide}</Def>
            <Def titulo="Supervisa">
              {supervisa.length > 0 ? (
                <ul className="flex flex-col gap-0.5">
                  {supervisa.map((s) => (
                    <li key={s.codigo}>
                      <EnlacePuesto codigo={s.codigo} />
                    </li>
                  ))}
                </ul>
              ) : (
                nivel.supervisa
              )}
            </Def>
          </dl>
        </SeccionFicha>

        {duenoDe.length > 0 && (
          <SeccionFicha id="dueno" titulo="Dueño de los procesos" nota="Responde por ellos y los mantiene al día.">
            <ul className="flex flex-wrap gap-2">
              {duenoDe.map((p) => (
                <li key={p.codigo}>
                  <Link
                    href={`/procesos/${p.codigo}`}
                    className="bg-card hover:bg-muted/40 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm"
                  >
                    <span className="text-muted-foreground font-mono text-xs">{p.codigo}</span>
                    {p.nombre}
                  </Link>
                </li>
              ))}
            </ul>
          </SeccionFicha>
        )}

        <SeccionFicha
          id="funciones"
          titulo="Funciones"
          nota="Salen de la matriz RACI de los procesos documentados."
        >
          {responsabilidades.length === 0 ? (
            <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-sm">
              Aún no participa en ningún proceso documentado. Sus funciones aparecerán aquí cuando se escriban los
              procesos de su área.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              <GrupoFunciones titulo="Hace" items={hacer} />
              <GrupoFunciones titulo="Aprueba" items={aprobar} />
              <GrupoFunciones titulo="Participa (se le consulta o se le informa)" items={participar} />
            </div>
          )}
        </SeccionFicha>

        <SeccionFicha id="competencias" titulo="Competencias">
          <ul className="marker:text-muted-foreground list-disc space-y-1 pl-5 text-sm">
            {puesto.competencias.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </SeccionFicha>
      </div>
    </article>
  );
}

function GrupoFunciones({ titulo, items }: { titulo: string; items: Responsabilidad[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase">{titulo}</h3>
      <ul className="bg-card divide-y rounded-xl border">
        {items.map((r) => (
          <li key={r.subproceso.codigo} className="flex items-start gap-3 px-3 py-2">
            <LetraRaciChip letra={r.letra} className="mt-0.5" />
            <div className="min-w-0 text-sm">
              <Link href={`/procesos/${r.proceso.codigo}#${r.subproceso.codigo}`} className="font-medium hover:underline">
                {r.subproceso.nombre}
              </Link>
              <span className="text-muted-foreground ml-1.5 text-xs">
                {r.subproceso.codigo} · {r.proceso.nombre} · {LETRAS_RACI[r.letra].nombre}
              </span>
              <p className="text-muted-foreground text-xs text-pretty">{r.subproceso.objetivo}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-xs">{etiqueta}</p>
      <div className="mt-0.5 text-pretty">{children}</div>
    </div>
  );
}

function Def({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="bg-card rounded-lg border p-3">
      <dt className="text-muted-foreground mb-1 text-xs font-medium">{titulo}</dt>
      <dd className="text-pretty">{children}</dd>
    </div>
  );
}
