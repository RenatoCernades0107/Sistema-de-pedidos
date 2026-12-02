"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Minus, PackageCheck, Plus, ShoppingBag, Timer } from "lucide-react";
import type { Producto } from "@/lib/dominio/tipos";
import { agregarLinea, nuevoId } from "@/lib/carrito/carrito";
import { soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Boton } from "@/components/ui/boton";
import { SelloDemo } from "@/components/marca/demo";

export function ComprarEstandar({ producto }: { producto: Producto }) {
  const router = useRouter();
  const variantes = producto.variantes ?? [];
  const [vid, setVid] = useState(variantes.find((v) => v.stock > 0)?.id ?? variantes[0]?.id);
  const [cantidad, setCantidad] = useState(1);
  const v = variantes.find((x) => x.id === vid)!;
  const enStock = producto.disponibilidad === "stock" && v.stock >= cantidad;
  const plazo = enStock ? producto.plazoDias : Math.max(producto.plazoDias, 5);

  function agregar() {
    agregarLinea({
      id: nuevoId(),
      tipo: "estandar",
      productoId: producto.id,
      varianteId: v.id,
      nombre: producto.nombre,
      resumen: [v.etiqueta, enStock ? "Entrega desde stock" : `Fabricación bajo pedido (${plazo} días hábiles)`],
      proceso: enStock ? "stock" : "fabricacion",
      cantidad,
      precioUnitario: v.precio,
      precioEstimado: false,
      requiereRevision: false,
      plazoDias: plazo,
      tono: producto.tono,
      ilustracion: producto.ilustracion,
      creadaEn: new Date().toISOString(),
    });
    toast.success(`${producto.nombre} agregado al carrito`, { action: { label: "Ver carrito", onClick: () => router.push("/carrito") } });
  }

  return (
    <div className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Presentación</legend>
        <div className="grid gap-2">
          {variantes.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={x.id === vid}
              onClick={() => setVid(x.id)}
              className={cn("flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-all hover:border-primary/50", x.id === vid ? "border-primary ring-2 ring-primary/20" : "border-border")}
            >
              <span className="flex flex-col">
                <span className="text-sm font-medium">{x.etiqueta}</span>
                <span className={cn("text-xs", x.stock > 0 ? "text-success" : "text-warning")}>
                  {producto.disponibilidad === "bajo-pedido" ? "Fabricación bajo pedido" : x.stock > 0 ? (x.stock < 5 ? `Últimas ${x.stock} unidades` : "En stock") : "Agotado · disponible bajo pedido"}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{soles(x.precio)}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex items-center gap-3">
        <div className="flex h-12 items-center rounded-xl border border-input bg-card">
          <button type="button" className="grid h-full w-10 place-items-center disabled:opacity-30" onClick={() => setCantidad((c) => Math.max(1, c - 1))} disabled={cantidad <= 1} aria-label="Disminuir cantidad">
            <Minus className="size-4" />
          </button>
          <span className="w-10 text-center font-mono font-semibold tabular-nums" aria-live="polite">
            {cantidad}
          </span>
          <button type="button" className="grid h-full w-10 place-items-center" onClick={() => setCantidad((c) => Math.min(999, c + 1))} aria-label="Aumentar cantidad">
            <Plus className="size-4" />
          </button>
        </div>
        <Boton tamano="lg" className="flex-1" onClick={agregar}>
          <ShoppingBag /> Agregar · {soles(v.precio * cantidad)}
        </Boton>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/70 px-4 py-3 text-sm">
        <span className="flex items-center gap-2">
          {enStock ? <PackageCheck className="size-4 text-success" /> : <Timer className="size-4 text-warning" />}
          {enStock ? `Listo para despacho en ${plazo} día hábil` : `Fabricación en ${plazo} días hábiles`}
        </span>
        <SelloDemo texto="Stock demo" />
      </div>
    </div>
  );
}
