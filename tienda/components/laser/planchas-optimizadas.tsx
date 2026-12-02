/**
 * Las planchas que resultan del optimizador, a escala: cada pieza dibujada con
 * su forma real dentro de su espacio, con la etiqueta de su fila (A1, B2…). El
 * pedazo que se cobra va con borde discontinuo; el resto es sobrante.
 */

import type { GeometriaPieza, Pt } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import type { Optimizacion } from "@/lib/laser/optimizacion";
import { cn } from "@/lib/utils";

export interface InfoPieza {
  geometria: GeometriaPieza;
  etiqueta: string;
  color: string;
}

const camino = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join("L")}Z`;
const n1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");

function Plancha({ o, i, piezas, seleccion }: { o: Optimizacion; i: number; piezas: Record<string, InfoPieza>; seleccion?: string }) {
  const p = o.planchas[i];
  const W = o.plancha.ancho;
  const H = o.plancha.alto;
  const fs = Math.max(W, H) * 0.022;
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-semibold">
          Plancha {i + 1} · {n1(W)} × {n1(H)} cm
        </span>
        <span className="text-muted-foreground">
          {p.piezas} pieza{p.piezas === 1 ? "" : "s"} · se cobra {p.cobro.nombre === "1" ? "la plancha completa" : `${p.cobro.nombre} de plancha (${n1(p.cobro.ancho)} × ${n1(p.cobro.alto)} cm)`}
        </span>
      </figcaption>
      <svg viewBox={`${-fs * 0.6} ${-fs * 0.6} ${W + fs * 1.2} ${H + fs * 1.2}`} className="w-full" role="img" aria-label={`Plancha ${i + 1} con ${p.piezas} piezas`}>
        <defs>
          <pattern id={`sobrante-${i}`} width={fs * 0.9} height={fs * 0.9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={fs * 0.9} stroke="#16a34a" strokeOpacity={0.25} strokeWidth={fs * 0.12} />
          </pattern>
        </defs>
        <rect x={0} y={0} width={W} height={H} fill="#f8fafc" stroke="#94a3b8" strokeWidth={fs * 0.08} />
        {p.paneles
          .filter((x) => x.sobrante)
          .map((x, k) => (
            <g key={`s${k}`}>
              <rect x={x.x1} y={x.y1} width={x.x2 - x.x1} height={x.y2 - x.y1} fill={`url(#sobrante-${i})`} />
              {x.x2 - x.x1 > fs * 8 && x.y2 - x.y1 > fs * 3 && (
                <text x={(x.x1 + x.x2) / 2} y={(x.y1 + x.y2) / 2} fontSize={fs} textAnchor="middle" dominantBaseline="central" fill="#15803d">
                  Sobrante (no se cobra)
                </text>
              )}
            </g>
          ))}
        {p.cobro.nombre !== "1" && (
          <rect x={0} y={0} width={p.cobro.ancho} height={p.cobro.alto} fill="none" stroke="#1f15c4" strokeWidth={fs * 0.1} strokeDasharray={`${fs * 0.6} ${fs * 0.4}`} />
        )}
        {p.paneles
          .filter((x) => !x.libre && x.piezaId)
          .map((x, k) => {
            const fila = x.piezaId!.split("#")[0];
            const info = piezas[fila];
            if (!info) return null;
            const g = info.geometria;
            const xs = g.contorno.map((q) => q[0]);
            const ys = g.contorno.map((q) => q[1]);
            const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
            const cy = -(Math.min(...ys) + Math.max(...ys)) / 2;
            const px = (x.x1 + x.x2) / 2;
            const py = (x.y1 + x.y2) / 2;
            const d = camino(g.contorno) + g.agujeros.map(camino).join("");
            const w = x.x2 - x.x1;
            const h = x.y2 - x.y1;
            const sel = seleccion === fila;
            return (
              <g key={k}>
                <g transform={`translate(${px} ${py}) ${x.rotada ? "rotate(90)" : ""} scale(0.1) translate(${-cx} ${-cy})`}>
                  <path d={d} fill={info.color} fillOpacity={sel ? 0.45 : 0.22} fillRule="evenodd" stroke={info.color} strokeWidth={sel ? 2.5 : 1.4} vectorEffect="non-scaling-stroke" />
                </g>
                {Math.min(w, h) > fs * 1.6 && (
                  <text x={px} y={py} fontSize={Math.min(fs, Math.min(w, h) * 0.35)} textAnchor="middle" dominantBaseline="central" fontWeight={700} fill={info.color} fontFamily="var(--font-geist-mono)">
                    {info.etiqueta}
                  </text>
                )}
              </g>
            );
          })}
      </svg>
    </figure>
  );
}

export function PlanchasOptimizadas({ o, piezas, seleccion, className }: { o: Optimizacion; piezas: Record<string, InfoPieza>; seleccion?: string; className?: string }) {
  if (o.estimado)
    return (
      <div className={cn("grid place-items-center p-6 text-center text-sm text-muted-foreground", className)}>
        Son muchas piezas para optimizar al instante. El precio del material es estimado y el acomodo final lo prepara nuestro equipo.
      </div>
    );
  if (!o.planchas.length)
    return <div className={cn("grid place-items-center p-6 text-sm text-muted-foreground", className)}>Agrega medidas para ver el acomodo en la plancha.</div>;
  return (
    <div className={cn("flex flex-col gap-6", className)}>
      {o.planchas.map((_, i) => (
        <Plancha key={i} o={o} i={i} piezas={piezas} seleccion={seleccion} />
      ))}
    </div>
  );
}
