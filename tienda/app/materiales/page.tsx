import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Ban, ScanLine } from "lucide-react";
import { servicios } from "@/lib/servicios";
import { soles } from "@/lib/formato";
import { Migas } from "@/components/catalogo/migas";
import { Muestra } from "@/components/configurador/controles";
import { Insignia } from "@/components/ui/insignia";
import { fotoDeMaterial } from "@/lib/config/fotos";

export const metadata: Metadata = { title: "Planchas y materiales" };

export default async function Pagina() {
  const materiales = await servicios.materiales.materiales();
  const variantes = await Promise.all(materiales.map((m) => servicios.materiales.variantesPlancha(m.id)));
  return (
    <>
      <Migas items={[{ etiqueta: "Planchas y materiales" }]} />
      <header className="contenedor pt-6 pb-8">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Planchas y materiales</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">Compra planchas completas en distintos espesores, colores y formatos. Si necesitas piezas a medida, te las cortamos con láser cuando el material lo permite.</p>
      </header>
      <div className="contenedor grid grid-cols-1 gap-4 md:grid-cols-2">
        {materiales.map((m, i) => (
          <Link key={m.id} href={`/materiales/${m.id}`} className="group flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-float sm:flex-row">
            <div className="relative h-36 shrink-0 overflow-hidden rounded-xl bg-muted sm:h-auto sm:min-h-36 sm:w-44">
              <Image src={fotoDeMaterial(m)} alt={`Planchas de ${m.nombre}`} fill sizes="(min-width: 640px) 176px, 100vw" className="object-cover transition-transform duration-300 group-hover:scale-105" />
              <div className="absolute bottom-2 left-2 flex -space-x-1.5">
                {m.colores.slice(0, 6).map((c) => (
                  <Muestra key={c.id} hex={c.hex} acabado={c.acabado} className="size-5 ring-2 ring-card" />
                ))}
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight">{m.nombre}</h2>
                {m.laser.compatible ? (
                  <Insignia tono="primario">
                    <ScanLine /> Corte láser
                  </Insignia>
                ) : (
                  <Insignia>
                    <Ban /> Sin láser
                  </Insignia>
                )}
              </div>
              <p className="text-sm text-muted-foreground">{m.descripcion}</p>
              <p className="font-mono text-xs text-muted-foreground">
                {m.espesores.map((e) => String(e).replace(".", ",")).join(" · ")} mm · {m.colores.length} colores
              </p>
              <p className="mt-auto flex items-center justify-between pt-1 text-sm">
                <span>
                  <span className="text-muted-foreground">Desde </span>
                  <b className="font-semibold tabular-nums">{soles(Math.min(...variantes[i].map((v) => v.precio)))}</b>
                  <span className="text-muted-foreground"> / plancha</span>
                </span>
                <ArrowRight className="size-4 text-primary transition-transform group-hover:translate-x-0.5" />
              </p>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
