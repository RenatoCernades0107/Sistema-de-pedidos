import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { Migas } from "@/components/catalogo/migas";
import { BotonEnlace } from "@/components/ui/boton";

export const metadata: Metadata = { title: "Contacto" };

const DATOS = [
  { i: Phone, t: "Teléfono", d: "(01) 000 0000 · demo" },
  { i: MessageCircle, t: "WhatsApp", d: "+51 900 000 000 · demo" },
  { i: Mail, t: "Correo", d: "ventas@example.com · demo" },
  { i: MapPin, t: "Tienda", d: "Dirección de demostración" },
  { i: Clock, t: "Horario", d: "Lun a vie 9:00–18:00 · sáb 9:00–13:00" },
];

export default function Pagina() {
  return (
    <>
      <Migas items={[{ etiqueta: "Contacto" }]} />
      <section className="contenedor grid grid-cols-1 gap-8 pt-6 lg:grid-cols-[1fr_1fr]">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Contacto</h1>
          <p className="mt-2 text-muted-foreground">Datos de contacto de demostración. En producción se mostrarán los datos oficiales registrados en el sistema administrativo.</p>
          <ul className="mt-6 flex flex-col gap-3">
            {DATOS.map((x) => (
              <li key={x.t} className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4">
                <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
                  <x.i className="size-5" />
                </span>
                <span>
                  <span className="block text-xs text-muted-foreground">{x.t}</span>
                  <span className="font-medium">{x.d}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col justify-center gap-4 rounded-3xl bg-ink p-8 text-white reticula-oscura">
          <h2 className="text-2xl font-semibold tracking-tight">¿Tienes un proyecto?</h2>
          <p className="text-white/70">Envíanos los detalles y un asesor te responderá con una propuesta.</p>
          <div className="flex flex-wrap gap-2">
            <BotonEnlace href="/cotizacion" variante="marca">
              Solicitar cotización
            </BotonEnlace>
            <BotonEnlace href="/corte-laser/especial" className="border border-white/20 bg-white/5 text-white hover:bg-white/10">
              Proyecto de corte láser
            </BotonEnlace>
          </div>
        </div>
      </section>
    </>
  );
}
