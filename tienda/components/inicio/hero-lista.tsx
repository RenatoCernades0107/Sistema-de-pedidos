import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Valores } from "@/lib/dominio/tipos";
import { MATERIALES } from "@/lib/servicios/mock/datos/materiales";
import { valoresIniciales } from "@/lib/configurador/motor";
import { piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { nombrePieza, precioDeLote, sinComunes, soloComunes, valoresPieza } from "@/lib/laser/lote";
import { soles } from "@/lib/formato";
import { MiniPlano } from "@/components/visor-2d/mini-plano";

const EJEMPLO: Valores[] = [
  { figura: "circulo", diametro: 150, cantidad: 5 },
  { figura: "rectangulo", ancho: 80, alto: 100, radioEsquinas: 0, cantidad: 5 },
  { figura: "rectangulo", ancho: 300, alto: 200, radioEsquinas: 10, perforaciones: true, patron: "esquinas-4", diametroPerforacion: 5, margenPerforacion: 12, cantidad: 2 },
];

/**
 * Tarjeta del héroe: una lista de cortes de ejemplo. Es una ilustración: usa
 * los materiales de demostración. El precio solo se muestra en modo demo; con
 * datos reales (`conPrecio=false`) no se inventa uno.
 */
export function HeroLista({ conPrecio = true }: { conPrecio?: boolean }) {
  const ctx = { materiales: MATERIALES };
  const base = valoresIniciales(piezaLaser, ctx);
  const comun = soloComunes(base);
  const piezas = EJEMPLO.map((v, i) => ({ id: String(i), valores: sinComunes(valoresIniciales(piezaLaser, ctx, v)) }));
  const precio = precioDeLote(piezas, comun, ctx);
  const color = MATERIALES[0].colores[0].hex;
  return (
    <div className="overflow-hidden rounded-3xl border border-white/10 bg-white text-foreground shadow-2xl">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <p className="text-sm font-semibold">Tu lista de cortes</p>
        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">Acrílico 3 mm · transparente</span>
      </div>
      <div className="grid grid-cols-3 items-end gap-3 bg-[#fbfcfe] px-5 pt-6 pb-4 reticula">
        {piezas.map((p, i) => {
          const g = geometriaPieza(valoresPieza(p, comun, ctx));
          return (
            <div key={p.id} className="flex flex-col items-center gap-2">
              <MiniPlano geometria={g} color={color} opacidad={0.8} style={{ width: `${Math.max(30, (g.ancho / 300) * 100)}%` }} />
              <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold shadow-sm">
                {String.fromCharCode(65 + i)} · ×{Number(p.valores.cantidad)}
              </span>
            </div>
          );
        })}
      </div>
      <ul className="flex flex-col gap-1.5 px-5 py-4 text-sm">
        {piezas.map((p, i) => {
          const v = valoresPieza(p, comun, ctx);
          return (
            <li key={p.id} className="flex justify-between gap-3">
              <span className="truncate text-muted-foreground">
                <b className="font-mono text-foreground">{String.fromCharCode(65 + i)}</b> · {Number(v.cantidad)} × {nombrePieza(v, "cm")}
              </span>
              {conPrecio && <span className="tabular-nums">{soles(precio.piezas[i].subtotal)}</span>}
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between gap-4 border-t border-border px-5 py-4">
        <div>
          {conPrecio ? (
            <>
              <p className="text-[11px] text-muted-foreground">{precio.totalPiezas} piezas · IGV incl. · precio demo</p>
              <p className="text-xl font-semibold tabular-nums">{soles(precio.total)}</p>
            </>
          ) : (
            <>
              <p className="text-[11px] text-muted-foreground">{precio.totalPiezas} piezas</p>
              <p className="text-base font-semibold">Precio al instante</p>
            </>
          )}
        </div>
        <Link href="/corte-laser/figuras" className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white hover:bg-primary/90">
          Armar la mía <ArrowRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
