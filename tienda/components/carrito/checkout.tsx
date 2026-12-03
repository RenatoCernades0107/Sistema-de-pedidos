"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Building2, CreditCard, Landmark, Loader2, Lock, MapPin, Store, Truck, UserRound } from "lucide-react";
import type { Comprobante, DatosCliente, Entrega, MetodoPago, Pedido } from "@/lib/dominio/tipos";
import { guardarPedido, nuevoId, quitarLineas, totalLineas, useCarrito, useCarritoListo } from "@/lib/carrito/carrito";
import { soles } from "@/lib/formato";
import { validarDocumento } from "@/lib/validaciones";
import { PEDIDOS_REALES } from "@/lib/config/modulos";
import { cn } from "@/lib/utils";
import { Boton, BotonEnlace } from "@/components/ui/boton";
import { Campo, Entrada, Selector, AreaTexto } from "@/components/ui/campos";
import { SelloDemo } from "@/components/marca/demo";
import { Miniatura } from "./miniatura";

const TIENDAS = PEDIDOS_REALES ? ["Tienda Plexiacril (te confirmamos la dirección)"] : ["Tienda principal (demo)", "Punto de recojo norte (demo)"];

const CLIENTE_DEMO: DatosCliente = { nombre: "Cliente Demo", email: "cliente.demo@example.com", telefono: "999 999 999", tipoDocumento: "DNI", numeroDocumento: "12345678" };

function Seccion({ n, titulo, icono: Icono, children }: { n: number; titulo: string; icono: typeof UserRound; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6" aria-labelledby={`paso-${n}`}>
      <h2 id={`paso-${n}`} className="mb-5 flex items-center gap-3 font-semibold">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs text-white">{n}</span>
        <Icono className="size-4 text-muted-foreground" /> {titulo}
      </h2>
      {children}
    </section>
  );
}

function Opcion({ sel, onClick, icono: Icono, titulo, texto, deshabilitada }: { sel: boolean; onClick: () => void; icono: typeof Store; titulo: string; texto: string; deshabilitada?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={sel}
      disabled={deshabilitada}
      onClick={onClick}
      className={cn("flex flex-1 items-start gap-3 rounded-xl border p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50", sel ? "border-primary bg-primary-soft/50 ring-2 ring-primary/20" : "border-border hover:border-primary/40")}
    >
      <Icono className={cn("mt-0.5 size-5 shrink-0", sel ? "text-primary" : "text-muted-foreground")} />
      <span>
        <span className="block text-sm font-medium">{titulo}</span>
        <span className="block text-xs text-muted-foreground">{texto}</span>
      </span>
    </button>
  );
}

export function costoEnvioEstimado(e: Entrega) {
  // Con pedidos reales el envío se cotiza aparte (agencia, zona): no entra al total.
  if (e.tipo === "recojo" || PEDIDOS_REALES) return 0;
  return /lima|callao/i.test(e.provincia) ? 15 : 35;
}

