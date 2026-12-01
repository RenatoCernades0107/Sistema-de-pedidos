"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

// Un canvas muy grande puede agotar la memoria de Safari.
const MAX_PIXELES = 6_000_000;

/** Dibuja las páginas al ancho del contenedor, con resolución adicional para el zoom. */
export default function RenderPaginasPdf({
  archivo,
  className = "mx-auto flex max-w-3xl flex-col gap-3",
  anchoMinimo = 0,
}: {
  archivo: Blob;
  className?: string;
  anchoMinimo?: number;
}) {
  const contenedorRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [dibujando, setDibujando] = useState(true);

  useEffect(() => {
    const contenedor = contenedorRef.current;
    if (!contenedor) return;
    let cancelado = false;
    let liberar: (() => Promise<void>) | undefined;

    void (async () => {
      try {
        const [pdfjs, datos] = await Promise.all([
          import("pdfjs-dist/legacy/build/pdf.mjs"),
          archivo.arrayBuffer(),
        ]);
        if (cancelado) return;

        // Cada apertura es dueña de su worker. Un cierre rápido puede coincidir
        // con la carga de otro documento o con otro visor abierto en la app.
        const puerto = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), {
          type: "module",
        });
        const worker = pdfjs.PDFWorker.create({ port: puerto });
        const tarea = pdfjs.getDocument({ data: new Uint8Array(datos), worker });
        liberar = async () => {
          try {
            await tarea.destroy();
          } finally {
            worker.destroy();
            puerto.terminate();
          }
        };
        const pdf = await tarea.promise;
        if (cancelado) return;

        const ancho = Math.max(1, Math.min(anchoMinimo, window.innerWidth), contenedor.clientWidth);
        for (let n = 1; n <= pdf.numPages; n++) {
          const pagina = await pdf.getPage(n);
          if (cancelado) return;

          const base = pagina.getViewport({ scale: 1 });
          const escala = Math.min(
            (ancho / base.width) * Math.min((window.devicePixelRatio || 1) * 1.5, 4),
            Math.sqrt(MAX_PIXELES / (base.width * base.height)),
          );
          const vista = pagina.getViewport({ scale: escala });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(vista.width));
          canvas.height = Math.max(1, Math.floor(vista.height));
          canvas.className = "bg-white mx-auto h-auto w-full rounded-sm border shadow-xs";
          canvas.setAttribute("aria-label", `Página ${n} de ${pdf.numPages}`);

          await pagina.render({ canvas, viewport: vista }).promise;
          pagina.cleanup();
          if (cancelado) return;
          contenedor.appendChild(canvas);
          if (n === 1) setDibujando(false);
        }
      } catch (e) {
        if (!cancelado) setError(e instanceof Error ? e.message : "No se pudo leer el PDF.");
      } finally {
        if (!cancelado) setDibujando(false);
      }
    })();

    return () => {
      cancelado = true;
      contenedor.replaceChildren();
      void liberar?.().catch(() => {});
    };
  }, [archivo, anchoMinimo]);

  return (
    <>
      {dibujando && !error && (
        <div role="status" className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm">
          <Loader2 aria-hidden className="size-4 animate-spin" /> Abriendo…
        </div>
      )}
      {error && (
        <p role="status" className="text-muted-foreground p-6 text-center text-sm">
          No se pudo leer el PDF. {error}
        </p>
      )}
      {/* Los canvas se insertan una vez que se dibujan. El CSS ajusta su ancho al cambiar el panel. */}
      <div ref={contenedorRef} className={className} />
    </>
  );
}
