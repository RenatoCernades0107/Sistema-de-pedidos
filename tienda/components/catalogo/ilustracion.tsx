/**
 * Ilustraciones isométricas generadas por código (prismas con transparencia),
 * en lugar de fotos genéricas o inventadas. Mantienen una estética técnica y
 * coherente en todo el catálogo. En producción se complementan con las
 * fotografías reales administradas desde el sistema.
 */

import type { IlustracionId } from "@/lib/dominio/tipos";

type Prisma = {
  /** Esquina mínima (x, y, z) y tamaño (ancho, alto, fondo). */
  p: [number, number, number];
  s: [number, number, number];
  color?: string;
  /** 0–1; por defecto según el tono. */
  op?: number;
};

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;
const iso = (x: number, y: number, z: number): [number, number] => [(x - z) * COS, (x + z) * SIN - y];

function sombra(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * f));
  const b = Math.min(255, Math.round((n & 255) * f));
  return `rgb(${r},${g},${b})`;
}

function esClaro(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
}

const CRISTAL = "#cfe8f2";
const METAL = "#b9bec4";
const AZUL = "#1f15c4";
const NEGRO = "#1d1d1f";
const AMARILLO = "#e2cb01";

function escena(id: IlustracionId, t: string): { prismas: Prisma[]; cortes?: [number, number][][] } {
  const caja = (W: number, H: number, D: number, e = 3, conBase = true): Prisma[] => [
    ...(conBase ? [{ p: [0, 0, 0], s: [W, e, D] } as Prisma] : []),
    { p: [0, conBase ? e : 0, 0], s: [W, H, e] },
    { p: [0, conBase ? e : 0, e], s: [e, H, D - 2 * e] },
    { p: [W - e, conBase ? e : 0, e], s: [e, H, D - 2 * e] },
    { p: [0, conBase ? e : 0, D - e], s: [W, H, e] },
  ];
  switch (id) {
    case "caja":
      return { prismas: caja(100, 50, 70).map((x) => ({ ...x, color: t })) };
    case "caja-tapa":
      return { prismas: [...caja(100, 48, 70).map((x) => ({ ...x, color: t })), { p: [-4, 66, -4], s: [100, 4, 70], color: t }] };
    case "urna":
      return { prismas: [{ p: [-8, 0, -8], s: [86, 9, 86], color: NEGRO, op: 1 }, ...caja(70, 88, 70, 3, false).map((x) => ({ ...x, p: [x.p[0], x.p[1] + 9, x.p[2]] as [number, number, number], color: t })), { p: [0, 97, 0], s: [70, 3, 70], color: t }] };
    case "organizador":
      return { prismas: [...caja(110, 34, 75).map((x) => ({ ...x, color: t })), { p: [36, 3, 3], s: [3, 30, 69], color: t }, { p: [72, 3, 3], s: [3, 30, 69], color: t }, { p: [3, 3, 36], s: [104, 30, 3], color: t }] };
    case "anfora":
      return { prismas: [...caja(80, 80, 80).map((x) => ({ ...x, color: t })), { p: [0, 83, 0], s: [80, 3, 80], color: t }, { p: [22, 86, 37], s: [36, 1, 5], color: NEGRO, op: 1 }, { p: [18, 30, 80], s: [44, 14, 0.6], color: AZUL, op: 0.9 }] };
    case "display":
      return { prismas: [{ p: [0, 0, 0], s: [80, 4, 55], color: t }, { p: [0, 4, 6], s: [80, 70, 4], color: t }, { p: [0, 4, 40], s: [80, 12, 4], color: t }, { p: [20, 12, 12], s: [40, 58, 3], color: NEGRO, op: 0.95 }] };
    case "porta-afiche":
      return { prismas: [{ p: [0, 0, 0], s: [70, 3, 38], color: t }, { p: [0, 3, 4], s: [70, 96, 3], color: t }, { p: [6, 9, 8], s: [58, 82, 1], color: AZUL, op: 0.9 }, { p: [0, 3, 10], s: [70, 90, 3], color: CRISTAL, op: 0.35 }] };
    case "letras": {
      const c = t;
      return {
        prismas: [
          { p: [0, 0, 0], s: [12, 80, 14], color: c },
          { p: [12, 68, 0], s: [26, 12, 14], color: c },
          { p: [12, 36, 0], s: [26, 12, 14], color: c },
          { p: [36, 36, 0], s: [12, 44, 14], color: c },
          { p: [60, 0, 0], s: [12, 80, 14], color: c },
          { p: [72, 0, 0], s: [30, 12, 14], color: c },
        ],
      };
    }
    case "alzador":
      return {
        prismas: [0, 1, 2].map((i) => ({ p: [0, 0, i * 30], s: [100, (3 - i) * 26, 30], color: t }) as Prisma),
      };
    case "tareco":
      return {
        prismas: [
          { p: [0, 0, 0], s: [40, 4, 40], color: AMARILLO, op: 0.95 },
          { p: [48, 0, 6], s: [34, 4, 34], color: t },
          { p: [12, 0, 48], s: [36, 4, 36], color: AZUL, op: 0.9 },
          { p: [56, 0, 50], s: [30, 4, 30], color: NEGRO, op: 1 },
          { p: [16, 4, 14], s: [8, 2, 8], color: METAL, op: 1 },
        ],
      };
    case "letrero":
      return {
        prismas: [
          { p: [0, 0, 0], s: [110, 70, 4], color: t },
          { p: [6, 6, -8], s: [6, 6, 8], color: METAL, op: 1 },
          { p: [98, 6, -8], s: [6, 6, 8], color: METAL, op: 1 },
          { p: [6, 58, -8], s: [6, 6, 8], color: METAL, op: 1 },
          { p: [98, 58, -8], s: [6, 6, 8], color: METAL, op: 1 },
          { p: [20, 38, 4], s: [70, 10, 0.6], color: AZUL, op: 0.95 },
          { p: [30, 24, 4], s: [50, 6, 0.6], color: AZUL, op: 0.6 },
        ],
      };
    case "atril":
      return { prismas: [{ p: [0, 0, 0], s: [70, 5, 45], color: t }, { p: [5, 5, 30], s: [60, 105, 5], color: t }, { p: [5, 5, 8], s: [5, 105, 22], color: t }, { p: [60, 5, 8], s: [5, 105, 22], color: t }, { p: [-4, 110, 2], s: [78, 4, 40], color: t }, { p: [20, 70, 35], s: [30, 14, 0.6], color: AZUL, op: 0.95 }] };
    case "planchas":
      return {
        prismas: [
          { p: [0, 0, 0], s: [120, 4, 80], color: NEGRO, op: 1 },
          { p: [6, 4, -6], s: [120, 4, 80], color: AZUL, op: 0.9 },
          { p: [12, 8, -12], s: [120, 4, 80], color: "#f3f3ee", op: 0.95 },
          { p: [18, 12, -18], s: [120, 4, 80], color: t },
        ],
      };
    case "separador":
      return {
        prismas: [0, 1, 2, 3].flatMap((i) => {
          const x = (i % 2) * 46, z = Math.floor(i / 2) * 46;
          return [
            { p: [x, 0, z], s: [22, 34, 22], color: METAL, op: 1 } as Prisma,
            { p: [x - 3, 34, z - 3], s: [28, 8, 28], color: METAL, op: 1 } as Prisma,
          ];
        }),
      };
    case "adhesivo":
      return {
        prismas: [
          { p: [0, 0, 0], s: [40, 70, 40], color: t, op: 0.95 },
          { p: [6, 22, 40], s: [28, 26, 0.6], color: "#ffffff", op: 1 },
          { p: [14, 70, 14], s: [12, 12, 12], color: "#f4f4f4", op: 1 },
          { p: [18, 82, 18], s: [4, 22, 4], color: "#f4f4f4", op: 1 },
        ],
      };
    case "bisagra":
      return {
        prismas: [
          { p: [0, 0, 0], s: [40, 3, 60], color: METAL, op: 1 },
          { p: [44, 0, 0], s: [40, 3, 60], color: METAL, op: 1 },
          { p: [38, 0, 0], s: [8, 8, 60], color: "#9aa1a8", op: 1 },
        ],
      };
    case "cinta":
      return {
        prismas: [
          { p: [0, 0, 0], s: [70, 22, 70], color: t, op: 0.6 },
          { p: [22, 22, 22], s: [26, 0.5, 26], color: "#f5f6f8", op: 1 },
          { p: [70, 0, 20], s: [40, 1, 22], color: t, op: 0.5 },
        ],
      };
    case "tornillo":
      return {
        prismas: [0, 1, 2, 3, 4, 5].flatMap((i) => {
          const x = (i % 3) * 30, z = Math.floor(i / 3) * 34;
          return [
            { p: [x + 6, 0, z + 6], s: [6, 26, 6], color: "#9aa1a8", op: 1 } as Prisma,
            { p: [x, 26, z], s: [18, 6, 18], color: METAL, op: 1 } as Prisma,
          ];
        }),
      };
    case "accesorios":
      return {
        prismas: [
          { p: [0, 0, 40], s: [32, 60, 32], color: AZUL, op: 0.9 },
          { p: [10, 60, 50], s: [12, 10, 12], color: "#f4f4f4", op: 1 },
          { p: [52, 0, 0], s: [18, 30, 18], color: METAL, op: 1 },
          { p: [49, 30, -3], s: [24, 6, 24], color: METAL, op: 1 },
          { p: [50, 0, 50], s: [44, 3, 30], color: METAL, op: 1 },
        ],
      };
    case "laser": {
      const circ = Array.from({ length: 28 }, (_, i) => {
        const a = (i / 28) * Math.PI * 2;
        return [32 + 18 * Math.cos(a), 30 + 18 * Math.sin(a)] as [number, number];
      });
      const hex = Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return [82 + 16 * Math.cos(a), 34 + 16 * Math.sin(a)] as [number, number];
      });
      const rect: [number, number][] = [[18, 58], [96, 58], [96, 72], [18, 72]];
      return { prismas: [{ p: [0, 0, 0], s: [120, 5, 90], color: t }], cortes: [circ, hex, rect] };
    }
  }
}

