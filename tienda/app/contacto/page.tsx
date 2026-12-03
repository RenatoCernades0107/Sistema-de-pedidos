import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { Migas } from "@/components/catalogo/migas";
import { BotonEnlace } from "@/components/ui/boton";
import { datosEmpresa, enlaceWhatsapp } from "@/lib/servicios/empresa";

export const metadata: Metadata = { title: "Contacto" };
export const revalidate = 300;

export default async function Pagina() {
  const { datos: e, demo } = await datosEmpresa();
  const wa = enlaceWhatsapp(e.whatsapp, "Hola, vengo de la tienda online de Plexiacril.");
  const lugar = [e.direccion, e.distrito].filter(Boolean).join(", ");
  const filas = [
    { i: MessageCircle, t: "WhatsApp", d: e.whatsapp, href: wa },
    { i: Phone, t: "Teléfono", d: e.telefono, href: e.telefono && !demo ? `tel:${e.telefono.replace(/[^\d+]/g, "")}` : null },
    { i: Mail, t: "Correo", d: e.email, href: e.email ? `mailto:${e.email}` : null },
    { i: MapPin, t: "Tienda", d: [lugar, e.referencia].filter(Boolean).join(" · "), href: e.mapsUrl || null },
    { i: Clock, t: "Horario", d: e.horario, href: null },
  ].filter((x) => x.d);

  return (
    <>
      <Migas items={[{ etiqueta: "Contacto" }]} />
      <section className="contenedor grid grid-cols-1 gap-8 pt-6 lg:grid-cols-[1fr_1fr]">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Contacto</h1>
          <p className="mt-2 text-muted-foreground">
            {demo ? "Datos de contacto de demostración." : "Escríbenos o visítanos. Te ayudamos a elegir el material y a preparar tu corte."}
          </p>
          <ul className="mt-6 flex flex-col gap-3">
            {filas.map((x) => {
              const contenido = (
                <>
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <x.i className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs text-muted-foreground">{x.t}</span>
                    <span className="font-medium break-words">{x.d}</span>
                  </span>
                </>
              );
              return (
                <li key={x.t}>
                  {x.href ? (
                    <a href={x.href} target={x.href.startsWith("http") ? "_blank" : undefined} rel="noopener" className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-primary/40">
                      {contenido}
                    </a>
                  ) : (
                    <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4">{contenido}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="flex flex-col justify-center gap-4 rounded-3xl bg-ink p-8 text-white reticula-oscura">
          <h2 className="text-2xl font-semibold tracking-tight">¿Tienes un proyecto?</h2>
          <p className="text-white/70">Arma tus piezas en el editor y ve el precio al instante, o escríbenos y un asesor te ayuda.</p>
          <div className="flex flex-wrap gap-2">
            <BotonEnlace href="/corte-laser/figuras" variante="marca">
              Cortar piezas a medida
            </BotonEnlace>
            {wa && (
              <a href={wa} target="_blank" rel="noopener" className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 text-sm font-medium text-white hover:bg-white/10">
                <MessageCircle className="size-4" /> Escríbenos por WhatsApp
              </a>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
