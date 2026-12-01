import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * Un documento de la biblioteca en Markdown (políticas de un proceso, la guía).
 *
 * Mismo enfoque que `components/cotizaciones/texto-agente.tsx` —clases propias por
 * elemento, sin `@tailwindcss/typography`— pero con tamaños de documento y no de
 * burbuja. Sin `remark-breaks`: aquí el texto lo escribe una persona en párrafos.
 * react-markdown no interpreta HTML crudo, así que el archivo no puede inyectar nada.
 */

function conClase<P extends { node?: unknown; className?: string }>({ node, className, ...props }: P, clase: string) {
  void node;
  return { ...props, className: cn(clase, className) };
}

/** El ancla de un título: "Agregar un proceso" → `agregar-un-proceso`. */
function ancla(hijos: React.ReactNode): string | undefined {
  if (typeof hijos !== "string") return undefined;
  return hijos
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const CELDA = "border-border border px-2.5 py-1.5 align-top";

const COMPONENTES: Components = {
  h1: (p) => <h2 {...conClase(p, "mt-6 mb-2 text-lg font-semibold tracking-tight first:mt-0")} />,
  h2: (p) => (
    <h3 id={ancla(p.children)} {...conClase(p, "mt-6 mb-2 scroll-mt-20 text-base font-semibold tracking-tight first:mt-0")} />
  ),
  h3: (p) => <h4 {...conClase(p, "mt-4 mb-1.5 text-sm font-semibold first:mt-0")} />,
  p: (p) => <p {...conClase(p, "my-2 text-pretty")} />,
  strong: (p) => <strong {...conClase(p, "font-semibold")} />,
  ul: (p) => <ul {...conClase(p, "my-2 list-disc space-y-1 pl-5")} />,
  ol: (p) => <ol {...conClase(p, "my-2 list-decimal space-y-1 pl-5")} />,
  li: (p) => <li {...conClase(p, "marker:text-muted-foreground pl-0.5")} />,
  blockquote: (p) => (
    <blockquote {...conClase(p, "border-primary/40 bg-muted/50 my-3 rounded-r-md border-l-4 px-3 py-1")} />
  ),
  table: (p) => (
    <div className="my-3 overflow-x-auto">
      <table {...conClase(p, "border-border w-full border-collapse border text-sm")} />
    </div>
  ),
  th: (p) => <th {...conClase(p, cn(CELDA, "bg-muted/60 text-left font-medium"))} />,
  td: (p) => <td {...conClase(p, CELDA)} />,
  code: (p) => <code {...conClase(p, "bg-muted rounded px-1 py-0.5 font-mono text-xs")} />,
  a: (p) => <a {...conClase(p, "text-primary underline underline-offset-2")} />,
  hr: (p) => <hr {...conClase(p, "my-5")} />,
};

export function TextoMd({ texto, className }: { texto: string; className?: string }) {
  return (
    <div className={cn("text-sm leading-relaxed", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTES}>
        {texto}
      </ReactMarkdown>
    </div>
  );
}
