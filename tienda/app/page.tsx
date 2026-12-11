import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Ban, Calculator, FileUp, Layers3, ListPlus, PenTool, Ruler, ScanLine, ShieldCheck, Truck, Zap } from "lucide-react";
import { servicios } from "@/lib/servicios";
import { MODULOS } from "@/lib/config/modulos";
import { FIGURAS } from "@/lib/configurador/plantillas/pieza-laser";
import { enumerar, soles } from "@/lib/formato";
import { BotonEnlace } from "@/components/ui/boton";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { TarjetaProducto } from "@/components/catalogo/tarjeta-producto";
import { FiguraIcono } from "@/components/configurador/figura-icono";
import { Muestra } from "@/components/configurador/controles";
import { HeroLista } from "@/components/inicio/hero-lista";
import { FOTOS, fotoDeMaterial } from "@/lib/config/fotos";

const PASOS = [
  { icono: Layers3, titulo: "Elige el material", texto: "Material, espesor y color. Solo te mostramos lo que nuestras máquinas cortan." },
  { icono: ListPlus, titulo: "Agrega tus piezas", texto: "Círculos, rectángulos, polígonos… cada una con sus medidas y cantidad." },
  { icono: Calculator, titulo: "Precio al instante", texto: "Por pieza y total, con descuento por volumen. Sin esperar una cotización." },
  { icono: Truck, titulo: "Cortamos y entregamos", texto: "En pocos días hábiles, con envío o recojo en tienda." },
];

