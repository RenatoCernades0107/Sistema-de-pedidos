"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Lock, LockOpen, Pin, PinOff, RotateCw } from "lucide-react";
import { filaDe } from "@/lib/cortes/calcular";
import type { FormaPieza } from "@/lib/cortes/figuras";
import type { Panel } from "@/lib/cortes/optimizador";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlanoCorte, type PlanchaDibujable } from "./plano-corte";

/** Lo que el plano sabe de la medida de una pieza (la de su fila, sin girar). */
export interface MedidaEditable {
  /** cm */
  ancho: number;
  alto: number;
  /** Si se puede cambiar el tamaño desde el plano. */
  redimensionable: boolean;
  /** Si largo y alto van siempre juntos (círculo, cuadrado…): sin candado. */
  soloProporcional: boolean;
  /** Solo archivo: el candado guardado en la fila. */
  proporcional?: boolean;
}

/** Lo que el editor de corte le deja hacer al plano. Los ids son los de las piezas del cálculo (`f2#3`). */
export interface EdicionPlano {
  /** Las piezas puestas a mano. */
  fijas: Set<string>;
  /** El borde que no se aprovecha, en cm. */
  margen: number;
  /** Si el material deja girar las piezas. */
  rotable: boolean;
  medida: (id: string) => MedidaEditable | null;
  alMover: (id: string, plancha: number, x: number, y: number, rotada: boolean) => void;
  /** Nuevas medidas de la fila de la pieza (sin girar), en cm. */
  alMedir: (id: string, ancho: number, alto: number) => void;
  alProporcional: (id: string, proporcional: boolean) => void;
  alSoltar: (id: string) => void;
  alSoltarTodas: () => void;
}

type Caja = { x1: number; y1: number; x2: number; y2: number };

interface Arrastre {
  id: string;
  modo: "mover" | "medir";
  inicio: { x: number; y: number };
  original: Caja;
  rotada: boolean;
  actual: Caja;
  /** Si se movió de verdad (un clic no mueve). */
  movido: boolean;
}

const PASO = 0.1;
const ajustar = (x: number) => Math.round(x / PASO) * PASO;
const n = (x: number) => String(+x.toFixed(2));
const solapan = (a: Caja, b: Caja) => a.x1 < b.x2 - 1e-6 && b.x1 < a.x2 - 1e-6 && a.y1 < b.y2 - 1e-6 && b.y1 < a.y2 - 1e-6;

/**
 * Una plancha del corte donde las piezas se tocan: se arrastran para ponerlas a
 * mano (quedan fijas y el resto se acomoda alrededor), se agrandan o achican
 * desde la esquina, y abajo se escriben su posición y sus medidas.
 *
 * Es una capa transparente encima de `PlanoCorte`, con el mismo `viewBox`: el
 * dibujo es el de siempre y aquí solo van las asas y la selección. Las
 * coordenadas son las del optimizador (cm, origen arriba a la izquierda); el
 * plano se dibuja apaisado, así que en una plancha parada se cambian x por y.
 */
