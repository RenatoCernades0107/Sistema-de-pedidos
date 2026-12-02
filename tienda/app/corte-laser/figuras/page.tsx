import type { Metadata } from "next";
import { Suspense } from "react";
import { servicios } from "@/lib/servicios";
import { Configurador } from "@/components/configurador/configurador";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Corte láser: figuras a medida" };

export default async function Pagina() {
  const materiales = await servicios.materiales.materiales();
  return (
    <>
      <Migas items={[{ href: "/corte-laser", etiqueta: "Corte láser" }, { etiqueta: "Figuras a medida" }]} />
      <Suspense>
        <Configurador plantillaId="pieza-laser" materiales={materiales} producto={{ id: "corte-laser", nombre: "Pieza de corte láser", ilustracion: "laser" }} rutaBase="/corte-laser/figuras" />
      </Suspense>
    </>
  );
}
