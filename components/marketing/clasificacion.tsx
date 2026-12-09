"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { confirmarClasificacionAccion } from "@/app/(app)/marketing/acciones";
import {
  DESCRIPCION_SEGMENTO,
  ETIQUETA_ESTADO_CLASIFICACION,
  ETIQUETA_SEGMENTO,
  SEGMENTOS,
  type ContactoMarketing,
  type Segmento,
} from "@/lib/marketing/tipos";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ENLACES = [
  { clave: "sitioWeb", etiqueta: "Web", ejemplo: "https://empresa.com.pe" },
  { clave: "facebook", etiqueta: "Facebook", ejemplo: "https://www.facebook.com/empresa" },
  { clave: "instagram", etiqueta: "Instagram", ejemplo: "https://www.instagram.com/empresa" },
  { clave: "tiktok", etiqueta: "TikTok", ejemplo: "https://www.tiktok.com/@empresa" },
] as const;

type ClaveEnlace = (typeof ENLACES)[number]["clave"];

const hostCorto = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/**
 * Revisar lo que propuso la IA (o clasificar a mano): a qué se dedica, de dónde
 * lo sacó, sus enlaces (editables) y el segmento. Confirmar lo deja listo para
 * las campañas por segmento.
 */
export function DialogoClasificacion({
  contacto: c,
  analizando,
  alAnalizar,
  alCerrar,
}: {
  contacto: ContactoMarketing;
  analizando: boolean;
  alAnalizar: () => void;
  alCerrar: () => void;
}) {
  const router = useRouter();
  const [guardando, guardar] = useTransition();
  const [segmento, setSegmento] = useState<Segmento | null>(c.segmento);
  const [enlaces, setEnlaces] = useState<Record<ClaveEnlace, string>>({
    sitioWeb: c.sitioWeb ?? "",
    facebook: c.facebook ?? "",
    instagram: c.instagram ?? "",
    tiktok: c.tiktok ?? "",
  });

  const confirmar = () =>
    guardar(async () => {
      if (!segmento) return;
      const r = await confirmarClasificacionAccion({
        id: c.id,
        segmento,
        sitioWeb: enlaces.sitioWeb || null,
        facebook: enlaces.facebook || null,
        instagram: enlaces.instagram || null,
        tiktok: enlaces.tiktok || null,
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`${c.nombre}: ${ETIQUETA_SEGMENTO[segmento]}`);
      alCerrar();
      router.refresh();
    });

  const confianza = c.clasificacionConfianza;

  return (
    <Dialog open onOpenChange={(v) => !v && alCerrar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="pr-6">{c.empresa ?? c.nombre}</DialogTitle>
          <DialogDescription>
            {[c.empresa && c.empresa !== c.nombre ? c.nombre : null, c.ruc ? `RUC ${c.ruc}` : "Sin RUC", c.ciudad]
              .filter(Boolean)
              .join(" · ")}
            {" · "}
            {ETIQUETA_ESTADO_CLASIFICACION[c.clasificacionEstado]}
          </DialogDescription>
        </DialogHeader>

        {c.clasificacionError && (
          <div className="flex items-start gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-900 dark:text-red-200">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            {c.clasificacionError}
          </div>
        )}

        {c.clasificacionResumen && (
          <div className="bg-muted/50 rounded-lg px-3 py-2 text-sm">
            <div className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
              <Sparkles className="size-3.5" />
              Lo que encontró la IA
              {confianza != null && (
                <span
                  className={cn(
                    "ml-auto rounded px-1.5 py-0.5 tabular-nums",
                    confianza >= 0.75
                      ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                      : confianza >= 0.5
                        ? "bg-amber-500/15 text-amber-900 dark:text-amber-200"
                        : "bg-red-500/15 text-red-900 dark:text-red-200",
                  )}
                >
                  Confianza {Math.round(confianza * 100)}%
                </span>
              )}
            </div>
            {c.clasificacionResumen}
          </div>
        )}

        {c.clasificacionFuentes.length > 0 && (
          <details className="text-sm">
            <summary className="text-muted-foreground cursor-pointer text-xs font-medium">
              Fuentes ({c.clasificacionFuentes.length}) — revisa que sean de esta empresa
            </summary>
            <ul className="mt-1.5 flex flex-col gap-1">
              {c.clasificacionFuentes.map((f) => (
                <li key={f.url} className="min-w-0">
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex items-center gap-1.5 hover:underline"
                  >
                    <ExternalLink className="text-muted-foreground size-3 shrink-0" />
                    <span className="truncate">{f.titulo}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">{hostCorto(f.url)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}

        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            confirmar();
          }}
        >
          <Campo label="Segmento" requerido ayuda={segmento ? DESCRIPCION_SEGMENTO[segmento] : undefined}>
            <Select value={segmento ?? ""} onValueChange={(v) => v && setSegmento(v as Segmento)}>
              <SelectTrigger className="w-full">
                <SelectValue>{segmento ? ETIQUETA_SEGMENTO[segmento] : "Elige el segmento"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SEGMENTOS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {ETIQUETA_SEGMENTO[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <div className="grid gap-3 sm:grid-cols-2">
            {ENLACES.map((e) => (
              <Campo key={e.clave} label={e.etiqueta}>
                <div className="flex items-center gap-1">
                  <Input
                    value={enlaces[e.clave]}
                    onChange={(ev) => setEnlaces((m) => ({ ...m, [e.clave]: ev.target.value }))}
                    placeholder={e.ejemplo}
                    inputMode="url"
                  />
                  {enlaces[e.clave] && /^https?:\/\//i.test(enlaces[e.clave]) && (
                    <Button
                      variant="ghost"
                      size="icon"
                      nativeButton={false}
                      render={<a href={enlaces[e.clave]} target="_blank" rel="noopener noreferrer nofollow" />}
                      aria-label={`Abrir ${e.etiqueta}`}
                    >
                      <ExternalLink />
                    </Button>
                  )}
                </div>
              </Campo>
            ))}
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="outline" onClick={alAnalizar} disabled={analizando || guardando}>
              {analizando ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {c.clasificacionEstado === "sin_analizar" ? "Analizar con IA" : "Volver a analizar"}
            </Button>
            <Button type="submit" disabled={!segmento || guardando || analizando}>
              {guardando ? <Loader2 className="animate-spin" /> : <Check />}
              Confirmar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
