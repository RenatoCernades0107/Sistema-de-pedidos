import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ExternalLink } from "lucide-react";
import { procesoPorCodigo } from "@/lib/biblioteca/procesos";
import { MACROPROCESOS } from "@/lib/biblioteca/estructura";
import { fechaCorta, pendientesDeValidar, puestosOrdenados } from "@/lib/biblioteca/consultas";
import { leerContenido } from "@/lib/biblioteca/contenido-servidor";
import type { DetalleProceso, Proceso } from "@/lib/biblioteca/tipos";
import {
  CabeceraBiblioteca,
  EnlacePuesto,
  EstadoDocumentoBadge,
  LetraRaciChip,
  PorValidar,
  SeccionFicha,
} from "@/components/procesos/comun";
import { TablaSipoc } from "@/components/procesos/sipoc";
import { DiagramaCarriles } from "@/components/procesos/carriles";
import { Procedimiento } from "@/components/procesos/procedimiento";
import { LeyendaRaci, TablaRaci } from "@/components/procesos/tabla-raci";
import { TextoMd } from "@/components/procesos/texto-md";
import { BotonImprimir } from "@/components/procesos/imprimir";

export async function generateMetadata({ params }: PageProps<"/procesos/[codigo]">): Promise<Metadata> {
  const p = procesoPorCodigo(decodeURIComponent((await params).codigo));
  return { title: p ? `${p.codigo} ${p.nombre} · Plexiacril` : "Procesos · Plexiacril" };
}

/**
 * La ficha de un proceso: control del documento, alcance, SIPOC y, por cada
 * subproceso, su diagrama de carriles, su procedimiento y su RACI; luego los
 * indicadores, los documentos, las políticas y el historial de versiones.
 * Si el proceso aún no está escrito, muestra lo que se sabe y qué falta.
 */
export default async function Page({ params }: PageProps<"/procesos/[codigo]">) {
  const proceso = procesoPorCodigo(decodeURIComponent((await params).codigo));
  if (!proceso) notFound();
  const politicas = await leerContenido(proceso.detalle?.politicas);

  return (
    <article className="mx-auto max-w-6xl">
      <Link
        href="/procesos"
        className="text-muted-foreground hover:text-foreground mb-3 inline-flex items-center gap-1 text-xs print:hidden"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Mapa de procesos
      </Link>

      <CabeceraBiblioteca
        antetitulo={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{proceso.codigo}</span>
            <span>·</span>
            <span>{MACROPROCESOS[proceso.macro].nombre}</span>
            <EstadoDocumentoBadge estado={proceso.estado} />
          </span>
        }
        titulo={proceso.nombre}
        acciones={proceso.detalle && <BotonImprimir />}
      >
        {proceso.objetivo}
      </CabeceraBiblioteca>

      {proceso.detalle ? (
        <Documentado proceso={proceso} detalle={proceso.detalle} politicas={politicas} />
      ) : (
        <SinDocumentar proceso={proceso} />
      )}
    </article>
  );
}

/* ── Proceso escrito ── */

