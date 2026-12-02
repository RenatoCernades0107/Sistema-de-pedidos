"use client";

import { Check, Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import type { IlustracionId } from "@/lib/dominio/tipos";
import type { Opcion } from "@/lib/configurador/tipos";
import { cn } from "@/lib/utils";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { FiguraIcono } from "./figura-icono";

const ILUSTRACIONES = new Set(["caja", "caja-tapa", "urna", "organizador", "anfora", "display", "porta-afiche", "letras", "alzador", "tareco", "letrero", "atril", "planchas", "laser"]);

export function ControlNumero({
  etiqueta,
  valor,
  min,
  max,
  paso,
  unidad,
  deslizador,
  ayuda,
  error,
  alCambiar,
}: {
  etiqueta: string;
  valor: number;
  min: number;
  max: number;
  paso: number;
  unidad?: string;
  deslizador?: boolean;
  ayuda?: string;
  error?: string;
  alCambiar: (v: number) => void;
}) {
  const id = useId();
  // Texto local para permitir escribir libremente; se confirma al salir o con Enter.
  const [texto, setTexto] = useState(String(valor));
  const [previo, setPrevio] = useState(valor);
  if (previo !== valor) {
    setPrevio(valor);
    setTexto(String(valor));
  }
  const confirmar = () => {
    const n = Number(texto.replace(",", "."));
    if (Number.isFinite(n)) alCambiar(n);
    else setTexto(String(valor));
  };
  const pct = ((valor - min) / Math.max(max - min, 1e-9)) * 100;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium">
          {etiqueta}
        </label>
        <div className={cn("flex h-9 items-center rounded-lg border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20", error && "border-danger")}>
          <button type="button" className="grid h-full w-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" onClick={() => alCambiar(valor - paso)} disabled={valor <= min} aria-label={`Disminuir ${etiqueta}`}>
            <Minus className="size-3.5" />
          </button>
          <input
            id={id}
            inputMode="decimal"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={confirmar}
            onKeyDown={(e) => e.key === "Enter" && confirmar()}
            className="w-14 bg-transparent text-center font-mono text-sm font-semibold tabular-nums outline-none"
            aria-describedby={`${id}-ayuda`}
            aria-invalid={!!error}
          />
          {unidad && unidad !== "u" && <span className="pr-1 text-xs text-muted-foreground">{unidad}</span>}
          <button type="button" className="grid h-full w-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" onClick={() => alCambiar(valor + paso)} disabled={valor >= max} aria-label={`Aumentar ${etiqueta}`}>
            <Plus className="size-3.5" />
          </button>
        </div>
      </div>
      {deslizador && (
        <input
          type="range"
          className="deslizador w-full"
          min={min}
          max={max}
          step={paso}
          value={valor}
          onChange={(e) => alCambiar(Number(e.target.value))}
          style={{ ["--pct" as string]: `${pct}%` }}
          aria-label={`${etiqueta} (deslizador)`}
        />
      )}
      <p id={`${id}-ayuda`} className={cn("text-xs", error ? "text-danger" : "text-muted-foreground")}>
        {error ?? ayuda ?? `Entre ${min} y ${max}${unidad && unidad !== "u" ? ` ${unidad}` : ""}`}
      </p>
    </div>
  );
}

function Icono({ icono }: { icono?: string }) {
  if (!icono) return null;
  if (ILUSTRACIONES.has(icono)) return <Ilustracion id={icono as IlustracionId} className="h-14 w-auto" />;
  return <FiguraIcono figura={icono} className="h-10 w-10" />;
}

