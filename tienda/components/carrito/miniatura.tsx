import Image from "next/image";
import type { LineaCarrito } from "@/lib/dominio/tipos";
import { fotoDeAccesorio } from "@/lib/config/fotos";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { cn } from "@/lib/utils";

export function Miniatura({ linea, className }: { linea: Pick<LineaCarrito, "ilustracion" | "tono"> & { nombre?: string }; className?: string }) {
  const foto = linea.nombre ? fotoDeAccesorio({ nombre: linea.nombre, ilustracion: linea.ilustracion }) : null;
  if (foto)
    return (
      <div className={cn("relative shrink-0 overflow-hidden rounded-xl border border-border bg-muted", className)}>
        <Image src={foto} alt="" fill sizes="96px" className="object-cover" />
      </div>
    );
  return (
    <div className={cn("grid shrink-0 place-items-center rounded-xl border border-border bg-gradient-to-b from-muted/30 to-primary-soft/40 reticula p-2", className)}>
      <Ilustracion id={linea.ilustracion} tono={linea.tono} className="h-full w-auto" />
    </div>
  );
}
