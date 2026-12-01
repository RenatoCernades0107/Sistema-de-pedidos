import type { Metadata } from "next";
import { leerContenido } from "@/lib/biblioteca/contenido-servidor";
import { CabeceraBiblioteca } from "@/components/procesos/comun";
import { TextoMd } from "@/components/procesos/texto-md";

export const metadata: Metadata = { title: "Guía de la biblioteca · Plexiacril" };

/** Cómo leer la biblioteca y cómo hacerla crecer. El texto vive en `contenido/procesos/guia.md`. */
export default async function Page() {
  const texto = await leerContenido("guia.md");
  return (
    <div className="mx-auto max-w-3xl">
      <CabeceraBiblioteca titulo="Guía" antetitulo="Biblioteca de procesos y puestos">
        Cómo leer las fichas y cómo agregar un proceso o un puesto nuevo siguiendo la misma regla.
      </CabeceraBiblioteca>
      {texto ? <TextoMd texto={texto} /> : <p className="text-muted-foreground text-sm">No se pudo cargar la guía.</p>}
    </div>
  );
}
