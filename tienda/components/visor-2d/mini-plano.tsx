import type { GeometriaPieza, Pt } from "@/lib/configurador/plantillas/pieza-laser-geometria";

const camino = (pts: Pt[]) => `M${pts.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join("L")}Z`;

/** Silueta de una pieza (contorno + agujeros), para listas y miniaturas. */
export function MiniPlano({
  geometria,
  color = "#dff1f7",
  opacidad = 0.6,
  className,
  style,
}: {
  geometria: GeometriaPieza;
  color?: string;
  opacidad?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const g = geometria;
  const m = Math.max(g.ancho, g.alto) * 0.04;
  const minX = Math.min(...g.contorno.map((p) => p[0]));
  const maxY = Math.max(...g.contorno.map((p) => p[1]));
  const d = camino(g.contorno) + g.agujeros.map(camino).join("");
  return (
    <svg viewBox={`${minX - m} ${-maxY - m} ${g.ancho + 2 * m} ${g.alto + 2 * m}`} className={className} style={style} aria-hidden>
      <path d={d} fill={color} fillOpacity={opacidad} fillRule="evenodd" stroke="#e11d48" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
