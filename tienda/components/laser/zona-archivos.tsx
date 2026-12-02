"use client";

import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { cn } from "@/lib/utils";

/** Zona de arrastrar y soltar con validación de tipo y tamaño en el navegador. */
export function ZonaArchivos({
  aceptar,
  maxMB,
  multiple,
  texto,
  detalle,
  alElegir,
}: {
  aceptar: string[];
  maxMB: number;
  multiple?: boolean;
  texto: string;
  detalle: string;
  alElegir: (archivos: File[]) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [encima, setEncima] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function recibir(lista: FileList | null) {
    if (!lista?.length) return;
    const archivos = Array.from(lista);
    for (const f of archivos) {
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      if (!aceptar.includes(ext)) return setError(`Formato no admitido: .${ext}. Usa ${aceptar.map((a) => `.${a}`).join(", ")}.`);
      if (f.size > maxMB * 1024 * 1024) return setError(`“${f.name}” supera el máximo de ${maxMB} MB.`);
    }
    setError(null);
    alElegir(archivos);
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => ref.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setEncima(true);
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => {
          e.preventDefault();
          setEncima(false);
          recibir(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
          encima ? "border-primary bg-primary-soft" : "border-border bg-card hover:border-primary/50 hover:bg-primary-soft/30",
        )}
      >
        <span className="grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
          <FileUp className="size-6" />
        </span>
        <span className="font-medium">{texto}</span>
        <span className="text-sm text-muted-foreground">{detalle}</span>
      </button>
      <input ref={ref} type="file" className="sr-only" multiple={multiple} accept={aceptar.map((a) => `.${a}`).join(",")} onChange={(e) => recibir(e.target.files)} tabIndex={-1} />
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
