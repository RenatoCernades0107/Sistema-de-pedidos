"use client";

import Link from "next/link";
import { ChevronRight, FileQuestion, Package, Trash2, UserRound } from "lucide-react";
import { borrarHistorial, useHistorial, useHistorialListo } from "@/lib/carrito/carrito";
import { fecha, soles } from "@/lib/formato";
import { RUTA_A_MEDIDA } from "@/lib/config/rutas";
import { Insignia } from "@/components/ui/insignia";
import { BotonEnlace } from "@/components/ui/boton";
import { PASOS_COTIZACION, PASOS_PEDIDO } from "./seguimiento";

export function Cuenta() {
  const h = useHistorial();
  const listo = useHistorialListo();
  const etiqueta = (pasos: { id: string; etiqueta: string }[], id: string) => pasos.find((p) => p.id === id)?.etiqueta ?? id;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[300px_1fr]">
      <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-card">
          <span className="grid size-12 place-items-center rounded-full bg-primary-soft text-primary">
            <UserRound className="size-6" />
          </span>
          <div>
            <p className="font-semibold">Cliente Demo</p>
            <p className="text-sm text-muted-foreground">cliente.demo@example.com</p>
          </div>
          <p className="rounded-lg bg-muted/70 p-3 text-xs text-muted-foreground">
            Cuenta simulada. En producción, los clientes tendrán una autenticación propia, separada de los usuarios del sistema administrativo, y solo verán sus propios pedidos.
          </p>
        </div>
        {(h.pedidos.length > 0 || h.cotizaciones.length > 0) && (
          <button type="button" onClick={() => borrarHistorial()} className="inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-danger-soft hover:text-danger">
            <Trash2 className="size-4" /> Borrar datos de demostración
          </button>
        )}
      </aside>
      <div className="flex flex-col gap-8">
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <Package className="size-4 text-primary" /> Pedidos
          </h2>
          {!listo ? (
            <div className="h-24 animate-pulse rounded-2xl bg-muted" />
          ) : h.pedidos.length ? (
            <ul className="flex flex-col gap-2">
              {h.pedidos.map((p) => (
                <li key={p.codigo}>
                  <Link href={`/pedido/${p.codigo}`} className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-semibold">{p.codigo}</p>
                      <p className="text-sm text-muted-foreground">
                        {fecha(p.creadoEn)} · {p.lineas.length} producto{p.lineas.length > 1 ? "s" : ""}
                      </p>
                    </div>
                    <Insignia tono={p.estado === "pago-pendiente" ? "aviso" : "primario"}>{etiqueta(PASOS_PEDIDO, p.estado)}</Insignia>
                    <p className="hidden font-semibold tabular-nums sm:block">{soles(p.totales.total)}</p>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border p-6">
              <p className="text-sm text-muted-foreground">Aún no tienes pedidos de demostración.</p>
              <BotonEnlace href={RUTA_A_MEDIDA} tamano="sm">
                Diseñar un producto
              </BotonEnlace>
            </div>
          )}
        </section>
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-semibold">
            <FileQuestion className="size-4 text-primary" /> Solicitudes de cotización
          </h2>
          {!listo ? (
            <div className="h-24 animate-pulse rounded-2xl bg-muted" />
          ) : h.cotizaciones.length ? (
            <ul className="flex flex-col gap-2">
              {h.cotizaciones.map((c) => (
                <li key={c.codigo}>
                  <Link href={`/cotizacion/${c.codigo}`} className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-semibold">{c.codigo}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {fecha(c.creadaEn)} · {c.lineas.length ? `${c.lineas.length} producto${c.lineas.length > 1 ? "s" : ""}` : c.descripcion.slice(0, 60)}
                      </p>
                    </div>
                    <Insignia tono="aviso">{etiqueta(PASOS_COTIZACION, c.estado)}</Insignia>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border p-6">
              <p className="text-sm text-muted-foreground">Aún no tienes solicitudes de cotización.</p>
              <BotonEnlace href="/cotizacion" tamano="sm" variante="secundario">
                Solicitar una cotización
              </BotonEnlace>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
