"use client";

import { FilePen, Trash2 } from "lucide-react";
import type { EditorEnCurso } from "@/lib/borradores-editores";
import { Button } from "@/components/ui/button";

export function EditoresPendientes({
  editores,
  alContinuar,
  alEliminar,
  abriendo,
}: {
  editores: EditorEnCurso[];
  alContinuar: (editor: EditorEnCurso) => void;
  alEliminar: (editor: EditorEnCurso) => void;
  abriendo: boolean;
}) {
  if (!editores.length) return null;

  return (
    <section aria-label="Borradores de productos" className="rounded-lg border border-dashed px-3 py-2">
      <h3 className="text-sm font-medium">Borradores de productos</h3>
      <ul className="divide-y">
        {editores.map((editor) => {
          const nombre = editor.tipo === "corte" ? "Corte a medida" : "Producto terminado";
          return (
            <li key={JSON.stringify([editor.tipo, editor.clave])} className="flex items-center gap-2 py-2">
              <FilePen className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">{editor.clave ? `Edición de ${nombre.toLowerCase()}` : nombre}</span>
              <Button type="button" size="sm" variant="outline" disabled={abriendo} onClick={() => alContinuar(editor)}>
                Continuar<span className="sr-only"> {nombre.toLowerCase()}</span>
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={abriendo}
                aria-label={`Eliminar borrador de ${nombre.toLowerCase()}`}
                onClick={() => alEliminar(editor)}
              >
                <Trash2 />
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
