"use client";

import { useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import type { RespuestaContorno } from "@/app/api/cortes/contorno/route";
import {
  ACEPTA_ARCHIVO_CORTE,
  BUCKET_CORTES_ARCHIVOS,
  problemaArchivoCorte,
  rutaArchivoCorte,
} from "@/lib/cortes/archivos";
import { filaDeDibujo, type FilaPieza } from "@/lib/cortes/filas-piezas";
import { clienteNavegador } from "@/lib/supabase-cliente";
import { Button } from "@/components/ui/button";

/**
 * "Cargar PDF o DXF": sube el archivo a Storage (el original queda para el
 * taller), pide su contorno al servidor y entrega la fila nueva, a tamaño real.
 */
export function CargarArchivoCorte({ alCargar }: { alCargar: (fila: FilaPieza) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = async (archivo: File) => {
    const problema = problemaArchivoCorte(archivo);
    if (problema) {
      setError(problema);
      return;
    }
    setError(null);
    setCargando(true);
    try {
      const ruta = rutaArchivoCorte(crypto.randomUUID(), archivo.name);
      const { error: e } = await clienteNavegador()
        .storage.from(BUCKET_CORTES_ARCHIVOS)
        .upload(ruta, archivo, { contentType: archivo.type || "application/octet-stream" });
      if (e) {
        setError(`No se pudo subir el archivo: ${e.message}`);
        return;
      }
      const res = await fetch("/api/cortes/contorno", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruta, nombre: archivo.name, pagina: 1 }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<RespuestaContorno> & { error?: string };
      if (!res.ok || !json.dibujo) {
        setError(json.error ?? "No se pudo leer el archivo.");
        return;
      }
      const avisos = (json.avisos ?? []).filter((a) => !/unidad/i.test(a));
      if ((json.paginas ?? 1) > 1) avisos.unshift(`El PDF tiene ${json.paginas} páginas: se usó la primera.`);
      alCargar(
        filaDeDibujo(json.dibujo, {
          unidad: json.unidad,
          unidadDeclarada: json.unidadDeclarada,
          ...(avisos.length ? { avisos } : {}),
        }),
      );
    } catch {
      setError("No se pudo cargar el archivo. Revisa la conexión.");
    } finally {
      setCargando(false);
    }
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-muted-foreground -ml-2 gap-1"
        disabled={cargando}
        onClick={() => input.current?.click()}
        title="El contorno del dibujo pasa a ser una pieza; en el plano se puede mover y cambiar de tamaño"
      >
        {cargando ? <Loader2 className="animate-spin" /> : <FileUp />}
        {cargando ? "Leyendo el archivo…" : "Cargar PDF o DXF"}
      </Button>
      <input
        ref={input}
        type="file"
        accept={ACEPTA_ARCHIVO_CORTE}
        className="hidden"
        data-testid="cargar-archivo-corte"
        onChange={(e) => {
          const archivo = e.target.files?.[0];
          e.target.value = "";
          if (archivo) void cargar(archivo);
        }}
      />
      {error && (
        <span role="alert" className="text-destructive text-xs">
          {error}
        </span>
      )}
    </span>
  );
}
