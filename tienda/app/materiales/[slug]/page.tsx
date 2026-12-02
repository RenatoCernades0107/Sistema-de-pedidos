import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import { servicios } from "@/lib/servicios";
import { soles } from "@/lib/formato";
import { Migas } from "@/components/catalogo/migas";
import { Ilustracion } from "@/components/catalogo/ilustracion";
import { ComprarPlancha } from "@/components/catalogo/comprar-plancha";

export async function generateMetadata({
  params,
}: PageProps<"/materiales/[slug]">): Promise<Metadata> {
  const m = await servicios.materiales.material((await params).slug);
  return { title: m ? `Planchas de ${m.nombre.toLowerCase()}` : "Material" };
}

export default async function Pagina({
  params,
}: PageProps<"/materiales/[slug]">) {
  const { slug } = await params;
  const material = await servicios.materiales.material(slug);
  if (!material) notFound();
  const variantes = await servicios.materiales.variantesPlancha(material.id);
  const ref = material.formatos[0];
  // Por espesor, el rango de precios en el formato de referencia; si ese espesor no se
  // vende en ese formato, en el más chico en que sí se vende. Sin precio, no aparece.
  const tabla = material.espesores.flatMap((e) => {
    const delEspesor = variantes.filter((v) => v.espesorMm === e);
    const formato = delEspesor.some((v) => v.formatoId === ref.id)
      ? ref
      : material.formatos.find((f) =>
          delEspesor.some((v) => v.formatoId === f.id),
        );
    if (!formato) return [];
    const precios = delEspesor
      .filter((v) => v.formatoId === formato.id)
      .map((v) => v.precio);
    return [
      {
        e,
        min: Math.min(...precios),
        max: Math.max(...precios),
        otroFormato: formato.id === ref.id ? null : formato,
      },
    ];
  });
  const demo = servicios.cortes === null;
  return (
    <>
      <Migas
        items={[
          { href: "/materiales", etiqueta: "Planchas y materiales" },
          { etiqueta: material.nombre },
        ]}
      />
      <div className="contenedor grid grid-cols-1 gap-8 pt-6 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div className="flex flex-col gap-6">
          <div className="grid aspect-[4/3] place-items-center rounded-3xl border border-border bg-gradient-to-b from-card to-primary-soft/50 reticula p-10">
            <Ilustracion
              id="planchas"
              tono={material.colores[0].hex}
              className="h-full max-h-72 w-auto"
            />
          </div>
          <div
            className={
              material.usos.length
                ? "grid grid-cols-1 gap-6 sm:grid-cols-2"
                : "grid grid-cols-1 gap-6"
            }
          >
            {material.usos.length > 0 && (
              <div>
                <h2 className="mb-2 text-sm font-semibold">Usos frecuentes</h2>
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  {material.usos.map((u) => (
                    <li key={u} className="flex items-center gap-2">
                      <Check className="size-4 text-success" /> {u}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <h2 className="mb-2 text-sm font-semibold">
                Precios por espesor{" "}
                <span className="font-normal text-muted-foreground">
                  ({ref.anchoMm / 10} × {ref.largoMm / 10} cm
                  {demo ? ", demo" : ""})
                </span>
              </h2>
              <table className="w-full text-sm">
                <tbody>
                  {tabla.map((t) => (
                    <tr
                      key={t.e}
                      className="border-b border-border last:border-0"
                    >
                      <td className="py-1.5 font-mono">
                        {String(t.e).replace(".", ",")} mm
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {t.min === t.max
                          ? soles(t.min)
                          : `${soles(t.min)} – ${soles(t.max)}`}
                        {t.otroFormato && (
                          <span className="block text-xs text-muted-foreground">
                            en {t.otroFormato.anchoMm / 10} ×{" "}
                            {t.otroFormato.largoMm / 10} cm
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">
              Planchas de {material.nombre.toLowerCase()}
            </h1>
            <p className="mt-2 leading-relaxed text-muted-foreground">
              {material.descripcion}
            </p>
          </div>
          <ComprarPlancha material={material} variantes={variantes} />
        </div>
      </div>
    </>
  );
}