export function Checkout() {
  const router = useRouter();
  const lineas = useCarrito();
  const listo = useCarritoListo();
  const compra = lineas.filter((l) => !l.requiereRevision);
  const [clave] = useState(() => nuevoId());
  const [enviando, setEnviando] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [cuenta, setCuenta] = useState<"invitado" | "demo">("invitado");
  const [cliente, setCliente] = useState<DatosCliente>({ nombre: "", email: "", telefono: "", tipoDocumento: "DNI", numeroDocumento: "" });
  const [comprobante, setComprobante] = useState<Comprobante>("boleta");
  const [tipoEntrega, setTipoEntrega] = useState<"recojo" | "envio">("envio");
  const [dir, setDir] = useState({ direccion: "", distrito: "", provincia: "Lima", referencia: "" });
  const [tienda, setTienda] = useState(TIENDAS[0]);
  const [pago, setPago] = useState<MetodoPago>("transferencia");
  const [notas, setNotas] = useState("");

  const entrega: Entrega = tipoEntrega === "recojo" ? { tipo: "recojo", tienda } : { tipo: "envio", ...dir };
  const subtotal = totalLineas(compra);
  const envio = costoEnvioEstimado(entrega);
  const total = subtotal + envio;
  const set = (c: Partial<DatosCliente>) => setCliente((x) => ({ ...x, ...c }));

  function validarTodo() {
    const e: Record<string, string> = {};
    if (cliente.nombre.trim().length < 3) e.nombre = "Ingresa tu nombre completo.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cliente.email)) e.email = "Ingresa un correo válido.";
    if (!/^[+\d\s-]{7,20}$/.test(cliente.telefono)) e.telefono = "Ingresa un teléfono válido.";
    const doc = validarDocumento(cliente.tipoDocumento, cliente.numeroDocumento);
    if (doc) e.numeroDocumento = doc;
    if (comprobante === "factura") {
      if (cliente.tipoDocumento !== "RUC") e.numeroDocumento = "Para factura se necesita RUC.";
      if (!cliente.razonSocial?.trim()) e.razonSocial = "Ingresa la razón social.";
    }
    if (tipoEntrega === "envio") {
      if (dir.direccion.trim().length < 5) e.direccion = "Ingresa la dirección de entrega.";
      if (dir.distrito.trim().length < 2) e.distrito = "Ingresa el distrito.";
      if (dir.provincia.trim().length < 2) e.provincia = "Ingresa la provincia.";
    }
    setErrores(e);
    return Object.keys(e).length === 0;
  }

  async function confirmar() {
    if (!validarTodo()) {
      toast.error("Revisa los datos marcados.");
      return;
    }
    setEnviando(true);
    try {
      const r = await fetch("/api/pedidos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claveIdempotencia: clave, cliente: { ...cliente, razonSocial: comprobante === "factura" ? cliente.razonSocial : undefined }, comprobante, entrega, pago, lineas: compra, notas: notas || undefined }),
      });
      const j = (await r.json()) as { ok: true; dato: Pedido } | { ok: false; error: string; detalles?: string[] };
      if (!j.ok) {
        toast.error(j.error, { description: j.detalles?.slice(0, 3).join(" · ") });
        return;
      }
      const p = j.dato;
      if (Math.abs(p.totales.total - total) > 0.01) toast.info("El servidor actualizó los precios antes de confirmar.", { description: `Total confirmado: ${soles(p.totales.total)}` });
      guardarPedido(p);
      quitarLineas(compra.map((l) => l.id));
      router.push(`/pedido/${p.codigo}`);
    } catch {
      toast.error("No se pudo conectar. Tu pedido no se registró; intenta otra vez.");
    } finally {
      setEnviando(false);
    }
  }

  if (!listo) return <div className="h-96 animate-pulse rounded-2xl bg-muted" />;
  if (!compra.length)
    return (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-border py-16 text-center">
        <p className="font-semibold">No hay productos para compra directa.</p>
        <p className="text-sm text-muted-foreground">Los productos que requieren revisión se solicitan como cotización.</p>
        <BotonEnlace href="/carrito" variante="secundario">
          Volver al carrito
        </BotonEnlace>
      </div>
    );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]">
      <div className="flex flex-col gap-5">
        <Seccion n={1} titulo="Tus datos" icono={UserRound}>
          <div className={cn("mb-5 flex flex-col gap-2 sm:flex-row", PEDIDOS_REALES && "hidden")}>
            <Opcion sel={cuenta === "invitado"} onClick={() => setCuenta("invitado")} icono={UserRound} titulo="Comprar como invitado" texto="Sin crear una cuenta" />
            <Opcion
              sel={cuenta === "demo"}
              onClick={() => {
                setCuenta("demo");
                setCliente(CLIENTE_DEMO);
              }}
              icono={Lock}
              titulo="Usar cuenta demo"
              texto="Simula un cliente registrado"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo etiqueta="Nombre completo" htmlFor="nombre" error={errores.nombre} className="sm:col-span-2">
              <Entrada id="nombre" autoComplete="name" value={cliente.nombre} onChange={(e) => set({ nombre: e.target.value })} aria-invalid={!!errores.nombre} />
            </Campo>
            <Campo etiqueta="Correo electrónico" htmlFor="email" error={errores.email}>
              <Entrada id="email" type="email" autoComplete="email" value={cliente.email} onChange={(e) => set({ email: e.target.value })} aria-invalid={!!errores.email} />
            </Campo>
            <Campo etiqueta="Teléfono / WhatsApp" htmlFor="tel" error={errores.telefono}>
              <Entrada id="tel" type="tel" autoComplete="tel" value={cliente.telefono} onChange={(e) => set({ telefono: e.target.value })} aria-invalid={!!errores.telefono} />
            </Campo>
          </div>
        </Seccion>

        <Seccion n={2} titulo="Comprobante" icono={Building2}>
          <div className="mb-5 flex flex-col gap-2 sm:flex-row">
            <Opcion sel={comprobante === "boleta"} onClick={() => setComprobante("boleta")} icono={UserRound} titulo="Boleta" texto="Con DNI o carné de extranjería" />
            <Opcion
              sel={comprobante === "factura"}
              onClick={() => {
                setComprobante("factura");
                set({ tipoDocumento: "RUC" });
              }}
              icono={Building2}
              titulo="Factura"
              texto="Con RUC y razón social"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
            <Campo etiqueta="Documento" htmlFor="tdoc">
              <Selector id="tdoc" value={cliente.tipoDocumento} onChange={(e) => set({ tipoDocumento: e.target.value as DatosCliente["tipoDocumento"] })} disabled={comprobante === "factura"}>
                <option value="DNI">DNI</option>
                <option value="CE">Carné de extranjería</option>
                <option value="RUC">RUC</option>
              </Selector>
            </Campo>
            <Campo etiqueta="Número" htmlFor="ndoc" error={errores.numeroDocumento} ayuda={cliente.tipoDocumento === "RUC" && !PEDIDOS_REALES ? "Prueba con 20100070970 (RUC de ejemplo válido)" : undefined}>
              <Entrada id="ndoc" inputMode="numeric" value={cliente.numeroDocumento} onChange={(e) => set({ numeroDocumento: e.target.value.trim() })} aria-invalid={!!errores.numeroDocumento} />
            </Campo>
            {comprobante === "factura" && (
              <Campo etiqueta="Razón social" htmlFor="rs" error={errores.razonSocial} className="sm:col-span-2">
                <Entrada id="rs" value={cliente.razonSocial ?? ""} onChange={(e) => set({ razonSocial: e.target.value })} aria-invalid={!!errores.razonSocial} />
              </Campo>
            )}
          </div>
        </Seccion>

        <Seccion n={3} titulo="Entrega" icono={Truck}>
          <div className="mb-5 flex flex-col gap-2 sm:flex-row">
            <Opcion sel={tipoEntrega === "envio"} onClick={() => setTipoEntrega("envio")} icono={Truck} titulo="Envío a domicilio" texto={PEDIDOS_REALES ? "Lima y Callao a domicilio · provincias por agencia · costo por coordinar" : "Lima y Callao S/ 15 · provincias S/ 35 (demo)"} />
            <Opcion sel={tipoEntrega === "recojo"} onClick={() => setTipoEntrega("recojo")} icono={Store} titulo="Recojo en tienda" texto="Gratis" />
          </div>
          {tipoEntrega === "envio" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Campo etiqueta="Dirección" htmlFor="dir" error={errores.direccion} className="sm:col-span-2">
                <Entrada id="dir" autoComplete="street-address" value={dir.direccion} onChange={(e) => setDir((d) => ({ ...d, direccion: e.target.value }))} aria-invalid={!!errores.direccion} />
              </Campo>
              <Campo etiqueta="Distrito" htmlFor="dist" error={errores.distrito}>
                <Entrada id="dist" value={dir.distrito} onChange={(e) => setDir((d) => ({ ...d, distrito: e.target.value }))} aria-invalid={!!errores.distrito} />
              </Campo>
              <Campo etiqueta="Provincia" htmlFor="prov" error={errores.provincia}>
                <Entrada id="prov" value={dir.provincia} onChange={(e) => setDir((d) => ({ ...d, provincia: e.target.value }))} aria-invalid={!!errores.provincia} />
              </Campo>
              <Campo etiqueta="Referencia" htmlFor="ref" opcional className="sm:col-span-2">
                <Entrada id="ref" value={dir.referencia} onChange={(e) => setDir((d) => ({ ...d, referencia: e.target.value }))} />
              </Campo>
            </div>
          ) : (
            <Campo etiqueta="Punto de recojo" htmlFor="tienda">
              <Selector id="tienda" value={tienda} onChange={(e) => setTienda(e.target.value)}>
                {TIENDAS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Selector>
            </Campo>
          )}
          <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
            <MapPin className="size-3.5" />{" "}
            {PEDIDOS_REALES ? "Te escribimos para coordinar el envío y su costo antes de despacharlo." : "Las tarifas y zonas de envío son de demostración."}
          </p>
        </Seccion>

        <Seccion n={4} titulo="Pago" icono={CreditCard}>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Opcion sel={pago === "transferencia"} onClick={() => setPago("transferencia")} icono={Landmark} titulo="Transferencia bancaria" texto="Te mostraremos los datos al confirmar" />
            {!PEDIDOS_REALES && (
              <Opcion sel={pago === "pasarela"} onClick={() => setPago("pasarela")} icono={CreditCard} titulo="Tarjeta / billetera digital" texto="Pasarela por definir · en la demo se simula" />
            )}
          </div>
          {pago === "pasarela" && (
            <p className="mt-4 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary">
              Demo: no se solicitarán datos de tarjeta. La pasarela de pago (por definir según requisitos comerciales) se integrará en una fase posterior, con confirmación validada por el servidor.
            </p>
          )}
          <Campo etiqueta="Notas para el pedido" htmlFor="notas" opcional className="mt-4">
            <AreaTexto id="notas" value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} placeholder="Horario de entrega, indicaciones…" />
          </Campo>
        </Seccion>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card">
          <h2 className="font-semibold">Tu pedido</h2>
          <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto">
            {compra.map((l) => (
              <li key={l.id} className="flex gap-3">
                <Miniatura linea={l} className="size-12 p-1" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium">{l.nombre}</p>
                  <p className="truncate text-xs text-muted-foreground">{l.resumen[0]}</p>
                  <p className="text-xs text-muted-foreground">× {l.cantidad}</p>
                </div>
                <p className="text-sm font-medium tabular-nums">{soles(l.precioUnitario * l.cantidad)}</p>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-2 gap-y-1.5 border-t border-border pt-4 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right tabular-nums">{soles(subtotal)}</dd>
            <dt className="text-muted-foreground">Envío</dt>
            <dd className="text-right tabular-nums">{envio ? soles(envio) : tipoEntrega === "envio" && PEDIDOS_REALES ? "Por coordinar" : "Gratis"}</dd>
            <dt className="text-muted-foreground">IGV incluido</dt>
            <dd className="text-right tabular-nums text-muted-foreground">{soles(total - total / 1.18)}</dd>
          </dl>
          <div className="flex items-end justify-between border-t border-border pt-4">
            <div>
              <p className="text-xs text-muted-foreground">Total a pagar</p>
              <p className="text-2xl font-semibold tabular-nums">{soles(total)}</p>
            </div>
            <SelloDemo />
          </div>
          <Boton tamano="lg" onClick={confirmar} disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <Lock />} {enviando ? "Confirmando…" : PEDIDOS_REALES ? "Confirmar pedido" : "Confirmar pedido (simulado)"}
          </Boton>
          <p className="text-xs text-muted-foreground">
            {PEDIDOS_REALES
              ? "Al confirmar registramos tu pedido con los precios vigentes. No se cobra nada en línea: te enviamos los datos para la transferencia y empezamos cuando la confirmamos. Ver "
              : "Al confirmar, el servidor vuelve a validar precios y disponibilidad. Es una demostración: no se realizará ningún cobro ni se generará un pedido real. Ver "}
            <Link href="/politicas" className="underline">
              políticas
            </Link>
            .
          </p>
        </div>
      </aside>
    </div>
  );
}
