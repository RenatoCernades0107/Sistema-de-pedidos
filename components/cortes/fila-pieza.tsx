"use client";

import type { KeyboardEvent, Ref } from "react";
import { FileText, Lock, LockOpen, SlidersHorizontal, Trash2 } from "lucide-react";
import {
  FIGURAS,
  PATRONES,
  admiteEsquinas,
  geometriaForma,
  patronesDe,
  type Figura,
  type FormaPieza,
  type Patron,
} from "@/lib/cortes/figuras";
import { cambiarFigura, cambiarUnidadDibujo, conOrificios, formaDeFila, medirDibujo, type FilaPieza } from "@/lib/cortes/filas-piezas";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Una figura de muestra de cada tipo, para su icono. */
const MUESTRAS: Record<Exclude<Figura, "archivo">, FormaPieza> = {
  rectangulo: { figura: "rectangulo", ancho: 12, alto: 8 },
  cuadrado: { figura: "cuadrado", ancho: 10 },
  circulo: { figura: "circulo", ancho: 10 },
  ovalo: { figura: "ovalo", ancho: 12, alto: 8 },
  triangulo: { figura: "triangulo", ancho: 11, alto: 10, tipoTriangulo: "isosceles" },
  poligono: { figura: "poligono", ancho: 10, lados: 6 },
  anillo: { figura: "anillo", ancho: 10, interior: 5.5 },
};

/** El contorno de una figura como `path` de SVG, en mm. */
export function trazoForma(contorno: [number, number][], agujeros: [number, number][][] = []) {
  const uno = (p: [number, number][]) => `M${p.map(([x, y]) => `${+x.toFixed(2)},${+y.toFixed(2)}`).join("L")}Z`;
  return [contorno, ...agujeros].map(uno).join("");
}

