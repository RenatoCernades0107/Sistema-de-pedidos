"use client";

import Link from "next/link";
import { CircleCheckBig, ExternalLink, FlaskConical, Landmark } from "lucide-react";
import { useHistorial, useHistorialListo } from "@/lib/carrito/carrito";
import { fecha, soles } from "@/lib/formato";
import { BotonEnlace } from "@/components/ui/boton";
import { Miniatura } from "./miniatura";
import { PASOS_COTIZACION, PASOS_PEDIDO, Seguimiento } from "./seguimiento";

function AvisoDemo({ texto }: { texto: string }) {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-brand/50 bg-brand-soft px-4 py-3 text-sm text-brand-foreground">
      <FlaskConical className="mt-0.5 size-4 shrink-0" /> {texto}
    </p>
  );
}

function NoEncontrado({ tipo }: { tipo: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-border py-16 text-center">
      <p className="font-semibold">No encontramos {tipo} en este navegador.</p>
      <p className="max-w-md text-sm text-muted-foreground">En la demo, los pedidos y cotizaciones se guardan solo en tu navegador. En producción los verás en tu cuenta desde cualquier dispositivo.</p>
      <BotonEnlace href="/cuenta" variante="secundario">
        Ir a mi cuenta
      </BotonEnlace>
    </div>
  );
}

