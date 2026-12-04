"use client";

/**
 * La conversación con un asistente que trabaja en segundo plano: el de un
 * diseño (`PanelChat`) o el de un proyecto (`ChatProyecto`).
 *
 * Mandar un mensaje arranca una ejecución en el servidor (`/api/disenos/chat`)
 * y aquí solo se miran sus eventos (`observarEjecucion`). Al abrir, si hay una
 * ejecución viva, se pone al día y la sigue mirando: cerrar la pestaña no corta
 * nada. Cuando el turno termina se vuelve a leer la conversación guardada.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReferenciaCara } from "@/lib/cad/caras";
import type { AdjuntoCad } from "@/lib/cad/adjuntos";
import type { PreguntaAgente } from "@/lib/cad/pregunta";
import type { EstadoEjecucion } from "@/lib/cad/ejecuciones";
import type { ActividadChat, MensajeChat } from "./chat-mensajes";
import type { EventoChat } from "./chat-sse";
import { buscarEjecucionActiva, observarEjecucion } from "./use-ejecucion";

const ERROR_RED = "No se pudo hablar con el asistente. Revisa tu conexión e intenta de nuevo.";

export type Fase = "cargando" | "lista" | "sin_historial";

/** Cómo terminó un turno: `devuelto` si se detuvo sin dejar nada y lo escrito vuelve al compositor. */
export type FinTurno = "listo" | "devuelto";

/** Un mensaje guardado, como lo devuelven `cargarMensajes` y `cargarMensajesProyecto`. */
export type MensajeGuardado = {
  id: string;
  rol: "usuario" | "asistente";
  contenido: string;
  herramientas: { nombre: string; ok: boolean; resumen: string; imagen?: string; aviso?: string }[];
  referencias: ReferenciaCara[];
  adjuntos: AdjuntoCad[];
};

const deGuardado = (m: MensajeGuardado): MensajeChat => ({
  id: m.id,
  rol: m.rol,
  contenido: m.contenido,
  actividad: m.herramientas.map((h) => ({ ...h, estado: "fin" as const })),
  referencias: m.referencias,
  adjuntos: m.adjuntos,
});

export type Destino = { disenoId: string; personalizado?: boolean } | { proyectoId: string };