export function Ilustracion({ id, tono = CRISTAL, className }: { id: IlustracionId; tono?: string; className?: string }) {
  const { prismas, cortes } = escena(id, tono);
  const caras: { d: string; fill: string; op: number; stroke: string; z: number }[] = [];
  const ordenados = [...prismas].sort((a, b) => a.p[0] + a.p[2] + a.p[1] - (b.p[0] + b.p[2] + b.p[1]));
  const pts: [number, number][] = [];
  for (const pr of ordenados) {
    const [x, y, z] = pr.p;
    const [w, h, d] = pr.s;
    const color = pr.color ?? tono;
    const claro = esClaro(color);
    const op = pr.op ?? (color === CRISTAL || color.toLowerCase() === "#cfe8f2" || claro ? 0.55 : 0.92);
    const stroke = claro ? sombra(color, 0.62) : sombra(color, 0.55);
    const P = (a: number, b: number, c: number) => {
      const q = iso(a, b, c);
      pts.push(q);
      return `${q[0].toFixed(1)},${q[1].toFixed(1)}`;
    };
    // Superior, frontal (z máx) y derecha (x máx).
    caras.push({ d: `M${P(x, y + h, z)}L${P(x + w, y + h, z)}L${P(x + w, y + h, z + d)}L${P(x, y + h, z + d)}Z`, fill: sombra(color, 1.12), op, stroke, z: 0 });
    caras.push({ d: `M${P(x, y, z + d)}L${P(x + w, y, z + d)}L${P(x + w, y + h, z + d)}L${P(x, y + h, z + d)}Z`, fill: color, op, stroke, z: 0 });
    caras.push({ d: `M${P(x + w, y, z)}L${P(x + w, y, z + d)}L${P(x + w, y + h, z + d)}L${P(x + w, y + h, z)}Z`, fill: sombra(color, 0.82), op, stroke, z: 0 });
  }
  const top = prismas[0];
  const lineas = (cortes ?? []).map((c) =>
    `M${c.map(([u, v]) => iso(top.p[0] + u, top.p[1] + top.s[1] + 0.2, top.p[2] + v)).map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join("L")}Z`,
  );
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const pad = 6;
  const vb = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad];
  return (
    <svg viewBox={vb.join(" ")} className={className} aria-hidden>
      <ellipse cx={vb[0] + vb[2] / 2} cy={vb[1] + vb[3] - pad * 1.4} rx={vb[2] * 0.42} ry={vb[3] * 0.06} fill="#1f15c4" opacity={0.06} />
      {caras.map((c, i) => (
        <path key={i} d={c.d} fill={c.fill} fillOpacity={c.op} stroke={c.stroke} strokeWidth={0.8} strokeLinejoin="round" />
      ))}
      {lineas.map((d, i) => (
        <path key={`c${i}`} d={d} fill="none" stroke="#e11d48" strokeWidth={1.2} strokeDasharray="3 2" />
      ))}
    </svg>
  );
}
