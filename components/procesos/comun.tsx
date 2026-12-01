import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { LETRAS_RACI } from "@/lib/biblioteca/consultas";
import { puestoPorCodigo } from "@/lib/biblioteca/puestos";
import type { EstadoDocumento, LetraRaci } from "@/lib/biblioteca/tipos";
import { cn } from "@/lib/utils";

/** Piezas chicas que comparten todas las pantallas de la biblioteca. */

const ESTADOS: Record<EstadoDocumento, { texto: string; clase: string }> = {
  documentado: { texto: "Documentado", clase: "bg-st-entregado-soft text-st-entregado" },
  borrador: { texto: "Borrador", clase: "bg-st-en_transito-soft text-st-en_transito" },
  pendiente: { texto: "Pendiente", clase: "bg-st-registrado-soft text-st-registrado" },
};

export function EstadoDocumentoBadge({ estado, className }: { estado: EstadoDocumento; className?: string }) {
  const e = ESTADOS[estado];
  return (
    <span className={cn("text-2xs inline-flex h-5 items-center rounded-full px-2 font-medium", e.clase, className)}>
      {e.texto}
    </span>
  );
}

const CLASE_LETRA: Record<LetraRaci, string> = {
  R: "bg-st-en_proceso text-white",
  A: "bg-st-observado text-white",
  AR: "bg-st-observado text-white",
  C: "bg-st-en_transito-soft text-st-en_transito ring-st-en_transito/40 ring-1 ring-inset",
  I: "bg-st-registrado-soft text-st-registrado ring-st-registrado/30 ring-1 ring-inset",
};

/** Una letra del RACI. El color dice cuánto pesa: A y R llenas, C e I suaves. */
export function LetraRaciChip({ letra, className }: { letra: LetraRaci; className?: string }) {
  return (
    <abbr
      title={`${LETRAS_RACI[letra].nombre}: ${LETRAS_RACI[letra].explicacion}`}
      className={cn(
        "text-2xs inline-grid h-6 min-w-6 place-items-center rounded-md px-1 font-semibold no-underline [print-color-adjust:exact]",
        CLASE_LETRA[letra],
        className,
      )}
    >
      {letra === "AR" ? "A/R" : letra}
    </abbr>
  );
}

/** Lo que todavía no confirmó la empresa. Se ve a propósito: es la lista de tareas de la validación. */
export function PorValidar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        "border-st-en_transito/40 bg-st-en_transito-soft/60 text-foreground flex gap-1.5 rounded-md border border-dashed px-2 py-1 text-xs [print-color-adjust:exact]",
        className,
      )}
    >
      <TriangleAlert className="text-st-en_transito mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        <span className="font-medium">Por validar:</span> {children}
      </span>
    </p>
  );
}

/** El nombre de un puesto, enlazado a su ficha. */
export function EnlacePuesto({ codigo, className }: { codigo: string; className?: string }) {
  const p = puestoPorCodigo(codigo);
  if (!p) return <span className={className}>{codigo}</span>;
  return (
    <Link href={`/procesos/puestos/${p.codigo}`} className={cn("hover:underline underline-offset-2", className)}>
      {p.nombre}
    </Link>
  );
}

/** La cabecera de cada pantalla de la biblioteca. */
export function CabeceraBiblioteca({
  titulo,
  antetitulo,
  children,
  acciones,
}: {
  titulo: React.ReactNode;
  antetitulo?: React.ReactNode;
  children?: React.ReactNode;
  acciones?: React.ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        {antetitulo && <div className="text-muted-foreground mb-1 text-xs">{antetitulo}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-balance">{titulo}</h1>
        {children && <div className="text-muted-foreground mt-1 max-w-3xl text-sm text-pretty">{children}</div>}
      </div>
      {acciones}
    </header>
  );
}

/** Una sección con título de una ficha, con ancla para el índice. */
export function SeccionFicha({
  id,
  titulo,
  nota,
  children,
  className,
}: {
  id: string;
  titulo: string;
  nota?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("scroll-mt-20 break-inside-avoid-page", className)}>
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold tracking-tight">{titulo}</h2>
        {nota && <p className="text-muted-foreground text-xs">{nota}</p>}
      </div>
      {children}
    </section>
  );
}
