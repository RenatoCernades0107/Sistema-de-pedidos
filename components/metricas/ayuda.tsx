"use client";

import { CircleHelp } from "lucide-react";
import { CONCENTRACION_ALTA, CORTE_A, CORTE_B, MESES_SIN_MOVIMIENTO, type IndicadoresProducto } from "@/lib/rotacion";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Un «?» que, al pasar el cursor (o al enfocarlo con el teclado), explica el dato
 * de al lado en una frase. Los textos van en `AYUDAS`: cortos, una frase cada uno.
 */
export function AyudaDato({ texto, className }: { texto: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        aria-label={`¿Qué es esto? ${texto}`}
        className={cn("text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex shrink-0 cursor-help rounded-full outline-none focus-visible:ring-2", className)}
      >
        <CircleHelp className="size-3.5" aria-hidden />
      </TooltipTrigger>
      <TooltipContent>{texto}</TooltipContent>
    </Tooltip>
  );
}

const pct = (n: number) => `${Math.round(n * 100)} %`;

/** Las explicaciones de cada dato. Una frase; si hace falta más, el dato está mal planteado. */
export const AYUDAS = {
  datos: "Vienen de Odoo: la app guarda un resumen por producto y mes, y lo actualiza cada madrugada o al pulsar Actualizar.",
  actualizar: "Trae de Odoo los últimos 2 meses: lo de hoy y los reembolsos recientes.",
  recargar: "Rehace todo el año desde cero (más lento). Úsalo si corregiste algo antiguo en Odoo.",
  stock: "Lo que hay hoy en todos los almacenes.",
  salidas: "Lo que salió en el período: ventas, producción y bajas, menos devoluciones.",
  mediana: "Lo que sale en un mes típico; una venta grande no la sube.",
  promedio: "Salidas ÷ meses del período; una venta grande lo sube.",
  rotacion: "Veces al año que se renueva el stock (10× ≈ 10 veces). Más alto, mejor.",
  dias: "Cuántos días dura el stock de hoy al ritmo de la mediana mensual.",
  valor: "Stock de hoy × costo de Odoo. Un costo en 0 cuenta como sin costo.",
  abc: `Por valor de lo que salió: A hasta el ${pct(CORTE_A)}, B hasta el ${pct(CORTE_B)}, C el resto.`,
  reponer: "Mediana mensual × meses de cobertura − stock. Es una sugerencia, no un pedido.",
  marcas: "Rojo: sin salidas. Ámbar: una venta manda. Azul: esporádico. Amarillo: irregular.",
  kpiValor: "Stock × costo de los productos que ves, según los filtros.",
  kpiRotacion: "Costo de lo que salió ÷ valor promedio del stock, llevado a un año.",
  kpiSinMovimiento: `Con stock y sin salidas hace ${MESES_SIN_MOVIMIENTO} meses o más.`,
  kpiSinCosto: "Costo en 0 o sin cargar en Odoo: no suman al valor ni al ABC.",
} as const;

/* ── Las marcas de color de cada fila ── */

export interface Marca {
  clave: "sin-salidas" | "concentrada" | "esporadica" | "irregular";
  /** Lo corto que se ve en la ficha: los meses, el porcentaje… */
  texto: string;
  /** El nombre completo con su explicación, para el tooltip y los lectores de pantalla. */
  descripcion: string;
  /** Colores de la ficha (clases del tema, con versión clara y oscura). */
  ficha: string;
  /** El borde de la franja. */
  borde: string;
}

const COLORES = {
  rojo: { ficha: "bg-st-observado-soft text-st-observado", borde: "border-st-observado" },
  ambar: { ficha: "bg-st-en_transito-soft text-st-en_transito", borde: "border-st-en_transito" },
  azul: { ficha: "bg-st-en_proceso-soft text-st-en_proceso", borde: "border-st-en_proceso" },
  amarillo: { ficha: "bg-st-listo-soft text-st-listo", borde: "border-st-listo" },
} as const;

/**
 * Las marcas de un producto, de la más importante a la menos: es el orden en que se
 * apilan, y la primera da el color de la franja de la fila.
 */
export function marcasDe(p: IndicadoresProducto): Marca[] {
  const marcas: Marca[] = [];
  if (p.sinMovimiento) {
    const n = p.mesesSinSalida;
    marcas.push({
      clave: "sin-salidas",
      texto: n === null ? "∞" : String(n),
      descripcion: n === null ? "Nunca ha salido, y hay stock." : `Sin salidas hace ${n} ${n === 1 ? "mes" : "meses"}, y hay stock.`,
      ...COLORES.rojo,
    });
  }
  if (p.regularidad === "concentrada" && p.concentracion !== null) {
    marcas.push({
      clave: "concentrada",
      texto: `${Math.round(p.concentracion * 100)}%`,
      descripcion: `Concentrado en una venta: una sola salida de ${p.mayorSalida} fue el ${pct(p.concentracion)} de lo que salió (desde el ${pct(CONCENTRACION_ALTA)} se marca).`,
      ...COLORES.ambar,
    });
  }
  if (p.regularidad === "esporadica") {
    marcas.push({
      clave: "esporadica",
      texto: `${p.mesesConSalida}/${p.mesesDelPeriodo}`,
      descripcion: `Esporádico: salió en ${p.mesesConSalida} de ${p.mesesDelPeriodo} meses.`,
      ...COLORES.azul,
    });
  }
  if (p.regularidad === "irregular") {
    marcas.push({ clave: "irregular", texto: "±", descripcion: "Irregular: sale seguido, pero lo de cada mes varía mucho.", ...COLORES.amarillo });
  }
  return marcas;
}

/** Una ficha de color con su número; al pasar el cursor dice qué es. */
export function FichaMarca({ marca }: { marca: Marca }) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={100}
        aria-label={marca.descripcion}
        className={cn("tnum inline-flex min-w-9 cursor-help items-center justify-center rounded px-1 py-px text-[11px] leading-4 font-semibold", marca.ficha)}
      >
        {marca.texto}
      </TooltipTrigger>
      <TooltipContent side="top">{marca.descripcion}</TooltipContent>
    </Tooltip>
  );
}
