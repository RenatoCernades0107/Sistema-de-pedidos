"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import {
  ArrowLeft,
  Box,
  Check,
  CheckCheck,
  CircleAlert,
  CircleHelp,
  CirclePause,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  agregarDisenoAProyecto,
  aprobarProyectoAccion,
  eliminarProyectoAccion,
  quitarDisenoDeProyecto,
  renombrarProyectoAccion,
} from "@/app/(app)/disenos/acciones";
import { CorteConjunto } from "@/components/disenos/corte-conjunto";
import { ChatProyecto } from "@/components/disenos/chat-proyecto";
import { GaleriaAdjuntos } from "@/components/disenos/adjuntos-mensaje";
import { useArchivosConversacion } from "@/components/disenos/archivos-conversacion";
import { PreguntaAgenteTarjeta } from "@/components/disenos/pregunta-agente";
import { COLUMNAS_AJUSTABLES, SeparadorPaneles, useAnchoPaneles } from "@/components/disenos/separador-paneles";
import { useEjecucionesDeDisenos } from "@/components/disenos/use-ejecucion";
import { VisorAdjunto } from "@/components/disenos/visor-adjunto";
import { ESTADOS_EJECUCION, esActiva, type EjecucionResumen } from "@/lib/cad/ejecuciones";
import { cn } from "@/lib/utils";
import { textoDeResumen, type EstadoDiseno, type ResumenProyecto } from "@/lib/cad/proyectos";
import type { DisenoCad, PlantillaCad } from "@/lib/cad/tipos";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const ESTADOS: Record<EstadoDiseno, { texto: string; clase: string }> = {
  sin_version: { texto: "Sin empezar", clase: "text-muted-foreground" },
  plantilla: { texto: "Listo", clase: "" },
  borrador: { texto: "Borrador por aprobar", clase: "border-st-observado text-st-observado" },
  aprobado: { texto: "Aprobado", clase: "" },
};

