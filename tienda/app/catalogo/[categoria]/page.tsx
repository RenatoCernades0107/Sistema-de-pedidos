import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { servicios } from "@/lib/servicios";
import type { FiltroProductos } from "@/lib/servicios/tipos";
import { Listado } from "@/components/catalogo/listado";
import { Migas } from "@/components/catalogo/migas";
import { Ilustracion } from "@/components/catalogo/ilustracion";

const uno = (x: string | string[] | undefined) => (Array.isArray(x) ? x[0] : x);

export async function generateMetadata({ params }: PageProps<"/catalogo/[categoria]">): Promise<Metadata> {
  const c = await servicios.catalogo.categoria((await params).categoria);
  return { title: c?.nombre ?? "Catálogo" };
}

export default async function Pagina({ params, searchParams }: PageProps<"/catalogo/[categoria]">) {
  const { categoria: slug } = await params;
  const sp = await searchParams;
  const categoria = await servicios.catalogo.categoria(slug);
  if (!categoria) notFound();
  const [categorias, productos] = await Promise.all([
    servicios.catalogo.categorias(),
    servicios.catalogo.productos({ categoria: categoria.id, tipo: uno(sp.tipo) as FiltroProductos["tipo"], orden: uno(sp.orden) as FiltroProductos["orden"] }),
  ]);
  return (
    <>
      <Migas items={[{ href: "/catalogo", etiqueta: "Catálogo" }, { etiqueta: categoria.nombre }]} />
      <header className="contenedor flex items-center justify-between gap-6 pt-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{categoria.nombre}</h1>
          <p className="mt-2 text-muted-foreground">{categoria.descripcion}</p>
        </div>
        <Ilustracion id={categoria.ilustracion} className="hidden h-20 w-auto sm:block" />
      </header>
      <Listado categorias={categorias} productos={productos} actual={categoria.id} />
    </>
  );
}
