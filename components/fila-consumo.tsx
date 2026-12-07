import { ClipboardList, NotebookPen, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Props {
  nombre: string;
  codigo: string | null;
  previsto: string | null;
  unidad: string;
  usado: string;
  etiqueta: string;
  quitado?: boolean;
  alEditar?: (valor: string) => void;
  alQuitar?: () => void;
  alRestaurar?: () => void;
}

export function FilaConsumo({ nombre, codigo, previsto, unidad, usado, etiqueta, quitado, alEditar, alQuitar, alRestaurar }: Props) {
  return (
    <div className="grid items-center gap-3 border-b px-4 py-4 last:border-0 sm:grid-cols-[minmax(10rem,1.5fr)_minmax(8rem,1fr)_minmax(10rem,1fr)_7rem]">
      <div>
        <p className="text-base font-semibold">{nombre}</p>
        {codigo && <p className="text-muted-foreground font-mono text-sm">{codigo}</p>}
      </div>
      <div className="rounded-lg bg-sky-50 px-3 py-2 text-sky-950 dark:bg-sky-950 dark:text-sky-100">
        <span className="flex items-center gap-2 text-sm font-semibold"><ClipboardList size={17} />Previsto</span>
        <p className="mt-1 text-base">{previsto ?? "Sin prever"}</p>
      </div>
      <label className="block rounded-lg bg-emerald-50 px-3 py-2 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100">
        <span className="flex items-center gap-2 text-sm font-semibold"><NotebookPen size={17} />Usado</span>
        {quitado ? <span className="block pt-1">No se usó</span> : (
          <span className="mt-1 flex items-center gap-2">
            {alEditar ? <Input aria-label={etiqueta} inputMode="decimal" value={usado} onChange={e => alEditar(e.target.value)}
              className="h-11 w-20 bg-background text-center text-lg font-semibold text-foreground md:text-lg" /> : usado}
            <span>{unidad}</span>
          </span>
        )}
      </label>
      {quitado ? <Button variant="outline" className="h-11" onClick={alRestaurar}><RotateCcw />Volver a usar</Button>
        : alQuitar && <Button variant="ghost" className="h-11 text-destructive" aria-label={`Quitar ${nombre}`} onClick={alQuitar}><Trash2 />Quitar</Button>}
    </div>
  );
}