export function DetallePedido({ codigo }: { codigo: string }) {
  const h = useHistorial();
  const listo = useHistorialListo();
  if (!listo) return <div className="h-80 animate-pulse rounded-2xl bg-muted" />;
  const p = h.pedidos.find((x) => x.codigo === codigo);
  if (!p) return <NoEncontrado tipo="este pedido" />;
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_340px]">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-success/30 bg-success-soft/60 p-6">
          <CircleCheckBig className="size-8 text-success" />
          <h1 className="text-2xl font-semibold tracking-tight">¡Gracias, {p.cliente.nombre.split(" ")[0]}! Tu pedido fue registrado.</h1>
          <p className="text-muted-foreground">
            Código <b className="font-mono text-foreground">{p.codigo}</b> · {fecha(p.creadoEn)}
            {p.referencia ? <> · cotización {p.referencia}</> : " · canal e-commerce"}
          </p>
          {p.seguimientoUrl && (
            <a href={p.seguimientoUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
              Ver el estado de tu pedido <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
        {p.demo && <AvisoDemo texto="Pedido de demostración: no se generó un pedido real, no se realizó ningún cobro y no se envió ningún trabajo a fabricación." />}
        {!p.demo && (
          <section className="rounded-2xl border border-border bg-card p-5 text-sm shadow-card">
            <h2 className="mb-2 flex items-center gap-2 font-semibold">
              <Landmark className="size-4 text-primary" /> Siguiente paso: la transferencia
            </h2>
            <p className="text-muted-foreground">
              Te escribiremos por WhatsApp o a <b className="text-foreground">{p.cliente.email}</b> con los datos de la cuenta
              {p.entrega.tipo === "envio" ? " y el costo del envío" : ""}. Usa el código <b className="font-mono text-foreground">{p.codigo}</b> como
              referencia. Empezamos a fabricar cuando confirmamos el pago.
            </p>
          </section>
        )}
        {p.demo && p.pago === "transferencia" && (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
            <h2 className="mb-3 flex items-center gap-2 font-semibold">
              <Landmark className="size-4 text-primary" /> Datos para la transferencia (ficticios)
            </h2>
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Banco</dt>
                <dd className="font-medium">Banco Demo</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Cuenta corriente (PEN)</dt>
                <dd className="font-mono font-medium">000-0000000-0-00</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Monto</dt>
                <dd className="font-medium">{soles(p.totales.total)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Referencia</dt>
                <dd className="font-mono font-medium">{p.codigo}</dd>
              </div>
            </dl>
          </section>
        )}
        <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="mb-2 font-semibold">Productos</h2>
          <ul className="divide-y divide-border">
            {p.lineas.map((l) => (
              <li key={l.id} className="flex gap-3 py-3">
                <Miniatura linea={l} className="size-14 p-1" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{l.nombre}</p>
                  {l.resumen.map((r) => (
                    <p key={r} className="text-muted-foreground">
                      {r}
                    </p>
                  ))}
                  {l.configuracion && <p className="font-mono text-[11px] text-muted-foreground">Plantilla {l.configuracion.plantillaId} v{l.configuracion.plantillaVersion} · reglas {l.configuracion.reglasPrecioVersion}</p>}
                </div>
                <div className="text-right text-sm">
                  <p className="font-medium tabular-nums">{soles(l.precioUnitario * l.cantidad)}</p>
                  <p className="text-xs text-muted-foreground">× {l.cantidad}</p>
                </div>
              </li>
            ))}
          </ul>
          <dl className="mt-2 grid grid-cols-2 gap-y-1 border-t border-border pt-3 text-sm">
            <dt className="text-muted-foreground">Envío</dt>
            <dd className="text-right tabular-nums">{p.totales.envio ? soles(p.totales.envio) : !p.demo && p.entrega.tipo === "envio" ? "Por coordinar" : "Gratis"}</dd>
            <dt className="text-muted-foreground">Valor de venta</dt>
            <dd className="text-right tabular-nums">{soles(p.totales.baseImponible)}</dd>
            <dt className="text-muted-foreground">IGV</dt>
            <dd className="text-right tabular-nums">{soles(p.totales.igv)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold tabular-nums">{soles(p.totales.total)}</dd>
          </dl>
        </section>
      </div>
      <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="mb-4 font-semibold">Seguimiento</h2>
          <Seguimiento pasos={PASOS_PEDIDO.filter((x) => p.pago === "transferencia" || x.id !== "pago-pendiente").filter((x) => p.entrega.tipo === "envio" || x.id !== "en-camino")} eventos={p.seguimiento} />
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 text-sm shadow-card">
          <h2 className="mb-2 font-semibold">Entrega y comprobante</h2>
          <p className="text-muted-foreground">{p.entrega.tipo === "recojo" ? `Recojo en ${p.entrega.tienda}` : `${p.entrega.direccion}, ${p.entrega.distrito}, ${p.entrega.provincia}`}</p>
          <p className="mt-1 text-muted-foreground">
            {p.comprobante === "factura" ? `Factura · RUC ${p.cliente.numeroDocumento}` : `Boleta · ${p.cliente.tipoDocumento} ${p.cliente.numeroDocumento}`}
          </p>
        </div>
        <div className="flex gap-2">
          <BotonEnlace href="/cuenta" variante="secundario" className="flex-1">
            Mis pedidos
          </BotonEnlace>
          <BotonEnlace href="/" className="flex-1">
            Seguir comprando
          </BotonEnlace>
        </div>
      </aside>
    </div>
  );
}

export function DetalleCotizacion({ codigo }: { codigo: string }) {
  const h = useHistorial();
  const listo = useHistorialListo();
  if (!listo) return <div className="h-80 animate-pulse rounded-2xl bg-muted" />;
  const c = h.cotizaciones.find((x) => x.codigo === codigo);
  if (!c) return <NoEncontrado tipo="esta solicitud" />;
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_340px]">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-primary/30 bg-primary-soft/60 p-6">
          <CircleCheckBig className="size-8 text-primary" />
          <h1 className="text-2xl font-semibold tracking-tight">Recibimos tu solicitud de cotización</h1>
          <p className="text-muted-foreground">
            Código <b className="font-mono text-foreground">{c.codigo}</b> · {fecha(c.creadaEn)}. Un asesor revisará tu proyecto y te responderá a <b className="text-foreground">{c.cliente.email}</b>.
          </p>
        </div>
        {c.demo ? (
          <AvisoDemo texto="Solicitud de demostración: no se envió a ventas ni se subieron archivos. En producción aparecerá en el sistema administrativo para su revisión técnica." />
        ) : (
          c.adjuntos.length > 0 && (
            <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-card">
              {c.codigo.startsWith("PRY-")
                ? `Recibimos ${c.adjuntos.length === 1 ? "tu archivo" : `tus ${c.adjuntos.length} archivos`}: ${c.adjuntos.map((x) => x.nombre).join(", ")}.`
                : "Tus archivos no se suben desde la web: te los pediremos por WhatsApp o correo para revisarlos."}
            </p>
          )
        )}
        <section className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="mb-2 font-semibold">Detalle de la solicitud</h2>
          {c.descripcion && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{c.descripcion}</p>}
          {c.lineas.length > 0 && (
            <ul className="mt-2 divide-y divide-border">
              {c.lineas.map((l) => (
                <li key={l.id} className="flex gap-3 py-3">
                  <Miniatura linea={l} className="size-14 p-1" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">
                      {l.nombre} <span className="text-muted-foreground">× {l.cantidad}</span>
                    </p>
                    {l.resumen.map((r) => (
                      <p key={r} className="text-muted-foreground">
                        {r}
                      </p>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {c.adjuntos.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              Adjuntos: {c.adjuntos.map((a) => a.nombre).join(", ")}
            </p>
          )}
        </section>
      </div>
      <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="mb-4 font-semibold">Estado</h2>
          <Seguimiento pasos={PASOS_COTIZACION} eventos={c.seguimiento} />
        </div>
        <div className="flex gap-2">
          <BotonEnlace href="/cuenta" variante="secundario" className="flex-1">
            Mis solicitudes
          </BotonEnlace>
          <BotonEnlace href="/" className="flex-1">
            Volver al inicio
          </BotonEnlace>
        </div>
        <Link href="/contacto" className="text-center text-sm text-primary hover:underline">
          ¿Es urgente? Contáctanos
        </Link>
      </aside>
    </div>
  );
}