/** El dibujo de una figura, a la escala del texto: para el selector. Un archivo se dibuja con su `forma`. */
export function SiluetaFigura({ figura, forma, className }: { figura: Figura; forma?: FormaPieza; className?: string }) {
  if (figura === "archivo" && !forma?.dibujo) return <FileText className={cn("size-4 shrink-0", className)} aria-hidden />;
  const g = geometriaForma(figura === "archivo" ? forma! : MUESTRAS[figura]);
  const lado = Math.max(g.anchoMm, g.altoMm);
  const ox = (lado - g.anchoMm) / 2;
  const oy = (lado - g.altoMm) / 2;
  return (
    <svg viewBox={`${-ox - 4} ${-oy - 4} ${lado + 8} ${lado + 8}`} className={cn("size-4 shrink-0", className)} aria-hidden>
      <path
        d={trazoForma(g.contorno, g.agujeros)}
        fillRule="evenodd"
        className="fill-primary/25 stroke-foreground/70"
        strokeWidth={lado / 12}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Una fila del corte a medida: la figura, sus medidas y cuántas. Las esquinas
 * redondeadas, los orificios y las opciones de la figura (tipo de triángulo,
 * lados del polígono) van en una segunda línea.
 */
export function FilaPiezaCorte({
  fila: f,
  numero,
  soloRectangulo,
  abierta,
  error,
  refPrimera,
  alCambiar,
  alAbrir,
  alQuitar,
  alEnterCantidad,
}: {
  fila: FilaPieza;
  /** El número con que la pieza sale en el plano. */
  numero: number;
  /** Corte manual: con cutter solo salen rectángulos. */
  soloRectangulo: boolean;
  /** Las opciones de la figura a la vista. */
  abierta: boolean;
  error: string | null;
  refPrimera: Ref<HTMLInputElement>;
  alCambiar: (fila: FilaPieza) => void;
  alAbrir: (abierta: boolean) => void;
  /** Sin él, la fila no se puede quitar (es la única). */
  alQuitar?: () => void;
  alEnterCantidad: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const figura = f.figura ?? "rectangulo";

  // "archivo" no está en FIGURAS (no se elige del menú): va antes de buscar su definición.
  if (figura === "archivo") {
    return (
      <FilaArchivo
        fila={f}
        numero={numero}
        error={error}
        refPrimera={refPrimera}
        alCambiar={alCambiar}
        alQuitar={alQuitar}
        alEnterCantidad={alEnterCantidad}
      />
    );
  }

  const def = FIGURAS.find((x) => x.valor === figura)!;
  const [medida1, medida2] = def.medidas;
  const cambiar = (cambios: Partial<FilaPieza>) => alCambiar({ ...f, ...cambios });
  const conExtras = admiteEsquinas(figura) || figura !== "anillo";
  // El triángulo y el polígono siempre muestran su opción: sin ella no se sabe qué figura es.
  const segunda = abierta || figura === "triangulo" || figura === "poligono";
  const patrones = patronesDe(figura);

  return (
    <li className="flex flex-col gap-1.5" data-testid={`fila-pieza-${numero}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className="bg-primary/15 text-foreground tnum grid size-6 shrink-0 place-items-center rounded-md text-xs font-semibold"
          title="El número con que esta medida aparece en el plano"
        >
          {numero}
        </span>
        <Select value={figura} onValueChange={(v) => alCambiar(cambiarFigura(f, v as Figura))}>
          <SelectTrigger aria-label={`Figura de la pieza ${numero}`} className="w-[8.75rem] shrink-0 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
            <SelectValue>
              <SiluetaFigura figura={figura} />
              {def.etiqueta}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {FIGURAS.filter((x) => x.valor !== "archivo").map((x) => (
              <SelectItem key={x.valor} value={x.valor} disabled={soloRectangulo && x.valor !== "rectangulo"}>
                <SiluetaFigura figura={x.valor} />
                {x.etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1.5 max-sm:order-last max-sm:basis-full max-sm:pl-7.5 sm:contents">
          <Input
            ref={refPrimera}
            inputMode="decimal"
            placeholder={medida1}
            aria-label={`${medida1} de la pieza ${numero}`}
            value={f.ancho}
            onChange={(e) => cambiar({ ancho: e.target.value })}
            className="tnum w-[4.5rem] min-w-0 max-sm:h-10 max-sm:w-auto max-sm:flex-1"
          />
          {medida2 && (
            <>
              <span className="text-muted-foreground text-sm" aria-hidden>
                {figura === "anillo" ? "/" : "×"}
              </span>
              <Input
                inputMode="decimal"
                placeholder={medida2}
                aria-label={`${medida2} de la pieza ${numero}`}
                value={f.alto}
                onChange={(e) => cambiar({ alto: e.target.value })}
                className="tnum w-[4.5rem] min-w-0 max-sm:h-10 max-sm:w-auto max-sm:flex-1"
              />
            </>
          )}
          <span className="text-muted-foreground px-0.5 text-xs">cm,</span>
          <Input
            inputMode="numeric"
            placeholder="Cant."
            aria-label={`Cantidad de la pieza ${numero}`}
            value={f.cantidad}
            onChange={(e) => cambiar({ cantidad: e.target.value })}
            onKeyDown={alEnterCantidad}
            className="tnum w-14 min-w-0 max-sm:h-10 max-sm:w-auto max-sm:flex-1"
          />
          <span className="text-muted-foreground text-xs">pzas</span>
        </div>
        <span className="ml-auto flex items-center">
          {conExtras && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={cn("text-muted-foreground", (abierta || f.perforar || f.radio) && "text-foreground")}
              aria-label={`Esquinas y orificios de la pieza ${numero}`}
              aria-expanded={abierta}
              title="Esquinas redondeadas y orificios"
              onClick={() => alAbrir(!abierta)}
            >
              <SlidersHorizontal />
            </Button>
          )}
          {alQuitar && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label={`Quitar la pieza ${numero}`}
              onClick={alQuitar}
            >
              <Trash2 />
            </Button>
          )}
        </span>
      </div>

      {segunda && (
        <div className="text-muted-foreground ml-7.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {figura === "triangulo" && (
            <span className="flex items-center gap-1" role="group" aria-label={`Tipo de triángulo de la pieza ${numero}`}>
              {(["isosceles", "rectangulo"] as const).map((t) => (
                <Button
                  key={t}
                  type="button"
                  size="xs"
                  className="max-sm:h-8"
                  variant={(f.tipoTriangulo ?? "isosceles") === t ? "secondary" : "ghost"}
                  aria-pressed={(f.tipoTriangulo ?? "isosceles") === t}
                  onClick={() => cambiar({ tipoTriangulo: t })}
                >
                  {t === "isosceles" ? "Isósceles" : "Rectángulo"}
                </Button>
              ))}
            </span>
          )}
          {figura === "poligono" && (
            <label className="flex items-center gap-1.5">
              <Input
                inputMode="numeric"
                aria-label={`Lados del polígono ${numero}`}
                value={f.lados ?? ""}
                onChange={(e) => cambiar({ lados: e.target.value })}
                className="tnum h-7 w-12 max-sm:h-9 max-sm:w-16"
              />
              lados
            </label>
          )}
          {abierta && admiteEsquinas(figura) && (
            <label className="flex items-center gap-1.5">
              Esquinas redondeadas, radio
              <Input
                inputMode="decimal"
                placeholder="0"
                aria-label={`Radio de las esquinas de la pieza ${numero}`}
                value={f.radio ?? ""}
                onChange={(e) => cambiar({ radio: e.target.value })}
                className="tnum h-7 w-16 max-sm:h-9 max-sm:w-20"
              />
              cm
            </label>
          )}
          {abierta && figura !== "anillo" && (
            <span className="flex flex-wrap items-center gap-1.5">
              <label className="flex cursor-pointer items-center gap-1.5">
                <Checkbox
                  checked={!!f.perforar}
                  aria-label={`Orificios en la pieza ${numero}`}
                  onCheckedChange={(v) => alCambiar(conOrificios(f, v === true))}
                />
                Orificios
              </label>
              {f.perforar && (
                <>
                  <Select value={f.patron ?? patrones[0]} onValueChange={(v) => cambiar({ patron: v as Patron })}>
                    <SelectTrigger size="sm" className="max-sm:h-9" aria-label={`Distribución de los orificios de la pieza ${numero}`}>
                      <SelectValue>{PATRONES[f.patron ?? patrones[0]]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {patrones.map((p) => (
                        <SelectItem key={p} value={p}>
                          {PATRONES[p]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span>Ø</span>
                  <Input
                    inputMode="decimal"
                    aria-label={`Diámetro de los orificios de la pieza ${numero}`}
                    value={f.diametroOrificio ?? ""}
                    onChange={(e) => cambiar({ diametroOrificio: e.target.value })}
                    className="tnum h-7 w-14 max-sm:h-9 max-sm:w-18"
                  />
                  {f.patron !== "centro-1" && (
                    <>
                      <span>cm, a</span>
                      <Input
                        inputMode="decimal"
                        aria-label={`Distancia de los orificios al borde en la pieza ${numero}`}
                        value={f.margenOrificio ?? ""}
                        onChange={(e) => cambiar({ margenOrificio: e.target.value })}
                        className="tnum h-7 w-14 max-sm:h-9 max-sm:w-18"
                      />
                      <span>cm del borde</span>
                    </>
                  )}
                  {f.patron === "centro-1" && <span>cm</span>}
                </>
              )}
            </span>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-destructive ml-7.5 text-xs">
          {error}
        </p>
      )}
    </li>
  );
}

const ETIQUETAS_UNIDAD = { mm: "mm", cm: "cm", in: "pulgadas" } as const;

/**
 * Una pieza cargada desde un PDF o un DXF: el nombre del archivo con su silueta,
 * el largo y el alto (proporcionales mientras el candado esté cerrado) y cuántas.
 */
function FilaArchivo({
  fila: f,
  numero,
  error,
  refPrimera,
  alCambiar,
  alQuitar,
  alEnterCantidad,
}: {
  fila: FilaPieza;
  numero: number;
  error: string | null;
  refPrimera: Ref<HTMLInputElement>;
  alCambiar: (fila: FilaPieza) => void;
  alQuitar?: () => void;
  alEnterCantidad: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const proporcional = f.proporcional !== false;
  const nombre = f.dibujo?.nombre ?? "Archivo";
  return (
    <li className="flex flex-col gap-1.5" data-testid={`fila-pieza-${numero}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className="bg-primary/15 text-foreground tnum grid size-6 shrink-0 place-items-center rounded-md text-xs font-semibold"
          title="El número con que esta medida aparece en el plano"
        >
          {numero}
        </span>
        <span
          className="border-input flex h-8 w-[8.75rem] shrink-0 items-center max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 gap-1.5 rounded-md border px-2 text-sm"
          title={nombre}
        >
          <SiluetaFigura figura="archivo" forma={formaDeFila(f)} />
          <span className="truncate">{nombre}</span>
        </span>
        <div className="flex items-center gap-1.5 max-sm:order-last max-sm:basis-full max-sm:pl-7.5 sm:contents">
          <Input
            ref={refPrimera}
            inputMode="decimal"
            placeholder="Largo"
            aria-label={`Largo de la pieza ${numero}`}
            value={f.ancho}
            onChange={(e) => alCambiar(medirDibujo(f, "ancho", e.target.value))}
            className="tnum w-[4.5rem] min-w-0 max-sm:h-10 max-sm:w-auto max-sm:flex-1"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn("text-muted-foreground", proporcional && "text-foreground")}
            aria-label={proporcional ? `Estirar libre la pieza ${numero}` : `Mantener la proporción de la pieza ${numero}`}
            aria-pressed={proporcional}
            title={proporcional ? "Proporcional: el alto sigue al largo. Clic para estirar libre." : "Libre: largo y alto por separado. Clic para mantener la proporción."}
            onClick={() => alCambiar(proporcional ? { ...f, proporcional: false } : medirDibujo({ ...f, proporcional: true }, "ancho", f.ancho))}
          >
            {proporcional ? <Lock /> : <LockOpen />}
          </Button>
          <Input
            inputMode="decimal"
            placeholder="Alto"
            aria-label={`Alto de la pieza ${numero}`}
            value={f.alto}
            onChange={(e) => alCambiar(medirDibujo(f, "alto", e.target.value))}
            className="tnum w-[4.5rem] min-w-0 max-sm:h-10 max-sm:w-auto max-sm:flex-1"
          />
          <span className="text-muted-foreground px-0.5 text-xs">cm,</span>
          <Input
            inputMode="numeric"
            placeholder="Cant."
            aria-label={`Cantidad de la pieza ${numero}`}
            value={f.cantidad}
            onChange={(e) => alCambiar({ ...f, cantidad: e.target.value })}
            onKeyDown={alEnterCantidad}
            className="tnum w-14 min-w-0 max-sm:h-10 max-sm:w-auto max-sm:flex-1"
          />
          <span className="text-muted-foreground text-xs">pzas</span>
        </div>
        {alQuitar && (
          <span className="ml-auto flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label={`Quitar la pieza ${numero}`}
              onClick={alQuitar}
            >
              <Trash2 />
            </Button>
          </span>
        )}
      </div>

      {f.dibujo?.formato === "dxf" && f.unidadDeclarada === false && (
        <div className="text-muted-foreground ml-7.5 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label={`Unidad del archivo de la pieza ${numero}`}>
          El archivo no dice en qué unidad está dibujado:
          {(["mm", "cm", "in"] as const).map((u) => (
            <Button
              key={u}
              type="button"
              size="xs"
              className="max-sm:h-8"
              variant={(f.unidad ?? "mm") === u ? "secondary" : "ghost"}
              aria-pressed={(f.unidad ?? "mm") === u}
              onClick={() => alCambiar(cambiarUnidadDibujo(f, u))}
            >
              {ETIQUETAS_UNIDAD[u]}
            </Button>
          ))}
        </div>
      )}
      {!!f.avisos?.length && (
        <ul className="text-muted-foreground ml-7.5 list-disc pl-4 text-xs">
          {f.avisos.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-destructive ml-7.5 text-xs">
          {error}
        </p>
      )}
    </li>
  );
}
