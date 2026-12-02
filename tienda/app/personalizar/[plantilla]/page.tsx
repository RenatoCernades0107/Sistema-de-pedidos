import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PLANTILLAS_TERMINADOS, plantillaPorId } from "@/lib/configurador/plantillas";
import { servicios } from "@/lib/servicios";
import { MODULOS } from "@/lib/config/modulos";
import { Configurador } from "@/components/configurador/configurador";
import { Migas } from "@/components/catalogo/migas";

export function generateStaticParams() {
  return MODULOS.terminados ? PLANTILLAS_TERMINADOS.map((p) => ({ plantilla: p.id })) : [{ plantilla: "caja-acrilico" }];
}

export async function generateMetadata({ params }: PageProps<"/personalizar/[plantilla]">): Promise<Metadata> {
  const { plantilla } = await params;
  return { title: plantillaPorId(plantilla)?.nombre ?? "Diseña a medida" };
}

export default async function Pagina({ params }: PageProps<"/personalizar/[plantilla]">) {
  const { plantilla: id } = await params;
  const plantilla = plantillaPorId(id);
  if (!MODULOS.terminados || !plantilla || id === "pieza-laser") notFound();
  const [materiales, productos] = await Promise.all([servicios.materiales.materiales(), servicios.catalogo.productos({ tipo: "personalizable" })]);
  const producto = productos.find((p) => p.plantillaId === id);
  return (
    <>
      <Migas items={[{ href: "/personalizar", etiqueta: "Diseña a medida" }, { etiqueta: plantilla.nombre }]} />
      <Suspense>
        <Configurador
          plantillaId={id}
          materiales={materiales}
          producto={{ id: producto?.id ?? id, nombre: producto?.nombre ?? plantilla.nombre, ilustracion: plantilla.ilustracion }}
          rutaBase={`/personalizar/${id}`}
        />
      </Suspense>
    </>
  );
}
