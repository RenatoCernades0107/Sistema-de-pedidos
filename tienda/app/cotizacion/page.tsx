import type { Metadata } from "next";
import { Suspense } from "react";
import { FormularioCotizacion } from "@/components/carrito/formulario-cotizacion";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Solicitar cotización" };

export default function Pagina() {
  return (
    <>
      <Migas items={[{ etiqueta: "Solicitar cotización" }]} />
      <div className="contenedor pt-6">
        <h1 className="text-3xl font-semibold tracking-tight">Solicitar cotización</h1>
        <p className="mt-2 mb-6 max-w-2xl text-muted-foreground">Para proyectos especiales, grandes cantidades o diseños que requieren revisión técnica. Te responderemos con un precio y un plazo de entrega.</p>
        <Suspense>
          <FormularioCotizacion />
        </Suspense>
      </div>
    </>
  );
}
