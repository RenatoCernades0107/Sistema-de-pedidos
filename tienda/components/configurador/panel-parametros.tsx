"use client";

/**
 * Renderiza cualquier plantilla a partir de su esquema: no hay un formulario por
 * producto. Este mismo componente podrá montarse en el sistema administrativo
 * para que los vendedores configuren y coticen.
 */

import type { Valores, ValorParametro } from "@/lib/dominio/tipos";
import { esVisible, limites, opcionesDe } from "@/lib/configurador/motor";
import type { Contexto, Plantilla, Problema } from "@/lib/configurador/tipos";
import {
  ControlBooleano,
  ControlChips,
  ControlColor,
  ControlMaterial,
  ControlNumero,
  ControlTarjetas,
  ControlTexto,
} from "./controles";

export function PanelParametros({
  plantilla,
  valores,
  ctx,
  problemas,
  alCambiar,
  ocultar = [],
  enCm = false,
  sinTitulos = false,
  sinDeslizador = false,
}: {
  plantilla: Plantilla;
  valores: Valores;
  ctx: Contexto;
  problemas: Problema[];
  alCambiar: (id: string, v: ValorParametro) => void;
  ocultar?: string[];
  /** Mostrar y capturar las longitudes en centímetros (se guardan siempre en mm). */
  enCm?: boolean;
  sinTitulos?: boolean;
  sinDeslizador?: boolean;
}) {
  const errorDe = (id: string) => problemas.find((p) => p.parametroId === id && p.nivel === "error")?.mensaje;
  return (
    <div className="flex flex-col divide-y divide-border">
      {plantilla.grupos.map((g, gi) => {
        const params = plantilla.parametros.filter((p) => p.grupo === g.id && !ocultar.includes(p.id) && esVisible(p, valores, ctx));
        if (!params.length) return null;
        return (
          <section key={g.id} className={sinTitulos ? "flex flex-col gap-5 py-4 first:pt-0" : "flex flex-col gap-5 py-6 first:pt-0"} aria-labelledby={`grupo-${g.id}`}>
            <h2 id={`grupo-${g.id}`} className={sinTitulos ? "sr-only" : "flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase"}>
              {!sinTitulos && <span className="grid size-5 place-items-center rounded-full bg-primary-soft font-mono text-[10px] text-primary">{gi + 1}</span>}
              {g.etiqueta}
            </h2>
            {params.map((p) => {
              const v = valores[p.id];
              const cambiar = (x: ValorParametro) => alCambiar(p.id, x);
              switch (p.tipo) {
                case "numero": {
                  const l = limites(p, valores, ctx)!;
                  if (enCm && p.unidad === "mm") {
                    const a = (x: number) => Math.round(x) / 10;
                    return <ControlNumero key={p.id} etiqueta={p.etiqueta} valor={a(Number(v))} min={a(l.min)} max={a(l.max)} paso={Math.max(p.paso / 10, 0.05)} unidad="cm" deslizador={p.deslizador && !sinDeslizador} ayuda={p.ayuda} error={errorDe(p.id)} alCambiar={(x) => cambiar(Math.round(x * 100) / 10)} />;
                  }
                  return <ControlNumero key={p.id} etiqueta={p.etiqueta} valor={Number(v)} min={l.min} max={l.max} paso={p.paso} unidad={p.unidad} deslizador={p.deslizador && !sinDeslizador} ayuda={p.ayuda} error={errorDe(p.id)} alCambiar={cambiar} />;
                }
                case "opcion": {
                  const ops = opcionesDe(p, valores, ctx);
                  if (p.presentacion === "tarjetas") return <ControlTarjetas key={p.id} etiqueta={p.etiqueta} valor={String(v)} opciones={ops} alCambiar={cambiar} />;
                  return <ControlChips key={p.id} etiqueta={p.etiqueta} valor={String(v)} opciones={ops} alCambiar={cambiar} />;
                }
                case "material":
                  return <ControlMaterial key={p.id} etiqueta={p.etiqueta} valor={String(v)} opciones={opcionesDe(p, valores, ctx)} alCambiar={cambiar} />;
                case "color":
                  return <ControlColor key={p.id} etiqueta={p.etiqueta} valor={String(v)} opciones={opcionesDe(p, valores, ctx)} alCambiar={cambiar} />;
                case "booleano":
                  return <ControlBooleano key={p.id} etiqueta={p.etiqueta} detalle={p.detalle} valor={v === true} alCambiar={cambiar} />;
                case "texto":
                  return <ControlTexto key={p.id} etiqueta={p.etiqueta} valor={String(v ?? "")} maxLength={p.maxLength} placeholder={p.placeholder} error={errorDe(p.id)} alCambiar={cambiar} />;
              }
            })}
          </section>
        );
      })}
    </div>
  );
}