export default async function Inicio() {
  const [materiales, accesorios] = await Promise.all([servicios.materiales.materiales(), servicios.catalogo.productos({ categoria: "accesorios" })]);
  const variantes = await Promise.all(materiales.map((m) => servicios.materiales.variantesPlancha(m.id)));

  return (
    <>
      {/* ── Héroe ── */}
      <section className="relative overflow-hidden bg-ink text-white reticula-oscura">
        <Image src={FOTOS.heroLaser} alt="" fill priority sizes="100vw" className="pointer-events-none object-cover object-right opacity-60" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-ink via-ink/85 to-ink/30" />
        <div className="pointer-events-none absolute -top-40 -right-40 size-[36rem] rounded-full bg-primary/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-24 size-[28rem] rounded-full bg-brand/10 blur-3xl" />
        <div className="contenedor relative grid grid-cols-1 items-center gap-10 py-14 lg:grid-cols-[1.05fr_1fr] lg:py-20">
          <div className="flex flex-col gap-6 animate-aparecer">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-white/80">
              <span className="size-1.5 rounded-full bg-brand" /> Corte láser · planchas{MODULOS.accesorios ? " · accesorios" : ""}
            </span>
            <h1 className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
              Tus piezas en acrílico, <span className="text-brand">cortadas a medida.</span>
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-white/70 sm:text-lg">
              Arma tu lista de piezas con las medidas y cantidades que necesitas, mira el plano al instante y conoce el precio sin esperar una cotización. También vendemos planchas enteras{MODULOS.accesorios ? " y accesorios" : ""}.
            </p>
            <div className="flex flex-wrap gap-3">
              <BotonEnlace href="/corte-laser/figuras" variante="marca" tamano="lg">
                Armar mi lista de cortes <ArrowRight />
              </BotonEnlace>
              <BotonEnlace href="/materiales" tamano="lg" className="border border-white/20 bg-white/5 text-white hover:bg-white/10">
                Comprar planchas
              </BotonEnlace>
            </div>
            <ul className="mt-2 grid max-w-lg grid-cols-1 gap-3 text-sm text-white/70 sm:grid-cols-3">
              <li className="flex items-center gap-2">
                <Ruler className="size-4 text-brand" /> Varias medidas por pedido
              </li>
              <li className="flex items-center gap-2">
                <Zap className="size-4 text-brand" /> Precio al instante
              </li>
              <li className="flex items-center gap-2">
                <FileUp className="size-4 text-brand" /> O sube tu DXF, SVG o PDF
              </li>
            </ul>
          </div>
          <HeroLista conPrecio={servicios.cortes === null} />
        </div>
      </section>

      {/* ── Tres líneas ── */}
      <section className="contenedor py-14 lg:py-20" aria-label="¿Qué necesitas?">
        <div className={MODULOS.accesorios ? "grid grid-cols-1 gap-4 md:grid-cols-3" : "grid grid-cols-1 gap-4 md:grid-cols-2"}>
          {[
            { href: "/corte-laser", t: "Corte láser a medida", d: "Piezas con tus medidas, desde tu lista o tu archivo.", il: "laser" as const, cta: "Cortar piezas", destacado: true },
            { href: "/materiales", t: "Planchas enteras", d: materiales.length ? `${enumerar(materiales.map((m) => m.nombre))} en varios espesores y colores.` : "En varios espesores y colores.", il: "planchas" as const, cta: "Ver planchas" },
            ...(MODULOS.accesorios ? [{ href: "/catalogo/accesorios", t: "Accesorios", d: "Separadores, adhesivos, bisagras, cintas y más para instalar y armar.", il: "accesorios" as const, cta: "Ver accesorios" }] : []),
          ].map((a) => (
            <Link key={a.href} href={a.href} className={"group flex flex-col gap-3 rounded-2xl border p-5 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float " + (a.destacado ? "border-primary bg-primary text-white" : "border-border bg-card hover:border-primary/40")}>
              <div className={"grid h-36 place-items-center rounded-xl " + (a.destacado ? "bg-white/10" : "bg-muted/60 reticula")}>
                <Ilustracion id={a.il} className="h-28 w-auto transition-transform duration-300 group-hover:scale-105" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight">{a.t}</h2>
              <p className={"text-sm " + (a.destacado ? "text-white/80" : "text-muted-foreground")}>{a.d}</p>
              <span className={"mt-auto inline-flex items-center gap-1 text-sm font-medium " + (a.destacado ? "text-brand" : "text-primary")}>
                {a.cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Cómo funciona ── */}
      <section className="border-y border-border bg-card" aria-labelledby="como">
        <div className="contenedor py-14 lg:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Corte láser online</p>
            <h2 id="como" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Tu pedido de corte en cuatro pasos
            </h2>
          </div>
          <ol className="mt-10 grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
            {PASOS.map((p, i) => (
              <li key={p.titulo} className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-5">
                <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
                <span className="grid size-11 place-items-center rounded-xl bg-primary-soft text-primary">
                  <p.icono className="size-5" />
                </span>
                <h3 className="font-semibold">{p.titulo}</h3>
                <p className="text-sm text-muted-foreground">{p.texto}</p>
              </li>
            ))}
          </ol>
          <div className="mt-10 flex flex-col items-center gap-4">
            <p className="text-sm text-muted-foreground">Figuras disponibles</p>
            <div className="flex flex-wrap justify-center gap-2">
              {FIGURAS.map((f) => (
                <Link key={f.valor} href={`/corte-laser/figuras?figura=${f.valor}`} className="flex items-center gap-2 rounded-full border border-border bg-background py-1 pr-3 pl-1 text-sm hover:border-primary/40">
                  <FiguraIcono figura={f.valor} className="size-7" /> {f.etiqueta}
                </Link>
              ))}
            </div>
            {MODULOS.archivos && <div className="mt-2 flex flex-wrap justify-center gap-2 text-sm">
              <Link href="/corte-laser/archivo" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
                <FileUp className="size-4" /> ¿Tienes tu diseño? Súbelo en DXF, SVG o PDF vectorial
              </Link>
              <span className="text-muted-foreground">·</span>
              <Link href="/corte-laser/especial" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
                <PenTool className="size-4" /> Proyecto especial con asesoría
              </Link>
            </div>}
          </div>
        </div>
      </section>

      {/* ── Planchas ── */}
      <section className="contenedor py-14 lg:py-20" aria-labelledby="planchas">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Planchas enteras</p>
            <h2 id="planchas" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Materiales
            </h2>
          </div>
          <Link href="/materiales" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Ver todas <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {materiales.map((m, i) => (
            <Link key={m.id} href={`/materiales/${m.id}`} className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 transition-all hover:border-primary/40 hover:shadow-card">
              <div className="relative -mx-4 -mt-4 aspect-[3/2] overflow-hidden rounded-t-2xl bg-muted">
                <Image src={fotoDeMaterial(m)} alt={`Planchas de ${m.nombre}`} fill sizes="(min-width: 1024px) 33vw, 50vw" className="object-cover transition-transform duration-300 group-hover:scale-105" />
              </div>
              <div className="flex -space-x-2">
                {m.colores.slice(0, 6).map((c) => (
                  <Muestra key={c.id} hex={c.hex} acabado={c.acabado} className="size-8 ring-2 ring-card" />
                ))}
              </div>
              <div>
                <p className="font-semibold">{m.nombre}</p>
                <p className="font-mono text-xs text-muted-foreground">{m.espesores.map((e) => String(e).replace(".", ",")).join(" · ")} mm</p>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <span className="text-muted-foreground">Desde </span>
                  <b className="tabular-nums">{soles(Math.min(...variantes[i].map((v) => v.precio)))}</b>
                </span>
                {m.laser.compatible ? (
                  <span className="inline-flex items-center gap-1 text-xs text-primary">
                    <ScanLine className="size-3.5" /> Corte láser
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Ban className="size-3.5" /> Solo plancha
                  </span>
                )}
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Accesorios ── */}
      {MODULOS.accesorios && accesorios.length > 0 && (
      <section className="contenedor pb-14 lg:pb-20" aria-labelledby="accesorios">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Para instalar y armar</p>
            <h2 id="accesorios" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Accesorios
            </h2>
          </div>
          <Link href="/catalogo/accesorios" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Ver todos <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {accesorios.slice(0, 4).map((p) => (
            <TarjetaProducto key={p.id} p={p} />
          ))}
        </div>
      </section>
      )}

      {/* ── Cotización ── */}
      <section className="contenedor" aria-labelledby="cotizar">
        <div className="grid grid-cols-1 gap-6 rounded-3xl border border-border bg-card p-8 shadow-card sm:p-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <h2 id="cotizar" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              ¿Un proyecto grande o muy especial?
            </h2>
            <p className="mt-2 text-muted-foreground">Para grandes cantidades, diseños complejos o si necesitas ayuda con el diseño, solicita una cotización y un asesor revisará tu proyecto.</p>
            <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-success" /> Revisión técnica de tu diseño
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-success" /> Boleta o factura
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-success" /> Envío o recojo en tienda
              </li>
            </ul>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
            <BotonEnlace href="/cotizacion" tamano="lg">
              Solicitar cotización
            </BotonEnlace>
            <BotonEnlace href="/contacto" tamano="lg" variante="secundario">
              Hablar con un asesor
            </BotonEnlace>
          </div>
        </div>
      </section>
    </>
  );
}
