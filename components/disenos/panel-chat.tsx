"use client";

/**
 * La mitad izquierda de `/disenos`: la conversación con el asistente.
 *
 * El asistente trabaja en segundo plano (`use-chat-agente.ts`): mandar un
 * mensaje arranca un turno en el servidor y aquí se miran sus eventos, aunque se
 * cierre la pestaña y se vuelva. Cuando genera un diseño llega un evento
 * `diseno` y se le pasa al contexto compartido con `guardar: false` —el
 * servidor ya guardó la versión—, que es lo que mueve el visor y la pestaña
 * Parámetros. Si pregunta algo, sus opciones van en lugar del cuadro de texto.
 *
 * Los archivos adjuntos (imágenes y PDF) se suben primero, del navegador a
 * Storage (`adjuntos-navegador.ts`), y al asistente le llega su lista.
 *
 * La conversación guardada se lee al abrir, con una Server Action. El servidor
 * guarda el turno al cerrarlo, y si falla sin haber dicho nada no guarda nada,
 * así que ese turno también se quita de la pantalla y se puede reintentar.
 */

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Box, Frame, HelpCircle, Layers, Sparkles, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { cargarMensajes } from "@/app/(app)/disenos/acciones";
import { aliasEnTexto, type ReferenciaCara } from "@/lib/cad/caras";
import type { AdjuntoCad } from "@/lib/cad/adjuntos";
import { usePublicarAdjuntos, type AbrirAdjunto } from "./archivos-conversacion";
import {
  filtrarArchivos,
  liberarVistaPrevia,
  subirAdjuntos,
  type AdjuntoLocal,
} from "./adjuntos-navegador";
import { useDiseno } from "./diseno-contexto";
import { ChatCompositor } from "./chat-compositor";
import { ChatMensajes } from "./chat-mensajes";
import type { EventoChat } from "./chat-sse";
import { PreguntaAgenteTarjeta } from "./pregunta-agente";
import { AvisoEjecucion } from "./aviso-ejecucion";
import { useChatAgente } from "./use-chat-agente";

const SUGERENCIAS: { texto: string; icono: LucideIcon }[] = [
  { texto: "Una caja de 20 × 15 × 10 cm en acrílico de 3 mm con tapa", icono: Box },
  { texto: "Un porta afiche A4 vertical para mostrador", icono: Frame },
  { texto: "Un alzador de 30 × 20 × 15 cm en acrílico de 5 mm", icono: Layers },
  { texto: "¿Qué productos puedes diseñar?", icono: HelpCircle },
];

export interface BorradorChatDiseno {
  mensaje: string;
  setMensaje: Dispatch<SetStateAction<string>>;
}

