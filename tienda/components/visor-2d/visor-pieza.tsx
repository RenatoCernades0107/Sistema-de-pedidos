"use client";

/**
 * Plano 2D a escala de una pieza de corte láser, con retícula milimétrica,
 * línea de corte, perforaciones y cotas. Es la vista principal del servicio de
 * corte: precisa y legible, más útil que el 3D para validar medidas.
 */

import type { Cota2D, GeometriaPieza, Pt } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import type { AparienciaMaterial } from "@/components/visor-3d/visor-piezas";

const camino = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join("L")}Z`;

function Cota({ c, sep, fs, unidad }: { c: Cota2D; sep: number; fs: number; unidad: "mm" | "cm" }) {
  const [x1, y1] = c.desde;
  const [x2, y2] = c.hasta;
  const [dx, dy] = c.desplazamiento;
  const ox = dx * sep, oy = dy * sep;
  const a: Pt = [x1 + ox, -(y1 + oy)];
  const b: Pt = [x2 + ox, -(y2 + oy)];
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const vertical = Math.abs(a[0] - b[0]) < 1e-6;
  const interior = dx === 0 && dy === 0;
  const largo = Math.hypot(x2 - x1, y2 - y1);
  const n = unidad === "cm" ? Math.round(largo) / 10 : Math.round(largo * 10) / 10;
  const etiqueta = `${c.etiqueta.startsWith("Ø") ? "Ø " : ""}${String(n).replace(".", ",")} ${unidad}`;
  const anchoTexto = etiqueta.length * fs * 0.62 + fs;
  return (
    <g className="text-primary" stroke="currentColor" fill="none">
      {!interior && (
        <>
          <line x1={x1} y1={-y1} x2={a[0] + dx * fs * 0.4} y2={a[1] - dy * fs * 0.4} strokeWidth={fs * 0.05} opacity={0.5} />
          <line x1={x2} y1={-y2} x2={b[0] + dx * fs * 0.4} y2={b[1] - dy * fs * 0.4} strokeWidth={fs * 0.05} opacity={0.5} />
        </>
      )}
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={fs * 0.08} markerStart="url(#flecha)" markerEnd="url(#flecha)" strokeDasharray={interior ? `${fs * 0.4} ${fs * 0.25}` : undefined} />
      <g transform={`translate(${mx} ${my})${vertical ? " rotate(-90)" : ""}`}>
        <rect x={-anchoTexto / 2} y={-fs * 0.75} width={anchoTexto} height={fs * 1.5} rx={fs * 0.3} fill="var(--primary)" stroke="none" />
        <text x={0} y={0} fill="white" stroke="none" fontSize={fs} fontWeight={600} textAnchor="middle" dominantBaseline="central" fontFamily="var(--font-geist-mono)">
          {etiqueta}
        </text>
      </g>
    </g>
  );
}

export function VisorPieza({ geometria, material, className, unidad = "mm" }: { geometria: GeometriaPieza; material: AparienciaMaterial; className?: string; unidad?: "mm" | "cm" }) {
  const g = geometria;
  const mayor = Math.max(g.ancho, g.alto);
  const fs = Math.max(mayor * 0.034, 2.6);
  const sep = fs * 2.6;
  const margen = sep + fs * 2.2;
  const bx = Math.min(...g.contorno.map((p) => p[0]));
  const by = Math.max(...g.contorno.map((p) => p[1]));
  const minX = bx - margen * 0.6;
  const minY = -by - margen * 0.6;
  const vb = [minX, minY, g.ancho + margen * 1.6, g.alto + margen * 1.6];
  const paso = mayor > 600 ? 50 : mayor > 200 ? 10 : 5;
  const opacidad = material.acabado === "transparente" ? 0.28 : material.acabado === "translucido" ? 0.7 : 0.92;
  const d = camino(g.contorno) + g.agujeros.map(camino).join("");

  return (
    <svg viewBox={vb.join(" ")} className={className} role="img" aria-label={`Plano de la pieza: ${Math.round(g.ancho)} por ${Math.round(g.alto)} milímetros`}>
      <defs>
        <pattern id="reticula-fina" width={paso} height={paso} patternUnits="userSpaceOnUse" x={0} y={0}>
          <path d={`M${paso} 0H0V${paso}`} fill="none" stroke="#1f15c4" strokeOpacity={0.07} strokeWidth={mayor / 900} />
        </pattern>
        <pattern id="reticula-gruesa" width={paso * 10} height={paso * 10} patternUnits="userSpaceOnUse" x={0} y={0}>
          <rect width={paso * 10} height={paso * 10} fill="url(#reticula-fina)" />
          <path d={`M${paso * 10} 0H0V${paso * 10}`} fill="none" stroke="#1f15c4" strokeOpacity={0.13} strokeWidth={mayor / 600} />
        </pattern>
        <marker id="flecha" viewBox="0 0 10 10" refX={5} refY={5} markerWidth={5} markerHeight={5} orient="auto-start-reverse">
          <path d="M0 1L9 5L0 9z" fill="var(--primary)" />
        </marker>
        <linearGradient id="brillo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={0.35} />
          <stop offset="0.5" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect x={vb[0]} y={vb[1]} width={vb[2]} height={vb[3]} fill="#fbfcfe" />
      <rect x={vb[0]} y={vb[1]} width={vb[2]} height={vb[3]} fill="url(#reticula-gruesa)" />
      {/* Ejes */}
      <line x1={vb[0]} x2={vb[0] + vb[2]} y1={0} y2={0} stroke="#1f15c4" strokeOpacity={0.12} strokeWidth={mayor / 700} strokeDasharray={`${fs} ${fs * 0.5}`} />
      <line y1={vb[1]} y2={vb[1] + vb[3]} x1={0} x2={0} stroke="#1f15c4" strokeOpacity={0.12} strokeWidth={mayor / 700} strokeDasharray={`${fs} ${fs * 0.5}`} />
      <path d={d} fill={material.hex} fillOpacity={opacidad} fillRule="evenodd" />
      <path d={d} fill="url(#brillo)" fillRule="evenodd" />
      <path d={d} fill="none" stroke="#e11d48" strokeWidth={Math.max(mayor / 450, 0.35)} strokeLinejoin="round" />
      {g.perforaciones.map((p, i) => (
        <g key={i} stroke="#e11d48" strokeOpacity={0.5} strokeWidth={mayor / 900}>
          <line x1={p.centro[0] - p.r * 1.6} x2={p.centro[0] + p.r * 1.6} y1={-p.centro[1]} y2={-p.centro[1]} />
          <line y1={-p.centro[1] - p.r * 1.6} y2={-p.centro[1] + p.r * 1.6} x1={p.centro[0]} x2={p.centro[0]} />
        </g>
      ))}
      {g.cotas.map((c, i) => (
        <Cota key={i} c={c} sep={sep} fs={fs} unidad={unidad} />
      ))}
    </svg>
  );
}
