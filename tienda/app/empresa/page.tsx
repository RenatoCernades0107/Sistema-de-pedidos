import type { Metadata } from "next";
import { Cpu, Layers3, Ruler, Truck } from "lucide-react";
import { Migas } from "@/components/catalogo/migas";
import { BotonEnlace } from "@/components/ui/boton";
import { RUTA_A_MEDIDA } from "@/lib/config/rutas";

export const metadata: Metadata = { title: "Nosotros" };

const VALORES = [
  { i: Layers3, t: "Materiales", d: "Planchas de acrílico, policarbonato, PETG y otros materiales en distintos formatos." },
  { i: Ruler, t: "Precisión", d: "Fabricación a medida y corte láser para piezas exactas." },
  { i: Cpu, t: "Tecnología", d: "Diseño paramétrico: del configurador al plano de fabricación." },
  { i: Truck, t: "Servicio", d: "Atención a empresas y particulares, con envío o recojo." },
];

export default function Pagina() {
  return (
    <>
      <Migas items={[{ etiqueta: "Nosotros" }]} />
      <section className="contenedor pt-6">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Plexiacril</h1>
        <p className="mt-3 max-w-3xl text-lg text-muted-foreground">
          Comercializamos planchas de acrílico, policarbonato, PETG y otros materiales, y fabricamos productos terminados personalizados y piezas con corte láser.
        </p>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Texto institucional de demostración: se reemplazará por el contenido oficial de la empresa.</p>
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {VALORES.map((v) => (
            <div key={v.t} className="rounded-2xl border border-border bg-card p-5 shadow-card">
              <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
                <v.i className="size-5" />
              </span>
              <h2 className="mt-4 font-semibold">{v.t}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{v.d}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap gap-3">
          <BotonEnlace href="/contacto">Contáctanos</BotonEnlace>
          <BotonEnlace href={RUTA_A_MEDIDA} variante="secundario">
            Diseña a medida
          </BotonEnlace>
        </div>
      </section>
    </>
  );
}
