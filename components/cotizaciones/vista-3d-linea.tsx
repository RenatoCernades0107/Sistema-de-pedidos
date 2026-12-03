"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Box, Check, Link2 } from "lucide-react";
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
  | { tipo: "esperando" }
  | { tipo: "listo"; token: string; modelo: string }
  | { tipo: "fallo"; mensaje: string };

/**
 * El modelo 3D de un producto terminado de la cotización, pequeño y que se
 * puede girar, con el botón para copiar el enlace que se le manda al cliente
 * (`/ver-diseno/<token>`: él lo ve y lo mueve, pero no puede cambiarlo).
 *
 * El modelo se pide cuando la tarjeta entra en pantalla: una cotización con
 * muchos terminados no dispara todos los render a la vez.
 */
export function Vista3DLinea({ diseno, nombre }: { diseno: ReferenciaDiseno; nombre: string }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<Estado>({ tipo: "esperando" });
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    let vivo = true;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        observador.disconnect();
        modelo3dDeLinea(diseno.disenoId, diseno.version).then(
          (r) => {
            if (!vivo) return;
            setEstado(r.ok ? { tipo: "listo", token: r.token, modelo: r.modelo } : { tipo: "fallo", mensaje: r.error });
          },
          () => vivo && setEstado({ tipo: "fallo", mensaje: "No se pudo cargar el modelo 3D." }),
        );
      },
      { rootMargin: "200px" },
    );
    observador.observe(el);
    return () => {
      vivo = false;
      observador.disconnect();
    };
  }, [diseno.disenoId, diseno.version]);

  const copiar = async () => {
    if (estado.tipo !== "listo") return;
    const url = new URL(`/ver-diseno/${estado.token}`, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
      toast.success("Enlace 3D copiado. El cliente lo abre y puede girarlo, no cambiarlo.");
    } catch {
      toast.error("No se pudo copiar. Copia el enlace a mano.", { description: url });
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
            <Skeleton className="h-full w-full rounded-none" />
            <Box className="text-muted-foreground absolute inset-0 m-auto size-6" aria-hidden />
            <span className="sr-only" role="status">
              Cargando el modelo 3D…
            </span>
          </>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={copiar}
        disabled={estado.tipo !== "listo"}
        className="cursor-pointer"
      >
        {copiado ? <Check aria-hidden /> : <Link2 aria-hidden />}
        {copiado ? "Enlace copiado" : "Copiar enlace 3D"}
      </Button>
    </div>
  );
}