export function PanelChat(props: {
  personalizado?: boolean;
  disenoId: string;
  onAdjuntos?: (archivos: AdjuntoCad[]) => void;
  onAbrirAdjunto?: AbrirAdjunto;
  /** El servidor le puso nombre al diseño tras el primer mensaje. */
  onNombre?: (nombre: string) => void;
  borrador?: BorradorChatDiseno;
}) {
  const { disenoId } = props;
  const onNombreRef = useRef(props.onNombre);
  useEffect(() => {
    onNombreRef.current = props.onNombre;
  }, [props.onNombre]);
  const {
    aplicar,
    mostrarMaterial,
    carasReferidas,
    quitarCara,
    setCarasReferidas,
    setModoCaras,
    revisarAjenos,
    vistaPrevia,
  } = useDiseno();
  const mostrarMaterialRef = useRef(mostrarMaterial);
  useEffect(() => {
    mostrarMaterialRef.current = mostrarMaterial;
  }, [mostrarMaterial]);

  const [textoLocal, setTextoLocal] = useState("");
  const texto = props.borrador?.mensaje ?? textoLocal;
  const setTexto = props.borrador?.setMensaje ?? setTextoLocal;
  /** Los archivos elegidos para el próximo mensaje. */
  const [adjuntos, setAdjuntos] = useState<AdjuntoLocal[]>([]);
  const [subiendo, setSubiendo] = useState(false);
  // Para revocar las miniaturas al salir sin que el efecto dependa de `adjuntos`.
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
  const cuadro = useRef<HTMLTextAreaElement>(null);

  /*
   * Las caras señaladas se escriben en el texto como `@cara1`: la que se señala
   * en el visor entra donde está el cursor, y la que se quita sale del texto.
   */
  const previas = useRef<ReferenciaCara[]>([]);
  useEffect(() => {
    const antes = new Set(previas.current.map((c) => c.alias));
    const ahora = new Set(carasReferidas.map((c) => c.alias));
    previas.current = carasReferidas;
    const nuevas = carasReferidas.flatMap((c) => (c.alias && !antes.has(c.alias) ? [c.alias] : []));
    const quitadas = [...antes].filter((a): a is string => !!a && !ahora.has(a));
    if (!nuevas.length && !quitadas.length) return;

    const el = cuadro.current;
    let cursor: number | null = null;
    setTexto((actual) => {
      let t = actual;
      for (const a of quitadas) t = t.replace(new RegExp(`[ \\t]?@${a}\\b`, "g"), "");
      const presentes = aliasEnTexto(t);
      const faltan = nuevas.filter((a) => !presentes.has(a));
      if (!faltan.length) return t;
      const pos = Math.min(el?.selectionStart ?? t.length, t.length);
      const antesDe = t.slice(0, pos);
      const despues = t.slice(pos);
      const menciones = faltan.map((a) => `@${a}`).join(" ");
      const izq = antesDe && !/\s$/.test(antesDe) ? " " : "";
      const der = despues.startsWith(" ") ? "" : " ";
      cursor = pos + izq.length + menciones.length + der.length;
      return antesDe + izq + menciones + der + despues;
    });
    // El cursor queda tras la mención, para seguir escribiendo.
    requestAnimationFrame(() => {
      if (cursor !== null && el) el.setSelectionRange(cursor, cursor);
    });
  }, [carasReferidas, setTexto]);

  /** Lo que se escribe. Borrar un `@caraN` a mano quita esa cara. */
  const alEscribir = (nuevo: string) => {
    setTexto(nuevo);
    const presentes = aliasEnTexto(nuevo);
    for (const c of carasReferidas) {
      if (c.alias && !presentes.has(c.alias)) quitarCara(c.clave);
    }
  };

  // `aplicar` puede cambiar de identidad entre renders; el turno en marcha usa la vigente.
  const aplicarRef = useRef(aplicar);
  useEffect(() => {
    aplicarRef.current = aplicar;
  }, [aplicar]);
  const revisarAjenosRef = useRef(revisarAjenos);
  useEffect(() => {
    revisarAjenosRef.current = revisarAjenos;
  }, [revisarAjenos]);
  // Si mientras el asistente trabaja alguien abre una versión vieja en vista
  // previa, lo que guarde el asistente no la tapa: queda en el historial.
  const vistaPreviaRef = useRef(vistaPrevia);
  useEffect(() => {
    vistaPreviaRef.current = vistaPrevia;
  }, [vistaPrevia]);

  const alEvento = useCallback((evento: EventoChat, historico: boolean) => {
    if (evento.tipo === "nombre") {
      onNombreRef.current?.(evento.nombre);
      return;
    }
    if (evento.tipo !== "diseno") return;
    // Lo de antes de abrir ya está en el diseño que se cargó: no se vuelve a aplicar.
    if (historico) return;
    // El servidor ya guardó la versión: aquí solo se muestra. Si la herramienta eligió
    // material, las pestañas Planchas y Costo lo muestran ya. Y se anota la versión nueva
    // (la guardó el asistente de quien chatea: no es un cambio ajeno).
    void revisarAjenosRef.current();
    if (vistaPreviaRef.current !== null) return;
    if (evento.material || evento.materiales) mostrarMaterialRef.current(evento.material ?? null, evento.materiales);
    void aplicarRef.current(evento.plantilla, evento.parametros, { guardar: false });
  }, []);

  const chat = useChatAgente({
    destino: { disenoId, personalizado: props.personalizado },
    cargarHistorial: useCallback(() => cargarMensajes(disenoId), [disenoId]),
    alEvento,
  });
  const { mensajes, fase, enviando, error, pendiente, sinConfigurar, enviar } = chat;
  usePublicarAdjuntos(mensajes, props.onAdjuntos);

  const enviarTexto = async () => {
    if ((!texto.trim() && adjuntos.length === 0) || enviando || subiendo) return;
    const mensaje = texto;
    const locales = adjuntos;
    // Solo van las caras que siguen mencionadas en el texto.
    const mencionadas = aliasEnTexto(mensaje);
    const referencias = carasReferidas.filter((c) => !c.alias || mencionadas.has(c.alias));
    setTexto("");
    setAdjuntos([]);
    // Lo señalado se va con este mensaje; el visor sale del modo selección.
    setCarasReferidas([]);
    if (referencias.length) setModoCaras(false);

    // Los archivos se suben antes: al asistente le llega la lista.
    let subidos: AdjuntoCad[] = [];
    if (locales.length) {
      setSubiendo(true);
      try {
        subidos = await subirAdjuntos(disenoId, locales);
      } catch (e) {
        // Todo vuelve al compositor, para intentarlo otra vez.
        toast.error(e instanceof Error ? e.message : "No se pudieron subir los archivos.");
        setTexto((actual) => actual || mensaje);
        setAdjuntos((actuales) => [...locales, ...actuales]);
        if (referencias.length) setCarasReferidas(referencias);
        return;
      } finally {
        setSubiendo(false);
      }
    }

    const fin = await enviar(mensaje, referencias, subidos);
    // Detenido sin respuesta (o sin empezar): el texto, las caras y los archivos vuelven al compositor.
    if (fin === "devuelto") {
      setTexto((actual) => actual || mensaje);
      if (referencias.length) setCarasReferidas(referencias);
      if (locales.length) setAdjuntos((actuales) => [...locales, ...actuales]);
    } else locales.forEach(liberarVistaPrevia);
  };

  const vacio = mensajes.length === 0 && !error;

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label="Asistente de diseños">
      {sinConfigurar ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-6 text-center">
          <p className="font-medium">El asistente no está disponible</p>
          <p className="text-muted-foreground max-w-sm text-sm">{sinConfigurar}</p>
          <p className="text-muted-foreground max-w-sm text-sm">
            {props.personalizado ? "Vuelve a intentar cuando el asistente esté disponible." : "Mientras tanto puedes diseñar en las pestañas Modelo y Parámetros."}
          </p>
        </div>
      ) : fase === "cargando" && vacio ? (
        <div className="text-muted-foreground flex flex-1 items-center justify-center text-sm">
          Cargando conversación…
        </div>
      ) : vacio ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-6 py-6 text-center">
          <div className="flex flex-col items-center gap-1">
            <span className="mb-2 grid size-12 place-items-center bg-primary/10 text-primary rounded-full">
              <Sparkles className="size-5" aria-hidden />
            </span>
            <p className="text-base font-semibold">Asistente de diseños</p>
            <p className="text-muted-foreground max-w-sm text-sm">
              {props.personalizado ? "Adjunta una foto o describe tu idea. Verás un primer modelo 3D que podrás ajustar en el chat." : "Describe el producto con sus medidas y el material. Puedes ajustar el modelo aquí o en Parámetros."}
            </p>
            {fase === "sin_historial" && (
              <p className="text-muted-foreground max-w-sm text-xs">
                No se pudo cargar la conversación anterior de este diseño.
              </p>
            )}
          </div>
          <ul className="flex w-full max-w-md flex-col gap-2">
            {SUGERENCIAS.map(({ texto, icono: Icono }) => (
              <li key={texto}>
                <button
                  type="button"
                  onClick={() => void enviar(texto)}
                  disabled={enviando}
                  className="group bg-card flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm shadow-xs transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:opacity-50"
                >
                  <Icono
                    className="text-muted-foreground size-4 shrink-0 transition-colors group-hover:text-primary"
                    aria-hidden
                  />
                  {texto}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ChatMensajes
          mensajes={mensajes}
          onAbrirAdjunto={props.onAbrirAdjunto}
          enviando={enviando}
          error={error}
          onReintentar={
            pendiente && !enviando
              ? () => void enviar(pendiente.mensaje, pendiente.referencias, pendiente.adjuntos)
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
        personalizado={props.personalizado}
        texto={texto}
        onTexto={alEscribir}
        onEnviar={() => void enviarTexto()}
        onDetener={chat.detener}
        enviando={enviando || subiendo}
        subiendo={subiendo}
        adjuntos={adjuntos}
        onAgregarArchivos={agregarArchivos}
        onQuitarAdjunto={quitarAdjunto}
        deshabilitado={sinConfigurar !== null}
        caras={carasReferidas}
        textareaRef={cuadro}
      />
      )}
    </section>
  );
}
