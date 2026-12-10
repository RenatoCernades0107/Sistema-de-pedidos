import { notFound } from "next/navigation";
import { MODULOS } from "@/lib/config/modulos";
import type { Metadata } from "next";
import { servicios } from "@/lib/servicios";
import { SinMateriales } from "@/components/laser/sin-materiales";
import { Migas } from "@/components/catalogo/migas";
import { CargaArchivo } from "@/components/laser/carga-archivo";

export const metadata: Metadata = { title: "Corte láser: sube tu diseño" };

export default async function Pagina() {
  if (!MODULOS.archivos) notFound();
  const materiales = await servicios.materiales.materiales();
  if (!materiales.some((m) => m.laser.compatible)) return <SinMateriales />;
  return (
    <>
      <Migas items={[{ href: "/corte-laser", etiqueta: "Corte láser" }, { etiqueta: "Sube tu diseño" }]} />
      <div className="contenedor pt-6">
        <h1 className="text-3xl font-semibold tracking-tight">Sube tu diseño</h1>
        <p className="mt-2 mb-6 max-w-2xl text-muted-foreground">
          Sube tu diseño en DXF, SVG o PDF vectorial, con contornos cerrados y a escala real. Analizamos el archivo para mostrarte la vista previa, las medidas, la longitud de corte y un precio estimado sujeto a revisión técnica.
        </p>
        <CargaArchivo materiales={materiales} servidor={servicios.cortes !== null} />
      </div>
    </>
  );
}
