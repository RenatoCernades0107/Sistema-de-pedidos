import type { Metadata } from "next";
import { DetalleCotizacion } from "@/components/carrito/detalles";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Solicitud enviada" };

export default async function Pagina({ params }: PageProps<"/cotizacion/[codigo]">) {
  const { codigo } = await params;
  return (
    <>
      <Migas items={[{ href: "/cuenta", etiqueta: "Mi cuenta" }, { etiqueta: codigo }]} />
      <div className="contenedor pt-6">
        <DetalleCotizacion codigo={codigo} />
      </div>
    </>
  );
}
