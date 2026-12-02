import type { Metadata } from "next";
import { Suspense } from "react";
import { servicios } from "@/lib/servicios";
import { SinMateriales } from "@/components/laser/sin-materiales";
import { Migas } from "@/components/catalogo/migas";
import { EditorLote } from "@/components/laser/editor-lote";

export const metadata: Metadata = { title: "Corte láser: piezas a medida" };

export default async function Pagina() {
  const materiales = await servicios.materiales.materiales();
  if (!materiales.some((m) => m.laser.compatible)) return <SinMateriales />;
  return (
    <>
      <Migas items={[{ href: "/corte-laser", etiqueta: "Corte láser" }, { etiqueta: "Piezas a medida" }]} />
      <Suspense>
        <EditorLote materiales={materiales} servidor={servicios.cortes !== null} />
      </Suspense>
    </>
  );
}
