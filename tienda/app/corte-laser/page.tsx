import { MODULOS } from "@/lib/config/modulos";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Ban, Check, FileUp, PenTool, Ruler } from "lucide-react";
import { servicios } from "@/lib/servicios";
import { AREA_UTIL, FIGURAS } from "@/lib/configurador/plantillas/pieza-laser";
import { Migas } from "@/components/catalogo/migas";
import { FiguraIcono } from "@/components/configurador/figura-icono";

export const metadata: Metadata = { title: "Servicio de corte láser" };

const TODOS = [
  { href: "/corte-laser/figuras", icono: Ruler, titulo: "Piezas a medida", texto: "Arma una lista con distintas figuras, medidas y cantidades en el mismo material. Plano 2D con cotas y precio al instante.", cta: "Armar mi lista", puntos: ["Varias medidas en un pedido", "Medidas en cm o mm", "Precio por pieza y total"] },
  { href: "/corte-laser/archivo", icono: FileUp, titulo: "Sube tu diseño", texto: "Carga tu archivo DXF, SVG o PDF vectorial: lo analizamos para mostrarte la vista previa, las medidas y el precio al instante.", cta: "Cargar archivo", puntos: ["DXF, SVG o PDF vectorial", "Vista previa y medidas", "Precio al instante"] },
  { href: "/corte-laser/especial", icono: PenTool, titulo: "Proyecto especial", texto: "¿Tienes un boceto, una foto o una idea? Cuéntanos qué necesitas y te ayudamos a preparar el diseño.", cta: "Solicitar asesoría", puntos: ["Imágenes y bocetos", "Asesoría técnica", "Cotización a medida"] },
];
const PROYECTO = { href: "/cotizacion", icono: PenTool, titulo: "Cotiza un proyecto", texto: "¿Tienes un diseño, un boceto o una idea? Cuéntanos qué necesitas, adjunta tus archivos y un asesor te envía la cotización.", cta: "Cotizar mi proyecto", puntos: ["DXF, SVG, AI, PDF o fotos", "Asesoría técnica", "Respuesta por correo o WhatsApp"] };
// Sin el análisis de archivos en línea por ahora (ver MODULOS.archivos): piezas a medida o cotización de proyecto.
const MODOS = MODULOS.archivos ? TODOS : [TODOS[0], PROYECTO];

export default async function Pagina() {
  const materiales = await servicios.materiales.materiales();
  return (
    <>
      <Migas items={[{ etiqueta: "Corte láser" }]} />
      <section className="contenedor pt-6 pb-10">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Servicio de corte láser</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">Fabricamos piezas exactas a partir de una figura, de tu archivo o de tu idea. Solo ofrecemos materiales y espesores aptos para nuestras máquinas láser.</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {FIGURAS.map((f) => (
            <Link key={f.valor} href={`/corte-laser/figuras?figura=${f.valor}`} className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pr-3 pl-1 text-sm hover:border-primary/40">
              <FiguraIcono figura={f.valor} className="size-7" /> {f.etiqueta}
            </Link>
          ))}
        </div>
      </section>
      <section className="contenedor grid grid-cols-1 gap-4 lg:grid-cols-3">
        {MODOS.map((m, i) => (
          <Link key={m.href} href={m.href} className={"group flex flex-col gap-4 rounded-2xl border p-6 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-float " + (i === 0 ? "border-primary bg-primary text-white" : "border-border bg-card hover:border-primary/40")}>
            <span className={"grid size-12 place-items-center rounded-2xl " + (i === 0 ? "bg-white text-primary" : "bg-primary-soft text-primary")}>
              <m.icono className="size-6" />
            </span>
            <div>
              <p className={"text-xs font-semibold tracking-[0.14em] uppercase " + (i === 0 ? "text-brand" : "text-muted-foreground")}>Modalidad {"ABC"[i]}</p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight">{m.titulo}</h2>
            </div>
            <p className={"text-sm " + (i === 0 ? "text-white/80" : "text-muted-foreground")}>{m.texto}</p>
            <ul className="flex flex-col gap-1 text-sm">
              {m.puntos.map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <Check className={"size-4 " + (i === 0 ? "text-brand" : "text-success")} /> {p}
                </li>
              ))}
            </ul>
            <span className={"mt-auto inline-flex items-center gap-1 pt-2 font-medium " + (i === 0 ? "text-brand" : "text-primary")}>
              {m.cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </section>
      <section className="contenedor mt-14 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Materiales compatibles</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {servicios.cortes === null
              ? `Configuración de demostración. En producción, la compatibilidad, los espesores y el área útil (hoy ${AREA_UTIL.ancho} × ${AREA_UTIL.alto} mm) se definen a partir de las máquinas y procedimientos reales de Plexiacril.`
              : "Estos son los materiales y espesores que cortamos con láser. El precio de cada corte lo calcula nuestro sistema al instante."}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">Por ahora el servicio a medida se limita al corte láser: no ofrecemos corte manual en la tienda online.</p>
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Material</th>
                <th className="px-4 py-2 font-medium">Espesores láser</th>
              </tr>
            </thead>
            <tbody>
              {materiales.map((m) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="px-4 py-2.5 font-medium">{m.nombre}</td>
                  <td className="px-4 py-2.5">
                    {m.laser.compatible ? (
                      <span className="font-mono">{m.laser.espesores.map((e) => String(e).replace(".", ",")).join(" · ")} mm</span>
                    ) : (
                      <span className="flex items-start gap-1.5 text-muted-foreground">
                        <Ban className="mt-0.5 size-3.5 shrink-0" /> {m.laser.nota}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