/** Cómo se ve lo que hace el asistente de un diseño, en su fila. */
function EstadoAgente({ ejecucion }: { ejecucion: EjecucionResumen | undefined }) {
  if (!ejecucion) return null;
  const { estado } = ejecucion;
  const Icono =
    estado === "corriendo"
      ? Loader2
      : estado === "esperando_respuesta"
        ? CircleHelp
        : estado === "pausada"
          ? CirclePause
          : estado === "error"
            ? CircleAlert
            : Check;
  const activo = esActiva(estado);
  return (
    <p
      className={cn(
        "flex min-w-0 items-center gap-1 text-xs",
        estado === "esperando_respuesta" ? "text-primary" : estado === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <Icono className={cn("size-3.5 shrink-0", estado === "corriendo" && "animate-spin")} aria-hidden />
      <span className="shrink-0 font-medium">{ESTADOS_EJECUCION[estado]}</span>
      {(activo || estado === "error") && ejecucion.resumen && <span className="truncate">· {ejecucion.resumen}</span>}
    </p>
  );
}

/**
 * Un proyecto: a la izquierda, el chat con su agente, que crea los diseños y le
 * encarga el trabajo al asistente de cada uno; al costado, los diseños, con lo
 * que está haciendo cada asistente al día (en paralelo y en segundo plano).
 * Cada diseño abre su pantalla, con su chat y su visor de siempre.
 * Administración aprueba de una vez los que están en borrador.
 */
export function VistaProyecto({
  proyecto,
  disenos,
  resumen,
  plantillas,
  puedeAprobar,
}: {
  proyecto: { id: string; nombre: string };
  disenos: DisenoCad[];
  resumen: ResumenProyecto;
  plantillas: PlantillaCad[];
  puedeAprobar: boolean;
}) {
  const router = useRouter();
  const [ocupado, empezar] = useTransition();
  const [agregando, empezarAgregar] = useTransition();
  const [editando, setEditando] = useState<string | null>(null);
  const [vistaMovil, setVistaMovil] = useState<"chat" | "disenos">("chat");
  const { archivos, archivo, actualizar, abrir, cerrar } = useArchivosConversacion();
  const { ancho, setAncho, estilo } = useAnchoPaneles();
  /** La pregunta de un asistente de diseño que se está contestando desde aquí. */
  const [contestando, setContestando] = useState<{ ejecucion: EjecucionResumen; nombre: string } | null>(null);
  const [enviandoRespuesta, setEnviandoRespuesta] = useState(false);
  /** Sube cuando un asistente de diseño terminó: el chat del proyecto relee su aviso. */
  const [avisos, setAvisos] = useState(0);

  // Cuando un asistente termina, el diseño cambió (versión, estado) y el agente avisó en el chat.
  const ejecuciones = useEjecucionesDeDisenos(
    disenos.map((d) => d.id),
    useCallback(() => {
      router.refresh();
      setAvisos((n) => n + 1);
    }, [router]),
  );
  const trabajando = Object.values(ejecuciones).filter((e) => esActiva(e.estado)).length;
  const alCambiarChat = useCallback(() => router.refresh(), [router]);

  async function responderA(respuesta: string) {
    if (!contestando) return;
    setEnviandoRespuesta(true);
    try {
      const res = await fetch(`/api/disenos/ejecuciones/${contestando.ejecucion.id}/responder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ respuesta }),
      });
      if (!res.ok) {
        const cuerpo = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error(cuerpo.error ?? "No se pudo enviar la respuesta.");
      } else setContestando(null);
    } catch {
      toast.error("No se pudo enviar la respuesta. Revisa tu conexión.");
    } finally {
      setEnviandoRespuesta(false);
    }
  }

  const nombrePlantilla = (d: DisenoCad) =>
    d.plantilla === null
      ? "Sin plantilla todavía"
      : d.plantilla === "libre"
        ? "Diseño personalizado"
        : (plantillas.find((p) => p.codigo === d.plantilla)?.nombre ?? d.plantilla);

  function agregar() {
    empezarAgregar(async () => {
      try {
        const { id } = await agregarDisenoAProyecto(proyecto.id);
        router.push(`/disenos/${id}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo agregar el diseño.");
      }
    });
  }

  function renombrar() {
    const nombre = editando?.trim();
    if (!nombre) return;
    empezar(async () => {
      try {
        await renombrarProyectoAccion(proyecto.id, nombre);
        setEditando(null);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo cambiar el nombre.");
      }
    });
  }

  function aprobarTodo() {
    empezar(async () => {
      try {
        const n = await aprobarProyectoAccion(proyecto.id);
        toast.success(n === 1 ? "Se aprobó 1 diseño." : `Se aprobaron ${n} diseños.`);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo aprobar el proyecto.");
      }
    });
  }

  function quitar(id: string) {
    empezar(async () => {
      try {
        await quitarDisenoDeProyecto(id);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo quitar el diseño del proyecto.");
      }
    });
  }

  function eliminar() {
    empezar(async () => {
      try {
        await eliminarProyectoAccion(proyecto.id);
        router.push("/disenos");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo borrar el proyecto.");
      }
    });
  }

  const cabecera = (
    <header className={cn("flex shrink-0 flex-wrap items-end gap-3 border-b px-4 py-3 md:px-6", archivo && "max-lg:hidden")}>
      <div className="min-w-0 flex-1">
        <Link href="/disenos" className="text-muted-foreground hover:text-foreground mb-1 inline-flex items-center gap-1 text-xs">
          <ArrowLeft className="size-3.5" aria-hidden />
          Diseños
        </Link>
        {editando === null ? (
          <h1 className="flex items-center gap-1 text-lg font-semibold tracking-tight">
            <span className="truncate">{proyecto.nombre}</span>
            <Button variant="ghost" size="icon-sm" onClick={() => setEditando(proyecto.nombre)}>
              <Pencil />
              <span className="sr-only">Cambiar el nombre del proyecto</span>
            </Button>
          </h1>
        ) : (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              renombrar();
            }}
          >
            <Input
              autoFocus
              aria-label="Nombre del proyecto"
              value={editando}
              maxLength={120}
              onChange={(e) => setEditando(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setEditando(null)}
            />
            <Button type="submit" size="icon-sm" disabled={ocupado || !editando.trim()}>
              <Check />
              <span className="sr-only">Guardar nombre</span>
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => setEditando(null)}>
              <X />
              <span className="sr-only">Cancelar</span>
            </Button>
          </form>
        )}
        <p className="text-muted-foreground text-xs">
          {textoDeResumen(resumen)}
          {resumen.borradores > 0 && ` · ${resumen.borradores} por aprobar`}
          {resumen.sinVersion > 0 && ` · ${resumen.sinVersion} sin empezar`}
          {trabajando > 0 && ` · ${trabajando === 1 ? "1 asistente trabajando" : `${trabajando} asistentes trabajando`}`}
        </p>
      </div>

      {archivos.length > 0 && (
        <div className="order-last min-w-0 basis-full self-center sm:order-none sm:flex-[2_1_0%]">
          <GaleriaAdjuntos adjuntos={archivos} activo={archivo?.ruta} onAbrir={abrir} enFila />
        </div>
      )}

      {puedeAprobar && (
        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="outline" size="sm" className="gap-1.5" disabled={ocupado || resumen.borradores === 0} />}>
            <CheckCheck />
            Aprobar todo
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Aprobar los diseños del proyecto?</AlertDialogTitle>
              <AlertDialogDescription>
                Se {resumen.borradores === 1 ? "aprueba 1 diseño personalizado" : `aprueban ${resumen.borradores} diseños personalizados`} en
                su versión actual y ya se podrá bajar su DXF para producción. Si alguien guarda una versión nueva
                después, esa vuelve a quedar en borrador.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={aprobarTodo}>Aprobar</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </header>
  );

  const panel = (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          Diseños <span className="text-muted-foreground font-normal">({disenos.length})</span>
        </h2>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={agregar} disabled={agregando}>
          {agregando ? <Loader2 className="animate-spin" /> : <Plus />}
          Agregar diseño
        </Button>
      </div>

      {disenos.length === 0 ? (
        <div className="rounded-lg border border-dashed p-5 text-center">
          <Box className="text-muted-foreground mx-auto size-6" aria-hidden />
          <p className="mt-2 text-sm font-medium">Este proyecto no tiene diseños</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Adjunta el plano en el chat y pídele al agente que cree un diseño por cada pieza, o agrega uno a mano.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Diseños del proyecto">
          {disenos.map((d) => {
            const estado = ESTADOS[d.estado];
            const ejecucion = ejecuciones[d.id];
            const pregunta = ejecucion?.estado === "esperando_respuesta" ? ejecucion.pregunta : null;
            return (
              <li key={d.id} className="bg-card hover:border-primary/40 relative flex gap-3 rounded-lg border p-2.5 transition-colors">
                <span className="from-muted/40 to-muted grid size-14 shrink-0 place-items-center overflow-hidden rounded-md bg-gradient-to-b">
                  {d.miniatura ? (
                    // eslint-disable-next-line @next/next/no-img-element -- PNG chico ya del tamaño justo; no pasa por el optimizador.
                    <img src={d.miniatura} alt="" loading="lazy" className="h-full w-full object-contain" />
                  ) : (
                    <Box className="text-muted-foreground size-5" aria-hidden />
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-start gap-1">
                    <Link
                      href={`/disenos/${d.id}`}
                      className="focus-visible:after:ring-ring min-w-0 flex-1 truncate text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2"
                    >
                      {d.nombre}
                    </Link>
                    <AlertDialog>
                      <AlertDialogTrigger render={<Button variant="ghost" size="icon-xs" className="text-muted-foreground relative z-10 -mt-0.5" />}>
                        <Unlink />
                        <span className="sr-only">Quitar {d.nombre} del proyecto</span>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Quitar del proyecto?</AlertDialogTitle>
                          <AlertDialogDescription>
                            «{d.nombre}» sigue existiendo, con todo su historial, pero queda como diseño suelto.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => quitar(d.id)}>Quitar</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                  <p className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
                    <Badge variant={d.estado === "borrador" ? "outline" : "secondary"} className={`h-4 px-1.5 text-2xs ${estado.clase}`}>
                      {estado.texto}
                    </Badge>
                    <span className="truncate">
                      {nombrePlantilla(d)}
                      {d.version > 0 && ` · v${d.version}`}
                    </span>
                  </p>
                  <EstadoAgente ejecucion={ejecucion} />
                  {pregunta && ejecucion && (
                    <Button
                      size="xs"
                      className="relative z-10 mt-0.5 gap-1 self-start"
                      onClick={() => setContestando({ ejecucion, nombre: d.nombre })}
                    >
                      <CircleHelp className="size-3.5" />
                      Responder
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {disenos.length > 0 && (
        <details className="group rounded-lg border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Corte conjunto y DXF</summary>
          <div className="border-t p-3">
            <CorteConjunto proyectoId={proyecto.id} nombreProyecto={proyecto.nombre} />
          </div>
        </details>
      )}

      <div className="border-t pt-3">
        <AlertDialog>
          <AlertDialogTrigger render={<Button variant="ghost" size="sm" className="text-destructive gap-1.5" disabled={ocupado} />}>
            <Trash2 />
            Borrar proyecto
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Borrar el proyecto?</AlertDialogTitle>
              <AlertDialogDescription>
                Se borra «{proyecto.nombre}» y la conversación con su agente, pero sus{" "}
                {disenos.length === 1 ? "diseño queda" : `${disenos.length} diseños quedan`} como diseños sueltos: no se pierde
                nada de ellos.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={eliminar}>
                Borrar proyecto
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-3.5rem-1px-5rem)] min-h-0 flex-col md:h-[calc(100dvh-3.5rem-1px)]">
      {cabecera}
      <div className={cn("flex shrink-0 border-b lg:hidden", archivo && "hidden")} role="tablist" aria-label="Vista del proyecto">
        {(["chat", "disenos"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={vistaMovil === v}
            onClick={() => setVistaMovil(v)}
            className={cn(
              "flex-1 border-b-2 px-3 py-2 text-sm font-medium",
              vistaMovil === v ? "border-primary text-foreground" : "text-muted-foreground border-transparent",
            )}
          >
            {v === "chat" ? "Chat" : `Diseños (${disenos.length})`}
            {v === "disenos" && trabajando > 0 && <Loader2 className="ml-1 inline size-3.5 animate-spin" aria-hidden />}
          </button>
        ))}
      </div>
      <div
        className={cn(
          "relative grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)]",
          archivo ? COLUMNAS_AJUSTABLES : "lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]",
        )}
        style={archivo ? estilo : undefined}
      >
        <div className={cn("min-h-0 min-w-0", (archivo || vistaMovil !== "chat") && "hidden lg:block")}>
          <ChatProyecto
            proyectoId={proyecto.id}
            onCambio={alCambiarChat}
            avisoNuevo={avisos}
            onAdjuntos={actualizar}
            onAbrirAdjunto={abrir}
          />
        </div>
        <aside
          className={cn(
            "bg-muted/20 min-h-0 min-w-0 overflow-y-auto lg:border-l",
            archivo ? "hidden" : vistaMovil !== "disenos" && "hidden lg:block",
          )}
          aria-label="Diseños"
        >
          {panel}
        </aside>
        {archivo && (
          <>
            <SeparadorPaneles ancho={ancho} onAncho={setAncho} />
            <VisorAdjunto key={archivo.ruta} adjunto={archivo} onCerrar={() => cerrar()} className="lg:col-start-2" />
          </>
        )}
      </div>

      <Sheet open={contestando !== null} onOpenChange={(abierto) => !abierto && setContestando(null)}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{contestando?.nombre}</SheetTitle>
            <SheetDescription>Su asistente espera tu respuesta para seguir.</SheetDescription>
          </SheetHeader>
          {contestando?.ejecucion.pregunta && (
            <PreguntaAgenteTarjeta
              pregunta={contestando.ejecucion.pregunta}
              onResponder={(r) => void responderA(r)}
              enviando={enviandoRespuesta}
            />
          )}
          {contestando && (
            <Link href={`/disenos/${contestando.ejecucion.disenoId}`} className="text-primary mx-4 text-sm underline-offset-4 hover:underline">
              Abrir el diseño y ver su conversación
            </Link>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
