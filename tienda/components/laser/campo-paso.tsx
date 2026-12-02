"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

/**
 * Campo numérico compacto con botones − / + de una unidad. Se puede escribir
 * libremente (acepta coma decimal); se confirma al salir, con Enter o con los
 * botones.
 */
export function CampoPaso({
  etiqueta,
  valor,
  min,
  max,
  paso = 1,
  sufijo,
  error,
  alCambiar,
  alEnter,
  className,
  etiquetaVisible = true,
}: {
  etiqueta: string;
  valor: number;
  min: number;
  max: number;
  paso?: number;
  sufijo?: string;
  error?: boolean;
  alCambiar: (n: number) => void;
  alEnter?: () => void;
  className?: string;
  etiquetaVisible?: boolean;
}) {
  const id = useId();
  const [texto, setTexto] = useState(String(valor));
  const [previo, setPrevio] = useState(valor);
  if (previo !== valor) {
    setPrevio(valor);
    setTexto(String(valor));
  }
  const confirmar = () => {
    const n = Number(texto.replace(",", "."));
    if (Number.isFinite(n) && texto.trim() !== "") alCambiar(Math.min(max, Math.max(min, n)));
    else setTexto(String(valor));
  };
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    confirmar();
    alEnter?.();
  };
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className={cn("text-[11px] font-medium text-muted-foreground", !etiquetaVisible && "sr-only")}>
        {etiqueta}
      </label>
      <div className={cn("flex h-10 items-center rounded-lg border bg-card shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20", error ? "border-danger" : "border-input")}>
        <button type="button" tabIndex={-1} className="grid h-full w-8 shrink-0 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" onClick={() => alCambiar(r(Math.max(min, valor - paso)))} disabled={valor <= min} aria-label={`Restar 1 a ${etiqueta}`}>
          <Minus className="size-3.5" />
        </button>
        <input
          id={id}
          inputMode="decimal"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={confirmar}
          onKeyDown={tecla}
          onFocus={(e) => e.target.select()}
          aria-invalid={error}
          className="w-full min-w-0 bg-transparent text-center font-mono text-sm font-semibold tabular-nums outline-none"
        />
        {sufijo && <span className="pr-0.5 text-[11px] text-muted-foreground">{sufijo}</span>}
        <button type="button" tabIndex={-1} className="grid h-full w-8 shrink-0 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" onClick={() => alCambiar(r(Math.min(max, valor + paso)))} disabled={valor >= max} aria-label={`Sumar 1 a ${etiqueta}`}>
          <Plus className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
