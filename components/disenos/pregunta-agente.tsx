"use client";

/**
 * La pregunta que el asistente le hace a la persona (`preguntar_usuario`): las
 * opciones como botones (o casillas, si se pueden elegir varias) y, siempre,
 * "Otra respuesta…" para escribir lo que se quiera. Va en lugar del cuadro de
 * texto mientras el asistente espera.
 */

import { useState } from "react";
import { Check, CircleHelp, PenLine, Send, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PreguntaAgente } from "@/lib/cad/pregunta";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function PreguntaAgenteTarjeta({
  pregunta,
  onResponder,
  onDetener,
  enviando,
  titulo,
}: {
  pregunta: PreguntaAgente;
  onResponder: (respuesta: string) => void;
  /** Detener el turno en vez de contestar. */
  onDetener?: () => void;
  enviando?: boolean;
  /** Quién pregunta, si no es el asistente de esta conversación (p. ej. el de un diseño). */
  titulo?: string;
}) {
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [libre, setLibre] = useState(false);
  const [texto, setTexto] = useState("");

  const responderCon = (i: number) => {
    if (pregunta.multiple) {
      setElegidas((s) => {
        const n = new Set(s);
        if (n.has(i)) n.delete(i);
        else n.add(i);
        return n;
      });
      return;
    }
    onResponder(pregunta.opciones[i].etiqueta);
  };

  const enviarVarias = () => {
    const partes = [...elegidas].sort().map((i) => pregunta.opciones[i].etiqueta);
    if (texto.trim()) partes.push(texto.trim());
    if (partes.length) onResponder(partes.join("; "));
  };

  return (
    <div className="border-primary/30 bg-card mx-3 mb-3 flex flex-col gap-2 rounded-xl border p-3 shadow-xs" role="group" aria-label="Pregunta del asistente">
      <p className="flex items-start gap-2 text-sm font-medium">
        <CircleHelp className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          {titulo && <span className="text-muted-foreground block text-xs font-normal">{titulo}</span>}
          {pregunta.pregunta}
        </span>
      </p>
      <ul className="flex flex-col gap-1.5">
        {pregunta.opciones.map((o, i) => {
          const marcada = elegidas.has(i);
          return (
            <li key={i}>
              <button
                type="button"
                disabled={enviando}
                onClick={() => responderCon(i)}
                className={cn(
                  "hover:border-primary/50 hover:bg-primary/5 flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:opacity-50",
                  marcada && "border-primary bg-primary/5",
                )}
              >
                <span
                  className={cn(
                    "text-muted-foreground mt-0.5 grid size-5 shrink-0 place-items-center rounded border text-2xs",
                    marcada && "border-primary bg-primary text-primary-foreground",
                    !pregunta.multiple && "rounded-full",
                  )}
                  aria-hidden
                >
                  {marcada ? <Check className="size-3" /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{o.etiqueta}</span>
                  {o.descripcion && <span className="text-muted-foreground block text-xs">{o.descripcion}</span>}
                </span>
              </button>
            </li>
          );
        })}
        <li>
          {libre || pregunta.multiple ? (
            <div className="flex items-end gap-2">
              <Textarea
                autoFocus={libre}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (pregunta.multiple) enviarVarias();
                    else if (texto.trim()) onResponder(texto.trim());
                  }
                }}
                placeholder={pregunta.multiple ? "Algo más (opcional)…" : "Escribe tu respuesta…"}
                aria-label="Otra respuesta"
                className="min-h-10 flex-1 resize-none text-sm"
                maxLength={4000}
                rows={1}
              />
              <Button
                size="icon"
                aria-label="Enviar respuesta"
                disabled={enviando || (pregunta.multiple ? elegidas.size === 0 && !texto.trim() : !texto.trim())}
                onClick={() => (pregunta.multiple ? enviarVarias() : onResponder(texto.trim()))}
              >
                <Send className="size-4" />
              </Button>
            </div>
          ) : (
            <button
              type="button"
              disabled={enviando}
              onClick={() => setLibre(true)}
              className="text-muted-foreground hover:text-foreground flex w-full items-center gap-2.5 rounded-lg border border-dashed px-3 py-2 text-left text-sm transition-colors"
            >
              <PenLine className="size-4 shrink-0" aria-hidden />
              Otra respuesta…
            </button>
          )}
        </li>
      </ul>
      {onDetener && (
        <button
          type="button"
          onClick={onDetener}
          className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 self-end text-xs"
        >
          <Square className="size-3" aria-hidden />
          Detener sin contestar
        </button>
      )}
    </div>
  );
}
