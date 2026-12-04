"use client";

import { ChevronDown, Download } from "lucide-react";
import { exportarDxf, nombreArchivoDxf, type PlanchaParaDxf } from "@/lib/cortes/dxf";
import type { FormaPieza } from "@/lib/cortes/figuras";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const n = (x: number) => String(+x.toFixed(2));

/** Baja un texto como archivo, en el navegador. */
function bajar(contenido: string, nombre: string) {
  const blob = new Blob([contenido], { type: "application/dxf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Después de que el navegador empezó la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Descarga el corte como DXF en mm para abrirlo en RDWorks (Archivo → Importar).
 * El archivo se arma en el navegador: no hace falta ir al servidor.
 *
 * Con una sola plancha es un botón. Con varias, un menú: todo el corte en un
 * archivo (las planchas una al lado de otra) o una plancha por archivo, para
 * mandar al láser de a una.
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
  const todo = () => bajar(exportarDxf(planchas, { kerfCm, formas }), nombreArchivoDxf(nombre));
  const una = (i: number) =>
    bajar(exportarDxf([planchas[i]], { kerfCm, formas }), nombreArchivoDxf([...nombre, `plancha ${i + 1} de ${planchas.length}`]));

  const clases = cn("gap-1.5 print:hidden", className);
  const ayuda = "Archivo en milímetros para importar en RDWorks";

  if (planchas.length <= 1) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={todo} disabled={planchas.length === 0} className={clases} title={ayuda}>
        <Download className="size-3.5" />
        DXF para RDWorks
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" className={clases} title={ayuda} />}>
        <Download className="size-3.5" />
        DXF para RDWorks
        <ChevronDown className="text-muted-foreground size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Todo el corte</DropdownMenuLabel>
          <DropdownMenuItem onClick={todo} className="gap-2">
            <Download />
            DXF ({planchas.length} planchas en un archivo)
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>DXF por plancha</DropdownMenuLabel>
          {planchas.map((p, i) => (
            <DropdownMenuItem key={i} onClick={() => una(i)} className="gap-2">
              <Download />
              Plancha {i + 1}
              <span className="text-muted-foreground tnum ml-auto text-xs">
                {n(p.ancho)}×{n(p.alto)}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