export function ControlTarjetas({ etiqueta, valor, opciones, alCambiar }: { etiqueta: string; valor: string; opciones: Opcion[]; alCambiar: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="sr-only">{etiqueta}</legend>
      <div className={cn("grid gap-2", opciones.length > 4 ? "grid-cols-3 sm:grid-cols-4" : "grid-cols-2")}>
        {opciones.map((o) => {
          const sel = o.valor === valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={sel}
              disabled={!!o.deshabilitada}
              title={o.deshabilitada}
              onClick={() => alCambiar(o.valor)}
              className={cn(
                "group relative flex flex-col items-center gap-1.5 rounded-xl border bg-card px-2 py-3 text-center transition-all hover:border-primary/50 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40",
                sel ? "border-primary bg-primary-soft/60 ring-2 ring-primary/20" : "border-border",
              )}
            >
              {sel && <Check className="absolute top-2 right-2 size-3.5 text-primary" />}
              <Icono icono={o.icono} />
              <span className="text-sm leading-tight font-medium">{o.etiqueta}</span>
              {o.descripcion && opciones.length <= 4 && <span className="text-xs leading-tight text-muted-foreground">{o.descripcion}</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ControlChips({ etiqueta, valor, opciones, alCambiar }: { etiqueta: string; valor: string; opciones: Opcion[]; alCambiar: (v: string) => void }) {
  const desc = opciones.find((o) => o.valor === valor)?.descripcion;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{etiqueta}</legend>
      <div className="flex flex-wrap gap-1.5">
        {opciones.map((o) => {
          const sel = o.valor === valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={sel}
              disabled={!!o.deshabilitada}
              title={o.deshabilitada}
              onClick={() => alCambiar(o.valor)}
              className={cn(
                "h-9 rounded-full border px-3.5 text-sm font-medium transition-all disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted-foreground/60",
                sel ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:border-primary/50",
              )}
            >
              {o.etiqueta}
            </button>
          );
        })}
      </div>
      {desc && <p className="text-xs text-muted-foreground">{desc}</p>}
      {opciones.some((o) => o.deshabilitada) && (
        <p className="text-xs text-muted-foreground">
          {Array.from(new Set(opciones.filter((o) => o.deshabilitada).map((o) => o.deshabilitada))).join(" · ")}
        </p>
      )}
    </fieldset>
  );
}

export function ControlMaterial({ etiqueta, valor, opciones, alCambiar }: { etiqueta: string; valor: string; opciones: Opcion[]; alCambiar: (v: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{etiqueta}</legend>
      <div className="grid gap-2">
        {opciones.map((o) => {
          const sel = o.valor === valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={sel}
              disabled={!!o.deshabilitada}
              onClick={() => alCambiar(o.valor)}
              className={cn(
                "flex items-start gap-3 rounded-xl border bg-card p-3 text-left transition-all hover:border-primary/50 disabled:cursor-not-allowed disabled:bg-muted/40 disabled:hover:border-border",
                sel ? "border-primary ring-2 ring-primary/20" : "border-border",
              )}
            >
              <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border", sel ? "border-primary bg-primary" : "border-input")}>
                {sel && <span className="size-1.5 rounded-full bg-white" />}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className={cn("text-sm font-medium", o.deshabilitada && "text-muted-foreground")}>{o.etiqueta}</span>
                <span className="text-xs leading-snug text-muted-foreground">{o.deshabilitada ?? o.descripcion}</span>
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Muestra({ hex, acabado, className }: { hex?: string; acabado?: string; className?: string }) {
  const transparente = acabado === "transparente";
  return (
    <span className={cn("relative block overflow-hidden rounded-full", transparente && "damero", className)}>
      <span
        className="absolute inset-0"
        style={{
          background:
            acabado === "espejo"
              ? `linear-gradient(135deg, #fff 0%, ${hex} 35%, ${hex} 60%, #fff 100%)`
              : hex,
          opacity: transparente ? 0.55 : acabado === "translucido" ? 0.85 : 1,
        }}
      />
      <span className="absolute inset-0 rounded-full bg-gradient-to-br from-white/50 to-transparent to-50%" />
    </span>
  );
}

export function ControlColor({ etiqueta, valor, opciones, alCambiar }: { etiqueta: string; valor: string; opciones: Opcion[]; alCambiar: (v: string) => void }) {
  const actual = opciones.find((o) => o.valor === valor);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 flex w-full items-center justify-between text-sm font-medium">
        {etiqueta}
        <span className="font-normal text-muted-foreground">{actual?.etiqueta}</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {opciones.map((o) => {
          const sel = o.valor === valor;
          return (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={sel}
              aria-label={o.deshabilitada ? `${o.etiqueta} (${o.deshabilitada})` : o.etiqueta}
              title={o.deshabilitada ? `${o.etiqueta}: ${o.deshabilitada}` : o.etiqueta}
              disabled={!!o.deshabilitada}
              onClick={() => alCambiar(o.valor)}
              className={cn(
                "relative size-10 rounded-full p-0.5 ring-offset-2 transition-all disabled:cursor-not-allowed",
                sel ? "ring-2 ring-primary" : "ring-1 ring-border hover:ring-primary/50",
              )}
            >
              <Muestra hex={o.muestra} acabado={o.acabado} className={cn("size-full", o.deshabilitada && "opacity-30")} />
              {o.deshabilitada && <span className="absolute inset-0 m-auto h-px w-8 rotate-45 bg-muted-foreground/60" />}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ControlBooleano({ etiqueta, detalle, valor, alCambiar }: { etiqueta: string; detalle?: string; valor: boolean; alCambiar: (v: boolean) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-card px-3 py-2.5 transition-colors hover:border-primary/40">
      <span className="flex flex-col">
        <span className="text-sm font-medium">{etiqueta}</span>
        {detalle && <span className="text-xs text-muted-foreground">{detalle}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input id={id} type="checkbox" role="switch" checked={valor} onChange={(e) => alCambiar(e.target.checked)} className="peer sr-only" />
        <span className="h-6 w-11 rounded-full bg-input transition-colors peer-checked:bg-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/30" />
        <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

export function ControlTexto({ etiqueta, valor, maxLength, placeholder, error, alCambiar }: { etiqueta: string; valor: string; maxLength: number; placeholder?: string; error?: string; alCambiar: (v: string) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {etiqueta}
      </label>
      <input
        id={id}
        value={valor}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => alCambiar(e.target.value)}
        aria-invalid={!!error}
        className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm shadow-xs outline-none focus:border-ring focus:ring-3 focus:ring-ring/20 aria-invalid:border-danger"
      />
      <p className={cn("flex justify-between text-xs", error ? "text-danger" : "text-muted-foreground")}>
        <span>{error}</span>
        <span>
          {valor.length}/{maxLength}
        </span>
      </p>
    </div>
  );
}
