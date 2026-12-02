import Link from "next/link";
import { Isotipo } from "./logo";

const COLUMNAS = [
  {
    titulo: "Tienda",
    enlaces: [
      { href: "/materiales", etiqueta: "Planchas y materiales" },
      { href: "/catalogo", etiqueta: "Productos terminados" },
      { href: "/personalizar", etiqueta: "Diseña a medida" },
      { href: "/corte-laser", etiqueta: "Corte láser" },
    ],
  },
  {
    titulo: "Ayuda",
    enlaces: [
      { href: "/cotizacion", etiqueta: "Solicitar cotización" },
      { href: "/cuenta", etiqueta: "Seguimiento de pedidos" },
      { href: "/politicas", etiqueta: "Envíos y devoluciones" },
      { href: "/contacto", etiqueta: "Contacto" },
    ],
  },
  {
    titulo: "Plexiacril",
    enlaces: [
      { href: "/empresa", etiqueta: "Nosotros" },
      { href: "/politicas#terminos", etiqueta: "Términos y condiciones" },
      { href: "/politicas#privacidad", etiqueta: "Privacidad" },
    ],
  },
];

export function Pie() {
  return (
    <footer className="mt-24 bg-ink text-white/80 reticula-oscura">
      <div className="contenedor grid gap-10 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Isotipo className="h-9" />
            <div>
              <p className="text-lg font-semibold tracking-tight text-white">Plexiacril</p>
              <p className="text-xs tracking-[0.2em] text-white/60 uppercase">Acrílicos de calidad</p>
            </div>
          </div>
          <p className="max-w-xs text-sm leading-relaxed">
            Planchas, productos terminados y fabricación a medida con corte láser. Del diseño a tu mano.
          </p>
          <p className="text-xs text-white/50">Datos de contacto de demostración.</p>
        </div>
        {COLUMNAS.map((c) => (
          <div key={c.titulo}>
            <p className="mb-3 text-sm font-semibold text-white">{c.titulo}</p>
            <ul className="space-y-2 text-sm">
              {c.enlaces.map((e) => (
                <li key={e.href}>
                  <Link href={e.href} className="transition-colors hover:text-brand">
                    {e.etiqueta}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="contenedor flex flex-col gap-2 py-5 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Plexiacril · Mockup de tienda online (Fase 0)</p>
          <p>Precios en soles (PEN), IGV incluido · Entorno de demostración, no indexado</p>
        </div>
      </div>
    </footer>
  );
}
