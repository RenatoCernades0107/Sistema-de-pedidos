import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MACROPROCESOS, ORDEN_MACRO } from "@/lib/biblioteca/estructura";
import { pendientesDeValidar } from "@/lib/biblioteca/consultas";
import { puestoPorCodigo } from "@/lib/biblioteca/puestos";
import type { CodigoMacro, Proceso } from "@/lib/biblioteca/tipos";
import { cn } from "@/lib/utils";
import { EstadoDocumentoBadge } from "./comun";

/**
 * El mapa de procesos del "Marco Organizacional y Operativo", en sus tres franjas.
 * Los operativos van en cadena (de la importación a la postventa), por eso llevan
 * flecha entre tarjetas en pantallas anchas.
 */
export function MapaProcesos({ procesos }: { procesos: Proceso[] }) {
  return (
    <div className="flex flex-col gap-4">
      {ORDEN_MACRO.map((m) => (
        <Franja key={m} macro={m} procesos={procesos.filter((p) => p.macro === m)} />
      ))}
    </div>
  );
}

const ACENTO: Record<CodigoMacro, string> = {
  EST: "bg-st-en_proceso",
  OPR: "bg-primary",
  APO: "bg-st-registrado",
};

function Franja({ macro, procesos }: { macro: CodigoMacro; procesos: Proceso[] }) {
  const m = MACROPROCESOS[macro];
  const cadena = macro === "OPR";
  return (
    <section className="bg-card shadow-card overflow-hidden rounded-xl border">
      <header className="flex items-center gap-2.5 border-b px-4 py-3">
        <span className={cn("h-5 w-1.5 rounded-full [print-color-adjust:exact]", ACENTO[macro])} aria-hidden />
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">
            {m.nombre} <span className="text-muted-foreground font-normal">· {macro}</span>
          </h2>
          <p className="text-muted-foreground text-xs">{m.descripcion}</p>
        </div>
      </header>
      <ol className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-5">
        {procesos.map((p, i) => (
          <li key={p.codigo} className="relative flex">
            <TarjetaProceso proceso={p} />
            {cadena && i < procesos.length - 1 && (
              <ArrowRight
                className="text-muted-foreground bg-card absolute top-1/2 -right-3 z-10 hidden size-3.5 -translate-y-1/2 rounded-full lg:block"
                aria-hidden
              />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function TarjetaProceso({ proceso }: { proceso: Proceso }) {
  const dueno = puestoPorCodigo(proceso.dueno);
  const pendientes = pendientesDeValidar(proceso);
  return (
    <Link
      href={`/procesos/${proceso.codigo}`}
      className={cn(
        "hover:border-primary/50 hover:bg-muted/40 group flex w-full flex-col gap-1.5 rounded-lg border p-3 transition-colors",
        proceso.estado === "pendiente" && "border-dashed",
      )}
    >
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground font-mono text-xs">{proceso.codigo}</span>
        <EstadoDocumentoBadge estado={proceso.estado} className="ml-auto" />
      </div>
      <h3 className="text-sm leading-snug font-semibold text-balance">{proceso.nombre}</h3>
      <p className="text-muted-foreground line-clamp-3 text-xs">{proceso.objetivo}</p>
      <p className="text-muted-foreground mt-auto pt-1 text-xs">
        Dueño: <span className="text-foreground">{dueno?.nombre ?? proceso.dueno}</span>
      </p>
      {pendientes > 0 && (
        <p className="text-st-en_transito text-2xs font-medium">
          {pendientes} {pendientes === 1 ? "punto" : "puntos"} por validar
        </p>
      )}
    </Link>
  );
}
