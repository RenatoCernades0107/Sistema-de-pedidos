import type { Metadata } from "next";
import { Migas } from "@/components/catalogo/migas";

export const metadata: Metadata = { title: "Políticas comerciales" };

const SECCIONES = [
  { id: "envios", t: "Envíos y entregas", p: ["Productos en stock: despacho desde 1 día hábil. Productos a medida y corte láser: según el plazo indicado en cada configuración, contado desde la confirmación del pago o de la cotización.", "Envíos a Lima, Callao y provincias con tarifas que se muestran en el checkout. También puedes recoger tu pedido en tienda."] },
  { id: "devoluciones", t: "Cambios y devoluciones", p: ["Productos estándar: cambios dentro de los 7 días posteriores a la entrega, sin uso y en su empaque original.", "Productos fabricados a medida y piezas de corte láser: al fabricarse con las especificaciones del cliente, no admiten devolución salvo defecto de fabricación o diferencia con la configuración aceptada."] },
  { id: "cotizaciones", t: "Cotizaciones y revisión técnica", p: ["Los diseños propios, grandes cantidades y configuraciones especiales pasan por revisión técnica. El precio final se confirma en la cotización y no se cobra nada antes de tu aprobación."] },
  { id: "terminos", t: "Términos y condiciones", p: ["Los precios se expresan en soles (PEN) e incluyen IGV. Se emite boleta o factura electrónica según lo indicado en el checkout."] },
  { id: "privacidad", t: "Privacidad", p: ["Tus datos personales se usan solo para gestionar tus pedidos y cotizaciones, conforme a la Ley N.° 29733 de Protección de Datos Personales. Tus archivos de diseño se almacenan de forma privada y solo los ve el equipo técnico."] },
];

export default function Pagina() {
  return (
    <>
      <Migas items={[{ etiqueta: "Políticas comerciales" }]} />
      <div className="contenedor grid grid-cols-1 gap-8 pt-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Secciones" className="hidden lg:sticky lg:top-24 lg:block lg:self-start">
          <ul className="flex flex-col gap-1 text-sm">
            {SECCIONES.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-lg px-3 py-2 hover:bg-muted">
                  {s.t}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="max-w-3xl">
          <h1 className="text-3xl font-semibold tracking-tight">Políticas comerciales</h1>
          <p className="mt-2 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-foreground">Borrador de demostración: el texto definitivo debe ser revisado y aprobado por Plexiacril.</p>
          {SECCIONES.map((s) => (
            <section key={s.id} id={s.id} className="mt-10 scroll-mt-28">
              <h2 className="text-xl font-semibold tracking-tight">{s.t}</h2>
              {s.p.map((x) => (
                <p key={x} className="mt-3 leading-relaxed text-muted-foreground">
                  {x}
                </p>
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
