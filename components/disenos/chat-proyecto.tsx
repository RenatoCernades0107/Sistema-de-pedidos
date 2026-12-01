"use client";

/**
 * El chat con el agente de un proyecto: organiza el trabajo, crea los diseños
 * y se los encarga al asistente de cada uno, que trabaja en paralelo. Como el
 * de un diseño (`PanelChat`), corre en segundo plano y puede preguntar; no hay
 * visor ni caras que señalar. Los archivos van a la carpeta del proyecto y se
 * copian a los diseños que cree.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderKanban, ListChecks, Sparkles, Upload, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { cargarMensajesProyecto } from "@/app/(app)/disenos/acciones";
import type { AdjuntoCad } from "@/lib/cad/adjuntos";
import { usePublicarAdjuntos, type AbrirAdjunto } from "./archivos-conversacion";
import { filtrarArchivos, liberarVistaPrevia, subirAdjuntos, type AdjuntoLocal } from "./adjuntos-navegador";
import { ChatCompositor } from "./chat-compositor";
import { ChatMensajes } from "./chat-mensajes";
import { PreguntaAgenteTarjeta } from "./pregunta-agente";
import { AvisoEjecucion } from "./aviso-ejecucion";
import { useChatAgente } from "./use-chat-agente";

const SUGERENCIAS: { texto: string; icono: LucideIcon }[] = [
  { texto: "Te adjunto el plano: crea un diseño por cada pieza y avánzalos todos", icono: Upload },
  { texto: "¿Cómo van los diseños del proyecto?", icono: ListChecks },
  { texto: "Encarga a cada diseño elegir su material y calcular su costo", icono: FolderKanban },
];

export function ChatProyecto({
  proyectoId,
  onCambio,
  avisoNuevo,
  onAdjuntos,
  onAbrirAdjunto,
}: {
  proyectoId: string;
  onAdjuntos: (archivos: AdjuntoCad[]) => void;
  onAbrirAdjunto: AbrirAdjunto;
  /** Terminó un turno del agente (pudo crear diseños o encargar trabajo). */
  onCambio?: () => void;
  /** Cambia cuando un diseño terminó su encargo: se vuelve a leer la conversación. */
  avisoNuevo?: number;
}) {
  const onCambioRef = useRef(onCambio);
  useEffect(() => {
    onCambioRef.current = onCambio;
  }, [onCambio]);

  const chat = useChatAgente({
    destino: { proyectoId },
    cargarHistorial: useCallback(() => cargarMensajesProyecto(proyectoId), [proyectoId]),
    alTerminar: useCallback(() => onCambioRef.current?.(), []),
  });
  const { recargar } = chat;
  usePublicarAdjuntos(chat.mensajes, onAdjuntos);

  // Cuando un diseño termina su encargo, su aviso ya está en la conversación guardada.
  useEffect(() => {
    if (avisoNuevo) void recargar();
  }, [avisoNuevo, recargar]);

  const [texto, setTexto] = useState("");
  const [adjuntos, setAdjuntos] = useState<AdjuntoLocal[]>([]);
  const [subiendo, setSubiendo] = useState(false);
  const adjuntosRef = useRef<AdjuntoLocal[]>([]);
  useEffect(() => {
    adjuntosRef.current = adjuntos;
  }, [adjuntos]);
  useEffect(() => () => adjuntosRef.current.forEach(liberarVistaPrevia), []);

  const agregarArchivos = (archivos: File[]) => {
    const { agregados, avisos } = filtrarArchivos(archivos, adjuntosRef.current.length);
    for (const aviso of avisos) toast.error(aviso);
    if (agregados.length) setAdjuntos((a) => [...a, ...agregados]);
  };
  const quitarAdjunto = (id: string) =>
    setAdjuntos((todos) => {
      const sale = todos.find((a) => a.id === id);
      if (sale) liberarVistaPrevia(sale);
      return todos.filter((a) => a.id !== id);
    });

  const enviarTexto = async (mensaje = texto) => {
    if ((!mensaje.trim() && adjuntos.length === 0) || chat.enviando || subiendo) return;
    const locales = adjuntos;
    setTexto("");
    setAdjuntos([]);
    let subidos: AdjuntoCad[] = [];
    if (locales.length) {
      setSubiendo(true);
      try {
        subidos = await subirAdjuntos(proyectoId, locales);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudieron subir los archivos.");
        setTexto((actual) => actual || mensaje);
        setAdjuntos((actuales) => [...locales, ...actuales]);
        return;
      } finally {
        setSubiendo(false);
      }
    }
    const fin = await chat.enviar(mensaje, [], subidos);
    if (fin === "devuelto") {
      setTexto((actual) => actual || mensaje);
      if (locales.length) setAdjuntos((actuales) => [...locales, ...actuales]);
    } else locales.forEach(liberarVistaPrevia);
  };

  const vacio = chat.mensajes.length === 0 && !chat.error;

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Agente del proyecto">
      {chat.sinConfigurar ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 text-center">
          <p className="font-medium">El asistente no está disponible</p>
          <p className="text-muted-foreground max-w-sm text-sm">{chat.sinConfigurar}</p>
        </div>
      ) : chat.fase === "cargando" && vacio ? (
        <div className="text-muted-foreground flex flex-1 items-center justify-center text-sm">Cargando conversación…</div>
      ) : vacio ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-6 py-6 text-center">
          <div className="flex flex-col items-center gap-1">
            <span className="bg-primary/10 text-primary mb-2 grid size-12 place-items-center rounded-full">
              <Sparkles className="size-5" aria-hidden />
            </span>
            <p className="text-base font-semibold">Agente del proyecto</p>
            <p className="text-muted-foreground max-w-sm text-sm">
              Adjunta el plano o describe el trabajo. El agente crea los diseños y se los encarga al asistente de cada uno:
              trabajan en paralelo y ves cómo va cada uno al costado.
            </p>
          </div>
          <ul className="flex w-full max-w-md flex-col gap-2">
            {SUGERENCIAS.map(({ texto: t, icono: Icono }) => (
              <li key={t}>
                <button
                  type="button"
                  onClick={() => setTexto(t)}
                  disabled={chat.enviando}
                  className="group bg-card hover:border-primary/50 hover:bg-primary/5 flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm shadow-xs transition-colors disabled:opacity-50"
                >
                  <Icono className="text-muted-foreground group-hover:text-primary size-4 shrink-0 transition-colors" aria-hidden />
                  {t}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ChatMensajes
          mensajes={chat.mensajes}
          onAbrirAdjunto={onAbrirAdjunto}
          enviando={chat.enviando}
          error={chat.error}
          onReintentar={
            chat.pendiente && !chat.enviando
              ? () => void chat.enviar(chat.pendiente!.mensaje, chat.pendiente!.referencias, chat.pendiente!.adjuntos)
              : null
          }
        />
      )}

      <AvisoEjecucion estado={chat.estado} />
      {chat.pregunta ? (
        <PreguntaAgenteTarjeta
          pregunta={chat.pregunta}
          onResponder={(r) => void chat.responder(r)}
          onDetener={chat.detener}
          enviando={chat.respondiendo}
        />
      ) : (
        <ChatCompositor
          texto={texto}
          onTexto={setTexto}
          onEnviar={() => void enviarTexto()}
          onDetener={chat.detener}
          enviando={chat.enviando || subiendo}
          subiendo={subiendo}
          adjuntos={adjuntos}
          onAgregarArchivos={agregarArchivos}
          onQuitarAdjunto={quitarAdjunto}
          deshabilitado={chat.sinConfigurar !== null}
        />
      )}
    </section>
  );
}
