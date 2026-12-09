import {
  ETIQUETA_SEGMENTO,
  type EstadoClasificacion,
  type EstadoEnvio,
  type EstadoPlantilla,
  type Segmento,
  type TipoContacto,
} from "@/lib/marketing/tipos";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** 51987654321 → "+51 987 654 321". Otros formatos se muestran tal cual, con +. */
export function telefonoTexto(telefono: string | null): string {
  if (!telefono) return "";
  const d = telefono.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("51")) return `+51 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`;
  return `+${d}`;
}

const CLASE_TIPO: Record<TipoContacto, string> = {
  cliente_pc: "bg-sky-500/15 text-sky-900 dark:text-sky-200",
  prospecto_b2b: "bg-violet-500/15 text-violet-900 dark:text-violet-200",
  recicladora: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200",
};

const TIPO_CORTO: Record<TipoContacto, string> = {
  cliente_pc: "Cliente PC",
  prospecto_b2b: "Prospecto B2B",
  recicladora: "Recicladora",
};

export function BadgeTipo({ tipo }: { tipo: TipoContacto }) {
  return <Badge className={CLASE_TIPO[tipo]}>{TIPO_CORTO[tipo]}</Badge>;
}

const ESTADO_PLANTILLA: Record<EstadoPlantilla, { texto: string; clase: string }> = {
  BORRADOR: { texto: "Borrador", clase: "bg-muted text-muted-foreground" },
  PENDING: { texto: "En revisión", clase: "bg-amber-500/15 text-amber-900 dark:text-amber-200" },
  APPROVED: { texto: "Aprobada", clase: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200" },
  REJECTED: { texto: "Rechazada", clase: "bg-red-500/15 text-red-900 dark:text-red-200" },
};

export function BadgeEstadoPlantilla({ estado }: { estado: EstadoPlantilla }) {
  const e = ESTADO_PLANTILLA[estado];
  return <Badge className={e.clase}>{e.texto}</Badge>;
}

export const ESTADO_ENVIO: Record<EstadoEnvio, { texto: string; clase: string }> = {
  pendiente: { texto: "Pendiente", clase: "bg-muted text-muted-foreground" },
  enviado: { texto: "Enviado", clase: "bg-sky-500/15 text-sky-900 dark:text-sky-200" },
  entregado: { texto: "Entregado", clase: "bg-indigo-500/15 text-indigo-900 dark:text-indigo-200" },
  leido: { texto: "Leído", clase: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200" },
  respondio: { texto: "Respondió", clase: "bg-emerald-600/20 text-emerald-950 dark:text-emerald-100" },
  fallo: { texto: "Falló", clase: "bg-red-500/15 text-red-900 dark:text-red-200" },
};

export function BadgeEstadoEnvio({ estado, className }: { estado: EstadoEnvio; className?: string }) {
  const e = ESTADO_ENVIO[estado];
  return <Badge className={cn(e.clase, className)}>{e.texto}</Badge>;
}

export function Vacio({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-muted-foreground rounded-lg border border-dashed px-4 py-10 text-center text-sm">{children}</div>
  );
}

/**
 * El segmento de un contacto: lleno si está confirmado, punteado si es una
 * sugerencia de la IA por revisar, rojo si el análisis falló.
 */
export function BadgeSegmento({
  segmento,
  estado,
  className,
}: {
  segmento: Segmento | null;
  estado: EstadoClasificacion;
  className?: string;
}) {
  if (estado === "error" && !segmento) {
    return <Badge className={cn("bg-red-500/15 text-red-900 dark:text-red-200", className)}>Error al analizar</Badge>;
  }
  if (!segmento) return <span className={cn("text-muted-foreground text-xs", className)}>Sin analizar</span>;
  return (
    <Badge
      className={cn(
        estado === "confirmado"
          ? "bg-indigo-500/15 text-indigo-900 dark:text-indigo-200"
          : "border-muted-foreground/40 text-muted-foreground border border-dashed bg-transparent",
        className,
      )}
      title={estado === "confirmado" ? "Confirmado" : "Sugerido por la IA: por revisar"}
    >
      {ETIQUETA_SEGMENTO[segmento]}
      {estado !== "confirmado" && " ?"}
    </Badge>
  );
}
