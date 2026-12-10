"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowRight, FileQuestion, Loader2, Minus, Pencil, Plus, ShieldCheck, ShoppingBag, Trash2 } from "lucide-react";
import type { LineaCarrito, Proceso } from "@/lib/dominio/tipos";
import { actualizarLinea, quitarLinea, totalLineas, useCarrito, useCarritoListo } from "@/lib/carrito/carrito";
import { soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { RUTA_A_MEDIDA } from "@/lib/config/rutas";
import { BotonEnlace } from "@/components/ui/boton";
import { Insignia } from "@/components/ui/insignia";
import { SelloDemo } from "@/components/marca/demo";
import { Miniatura } from "./miniatura";
import { revalidarEnServidor } from "./revalidar";

const PROCESO: Record<Proceso, { e: string; t: "exito" | "primario" | "aviso" | "neutro" }> = {
  stock: { e: "Desde stock", t: "exito" },
  fabricacion: { e: "Fabricación a medida", t: "primario" },
  "corte-laser": { e: "Corte láser", t: "primario" },
  "revision-tecnica": { e: "Revisión técnica", t: "aviso" },
};

function Linea({ l, problemas }: { l: LineaCarrito; problemas?: string[] }) {
  return (
    <li className="flex gap-4 py-5">
      <Miniatura linea={l} className="size-20 sm:size-24" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <p className="font-medium">{l.nombre}</p>
            <ul className="text-sm text-muted-foreground">
              {l.resumen.map((r) => (
                <li key={r} className="break-words">
                  {r}
                </li>
              ))}
            </ul>
          </div>
          <div className="text-right">
            <p className="font-semibold tabular-nums">{l.precioUnitario > 0 ? soles(l.precioUnitario * l.cantidad) : "A cotizar"}</p>
            {l.cantidad > 1 && l.precioUnitario > 0 && <p className="text-xs text-muted-foreground tabular-nums">{soles(l.precioUnitario)} c/u</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Insignia tono={PROCESO[l.proceso].t}>{PROCESO[l.proceso].e}</Insignia>
          {l.precioEstimado && <Insignia tono="aviso">Precio estimado</Insignia>}
          {l.configuracion && l.tipo !== "laser-archivo" && <Insignia>Config. v{l.configuracion.plantillaVersion}</Insignia>}
          {l.archivo && <Insignia>{l.archivo.formato.toUpperCase()} adjunto</Insignia>}
        </div>
        {l.motivoRevision && <p className="text-xs text-warning">{l.motivoRevision}</p>}
        {problemas?.length ? (
          <p className="flex items-start gap-1.5 text-xs text-danger">
            <AlertTriangle className="mt-px size-3.5 shrink-0" /> {problemas.join(" ")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-9 items-center rounded-lg border border-input bg-card">
            <button type="button" className="grid h-full w-8 place-items-center disabled:opacity-30" disabled={l.cantidad <= 1} onClick={() => actualizarLinea(l.id, { cantidad: l.cantidad - 1 })} aria-label="Disminuir cantidad">
              <Minus className="size-3.5" />
            </button>
            <span className="w-9 text-center font-mono text-sm font-semibold tabular-nums">{l.cantidad}</span>
            <button type="button" className="grid h-full w-8 place-items-center" onClick={() => actualizarLinea(l.id, { cantidad: Math.min(l.cantidad + 1, 2000) })} aria-label="Aumentar cantidad">
              <Plus className="size-3.5" />
            </button>
          </div>
          {l.tipo === "laser-lote" && <span className="text-xs text-muted-foreground">{l.cantidad === 1 ? "juego" : "juegos"} de la lista</span>}
          {l.rutaEdicion && (
            <Link href={l.rutaEdicion} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary hover:bg-primary-soft">
              <Pencil className="size-3.5" /> Editar configuración
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              quitarLinea(l.id);
              toast("Producto quitado del carrito");
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-muted-foreground hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 className="size-3.5" /> Quitar
          </button>
        </div>
      </div>
    </li>
  );
}

export function Carrito() {
  const lineas = useCarrito();
  const listo = useCarritoListo();
  const router = useRouter();
  const [estado, setEstado] = useState<"idle" | "validando" | "ok" | "error">("idle");
  const [problemas, setProblemas] = useState<Record<string, string[]>>({});
  const firma = JSON.stringify(lineas.map((l) => [l.id, l.cantidad, l.configuracion?.valores]));
  const ultima = useRef("");

  // Revalida en el servidor cada vez que cambian las líneas o cantidades (con un pequeño retardo).
  useEffect(() => {
    if (!listo || !lineas.length || firma === ultima.current) return;
    const t = setTimeout(async () => {
      ultima.current = firma;
      setEstado("validando");
      try {
        const r = await revalidarEnServidor(lineas);
        const p: Record<string, string[]> = {};
        for (const x of r) {
          if (!x.valida) p[x.id] = x.problemas;
          const l = lineas.find((y) => y.id === x.id);
          if (l && x.valida && (Math.abs(x.precioUnitario - l.precioUnitario) > 0.004 || x.requiereRevision !== l.requiereRevision)) {
            actualizarLinea(x.id, { precioUnitario: x.precioUnitario, requiereRevision: x.requiereRevision, motivoRevision: x.requiereRevision ? x.problemas[0] ?? l.motivoRevision : undefined });
          }
        }
        setProblemas(p);
        setEstado("ok");
      } catch {
        setEstado("error");
      }
    }, 350);
    return () => clearTimeout(t);
  }, [firma, listo, lineas]);

  if (!listo)
    return (
      <div className="flex flex-col gap-3">
        {[0, 1].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
    );

  if (!lineas.length)
    return (
      <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed border-border py-20 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">
          <ShoppingBag className="size-6" />
        </span>
        <div>
          <p className="text-lg font-semibold">Tu carrito está vacío</p>
          <p className="text-muted-foreground">Diseña un producto a medida o explora el catálogo.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <BotonEnlace href={RUTA_A_MEDIDA}>Diseñar a medida</BotonEnlace>
          <BotonEnlace href="/catalogo" variante="secundario">
            Ver catálogo
          </BotonEnlace>
        </div>
      </div>
    );

  const compra = lineas.filter((l) => !l.requiereRevision);
  const cotizar = lineas.filter((l) => l.requiereRevision);
  const subtotal = totalLineas(compra);
  const bloqueado = compra.some((l) => problemas[l.id]?.length) || estado === "validando";

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
      <div className="flex flex-col gap-8">
        {compra.length > 0 && (
          <section aria-labelledby="t-compra">
            <h2 id="t-compra" className="flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag className="size-4 text-primary" /> Compra directa <span className="font-normal text-muted-foreground">· {compra.length} producto{compra.length > 1 ? "s" : ""}</span>
            </h2>
            <ul className="divide-y divide-border">
              {compra.map((l) => (
                <Linea key={l.id} l={l} problemas={problemas[l.id]} />
              ))}
            </ul>
          </section>
        )}
        {cotizar.length > 0 && (
          <section aria-labelledby="t-cot" className="rounded-2xl border border-warning/30 bg-warning-soft/40 p-4 sm:p-5">
            <h2 id="t-cot" className="flex items-center gap-2 text-sm font-semibold">
              <FileQuestion className="size-4 text-warning" /> Requieren cotización
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Estos productos necesitan revisión técnica o un precio especial. No se cobran automáticamente: te enviaremos una cotización.</p>
            <ul className="divide-y divide-border">
              {cotizar.map((l) => (
                <Linea key={l.id} l={l} problemas={problemas[l.id]} />
              ))}
            </ul>
            <BotonEnlace href="/cotizacion?origen=carrito" variante="secundario" className="w-full sm:w-auto">
              <FileQuestion /> Solicitar cotización de {cotizar.length > 1 ? `estos ${cotizar.length} productos` : "este producto"}
            </BotonEnlace>
          </section>
        )}
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="font-semibold">Resumen</h2>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Subtotal ({compra.reduce((s, l) => s + l.cantidad, 0)} u.)</dt>
            <dd className="text-right tabular-nums">{soles(subtotal)}</dd>
            <dt className="text-muted-foreground">Envío</dt>
            <dd className="text-right text-muted-foreground">En el siguiente paso</dd>
            {cotizar.length > 0 && (
              <>
                <dt className="text-muted-foreground">Para cotizar</dt>
                <dd className="text-right text-muted-foreground">{cotizar.length} producto{cotizar.length > 1 ? "s" : ""}</dd>
              </>
            )}
          </dl>
          <div className="flex items-end justify-between border-t border-border pt-4">
            <div>
              <p className="text-xs text-muted-foreground">Total compra directa · IGV incl.</p>
              <p className="text-2xl font-semibold tabular-nums">{soles(subtotal)}</p>
            </div>
            <SelloDemo />
          </div>
          <button
            type="button"
            disabled={!compra.length || bloqueado}
            onClick={() => router.push("/checkout")}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            Continuar con la compra <ArrowRight className="size-4" />
          </button>
          <p className={cn("flex items-center gap-2 text-xs", estado === "error" ? "text-danger" : "text-muted-foreground")} aria-live="polite">
            {estado === "validando" ? (
              <>
                <Loader2 className="size-3.5 animate-spin" /> Verificando precios y disponibilidad en el servidor…
              </>
            ) : estado === "error" ? (
              <>
                <AlertTriangle className="size-3.5" /> No se pudo verificar el carrito. Reintenta en un momento.
              </>
            ) : (
              <>
                <ShieldCheck className="size-3.5 text-success" /> Precios y restricciones verificados por el servidor (demo)
              </>
            )}
          </p>
          <p className="text-xs text-muted-foreground">Agregar al carrito no reserva stock. La disponibilidad se confirma al finalizar la compra.</p>
        </div>
      </aside>
    </div>
  );
}
