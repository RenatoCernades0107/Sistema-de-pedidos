import type { Metadata } from "next";
import { Cuenta } from "@/components/carrito/cuenta";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Mi cuenta" };

export default function Pagina() {
  return (
    <>
      <Migas items={[{ etiqueta: "Mi cuenta" }]} />
      <div className="contenedor pt-6">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">Mi cuenta</h1>
        <Cuenta />
      </div>
    </>
  );
}
