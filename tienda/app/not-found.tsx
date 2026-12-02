import { BotonEnlace } from "@/components/ui/boton";

export default function NoEncontrado() {
  return (
    <div className="contenedor flex flex-col items-center gap-4 py-24 text-center">
      <p className="font-mono text-sm text-primary">404</p>
      <h1 className="text-3xl font-semibold tracking-tight">No encontramos esta página</h1>
      <p className="max-w-md text-muted-foreground">Puede que el enlace esté mal escrito o que el producto ya no esté disponible.</p>
      <div className="flex gap-2">
        <BotonEnlace href="/">Ir al inicio</BotonEnlace>
        <BotonEnlace href="/catalogo" variante="secundario">
          Ver catálogo
        </BotonEnlace>
      </div>
    </div>
  );
}
