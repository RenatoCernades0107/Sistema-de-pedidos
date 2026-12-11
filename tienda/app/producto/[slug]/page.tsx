import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Check, PenTool } from "lucide-react";
import { servicios } from "@/lib/servicios";
import { fotoDeAccesorio } from "@/lib/config/fotos";
import { MODULOS } from "@/lib/config/modulos";
import { soles } from "@/lib/formato";
import { Migas } from "@/components/catalogo/migas";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { InsigniaTipo, rutaProducto, TarjetaProducto } from "@/components/catalogo/tarjeta-producto";
import { ComprarEstandar } from "@/components/catalogo/comprar-estandar";
import { SelloDemo } from "@/components/marca/demo";

const A_MEDIDA: Record<string, string> = { cajas: "caja-acrilico", anforas: "anfora", "porta-afiches": "porta-afiche", alzadores: "alzador" };

export async function generateMetadata({ params }: PageProps<"/producto/[slug]">): Promise<Metadata> {
  const p = await servicios.catalogo.producto((await params).slug);
  return { title: p?.nombre ?? "Producto", description: p?.resumen };
}

export default async function Pagina({ params }: PageProps<"/producto/[slug]">) {
  const { slug } = await params;
  const p = await servicios.catalogo.producto(slug);
  if (!p) notFound();
  if (p.tipo !== "estandar") redirect(rutaProducto(p));
  const [categoria, relacionados] = await Promise.all([servicios.catalogo.categoria(p.categoriaId), servicios.catalogo.productos({ categoria: p.categoriaId })]);
  const aMedida = MODULOS.terminados ? A_MEDIDA[p.categoriaId] : undefined;
  const foto = fotoDeAccesorio(p);

  return (
    <>
      <Migas items={[{ href: "/catalogo", etiqueta: "Catálogo" }, ...(categoria ? [{ href: `/catalogo/${categoria.slug}`, etiqueta: categoria.nombre }] : []), { etiqueta: p.nombre }]} />
      <div className="contenedor grid grid-cols-1 gap-8 pt-6 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div className="flex flex-col gap-3">
          {foto ? (
            <div className="relative aspect-square overflow-hidden rounded-3xl border border-border bg-muted sm:aspect-[4/3]">
              <Image src={foto} alt={p.nombre} fill priority sizes="(min-width: 1024px) 55vw, 100vw" className="object-cover" />
            </div>
          ) : (
            <div className="grid aspect-square place-items-center rounded-3xl border border-border bg-gradient-to-b from-card to-primary-soft/50 reticula p-10 sm:aspect-[4/3]">
              <Ilustracion id={p.ilustracion} tono={p.tono} className="h-full max-h-80 w-auto" />
            </div>
          )}
          <p className="text-xs text-muted-foreground">{foto ? "Foto referencial: la marca y el modelo pueden variar según la presentación que elijas." : "Ilustración referencial. En producción se mostrarán las fotografías del producto gestionadas desde el sistema."}</p>
        </div>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <InsigniaTipo p={p} />
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-balance">{p.nombre}</h1>
            <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums">
              {p.variantes && p.variantes.length > 1 && <span className="text-base font-normal text-muted-foreground">Desde</span>}
              {soles(p.precioDesde)}
              <SelloDemo />
            </p>
            <p className="leading-relaxed text-muted-foreground">{p.descripcion}</p>
          </div>
          <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
            {p.caracteristicas.map((c) => (
              <li key={c} className="flex items-center gap-2">
                <Check className="size-4 text-success" /> {c}
              </li>
            ))}
          </ul>
          <ComprarEstandar producto={p} />
          {aMedida && (
            <Link href={`/personalizar/${aMedida}`} className="flex items-center gap-3 rounded-xl border border-dashed border-primary/40 bg-primary-soft/40 p-4 text-sm transition-colors hover:bg-primary-soft">
              <PenTool className="size-5 shrink-0 text-primary" />
              <span>
                <b className="font-medium">¿Necesitas otra medida?</b> <span className="text-muted-foreground">Diseña este producto a tu medida con vista 3D.</span>
              </span>
            </Link>
          )}
        </div>
      </div>
      {relacionados.length > 1 && (
        <section className="contenedor mt-16">
          <h2 className="mb-4 text-xl font-semibold tracking-tight">También en {categoria?.nombre}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {relacionados
              .filter((x) => x.id !== p.id)
              .slice(0, 4)
              .map((x) => (
                <TarjetaProducto key={x.id} p={x} />
              ))}
          </div>
        </section>
      )}
    </>
  );
}
