import Link from "next/link";
import { ArrowRight, Box, Calculator, FileUp, Layers3, PenTool, Ruler, ScanLine, ShieldCheck, Truck, Zap } from "lucide-react";
import { servicios } from "@/lib/servicios";
import { PLANTILLAS } from "@/lib/configurador/plantillas";
import { BotonEnlace } from "@/components/ui/boton";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { TarjetaProducto } from "@/components/catalogo/tarjeta-producto";
import { HeroConfigurador } from "@/components/inicio/hero-configurador";
import type { IlustracionId } from "@/lib/dominio/tipos";

const ACCESOS: { href: string; titulo: string; texto: string; ilustracion: IlustracionId; tono?: string; cta: string }[] = [
  { href: "/materiales", titulo: "Planchas y materiales", texto: "Acrílico, policarbonato, PETG, PVC y MDF en plancha completa.", ilustracion: "planchas", tono: "#cfe8f2", cta: "Comprar planchas" },
  { href: "/catalogo", titulo: "Productos terminados", texto: "Cajas, displays, porta afiches, atriles y más, listos para llevar.", ilustracion: "display", tono: "#cfe8f2", cta: "Ver catálogo" },
  { href: "/personalizar", titulo: "Diseña a medida", texto: "Configura medidas, material y acabados con vista 3D y precio al instante.", ilustracion: "caja-tapa", tono: "#cfe8f2", cta: "Empezar a diseñar" },
  { href: "/corte-laser", titulo: "Corte láser", texto: "Figuras a medida, tu propio archivo o un proyecto especial.", ilustracion: "laser", tono: "#cfe8f2", cta: "Solicitar corte" },
];

const PASOS = [
  { icono: Layers3, titulo: "Elige", texto: "Un producto, una plancha o una figura para cortar." },
  { icono: Ruler, titulo: "Configura", texto: "Medidas exactas, material, espesor, color y accesorios." },
  { icono: Calculator, titulo: "Precio al instante", texto: "El precio se recalcula con cada cambio. Sin esperar una cotización." },
  { icono: Truck, titulo: "Fabricamos y entregamos", texto: "Producimos tu pedido y lo enviamos o lo recoges en tienda." },
];

