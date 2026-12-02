import type { Metadata } from "next";
import { Checkout } from "@/components/carrito/checkout";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Finalizar compra" };

export default function Pagina() {
  return (
    <>
      <Migas items={[{ href: "/carrito", etiqueta: "Carrito" }, { etiqueta: "Finalizar compra" }]} />
      <div className="contenedor pt-6">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">Finalizar compra</h1>
        <Checkout />
      </div>
    </>
  );
}