function Documentado({ proceso, detalle, politicas }: { proceso: Proceso; detalle: DetalleProceso; politicas: string | null }) {
  const participantes = puestosOrdenados().filter((p) => detalle.subprocesos.some((s) => s.raci[p.codigo]));
  const pendientes = pendientesDeValidar(proceso);
  const indice = [
    ["alcance", "Alcance"],
    ["sipoc", "SIPOC"],
    ...detalle.subprocesos.map((s) => [s.codigo, `${s.codigo.slice(-2)}. ${s.nombre}`]),
    ["raci", "RACI"],
    ["indicadores", "Indicadores"],
    ["documentos", "Documentos"],
    ...(politicas ? [["politicas", "Políticas"]] : []),
    ["historial", "Historial"],
  ];

  return (
    <div className="flex flex-col gap-8">
      <FichaControl proceso={proceso} detalle={detalle} pendientes={pendientes} />

      <nav aria-label="Índice de la ficha" className="-mt-3 flex flex-wrap gap-1.5 print:hidden">
        {indice.map(([id, texto]) => (
          <a
            key={id}
            href={`#${id}`}
            className="bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground rounded-full px-2.5 py-1 text-xs"
          >
            {texto}
          </a>
        ))}
      </nav>

      <SeccionFicha id="alcance" titulo="Alcance">
        <div className="grid gap-3 md:grid-cols-2">
          <Bloque titulo="Empieza cuando">{detalle.alcance.inicio}</Bloque>
          <Bloque titulo="Termina cuando">{detalle.alcance.fin}</Bloque>
          <Bloque titulo="Incluye">
            <Lista items={detalle.alcance.incluye} />
          </Bloque>
          <Bloque titulo="No incluye">
            <Lista items={detalle.alcance.noIncluye} />
          </Bloque>
        </div>
        <Relacionados proceso={proceso} />
      </SeccionFicha>

      <SeccionFicha id="sipoc" titulo="SIPOC" nota="El proceso en una mirada: de quién recibe, qué hace, qué entrega y a quién.">
        <TablaSipoc sipoc={detalle.sipoc} subprocesos={detalle.subprocesos} />
      </SeccionFicha>

      {detalle.subprocesos.map((s) => (
        <SeccionFicha
          key={s.codigo}
          id={s.codigo}
          titulo={`${s.codigo} · ${s.nombre}`}
          nota={s.objetivo}
          className="border-t pt-6"
        >
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            {Object.entries(s.raci).map(([puesto, letra]) => (
              <span key={puesto} className="inline-flex items-center gap-1.5">
                <LetraRaciChip letra={letra} />
                <EnlacePuesto codigo={puesto} />
              </span>
            ))}
          </div>
          <h3 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">Flujo</h3>
          <DiagramaCarriles subproceso={s} />
          <h3 className="text-muted-foreground mt-5 mb-2 text-xs font-medium tracking-wide uppercase">Procedimiento</h3>
          <Procedimiento subproceso={s} />
        </SeccionFicha>
      ))}

      <SeccionFicha id="raci" titulo="Matriz RACI" nota="Quién hace, quién aprueba, a quién se consulta y a quién se informa en cada actividad." className="border-t pt-6">
        <TablaRaci filas={detalle.subprocesos.map((subproceso) => ({ proceso, subproceso }))} puestos={participantes} />
        <LeyendaRaci className="mt-3" />
      </SeccionFicha>

      <SeccionFicha id="indicadores" titulo="Indicadores" nota="Cómo se sabe si el proceso funciona.">
        <div className="bg-card overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-left text-xs">
                <th className="px-3 py-2 font-medium">Indicador</th>
                <th className="px-3 py-2 font-medium">Cómo se calcula</th>
                <th className="px-3 py-2 font-medium">Meta</th>
                <th className="px-3 py-2 font-medium">Cada cuánto</th>
                <th className="px-3 py-2 font-medium">Fuente</th>
              </tr>
            </thead>
            <tbody>
              {detalle.kpis.map((k) => (
                <tr key={k.nombre} className="border-b align-top last:border-b-0">
                  <td className="px-3 py-2 font-medium">{k.nombre}</td>
                  <td className="text-muted-foreground px-3 py-2">{k.formula}</td>
                  <td className="px-3 py-2">
                    {k.meta}
                    {k.porValidar && <PorValidar className="mt-1">{k.porValidar}</PorValidar>}
                  </td>
                  <td className="px-3 py-2">{k.frecuencia}</td>
                  <td className="text-muted-foreground px-3 py-2">{k.fuente}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SeccionFicha>

      <SeccionFicha id="documentos" titulo="Documentos y registros" nota="Lo que se usa o se deja escrito en el proceso.">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {detalle.documentos.map((d) => (
            <li key={d.nombre} className="bg-card rounded-lg border px-3 py-2">
              <p className="text-sm font-medium">{d.nombre}</p>
              <p className="text-muted-foreground text-xs">
                {TIPO_DOCUMENTO[d.tipo]} ·{" "}
                {d.href ? (
                  <Link href={d.href} className="text-primary hover:underline">
                    {d.donde}
                  </Link>
                ) : (
                  d.donde
                )}
              </p>
            </li>
          ))}
        </ul>
      </SeccionFicha>

      {politicas && (
        <SeccionFicha id="politicas" titulo="Políticas y reglas" className="border-t pt-6">
          <TextoMd texto={politicas} className="max-w-3xl" />
        </SeccionFicha>
      )}

      <SeccionFicha id="historial" titulo="Historial de versiones" className="border-t pt-6">
        <ol className="flex flex-col gap-2 text-sm">
          {detalle.control.historial.map((h) => (
            <li key={h.version} className="flex flex-wrap gap-x-3">
              <span className="font-mono font-medium">v{h.version}</span>
              <span className="text-muted-foreground">{fechaCorta(h.fecha)}</span>
              <span className="min-w-0 flex-1">{h.cambio}</span>
              <span className="text-muted-foreground text-xs">{h.autor}</span>
            </li>
          ))}
        </ol>
      </SeccionFicha>
    </div>
  );
}

const TIPO_DOCUMENTO = {
  registro: "Registro",
  formato: "Formato",
  comprobante: "Comprobante",
  referencia: "Referencia",
} as const;

/** La ficha de control documental (ISO 9001): qué versión es, de quién y hasta cuándo vale. */
function FichaControl({ proceso, detalle, pendientes }: { proceso: Proceso; detalle: DetalleProceso; pendientes: number }) {
  const c = detalle.control;
  return (
    <div className="bg-card grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border p-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
      <Campo etiqueta="Versión">v{c.version}</Campo>
      <Campo etiqueta="Vigente desde">{fechaCorta(c.vigenteDesde)}</Campo>
      <Campo etiqueta="Próxima revisión">{fechaCorta(c.proximaRevision)}</Campo>
      <Campo etiqueta="Dueño del proceso">
        <EnlacePuesto codigo={proceso.dueno} />
      </Campo>
      <Campo etiqueta="Aprueba">
        <EnlacePuesto codigo={c.aprobadoPor} />
      </Campo>
      <Campo etiqueta="Por validar">
        <span className={pendientes > 0 ? "text-st-en_transito font-medium" : undefined}>
          {pendientes > 0 ? `${pendientes} ${pendientes === 1 ? "punto" : "puntos"}` : "Nada"}
        </span>
      </Campo>
    </div>
  );
}

/* ── Proceso pendiente ── */

function SinDocumentar({ proceso }: { proceso: Proceso }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="bg-card grid gap-x-4 gap-y-3 rounded-xl border p-4 text-sm sm:grid-cols-2">
        <Campo etiqueta="Dueño propuesto">
          <EnlacePuesto codigo={proceso.dueno} />
        </Campo>
        <Campo etiqueta="Se trabaja en la app">
          {proceso.modulosApp.length > 0 ? <ModulosApp proceso={proceso} /> : "—"}
        </Campo>
      </div>
      <div className="rounded-xl border border-dashed p-4 text-sm">
        <p className="font-medium">Este proceso aún no está documentado.</p>
        <p className="text-muted-foreground mt-1 text-pretty">
          Cuando se escriba tendrá lo mismo que{" "}
          <Link href="/procesos/OPR-03" className="text-primary hover:underline">
            OPR-03 Ventas
          </Link>
          : alcance, SIPOC, sus subprocesos con diagrama y procedimiento, RACI, indicadores, documentos y control de
          versiones. Los pasos para escribirlo están en la{" "}
          <Link href="/procesos/guia#agregar-un-proceso" className="text-primary hover:underline">
            guía
          </Link>
          .
        </p>
      </div>
      <Relacionados proceso={proceso} />
    </div>
  );
}

/* ── Piezas ── */

function Relacionados({ proceso }: { proceso: Proceso }) {
  const recibe = proceso.relacionados.filter((r) => r.relacion === "recibe de");
  const entrega = proceso.relacionados.filter((r) => r.relacion === "entrega a");
  if (recibe.length + entrega.length === 0 && proceso.modulosApp.length === 0) return null;
  return (
    <div className="mt-3 grid gap-3 text-sm md:grid-cols-3">
      {recibe.length > 0 && (
        <Bloque titulo="Recibe de">
          <EnlacesProceso codigos={recibe.map((r) => r.codigo)} />
        </Bloque>
      )}
      {entrega.length > 0 && (
        <Bloque titulo="Entrega a">
          <EnlacesProceso codigos={entrega.map((r) => r.codigo)} flecha />
        </Bloque>
      )}
      {proceso.detalle && proceso.modulosApp.length > 0 && (
        <Bloque titulo="Se trabaja en la app">
          <ModulosApp proceso={proceso} />
        </Bloque>
      )}
    </div>
  );
}

function EnlacesProceso({ codigos, flecha }: { codigos: string[]; flecha?: boolean }) {
  return (
    <ul className="flex flex-col gap-1">
      {codigos.map((c) => {
        const p = procesoPorCodigo(c);
        return (
          <li key={c}>
            <Link href={`/procesos/${c}`} className="inline-flex items-center gap-1 hover:underline">
              {flecha && <ArrowRight className="text-muted-foreground size-3" aria-hidden />}
              <span className="text-muted-foreground font-mono text-xs">{c}</span> {p?.nombre}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ModulosApp({ proceso }: { proceso: Proceso }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {proceso.modulosApp.map((m) => (
        <li key={m.href}>
          <Link
            href={m.href}
            className="bg-muted hover:bg-muted/70 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs"
          >
            <ExternalLink className="size-3" aria-hidden />
            {m.titulo}
          </Link>
        </li>
      ))}
    </ul>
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

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="bg-card rounded-lg border p-3 text-sm">
      <p className="text-muted-foreground mb-1 text-xs font-medium">{titulo}</p>
      <div className="text-pretty">{children}</div>
    </div>
  );
}

function Lista({ items }: { items: string[] }) {
  return (
    <ul className="marker:text-muted-foreground list-disc space-y-0.5 pl-4">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}