export default async function Inicio() {
  const [materiales, categorias, destacados] = await Promise.all([
    servicios.materiales.materiales(),
    servicios.catalogo.categorias(),
    servicios.catalogo.destacados(),
  ]);
  const terminados = categorias.filter((c) => c.tipo === "terminados");
  const ejemplos = [
    { plantilla: "caja-acrilico", preset: "urna-trofeo" },
    { plantilla: "caja-acrilico", preset: "organizador" },
    { plantilla: "pieza-laser", preset: "colgante" },
    { plantilla: "caja-acrilico", preset: "joyero" },
  ].map((e) => {
    const p = PLANTILLAS[e.plantilla];
    const preset = p.presets!.find((x) => x.id === e.preset)!;
    const ruta = e.plantilla === "pieza-laser" ? "/corte-laser/figuras" : `/personalizar/${e.plantilla}`;
    return { ...e, nombre: preset.etiqueta, base: p.nombre, ruta: `${ruta}?preset=${e.preset}`, ilustracion: (e.plantilla === "pieza-laser" ? "laser" : preset.valores.modelo === "urna" ? "urna" : preset.valores.modelo === "organizadora" ? "organizador" : "caja-tapa") as IlustracionId, valores: preset.valores };
  });

  return (
    <>
      {/* ── Héroe ── */}
      <section className="relative overflow-hidden bg-ink text-white reticula-oscura">
        <div className="pointer-events-none absolute -top-40 -right-40 size-[36rem] rounded-full bg-primary/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-24 size-[28rem] rounded-full bg-brand/10 blur-3xl" />
        <div className="contenedor relative grid items-center gap-10 py-14 lg:grid-cols-[1.05fr_1fr] lg:py-20">
          <div className="flex flex-col gap-6 animate-aparecer">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-white/80">
              <span className="size-1.5 rounded-full bg-brand" /> Fabricación personalizada en acrílico
            </span>
            <h1 className="text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
              Compra, personaliza <span className="text-brand">y fabrica</span> a tu medida.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-white/70 sm:text-lg">
              Desde una plancha de acrílico hasta una urna, un display o una pieza cortada con láser. Diseña con tus medidas, mira el resultado en 3D y conoce el precio al instante.
            </p>
            <div className="flex flex-wrap gap-3">
              <BotonEnlace href="/personalizar" variante="marca" tamano="lg">
                Diseñar a medida <ArrowRight />
              </BotonEnlace>
              <BotonEnlace href="/catalogo" tamano="lg" className="border border-white/20 bg-white/5 text-white hover:bg-white/10">
                Ver catálogo
              </BotonEnlace>
            </div>
            <ul className="mt-2 grid max-w-lg grid-cols-1 gap-3 text-sm text-white/70 sm:grid-cols-3">
              <li className="flex items-center gap-2">
                <Box className="size-4 text-brand" /> Vista 3D paramétrica
              </li>
              <li className="flex items-center gap-2">
                <Zap className="size-4 text-brand" /> Precio al instante
              </li>
              <li className="flex items-center gap-2">
                <ScanLine className="size-4 text-brand" /> Corte láser
              </li>
            </ul>
          </div>
          <HeroConfigurador materiales={materiales} />
        </div>
      </section>

      {/* ── Accesos ── */}
      <section className="contenedor -mt-px py-14 lg:py-20" aria-labelledby="accesos">
        <h2 id="accesos" className="sr-only">
          ¿Qué necesitas?
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {ACCESOS.map((a, i) => (
            <Link
              key={a.href}
              href={a.href}
              className={
                "group relative flex flex-col gap-3 overflow-hidden rounded-2xl border p-3 shadow-card sm:p-5 transition-all hover:-translate-y-0.5 hover:shadow-float " +
                (i === 2 ? "border-primary bg-primary text-white" : "border-border bg-card hover:border-primary/40")
              }
            >
              <div className={"grid h-24 place-items-center rounded-xl sm:h-32 " + (i === 2 ? "bg-white/10" : "bg-muted/60 reticula")}>
                <Ilustracion id={a.ilustracion} tono={a.tono} className="h-24 w-auto transition-transform duration-300 group-hover:scale-105" />
              </div>
              <h3 className="text-base font-semibold tracking-tight sm:text-lg">{a.titulo}</h3>
              <p className={"hidden text-sm sm:block " + (i === 2 ? "text-white/80" : "text-muted-foreground")}>{a.texto}</p>
              <span className={"mt-auto inline-flex items-center gap-1 text-sm font-medium " + (i === 2 ? "text-brand" : "text-primary")}>
                {a.cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Categorías ── */}
      <section className="contenedor pb-14 lg:pb-20" aria-labelledby="categorias">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Productos terminados</p>
            <h2 id="categorias" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Explora por categoría
            </h2>
          </div>
          <Link href="/catalogo" className="hidden items-center gap-1 text-sm font-medium text-primary hover:underline sm:inline-flex">
            Todo el catálogo <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-9">
          {terminados.map((c) => (
            <Link key={c.id} href={`/catalogo/${c.slug}`} className="group flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-3 text-center transition-all hover:border-primary/40 hover:shadow-card">
              <div className="grid h-20 w-full place-items-center">
                <Ilustracion id={c.ilustracion} className="h-16 w-auto transition-transform group-hover:scale-110" />
              </div>
              <span className="text-sm font-medium">{c.nombre}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Cómo funciona ── */}
      <section className="border-y border-border bg-card" aria-labelledby="como">
        <div className="contenedor py-14 lg:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Cómo funciona</p>
            <h2 id="como" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              De la idea a tu producto, en cuatro pasos
            </h2>
          </div>
          <ol className="mt-10 grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-4">
            {PASOS.map((p, i) => (
              <li key={p.titulo} className="relative flex flex-col gap-3 rounded-2xl border border-border bg-background p-5">
                <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
                <span className="grid size-11 place-items-center rounded-xl bg-primary-soft text-primary">
                  <p.icono className="size-5" />
                </span>
                <h3 className="font-semibold">{p.titulo}</h3>
                <p className="text-sm text-muted-foreground">{p.texto}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ── Ejemplos de personalización ── */}
      <section className="contenedor py-14 lg:py-20" aria-labelledby="ejemplos">
        <div className="mb-6">
          <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Inspiración</p>
          <h2 id="ejemplos" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Ejemplos listos para personalizar
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">Abre un ejemplo y ajústalo a tu necesidad: cambia medidas, colores y accesorios.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {ejemplos.map((e) => (
            <Link key={e.ruta} href={e.ruta} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/40">
              <div className="relative grid aspect-[4/3] place-items-center bg-gradient-to-br from-primary-soft/70 to-muted/40 reticula p-6">
                <Ilustracion id={e.ilustracion} className="h-full max-h-36 w-auto transition-transform group-hover:scale-105" />
                <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-xs font-medium text-primary shadow-sm">
                  <PenTool className="size-3" /> Personalizable
                </span>
              </div>
              <div className="flex flex-col gap-1 p-4">
                <h3 className="font-medium">{e.nombre}</h3>
                <p className="text-sm text-muted-foreground">{e.base}</p>
                <p className="mt-2 font-mono text-xs text-muted-foreground">
                  {"ancho" in e.valores ? `${e.valores.ancho} × ${e.valores.alto}${e.valores.profundidad ? ` × ${e.valores.profundidad}` : ""} mm` : ""}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Corte láser ── */}
      <section className="contenedor" aria-labelledby="laser">
        <div className="relative overflow-hidden rounded-3xl bg-primary p-8 text-white sm:p-12 reticula-oscura">
          <div className="pointer-events-none absolute -right-16 -bottom-16 size-72 rounded-full border-[28px] border-white/10" />
          <div className="relative grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-brand uppercase">Servicio de corte láser</p>
              <h2 id="laser" className="mt-2 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Piezas exactas en acrílico y MDF, cortadas con láser.
              </h2>
              <p className="mt-3 max-w-xl text-white/75">Configura una figura con sus perforaciones, sube tu archivo DXF o SVG, o cuéntanos tu proyecto y te asesoramos.</p>
            </div>
            <div className="grid gap-2">
              {[
                { href: "/corte-laser/figuras", icono: Ruler, t: "Figuras a medida", d: "Rectángulos, círculos, polígonos, anillos…" },
                { href: "/corte-laser/archivo", icono: FileUp, t: "Sube tu diseño", d: "DXF y SVG con vista previa" },
                { href: "/corte-laser/especial", icono: PenTool, t: "Proyecto especial", d: "Con asesoría técnica" },
              ].map((x) => (
                <Link key={x.href} href={x.href} className="group flex items-center gap-4 rounded-2xl bg-white/10 p-4 backdrop-blur transition-colors hover:bg-white/15">
                  <span className="grid size-10 place-items-center rounded-xl bg-white text-primary">
                    <x.icono className="size-5" />
                  </span>
                  <span className="flex flex-1 flex-col">
                    <span className="font-medium">{x.t}</span>
                    <span className="text-sm text-white/70">{x.d}</span>
                  </span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Destacados ── */}
      <section className="contenedor py-14 lg:py-20" aria-labelledby="destacados">
        <div className="mb-6 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-primary uppercase">Lo más pedido</p>
            <h2 id="destacados" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Productos destacados
            </h2>
          </div>
          <Link href="/catalogo" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Ver todo <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {destacados.slice(0, 8).map((p) => (
            <TarjetaProducto key={p.id} p={p} />
          ))}
        </div>
      </section>

      {/* ── Confianza + cotización ── */}
      <section className="contenedor" aria-labelledby="cotizar">
        <div className="grid gap-6 rounded-3xl border border-border bg-card p-8 shadow-card sm:p-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <h2 id="cotizar" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              ¿Un proyecto grande o muy especial?
            </h2>
            <p className="mt-2 text-muted-foreground">Para grandes cantidades, diseños complejos o necesidades técnicas, solicita una cotización y un asesor revisará tu proyecto.</p>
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
