import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { PLANTILLAS_TERMINADOS } from "@/lib/configurador/plantillas";
import { piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { notFound } from "next/navigation";
import { MODULOS } from "@/lib/config/modulos";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Diseña a medida" };

const PROXIMAS = ["Displays", "Letras", "Letreros", "Atriles", "Tarecos"];

export default function Pagina() {
  if (!MODULOS.terminados) notFound();
  const lista = [...PLANTILLAS_TERMINADOS.map((p) => ({ p, ruta: `/personalizar/${p.id}` })), { p: piezaLaser, ruta: "/corte-laser/figuras" }];
  return (
    <>
      <Migas items={[{ etiqueta: "Diseña a medida" }]} />
      <section className="contenedor pt-6 pb-10">
        <p className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
          <Sparkles className="size-3" /> Configuradores paramétricos
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Diseña tu producto a medida</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Elige una plantilla, define tus medidas exactas y personaliza material, color y accesorios. Verás el resultado en 3D y el precio se actualizará con cada cambio.
        </p>
      </section>
      <section className="contenedor grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {lista.map(({ p, ruta }) => (
          <Link key={p.id} href={ruta} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-float">
            <div className="grid aspect-[16/10] place-items-center bg-gradient-to-br from-primary-soft/70 to-muted/30 reticula p-6">
              <Ilustracion id={p.ilustracion} className="h-full max-h-40 w-auto transition-transform group-hover:scale-105" />
            </div>
            <div className="flex flex-1 flex-col gap-2 p-5">
              <h2 className="text-lg font-semibold tracking-tight">{p.nombre}</h2>
              <p className="text-sm text-muted-foreground">{p.descripcion}</p>
              <p className="text-xs text-muted-foreground">
                {p.parametros.length} parámetros · {p.presets?.length ?? 0} ejemplos · plazo desde {p.plazoDias} días
              </p>
              <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-medium text-primary">
                Configurar <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </Link>
        ))}
        <div className="flex flex-col justify-center gap-3 rounded-2xl border border-dashed border-border p-6">
          <h2 className="font-semibold">Próximamente</h2>
          <p className="text-sm text-muted-foreground">Nuevas familias paramétricas se agregan como plantillas, sin cambiar la tienda:</p>
          <div className="flex flex-wrap gap-1.5">
            {PROXIMAS.map((x) => (
              <span key={x} className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                {x}
              </span>
            ))}
          </div>
          <Link href="/cotizacion" className="text-sm font-medium text-primary hover:underline">
            ¿No encuentras lo que buscas? Cotiza tu diseño →
          </Link>
        </div>
      </section>
    </>
  );
}