export function PlanoEditable({
  plancha: p,
  indice,
  formas,
  titulo,
  edicion,
}: {
  plancha: PlanchaDibujable;
  /** Qué plancha nueva es (desde 0). */
  indice: number;
  formas?: (FormaPieza | undefined)[];
  titulo: string;
  edicion: EdicionPlano;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  /** Lo que se soltó, hasta que llegue el cálculo nuevo: que la pieza no salte atrás. */
  const [pendiente, setPendiente] = useState<{ id: string; caja: Caja } | null>(null);
  /** El candado de las piezas que no son archivo (rectángulo, óvalo…): libre por defecto. */
  const [candados, setCandados] = useState<Set<string>>(() => new Set());

  // Con el cálculo nuevo, lo pendiente ya está dibujado de verdad.
  const [vista, setVista] = useState(p);
  if (vista !== p) {
    setVista(p);
    setPendiente(null);
  }

  const girar = p.alto > p.ancho;
  const W = girar ? p.alto : p.ancho;
  const H = girar ? p.ancho : p.alto;
  const trazo = Math.max(W, H) / 400;
  const asa = Math.max(W, H) / 70;
  const { margen } = edicion;

  /** De la plancha al dibujo (y al revés: es su propia inversa). */
  const aDibujo = (c: Caja) => (girar ? { x: c.y1, y: c.x1, w: c.y2 - c.y1, h: c.x2 - c.x1 } : { x: c.x1, y: c.y1, w: c.x2 - c.x1, h: c.y2 - c.y1 });
  const punto = (e: PointerEvent) => {
    const s = svg.current;
    const m = s?.getScreenCTM();
    if (!s || !m) return null;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return girar ? { x: q.y, y: q.x } : { x: q.x, y: q.y };
  };

  const piezas = p.paneles.filter((x): x is Panel & { piezaId: string } => !x.libre && !!x.piezaId);
  const cajaDe = (id: string): Caja | null => {
    if (arrastre?.id === id) return arrastre.actual;
    if (pendiente?.id === id) return pendiente.caja;
    const x = piezas.find((q) => q.piezaId === id);
    return x ? { x1: x.x1, y1: x.y1, x2: x.x2, y2: x.y2 } : null;
  };
  const elegida = sel ? piezas.find((q) => q.piezaId === sel) : undefined;
  const medida = sel ? edicion.medida(sel) : null;
  const proporcionalDe = (id: string, m: MedidaEditable | null) =>
    !!m && (m.soloProporcional || (m.proporcional ?? candados.has(id)));

  /** Una caja dentro del área útil de la plancha. */
  const dentro = (c: Caja): Caja => {
    const w = c.x2 - c.x1;
    const h = c.y2 - c.y1;
    const x1 = Math.min(Math.max(c.x1, margen), p.ancho - margen - w);
    const y1 = Math.min(Math.max(c.y1, margen), p.alto - margen - h);
    return { x1, y1, x2: x1 + w, y2: y1 + h };
  };

  const empezar = (e: PointerEvent<SVGElement>, id: string, modo: Arrastre["modo"]) => {
    if (e.button !== 0) return;
    const q = punto(e);
    const panel = piezas.find((x) => x.piezaId === id);
    if (!q || !panel) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setSel(id);
    const original = cajaDe(id)!;
    setArrastre({ id, modo, inicio: q, original, rotada: !!panel.rotada, actual: original, movido: false });
  };

  const mover = (e: PointerEvent<SVGElement>) => {
    if (!arrastre) return;
    const q = punto(e);
    if (!q) return;
    const dx = q.x - arrastre.inicio.x;
    const dy = q.y - arrastre.inicio.y;
    const o = arrastre.original;
    let actual: Caja;
    if (arrastre.modo === "mover") {
      const x1 = ajustar(o.x1 + dx);
      const y1 = ajustar(o.y1 + dy);
      actual = dentro({ x1, y1, x2: x1 + (o.x2 - o.x1), y2: y1 + (o.y2 - o.y1) });
    } else {
      const w0 = o.x2 - o.x1;
      const h0 = o.y2 - o.y1;
      const maxW = p.ancho - margen - o.x1;
      const maxH = p.alto - margen - o.y1;
      let w = Math.max(PASO * 5, w0 + dx);
      let h = Math.max(PASO * 5, h0 + dy);
      if (proporcionalDe(arrastre.id, edicion.medida(arrastre.id))) {
        const s = Math.min(Math.abs(dx) / w0 >= Math.abs(dy) / h0 ? w / w0 : h / h0, maxW / w0, maxH / h0);
        w = w0 * s;
        h = h0 * s;
      } else {
        w = Math.min(w, maxW);
        h = Math.min(h, maxH);
      }
      actual = { x1: o.x1, y1: o.y1, x2: o.x1 + ajustar(w), y2: o.y1 + ajustar(h) };
    }
    const movido = arrastre.movido || Math.abs(dx) > PASO / 2 || Math.abs(dy) > PASO / 2;
    setArrastre({ ...arrastre, actual, movido });
  };

  const soltar = () => {
    const a = arrastre;
    setArrastre(null);
    if (!a || !a.movido) return;
    const c = a.actual;
    setPendiente({ id: a.id, caja: c });
    if (a.modo === "medir") {
      const w = +(c.x2 - c.x1).toFixed(2);
      const h = +(c.y2 - c.y1).toFixed(2);
      edicion.alMedir(a.id, a.rotada ? h : w, a.rotada ? w : h);
    }
    edicion.alMover(a.id, indice, +c.x1.toFixed(2), +c.y1.toFixed(2), a.rotada);
  };

  /** Flechas: 1 cm; con Shift, 1 mm. */
  const teclear = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!elegida || !sel) return;
    // Las flechas dentro de un campo mueven el cursor, no la pieza.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return;
    const paso = e.shiftKey ? 0.1 : 1;
    const d = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] }[e.key];
    if (!d) {
      if (e.key === "Escape") setSel(null);
      return;
    }
    e.preventDefault();
    // En el dibujo apaisado, las flechas van como se ven.
    const [dx, dy] = girar ? [d[1], d[0]] : d;
    const c = cajaDe(sel)!;
    const nueva = dentro({ x1: c.x1 + dx, y1: c.y1 + dy, x2: c.x2 + dx, y2: c.y2 + dy });
    setPendiente({ id: sel, caja: nueva });
    edicion.alMover(sel, indice, +nueva.x1.toFixed(2), +nueva.y1.toFixed(2), !!elegida.rotada);
  };

  const fijasAqui = piezas.filter((x) => edicion.fijas.has(x.piezaId));
  const chocaArrastre =
    arrastre &&
    fijasAqui.some((x) => x.piezaId !== arrastre.id && solapan(arrastre.actual, x));

  return (
    <div className="flex flex-col gap-2" onKeyDown={teclear}>
      <div className="relative">
        <PlanoCorte plancha={p} formas={formas} titulo={titulo} />
        <svg
          ref={svg}
          viewBox={`${-trazo} ${-trazo} ${W + 2 * trazo} ${H + 2 * trazo}`}
          className="absolute inset-0 h-full w-full touch-none"
          tabIndex={0}
          aria-label={`${titulo}: arrastra una pieza para ponerla a mano; la esquina la agranda o achica`}
          onPointerMove={mover}
          onPointerUp={soltar}
          onPointerCancel={() => setArrastre(null)}
          onPointerDown={() => setSel(null)}
        >
          {piezas.map((x) => {
            const id = x.piezaId;
            const c = aDibujo(cajaDe(id)!);
            const fija = edicion.fijas.has(id);
            const esta = sel === id;
            const enMovimiento = arrastre?.id === id || pendiente?.id === id;
            return (
              <g key={id}>
                {/* Mientras se mueve, el lugar de antes queda tapado: se ve solo el nuevo. */}
                {enMovimiento && (() => {
                  const antes = aDibujo(x);
                  return <rect x={antes.x} y={antes.y} width={antes.w} height={antes.h} className="fill-background/70" />;
                })()}
                <rect
                  x={c.x}
                  y={c.y}
                  width={c.w}
                  height={c.h}
                  className={cn(
                    "cursor-move",
                    enMovimiento
                      ? chocaArrastre && arrastre?.id === id
                        ? "fill-destructive/25 stroke-destructive"
                        : "fill-primary/30 stroke-primary"
                      : "fill-transparent",
                    !enMovimiento && fija && "stroke-st-observado",
                    !enMovimiento && esta && "stroke-primary",
                  )}
                  strokeWidth={esta || enMovimiento ? trazo * 2.2 : fija ? trazo * 1.6 : 0}
                  strokeDasharray={fija && !esta && !enMovimiento ? `${trazo * 5} ${trazo * 3}` : undefined}
                  onPointerDown={(e) => empezar(e, id, "mover")}
                >
                  <title>{`Pieza ${filaDe(id)}${fija ? " (puesta a mano)" : ""}: arrástrala para moverla`}</title>
                </rect>
                {fija && !enMovimiento && (
                  <circle cx={c.x + asa * 0.9} cy={c.y + asa * 0.9} r={asa * 0.45} className="fill-st-observado pointer-events-none" />
                )}
                {esta && edicion.medida(id)?.redimensionable && (
                  <rect
                    x={c.x + c.w - asa / 2}
                    y={c.y + c.h - asa / 2}
                    width={asa}
                    height={asa}
                    rx={asa / 5}
                    className="fill-background stroke-primary cursor-nwse-resize"
                    strokeWidth={trazo * 1.5}
                    onPointerDown={(e) => empezar(e, id, "medir")}
                  >
                    <title>Arrastra para agrandar o achicar</title>
                  </rect>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {elegida && sel && medida ? (
        <PanelPieza
          key={sel}
          id={sel}
          caja={cajaDe(sel)!}
          rotada={!!elegida.rotada}
          fija={edicion.fijas.has(sel)}
          medida={medida}
          proporcional={proporcionalDe(sel, medida)}
          edicion={edicion}
          alMover={(x, y, rotada) => {
            const c = cajaDe(sel)!;
            const girada = rotada !== !!elegida.rotada;
            const w = girada ? c.y2 - c.y1 : c.x2 - c.x1;
            const h = girada ? c.x2 - c.x1 : c.y2 - c.y1;
            const nueva = dentro({ x1: x, y1: y, x2: x + w, y2: y + h });
            setPendiente({ id: sel, caja: nueva });
            edicion.alMover(sel, indice, +nueva.x1.toFixed(2), +nueva.y1.toFixed(2), rotada);
          }}
          alCandado={(v) => {
            if (medida.proporcional !== undefined) edicion.alProporcional(sel, v);
            else
              setCandados((s) => {
                const t = new Set(s);
                if (v) t.add(sel);
                else t.delete(sel);
                return t;
              });
          }}
        />
      ) : (
        <p className="text-muted-foreground text-xs">
          Toca una pieza para moverla o cambiarle el tamaño. La que muevas queda fija
          <span className="bg-st-observado mx-1 inline-block size-2 rounded-full align-middle" aria-hidden />y las demás se acomodan alrededor.
          {fijasAqui.length > 0 && (
            <Button type="button" variant="link" size="xs" className="h-auto px-1" onClick={edicion.alSoltarTodas}>
              Soltar todas
            </Button>
          )}
        </p>
      )}
    </div>
  );
}

/** Un número que se escribe y se aplica al salir del campo o con Enter. */
function CampoNumero({
  etiqueta,
  valor,
  alAplicar,
  disabled,
}: {
  etiqueta: string;
  valor: number;
  alAplicar: (v: number) => void;
  disabled?: boolean;
}) {
  const [texto, setTexto] = useState(n(valor));
  const [antes, setAntes] = useState(valor);
  if (antes !== valor) {
    setAntes(valor);
    setTexto(n(valor));
  }
  const aplicar = () => {
    const v = Number(texto.replace(",", "."));
    if (Number.isFinite(v) && v >= 0 && Math.abs(v - valor) > 1e-6) alAplicar(v);
    else setTexto(n(valor));
  };
  return (
    <label className="flex items-center gap-1">
      <span className="text-muted-foreground">{etiqueta}</span>
      <Input
        inputMode="decimal"
        aria-label={etiqueta}
        value={texto}
        disabled={disabled}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={aplicar}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            aplicar();
          }
        }}
        className="tnum h-7 w-16 max-sm:h-9 max-sm:w-20"
      />
    </label>
  );
}

/** La pieza elegida en el plano: dónde está, cuánto mide, girarla, soltarla. */
function PanelPieza({
  id,
  caja,
  rotada,
  fija,
  medida,
  proporcional,
  edicion,
  alMover,
  alCandado,
}: {
  id: string;
  caja: Caja;
  rotada: boolean;
  fija: boolean;
  medida: MedidaEditable;
  proporcional: boolean;
  edicion: EdicionPlano;
  alMover: (x: number, y: number, rotada: boolean) => void;
  alCandado: (v: boolean) => void;
}) {
  // Lo que se ve en la plancha: con la pieza girada, el largo de la fila va a lo alto.
  const largo = medida.ancho;
  const alto = medida.alto;
  const medir = (campo: "ancho" | "alto", v: number) => {
    if (!(v > 0)) return;
    if (proporcional) {
      const k = campo === "ancho" ? v / largo : v / alto;
      edicion.alMedir(id, +(largo * k).toFixed(2), +(alto * k).toFixed(2));
    } else edicion.alMedir(id, campo === "ancho" ? v : largo, campo === "alto" ? v : alto);
  };
  return (
    <div className="bg-background flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border px-3 py-2 text-xs" data-testid="pieza-elegida">
      <span className="font-semibold">Pieza {filaDe(id)}</span>
      <CampoNumero etiqueta="X" valor={+caja.x1.toFixed(2)} alAplicar={(x) => alMover(x, caja.y1, rotada)} />
      <CampoNumero etiqueta="Y" valor={+caja.y1.toFixed(2)} alAplicar={(y) => alMover(caja.x1, y, rotada)} />
      <span className="flex items-center gap-1">
        <CampoNumero etiqueta="Largo" valor={largo} disabled={!medida.redimensionable} alAplicar={(v) => medir("ancho", v)} />
        {medida.redimensionable && !medida.soloProporcional && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-pressed={proporcional}
            aria-label={proporcional ? "Estirar libre" : "Mantener la proporción"}
            title={proporcional ? "Proporcional: largo y alto cambian juntos" : "Libre: largo y alto por separado"}
            onClick={() => alCandado(!proporcional)}
          >
            {proporcional ? <Lock /> : <LockOpen />}
          </Button>
        )}
        <CampoNumero etiqueta="Alto" valor={alto} disabled={!medida.redimensionable} alAplicar={(v) => medir("alto", v)} />
        <span className="text-muted-foreground">cm</span>
      </span>
      <span className="ml-auto flex items-center gap-1">
        {edicion.rotable && (
          <Button type="button" variant="outline" size="xs" onClick={() => alMover(caja.x1, caja.y1, !rotada)}>
            <RotateCw />
            Girar 90°
          </Button>
        )}
        {fija ? (
          <Button type="button" variant="outline" size="xs" onClick={() => edicion.alSoltar(id)} title="Que el sistema la vuelva a acomodar">
            <PinOff />
            Soltar
          </Button>
        ) : (
          <Button type="button" variant="outline" size="xs" onClick={() => alMover(caja.x1, caja.y1, rotada)} title="Dejarla fija donde está">
            <Pin />
            Fijar aquí
          </Button>
        )}
      </span>
      {(rotada || fija) && (
        <span className="text-muted-foreground w-full">
          {rotada ? "Girada 90°. " : ""}
          {fija ? "Puesta a mano: el resto se acomoda alrededor." : ""}
        </span>
      )}
    </div>
  );
}
