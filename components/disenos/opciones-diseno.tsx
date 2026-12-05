import { ArrowRight, LayoutGrid, MessageSquare } from "lucide-react";

export function OpcionesDiseno({
  alPersonalizar,
  alElegirPlantilla,
  ocupado = false,
}: {
  alPersonalizar: () => void;
  alElegirPlantilla: () => void;
  ocupado?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {([
        [alPersonalizar, MessageSquare, "Diseño personalizado", "Describe en el chat la pieza o el producto que necesitas."],
        [alElegirPlantilla, LayoutGrid, "Plantilla", "Explora los modelos por categoría y ajusta sus medidas."],
      ] as const).map(([elegir, Icono, titulo, detalle]) => (
        <button
          key={titulo}
          type="button"
          onClick={elegir}
          disabled={ocupado}
          className="group bg-card hover:border-primary focus-visible:ring-primary relative flex flex-col items-start rounded-2xl border p-6 text-left shadow-sm transition-colors focus-visible:ring-2 disabled:opacity-60 sm:p-8"
        >
          <Icono aria-hidden className="text-primary bg-primary/10 mb-7 size-12 rounded-xl p-3" />
          <span className="text-xl font-semibold">{titulo}</span>
          <span className="text-muted-foreground mt-2 text-sm">{detalle}</span>
          <ArrowRight aria-hidden className="text-primary absolute top-7 right-7 size-5 transition-transform group-hover:translate-x-1" />
        </button>
      ))}
    </div>
  );
}
