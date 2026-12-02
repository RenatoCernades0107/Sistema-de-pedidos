"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Box } from "lucide-react";
import type { Material, Valores } from "@/lib/dominio/tipos";
import { valoresIniciales } from "@/lib/configurador/motor";
import { cajaAcrilico } from "@/lib/configurador/plantillas/caja-acrilico";
import { precioConfiguracion } from "@/lib/precios";
import { soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Muestra } from "@/components/configurador/controles";

const VisorPiezas = dynamic(() => import("@/components/visor-3d/visor-piezas").then((m) => m.VisorPiezas), {
  ssr: false,
  loading: () => (
    <div className="grid size-full place-items-center">
      <Box className="size-6 animate-pulse text-white/60" />
    </div>
  ),
});

const COLORES = ["transparente", "humo", "negro", "azul", "rojo"];

function Deslizador({ etiqueta, valor, min, max, alCambiar }: { etiqueta: string; valor: number; min: number; max: number; alCambiar: (n: number) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex justify-between text-xs text-white/70">
        {etiqueta}
        <span className="font-mono font-semibold text-white">{valor} mm</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={valor}
        onChange={(e) => alCambiar(Number(e.target.value))}
        className="deslizador"
        style={{ ["--pct" as string]: `${((valor - min) / (max - min)) * 100}%` }}
      />
    </label>
  );
}

/** Mini configurador del inicio: la personalización es la protagonista desde el primer segundo. */
export function HeroConfigurador({ materiales }: { materiales: Material[] }) {
  const ctx = useMemo(() => ({ materiales }), [materiales]);
  const [cambios, setCambios] = useState<Valores>({ modelo: "con-tapa", ancho: 260, alto: 140, profundidad: 180, color: "transparente", espesor: "3" });
  const v = useMemo(() => valoresIniciales(cajaAcrilico, ctx, cambios), [ctx, cambios]);
  const geo = useMemo(() => cajaAcrilico.geometria!(v, ctx), [v, ctx]);
  const precio = useMemo(() => precioConfiguracion(cajaAcrilico, v, ctx), [v, ctx]);
  const acrilico = materiales.find((m) => m.id === "acrilico")!;
  const color = acrilico.colores.find((c) => c.id === v.color)!;
  const q = new URLSearchParams({ ancho: String(v.ancho), alto: String(v.alto), profundidad: String(v.profundidad), color: String(v.color), modelo: "con-tapa" });
  const fijar = (id: string) => (n: number) => setCambios((c) => ({ ...c, [id]: n }));

  return (
    <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.04] shadow-2xl backdrop-blur">
      <div className="relative h-72 sm:h-80">
        <VisorPiezas
          geometria={geo}
          material={{ hex: color.hex, acabado: color.acabado }}
          opciones={{ vista: "iso", modo: "realista", cotas: true, despiece: false, accesorios: true, reinicio: 0 }}
          autoRotar
          className="size-full"
        />
        <span className="absolute top-3 left-3 rounded-full bg-ink/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">Vista 3D en vivo · arrastra para girar</span>
      </div>
      <div className="flex flex-col gap-4 border-t border-white/10 p-5">
        <div className="grid grid-cols-3 gap-4">
          <Deslizador etiqueta="Ancho" valor={Number(v.ancho)} min={80} max={500} alCambiar={fijar("ancho")} />
          <Deslizador etiqueta="Alto" valor={Number(v.alto)} min={60} max={350} alCambiar={fijar("alto")} />
          <Deslizador etiqueta="Fondo" valor={Number(v.profundidad)} min={80} max={400} alCambiar={fijar("profundidad")} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="flex gap-1.5" role="radiogroup" aria-label="Color">
            {COLORES.map((c) => {
              const col = acrilico.colores.find((x) => x.id === c)!;
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={v.color === c}
                  aria-label={col.nombre}
                  title={col.nombre}
                  onClick={() => setCambios((x) => ({ ...x, color: c }))}
                  className={cn("size-7 rounded-full p-0.5 ring-offset-2 ring-offset-ink", v.color === c ? "ring-2 ring-brand" : "ring-1 ring-white/30")}
                >
                  <Muestra hex={col.hex} acabado={col.acabado} className="size-full" />
                </button>
              );
            })}
          </div>
          <div className="text-right">
            <p className="text-[11px] text-white/60">Precio demo · IGV incl.</p>
            <p className="text-xl font-semibold tabular-nums text-white">{soles(precio.total)}</p>
          </div>
        </div>
        <Link
          href={`/personalizar/caja-acrilico?${q}`}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand font-medium text-brand-foreground transition-colors hover:bg-brand/90"
        >
          Personalizar esta caja <ArrowRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