export function useChatAgente(opciones: {
  destino: Destino;
  cargarHistorial: () => Promise<MensajeGuardado[]>;
  /** Un evento que no es del texto (el diseño nuevo, el nombre). `historico`: ya había pasado al abrir. */
  alEvento?: (evento: EventoChat, historico: boolean) => void;
  /** Terminó de mirarse un turno. */
  alTerminar?: () => void;
}) {
  const clave = "disenoId" in opciones.destino ? `d:${opciones.destino.disenoId}` : `p:${opciones.destino.proyectoId}`;
  const opcionesRef = useRef(opciones);
  useEffect(() => {
    opcionesRef.current = opciones;
  });

  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [fase, setFase] = useState<Fase>("cargando");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** El mensaje del turno que falló sin dejar nada, para "Reintentar". */
  const [pendiente, setPendiente] = useState<{ mensaje: string; referencias: ReferenciaCara[]; adjuntos: AdjuntoCad[] } | null>(null);
  /** Falta la clave del modelo: no es algo que se arregle reintentando. */
  const [sinConfigurar, setSinConfigurar] = useState<string | null>(null);
  const [pregunta, setPregunta] = useState<{ ejecucionId: string; pregunta: PreguntaAgente } | null>(null);
  const [respondiendo, setRespondiendo] = useState(false);
  const [estado, setEstado] = useState<EstadoEjecucion | null>(null);

  /** El turno que se está mirando. */
  const enCurso = useRef<{ ejecucionId: string | null; control: AbortController; detenido: boolean } | null>(null);

  const recargar = useCallback(async () => {
    const guardados = await opcionesRef.current.cargarHistorial();
    setMensajes(guardados.map(deGuardado));
  }, []);

  /**
   * Mira la ejecución `ejecucionId` y pinta lo que hace en la burbuja
   * `idRespuesta` (y el mensaje de la persona en `idUsuario`). Al terminar,
   * vuelve a leer la conversación guardada.
   */
  const seguir = useCallback(
    async (ejecucionId: string, ids: { usuario: string; respuesta: string }, ponerseAlDia: boolean) => {
      const control = enCurso.current?.control ?? new AbortController();
      enCurso.current = { ejecucionId, control, detenido: enCurso.current?.detenido ?? false };
      setEnviando(true);
      let produjo = false;
      let fallo: string | null = null;

      const cambiar = (id: string, cambio: (m: MensajeChat) => MensajeChat) =>
        setMensajes((todos) => todos.map((m) => (m.id === id ? cambio(m) : m)));
      const enRespuesta = (cambio: (m: MensajeChat) => MensajeChat) => cambiar(ids.respuesta, cambio);
      const cerrarActividad = (nombre: string, fin: Omit<ActividadChat, "nombre" | "estado">) =>
        enRespuesta((m) => {
          const i = m.actividad.findIndex((a) => a.nombre === nombre && a.estado === "inicio");
          if (i === -1) return { ...m, actividad: [...m.actividad, { nombre, estado: "fin", ...fin }] };
          const actividad = [...m.actividad];
          actividad[i] = { nombre, estado: "fin", ...fin };
          return { ...m, actividad };
        });

      await observarEjecucion(ejecucionId, {
        senal: control.signal,
        ponerseAlDia,
        alEstado: (e) => setEstado(e.estado),
        alEvento: (evento, historico) => {
          switch (evento.tipo) {
            case "inicio":
              cambiar(ids.usuario, (m) => ({
                ...m,
                contenido: evento.encargo ? `(Encargo del agente del proyecto)\n${evento.mensaje}` : evento.mensaje,
                referencias: evento.referencias ?? [],
                adjuntos: evento.adjuntos ?? [],
              }));
              break;
            case "razonamiento":
              enRespuesta((m) => ({ ...m, razonamiento: (m.razonamiento ?? "") + evento.delta, pensando: true }));
              break;
            case "texto":
              produjo = true;
              enRespuesta((m) => ({ ...m, contenido: m.contenido + evento.delta, pensando: false }));
              break;
            case "herramienta":
              produjo = true;
              if (evento.estado === "inicio") {
                enRespuesta((m) => ({
                  ...m,
                  pensando: false,
                  actividad: [...m.actividad, { nombre: evento.nombre, estado: "inicio", ok: true, resumen: "" }],
                }));
              } else
                cerrarActividad(evento.nombre, {
                  ok: evento.ok,
                  resumen: evento.resumen ?? "",
                  ...(evento.imagen ? { imagen: evento.imagen } : {}),
                  ...(evento.aviso ? { aviso: evento.aviso } : {}),
                });
              break;
            case "pregunta":
              produjo = true;
              setPregunta({ ejecucionId, pregunta: evento.pregunta });
              setEstado("esperando_respuesta");
              enRespuesta((m) => ({
                ...m,
                pensando: false,
                actividad: [...m.actividad, { nombre: "preguntar_usuario", estado: "inicio", ok: true, resumen: evento.pregunta.pregunta }],
              }));
              break;
            case "respuesta":
              setPregunta(null);
              setEstado("corriendo");
              cerrarActividad("preguntar_usuario", { ok: true, resumen: evento.texto });
              break;
            case "estado":
              setEstado(evento.estado);
              break;
            case "error":
              fallo = evento.mensaje;
              break;
            case "diseno":
            case "nombre":
              opcionesRef.current.alEvento?.(evento, historico);
              break;
            case "fin":
              break;
          }
        },
      });

      const cortado = control.signal.aborted && !enCurso.current?.detenido;
      return { produjo, fallo, cortado };
    },
    [],
  );

  /** Termina de mirar un turno: deja la pantalla como quedó guardado. */
  const cerrarTurno = useCallback(
    async (r: { produjo: boolean; fallo: string | null; cortado: boolean }, ids: { usuario: string; respuesta: string }) => {
      setPregunta(null);
      setEstado(null);
      enCurso.current = null;
      setEnviando(false);
      if (r.cortado) return;
      opcionesRef.current.alTerminar?.();
      if (r.fallo) setError(r.fallo);
      if (r.produjo) {
        await recargar().catch(() => {});
      } else {
        setMensajes((todos) => todos.filter((m) => m.id !== ids.usuario && m.id !== ids.respuesta));
      }
    },
    [recargar],
  );

  // La conversación guardada y, si hay un turno corriendo, ponerse al día y seguirlo.
  useEffect(() => {
    let vigente = true;
    const control = new AbortController();
    void (async () => {
      try {
        const guardados = await opcionesRef.current.cargarHistorial();
        if (!vigente) return;
        setMensajes((actuales) => [...guardados.map(deGuardado), ...actuales]);
        setFase("lista");
      } catch {
        if (vigente) setFase("sin_historial");
      }
      const viva = await buscarEjecucionActiva(opcionesRef.current.destino).catch(() => null);
      if (!vigente || !viva || enCurso.current) return;
      const ids = { usuario: crypto.randomUUID(), respuesta: crypto.randomUUID() };
      setMensajes((m) => [
        ...m,
        { id: ids.usuario, rol: "usuario", contenido: "", actividad: [] },
        { id: ids.respuesta, rol: "asistente", contenido: "", actividad: [] },
      ]);
      enCurso.current = { ejecucionId: viva.id, control, detenido: false };
      setEstado(viva.estado);
      const r = await seguir(viva.id, ids, true);
      if (vigente) await cerrarTurno(r, ids);
    })();
    return () => {
      vigente = false;
      control.abort();
      // Salir solo deja de mirar: el turno sigue en el servidor.
      enCurso.current?.control.abort();
      enCurso.current = null;
    };
  }, [clave, seguir, cerrarTurno]);

  const enviar = useCallback(
    async (mensaje: string, referencias: ReferenciaCara[] = [], adjuntos: AdjuntoCad[] = []): Promise<FinTurno> => {
      const limpio = mensaje.trim();
      if ((!limpio && adjuntos.length === 0) || enCurso.current) return "listo";

      const control = new AbortController();
      enCurso.current = { ejecucionId: null, control, detenido: false };
      const ids = { usuario: crypto.randomUUID(), respuesta: crypto.randomUUID() };
      setError(null);
      setPendiente(null);
      setEnviando(true);
      setEstado("corriendo");
      setMensajes((m) => [
        ...m,
        { id: ids.usuario, rol: "usuario", contenido: limpio, actividad: [], referencias, adjuntos },
        { id: ids.respuesta, rol: "asistente", contenido: "", actividad: [] },
      ]);

      let ejecucionId: string | null = null;
      let fallo: string | null = null;
      let ocupadoCon: string | null = null;
      try {
        const res = await fetch("/api/disenos/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...opcionesRef.current.destino,
            mensaje: limpio,
            ...(referencias.length ? { referencias } : {}),
            ...(adjuntos.length ? { adjuntos } : {}),
          }),
        });
        const cuerpo = (await res.json().catch(() => ({}))) as { ejecucionId?: string; error?: string; codigo?: string };
        if (res.ok && cuerpo.ejecucionId) ejecucionId = cuerpo.ejecucionId;
        else {
          fallo = cuerpo.error ?? "El asistente no respondió. Intenta de nuevo.";
          if (cuerpo.codigo === "llm_no_configurado") setSinConfigurar(fallo);
          if (cuerpo.codigo === "ocupado" && cuerpo.ejecucionId) ocupadoCon = cuerpo.ejecucionId;
        }
      } catch {
        fallo = ERROR_RED;
      }

      if (!ejecucionId) {
        // No empezó: el mensaje vuelve al compositor (si ya había un turno, se pone a mirarlo).
        setMensajes((todos) => todos.filter((m) => m.id !== ids.usuario && m.id !== ids.respuesta));
        enCurso.current = null;
        setEnviando(false);
        setEstado(null);
        if (ocupadoCon) {
          const otros = { usuario: crypto.randomUUID(), respuesta: crypto.randomUUID() };
          setMensajes((m) => [
            ...m,
            { id: otros.usuario, rol: "usuario", contenido: "", actividad: [] },
            { id: otros.respuesta, rol: "asistente", contenido: "", actividad: [] },
          ]);
          enCurso.current = { ejecucionId: ocupadoCon, control, detenido: false };
          void seguir(ocupadoCon, otros, true).then((r) => cerrarTurno(r, otros));
          return "devuelto";
        }
        if (fallo) {
          setError(fallo);
          setPendiente({ mensaje: limpio, referencias, adjuntos });
        }
        return "devuelto";
      }

      const r = await seguir(ejecucionId, ids, false);
      const detenido = enCurso.current?.detenido ?? false;
      await cerrarTurno(r, ids);
      if (!r.produjo && r.fallo && !detenido) setPendiente({ mensaje: limpio, referencias, adjuntos });
      return !r.produjo && detenido ? "devuelto" : "listo";
    },
    [seguir, cerrarTurno],
  );

  const detener = useCallback(() => {
    const actual = enCurso.current;
    if (!actual?.ejecucionId) return;
    actual.detenido = true;
    void fetch(`/api/disenos/ejecuciones/${actual.ejecucionId}/detener`, { method: "POST" }).catch(() => {});
  }, []);

  const responder = useCallback(
    async (respuesta: string) => {
      if (!pregunta) return;
      setRespondiendo(true);
      try {
        const res = await fetch(`/api/disenos/ejecuciones/${pregunta.ejecucionId}/responder`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ respuesta }),
        });
        if (!res.ok) {
          const cuerpo = (await res.json().catch(() => ({}))) as { error?: string };
          setError(cuerpo.error ?? "No se pudo enviar la respuesta.");
        } else {
          setError(null);
          setPregunta(null);
          setEstado("corriendo");
        }
      } catch {
        setError(ERROR_RED);
      } finally {
        setRespondiendo(false);
      }
    },
    [pregunta],
  );

  return {
    mensajes,
    fase,
    enviando,
    error,
    pendiente,
    sinConfigurar,
    pregunta: pregunta?.pregunta ?? null,
    respondiendo,
    estado,
    enviar,
    detener,
    responder,
    /** Vuelve a leer la conversación guardada (si no hay un turno en pantalla). */
    recargar: useCallback(async () => {
      if (!enCurso.current) await recargar().catch(() => {});
    }, [recargar]),
  };
}
