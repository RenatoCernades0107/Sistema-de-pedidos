import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";
import type { Producto } from "@/lib/dominio/tipos";
import { soles } from "@/lib/formato";
import { MODULOS } from "@/lib/config/modulos";
import { RUTA_A_MEDIDA } from "@/lib/config/rutas";
import { Insignia } from "@/components/ui/insignia";
import { fotoDeAccesorio } from "@/lib/config/fotos";
import { Ilustracion } from "./ilustracion";

export function rutaProducto(p: Producto) {
  if (p.tipo === "personalizable") return MODULOS.terminados && p.plantillaId ? `/personalizar/${p.plantillaId}` : RUTA_A_MEDIDA;
  if (p.tipo === "plancha" && p.materialId) return `/materiales/${p.materialId}`;
  if (p.tipo === "servicio") return "/corte-laser";
  return `/producto/${p.slug}`;
}

export function InsigniaTipo({ p }: { p: Producto }) {
  if (p.tipo === "personalizable")
    return (
      <Insignia tono="primario">
        <Sparkles /> A medida
      </Insignia>
    );
  if (p.tipo === "servicio") return <Insignia tono="primario">Servicio</Insignia>;
  if (p.tipo === "plancha") return <Insignia tono="neutro">Plancha</Insignia>;
  return p.disponibilidad === "stock" ? <Insignia tono="exito">En stock</Insignia> : <Insignia tono="aviso">Bajo pedido · {p.plazoDias} días</Insignia>;
}

export function TarjetaProducto({ p }: { p: Producto }) {
  const foto = fotoDeAccesorio(p);
  return (
    <Link
      href={rutaProducto(p)}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-float"
    >
      <div className={"relative grid aspect-[4/3] place-items-center overflow-hidden " + (foto ? "bg-muted" : "bg-gradient-to-b from-muted/40 to-primary-soft/40 reticula p-4 sm:p-6")}>
        {foto ? (
          <Image src={foto} alt={p.nombre} fill sizes="(min-width: 1024px) 25vw, 50vw" className="object-cover transition-transform duration-300 group-hover:scale-105" />
        ) : (
          <Ilustracion id={p.ilustracion} tono={p.tono} className="h-full max-h-40 w-auto transition-transform duration-300 group-hover:scale-105" />
        )}
        <div className="absolute top-3 left-3">
          <InsigniaTipo p={p} />
        </div>
        <ArrowUpRight className="absolute top-3 right-3 size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 sm:p-4">
        <h3 className="text-sm leading-snug font-medium text-balance sm:text-base">{p.nombre}</h3>
        <p className="line-clamp-2 hidden text-sm text-muted-foreground sm:block">{p.resumen}</p>
        <p className="mt-auto pt-3 text-sm">
          <span className="text-muted-foreground">{p.tipo === "estandar" && !p.variantes?.length ? "" : "Desde "}</span>
          <span className="font-semibold tabular-nums">{soles(p.precioDesde)}</span>
        </p>
      </div>
    </Link>
  );
}
