"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Ban, Minus, PackageCheck, Plus, ScanLine, ShoppingBag, Timer } from "lucide-react";
import type { Material, VariantePlancha } from "@/lib/dominio/tipos";
import { agregarLinea, nuevoId } from "@/lib/carrito/carrito";
import { soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Boton } from "@/components/ui/boton";
import { SelloDemo } from "@/components/marca/demo";
import { ControlChips, ControlColor } from "@/components/configurador/controles";

const fmt = (e: number) => `${String(e).replace(".", ",")} mm`;

export function ComprarPlancha({ material, variantes }: { material: Material; variantes: VariantePlancha[] }) {
  const router = useRouter();
  const [espesor, setEspesor] = useState(material.espesores.includes(3) ? 3 : material.espesores[0]);
  const coloresEsp = material.colores.filter((c) => !c.espesores || c.espesores.includes(espesor));
  const [colorId, setColorId] = useState(coloresEsp[0].id);
  const color = coloresEsp.find((c) => c.id === colorId) ?? coloresEsp[0];
  const [formatoElegido, setFormatoId] = useState(material.formatos[0].id);
  const [cantidad, setCantidad] = useState(1);
  // Solo los formatos en que se vende este espesor y color; si el elegido no está, el primero que sí.
  const formatosOk = material.formatos.filter((f) =>
    variantes.some((x) => x.espesorMm === espesor && x.colorId === color.id && x.formatoId === f.id),
  );
  const formato = formatosOk.find((f) => f.id === formatoElegido) ?? formatosOk[0] ?? material.formatos[0];
  const formatoId = formato.id;
  const v = variantes.find((x) => x.espesorMm === espesor && x.colorId === color.id && x.formatoId === formatoId);
  const enStock = !!v && v.stock >= cantidad;

  function agregar() {
    if (!v) return;
    agregarLinea({
      id: nuevoId(),
      tipo: "plancha",
      productoId: `plancha-${material.id}`,
      varianteId: v.sku,
      nombre: `Plancha de ${material.nombre.toLowerCase()}`,
      resumen: [`${fmt(espesor)} · ${color.nombre}`, `Formato ${formato.anchoMm / 10} × ${formato.largoMm / 10} cm`],
      proceso: enStock ? "stock" : "fabricacion",
      cantidad,
      precioUnitario: v.precio,
      precioEstimado: false,
      requiereRevision: false,
      plazoDias: enStock ? 1 : 7,
      tono: color.hex,
      ilustracion: "planchas",
      creadaEn: new Date().toISOString(),
    });
    toast.success("Plancha agregada al carrito", { action: { label: "Ver carrito", onClick: () => router.push("/carrito") } });
  }

  const laserOk = material.laser.compatible && material.laser.espesores.includes(espesor);
  const qLaser = new URLSearchParams({ material: material.id, espesor: String(espesor), color: color.id });

  return (
    <div className="flex flex-col gap-6">
      <ControlChips etiqueta="Espesor" valor={String(espesor)} opciones={material.espesores.map((e) => ({ valor: String(e), etiqueta: fmt(e) }))} alCambiar={(x) => {
        const e = Number(x);
        setEspesor(e);
        if (!material.colores.find((c) => c.id === colorId && (!c.espesores || c.espesores.includes(e)))) setColorId(material.colores.find((c) => !c.espesores || c.espesores.includes(e))!.id);
      }} />
      <ControlColor
        etiqueta="Color"
        valor={color.id}
        opciones={material.colores.map((c) => ({ valor: c.id, etiqueta: c.nombre, muestra: c.hex, acabado: c.acabado, deshabilitada: c.espesores && !c.espesores.includes(espesor) ? `Solo en ${c.espesores.map(fmt).join(", ")}` : undefined }))}
        alCambiar={setColorId}
      />
      {formatosOk.length > 1 ? (
        <ControlChips etiqueta="Formato" valor={formatoId} opciones={formatosOk.map((f) => ({ valor: f.id, etiqueta: `${f.anchoMm / 10} × ${f.largoMm / 10} cm` }))} alCambiar={setFormatoId} />
      ) : (
        <p className="text-sm">
          <span className="font-medium">Formato:</span> <span className="text-muted-foreground">{formato.anchoMm / 10} × {formato.largoMm / 10} cm</span>
        </p>
      )}

      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Precio por plancha · IGV incluido</p>
            <p className="text-3xl font-semibold tabular-nums">{v ? soles(v.precio) : "—"}</p>
          </div>
          <SelloDemo />
        </div>
        <p className={cn("flex items-center gap-2 text-sm", enStock ? "text-success" : "text-warning")}>
          {enStock ? <PackageCheck className="size-4" /> : <Timer className="size-4" />}
          {!v
            ? "Combinación no disponible"
            : v.disponibilidad
              ? v.disponibilidad === "stock"
                ? "En stock"
                : v.disponibilidad === "pocas" && enStock
                  ? "Últimas planchas en stock"
                  : v.disponibilidad === "desconocida"
                    ? "Confirmamos el stock al procesar tu pedido"
                    : "Sin stock suficiente: reposición en ~7 días hábiles"
              : enStock
                ? `${v.stock} planchas en stock (demo)`
                : "Sin stock suficiente: reposición en ~7 días hábiles"}
        </p>
        <div className="flex items-center gap-3">
          <div className="flex h-12 items-center rounded-xl border border-input bg-card">
            <button type="button" className="grid h-full w-10 place-items-center disabled:opacity-30" onClick={() => setCantidad((c) => Math.max(1, c - 1))} disabled={cantidad <= 1} aria-label="Disminuir cantidad">
              <Minus className="size-4" />
            </button>
            <span className="w-10 text-center font-mono font-semibold tabular-nums">{cantidad}</span>
            <button type="button" className="grid h-full w-10 place-items-center" onClick={() => setCantidad((c) => Math.min(200, c + 1))} aria-label="Aumentar cantidad">
              <Plus className="size-4" />
            </button>
          </div>
          <Boton tamano="lg" className="flex-1" onClick={agregar} disabled={!v}>
            <ShoppingBag /> Agregar · {v ? soles(v.precio * cantidad) : "—"}
          </Boton>
        </div>
      </div>

      {laserOk ? (
        <Link href={`/corte-laser/figuras?${qLaser}`} className="flex items-center gap-3 rounded-xl border border-dashed border-primary/40 bg-primary-soft/40 p-4 text-sm transition-colors hover:bg-primary-soft">
          <ScanLine className="size-5 shrink-0 text-primary" />
          <span>
            <b className="font-medium">¿Necesitas piezas a medida?</b>{" "}
            <span className="text-muted-foreground">
              Corta {material.nombre.toLowerCase()} {fmt(espesor)} {color.nombre.toLowerCase()} con láser, sin comprar la plancha completa.
            </span>
          </span>
        </Link>
      ) : (
        <p className="flex items-start gap-3 rounded-xl bg-muted/70 p-4 text-sm text-muted-foreground">
          <Ban className="mt-0.5 size-4 shrink-0" />
          {material.laser.nota ?? `El corte láser no está disponible en ${fmt(espesor)}.`} Por ahora no ofrecemos corte manual en la tienda online.
        </p>
      )}
    </div>
  );
}
