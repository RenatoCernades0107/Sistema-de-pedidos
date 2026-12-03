"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Box, Check, Link2, LoaderCircle, Rotate3d } from "lucide-react";
import { toast } from "sonner";
import { modelo3dDeLinea } from "@/app/(app)/cotizaciones/enlace-3d-acciones";
import type { ReferenciaDiseno } from "@/lib/cad/referencia";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

// three necesita `window`: el visor no se prerenderiza.
const Visor3D = dynamic(() => import("@/components/disenos/visor-3d"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full rounded-none" />,
});
const SIN_PIEZAS: string[] = [];

type Estado =
  | { tipo: "foto" }
  | { tipo: "cargando" }
  | { tipo: "listo"; modelo: string }
  | { tipo: "fallo"; mensaje: string };

/**
 * El producto terminado de la cotización: la foto del modelo (se guardó con el
 * diseño y carga al instante) y, con "Girar en 3D", el visor de verdad. Y el
 * botón para copiar el enlace que se le manda al cliente (`/ver-diseno/<token>`:
 * lo ve y lo mueve, pero no lo puede cambiar).
 *
 * Sin foto (diseños de antes de guardarlas) el visor se carga solo al entrar en
 * pantalla.
 */
export function Vista3DLinea({
  diseno,
  nombre,
}: {
  diseno: ReferenciaDiseno & { miniatura?: string | null };
  nombre: string;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<Estado>({ tipo: diseno.miniatura ? "foto" : "cargando" });
  const [copiado, setCopiado] = useState(false);
  const [copiando, setCopiando] = useState(false);
  const [iniciado, setIniciado] = useState(!diseno.miniatura);

  // Pide el modelo: al pulsar "Girar en 3D" o, sin foto, al entrar en pantalla.
  const [pedir, setPedir] = useState(false);
  useEffect(() => {
    if (diseno.miniatura) return;
    const el = contenedor.current;
    if (!el) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        observador.disconnect();
        setPedir(true);
      },
      { rootMargin: "200px" },
    );
    observador.observe(el);
    return () => observador.disconnect();
  }, [diseno.miniatura]);

  useEffect(() => {
    if (!pedir) return;
    let vivo = true;
    modelo3dDeLinea(diseno.disenoId, diseno.version).then(
      (r) => vivo && setEstado(r.ok ? { tipo: "listo", modelo: r.modelo } : { tipo: "fallo", mensaje: r.error }),
      () => vivo && setEstado({ tipo: "fallo", mensaje: "No se pudo cargar el modelo 3D." }),
    );
    return () => {
      vivo = false;
    };
  }, [pedir, diseno.disenoId, diseno.version]);

  const girar = () => {
    setIniciado(true);
    setEstado({ tipo: "cargando" });
    setPedir(true);
  };

  const copiar = async () => {
    setCopiando(true);
    try {
      const r = await modelo3dDeLinea(diseno.disenoId, diseno.version, false);
      if (!r.ok) return toast.error(r.error);
      const url = new URL(`/ver-diseno/${r.token}`, window.location.origin).href;
      try {
        await navigator.clipboard.writeText(url);
        setCopiado(true);
        setTimeout(() => setCopiado(false), 2000);
        toast.success("Enlace 3D copiado. El cliente lo abre y puede girarlo, no cambiarlo.");
      } catch {
        toast.error("No se pudo copiar. Copia el enlace a mano.", { description: url });
      }
    } finally {
      setCopiando(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-1.5 @xl:w-60" data-testid="vista-3d-linea">
      <div
        ref={contenedor}
        className="bg-muted/30 relative h-44 overflow-hidden rounded-lg border"
        aria-label={`Modelo 3D de ${nombre}`}
      >
        {estado.tipo === "listo" ? (
          <Visor3D glbBase64={estado.modelo} idsPiezas={SIN_PIEZAS} sinMedidas className="h-full w-full" />
        ) : estado.tipo === "fallo" ? (
          <p role="status" className="text-muted-foreground grid h-full place-items-center px-3 text-center text-xs">
            {estado.mensaje}
          </p>
        ) : (
          <>
            {diseno.miniatura ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={diseno.miniatura} alt={`Foto de ${nombre}`} className="h-full w-full object-contain" />
            ) : (
              <>
                <Skeleton className="h-full w-full rounded-none" />
                <Box className="text-muted-foreground absolute inset-0 m-auto size-6" aria-hidden />
              </>
            )}
            {iniciado ? (
              <span className="bg-background/70 absolute inset-0 grid place-items-center" role="status">
                <LoaderCircle className="size-5 animate-spin" aria-hidden />
                <span className="sr-only">Cargando el modelo 3D…</span>
              </span>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={girar}
                className="absolute right-2 bottom-2 cursor-pointer shadow-sm"
              >
                <Rotate3d aria-hidden />
                Girar en 3D
              </Button>
            )}
          </>
        )}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={copiar} disabled={copiando} className="cursor-pointer">
        {copiando ? <LoaderCircle className="animate-spin" aria-hidden /> : copiado ? <Check aria-hidden /> : <Link2 aria-hidden />}
        {copiado ? "Enlace copiado" : "Copiar enlace 3D"}
      </Button>
    </div>
  );
}
