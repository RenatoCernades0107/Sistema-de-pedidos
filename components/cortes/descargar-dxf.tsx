"use client";

import { Download } from "lucide-react";
import { exportarDxf, nombreArchivoDxf, type PlanchaParaDxf } from "@/lib/cortes/dxf";
import type { FormaPieza } from "@/lib/cortes/figuras";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Descarga el corte como DXF en mm para abrirlo en RDWorks (Archivo → Importar).
 * El archivo se arma en el navegador: no hace falta ir al servidor.
 */
export function DescargarDxf({
  planchas,
  kerfCm,
  formas,
  nombre,
  className,
}: {
  planchas: PlanchaParaDxf[];
  /** La figura de cada pieza del pedido, por fila: se cortan por su contorno. */
  formas?: (FormaPieza | undefined)[];
  /** El grosor del corte láser de la configuración, en cm. */
  kerfCm: number;
  /** Las partes del nombre del archivo: "P-0012", "Acrílico ECO"… */
  nombre: (string | number | null | undefined)[];
  className?: string;
}) {
  const descargar = () => {
    const blob = new Blob([exportarDxf(planchas, { kerfCm, formas })], { type: "application/dxf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombreArchivoDxf(nombre);
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Después de que el navegador empezó la descarga.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={descargar}
      disabled={planchas.length === 0}
      className={cn("gap-1.5 print:hidden", className)}
      title="Archivo en milímetros para importar en RDWorks"
    >
      <Download className="size-3.5" />
      DXF para RDWorks
    </Button>
  );
}
