import type { Metadata } from "next";
import { servicios } from "@/lib/servicios";
import { MODULOS } from "@/lib/config/modulos";
import { enumerar } from "@/lib/formato";
import type { FiltroProductos } from "@/lib/servicios/tipos";
import { Listado } from "@/components/catalogo/listado";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Catálogo" };

const uno = (x: string | string[] | undefined) => (Array.isArray(x) ? x[0] : x);

export default async function Pagina({ searchParams }: PageProps<"/catalogo">) {
  const sp = await searchParams;
  const q = uno(sp.q)?.slice(0, 80);
  const [categorias, productos, materiales] = await Promise.all([
    servicios.catalogo.categorias(),
    servicios.catalogo.productos({ q, tipo: uno(sp.tipo) as FiltroProductos["tipo"], orden: uno(sp.orden) as FiltroProductos["orden"] }),
    servicios.materiales.materiales(),
  ]);
  const planchas = materiales.length ? `Planchas enteras de ${enumerar(materiales.map((m) => m.nombre))}` : "Planchas enteras";
  return (
    <>
      <Migas items={[{ etiqueta: "Catálogo" }]} />
      <header className="contenedor pt-6">
        <h1 className="text-3xl font-semibold tracking-tight">{q ? `Resultados para “${q}”` : "Catálogo"}</h1>
        <p className="mt-2 text-muted-foreground">{MODULOS.accesorios ? `${planchas}, y accesorios para trabajar el acrílico.` : `${planchas}.`}</p>
      </header>
      <Listado categorias={categorias} productos={productos} q={q} />
    </>
  );
}
