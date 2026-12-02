import { Check } from "lucide-react";
import type { EventoSeguimiento } from "@/lib/dominio/tipos";
import { fecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

/** Línea de tiempo: hitos alcanzados (con fecha) y los siguientes, atenuados. */
export function Seguimiento({ pasos, eventos }: { pasos: { id: string; etiqueta: string }[]; eventos: EventoSeguimiento[] }) {
  const alcanzados = new Set(eventos.map((e) => e.estado));
  const ultimo = Math.max(...pasos.map((p, i) => (alcanzados.has(p.id as EventoSeguimiento["estado"]) ? i : -1)));
  return (
    <ol className="flex flex-col">
      {pasos.map((p, i) => {
        const ev = eventos.find((e) => e.estado === p.id);
        const hecho = i <= ultimo;
        return (
          <li key={p.id} className="relative flex gap-3 pb-5 last:pb-0">
            {i < pasos.length - 1 && <span className={cn("absolute top-6 left-[11px] h-[calc(100%-1rem)] w-0.5", i < ultimo ? "bg-primary" : "bg-border")} />}
            <span className={cn("relative grid size-6 shrink-0 place-items-center rounded-full border-2", hecho ? "border-primary bg-primary text-white" : "border-border bg-card")}>
              {hecho && <Check className="size-3.5" />}
            </span>
            <div className="-mt-0.5">
              <p className={cn("text-sm font-medium", !hecho && "text-muted-foreground")}>{p.etiqueta}</p>
              {ev && <p className="text-xs text-muted-foreground">{fecha(ev.fecha)}{ev.nota ? ` · ${ev.nota}` : ""}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export const PASOS_PEDIDO = [
  { id: "recibido", etiqueta: "Pedido recibido" },
  { id: "pago-pendiente", etiqueta: "Pago pendiente" },
  { id: "pago-confirmado", etiqueta: "Pago confirmado" },
  { id: "en-fabricacion", etiqueta: "En fabricación / preparación" },
  { id: "listo", etiqueta: "Listo para entrega" },
  { id: "en-camino", etiqueta: "En camino" },
  { id: "entregado", etiqueta: "Entregado" },
];

export const PASOS_COTIZACION = [
  { id: "solicitada", etiqueta: "Solicitud recibida" },
  { id: "en-revision", etiqueta: "En revisión técnica" },
  { id: "cotizada", etiqueta: "Cotización enviada" },
  { id: "aceptada", etiqueta: "Aceptada · pasa a pedido" },
];
