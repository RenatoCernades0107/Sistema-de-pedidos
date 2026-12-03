import { notFound } from "next/navigation";
import { MODULOS } from "@/lib/config/modulos";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Migas } from "@/components/catalogo/migas";
import { FormularioCotizacion } from "@/components/carrito/formulario-cotizacion";

export const metadata: Metadata = { title: "Corte láser: proyecto especial" };

export default function Pagina() {
  if (!MODULOS.archivos) notFound();
  return (
    <>
      <Migas items={[{ href: "/corte-laser", etiqueta: "Corte láser" }, { etiqueta: "Proyecto especial" }]} />
      <div className="contenedor pt-6">
        <h1 className="text-3xl font-semibold tracking-tight">Proyecto especial de corte láser</h1>
        <p className="mt-2 mb-6 max-w-2xl text-muted-foreground">Adjunta imágenes, bocetos o archivos y describe lo que necesitas. Nuestro equipo técnico preparará el diseño y te enviará una cotización.</p>
        <Suspense>
          <FormularioCotizacion modo="laser-especial" />
        </Suspense>
      </div>
    </>
  );
}
