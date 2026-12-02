import type { Metadata } from "next";
import { DetallePedido } from "@/components/carrito/detalles";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Pedido confirmado" };

export default async function Pagina({ params }: PageProps<"/pedido/[codigo]">) {
  const { codigo } = await params;
  return (
    <>
      <Migas items={[{ href: "/cuenta", etiqueta: "Mi cuenta" }, { etiqueta: codigo }]} />
      <div className="contenedor pt-6">
        <DetallePedido codigo={codigo} />
      </div>
    </>
  );
}
