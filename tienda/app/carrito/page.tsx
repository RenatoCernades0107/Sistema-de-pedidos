import type { Metadata } from "next";
import { Carrito } from "@/components/carrito/carrito";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Carrito" };

export default function Pagina() {
  return (
    <>
      <Migas items={[{ etiqueta: "Carrito" }]} />
      <div className="contenedor pt-6">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">Tu carrito</h1>
        <Carrito />
      </div>
    </>
  );
}
