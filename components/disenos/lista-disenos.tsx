"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeft, Box, Check, FolderKanban, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  crearDiseno,
  crearDisenoDesdePlantilla,
  crearProyectoAccion,
  eliminarDiseno,
  renombrarDiseno,
} from "@/app/(app)/disenos/acciones";
import { textoDeResumen } from "@/lib/cad/proyectos";
import type { ProyectoConResumen } from "@/lib/cad/proyectos-servidor";
import type { DisenoCad, PlantillaCad } from "@/lib/cad/tipos";
import { momentoEnLima } from "@/lib/fecha";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OpcionesDiseno } from "./opciones-diseno";
import { AvisoMotor, CatalogoPlantillas } from "./panel-diseno";

/**
 * Los diseños guardados y las dos formas de empezar uno nuevo.
 */
export function ListaDisenos({
  disenos,
  proyectos,
  plantillas,
}: {
  /** Los diseños sueltos: los de un proyecto se ven dentro de su proyecto. */
  disenos: DisenoCad[];
  proyectos: ProyectoConResumen[];
  /** Para mostrar el nombre de la plantilla; vacío si el motor no respondió. */
  plantillas: PlantillaCad[];
}) {
  const router = useRouter();
  const [creando, empezarCreacion] = useTransition();
  const [eligiendoPlantilla, setEligiendoPlantilla] = useState(false);
  const [ocupado, empezar] = useTransition();
  const [editando, setEditando] = useState<{ id: string; nombre: string } | null>(null);
  /** El nombre del proyecto que se está escribiendo; `null` si no se está creando uno. */
  const [nuevoProyecto, setNuevoProyecto] = useState<string | null>(null);

  const nombrePlantilla = (codigo: string | null) =>
    codigo === null
      ? "Sin plantilla todavía"
      : (plantillas.find((p) => p.codigo === codigo)?.nombre ?? codigo);

  function nuevo(plantilla?: PlantillaCad) {
    empezarCreacion(async () => {
      try {
        const { id } = plantilla ? await crearDisenoDesdePlantilla(plantilla.codigo) : await crearDiseno();
        router.push(`/disenos/${id}?modo=${plantilla ? "plantilla" : "chat"}`);
      } catch {
        toast.error("No se pudo crear el diseño. Intenta de nuevo.");
      }
    });
  }

  function crearProyecto() {
    const nombre = nuevoProyecto?.trim();
    if (!nombre) return;
    empezar(async () => {
      try {
        const { id } = await crearProyectoAccion(nombre);
        router.push(`/disenos/proyectos/${id}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo crear el proyecto.");
      }
    });
  }

  function renombrar() {
    if (!editando) return;
    const { id, nombre } = editando;
    const limpio = nombre.trim();
    if (!limpio) return;
    empezar(async () => {
      try {
        await renombrarDiseno(id, limpio);
        setEditando(null);
        router.refresh();
      } catch {
        toast.error("No se pudo cambiar el nombre.");
      }
    });
  }

  function eliminar(id: string) {
    empezar(async () => {
      try {
        await eliminarDiseno(id);
        router.refresh();
      } catch {
        toast.error("No se pudo eliminar el diseño.");
      }
    });
  }

  return (
    <div className="px-4 py-5 md:px-6 md:py-6">
      <header className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">Diseños</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Piezas diseñadas con el asistente: render 3D, despiece y archivos de corte.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="h-10 gap-1.5" onClick={() => setNuevoProyecto("")} disabled={nuevoProyecto !== null}>
            <FolderKanban />
            Nuevo proyecto
          </Button>
        </div>
      </header>

      <section aria-labelledby="inicio-diseno" aria-busy={creando} className="mb-8 max-w-4xl">
        {eligiendoPlantilla && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mb-2"
            disabled={creando}
            onClick={() => setEligiendoPlantilla(false)}
          >
            <ArrowLeft /> Volver
          </Button>
        )}
        <h2 id="inicio-diseno" className="mb-5 text-2xl font-semibold tracking-tight sm:text-3xl">
          {eligiendoPlantilla ? "Elige una plantilla" : "¿Cómo quieres empezar?"}
        </h2>
        {eligiendoPlantilla ? (
          plantillas.length > 0 ? (
            <CatalogoPlantillas plantillas={plantillas} ocupado={creando} alElegir={nuevo} />
          ) : <AvisoMotor />
        ) : (
          <OpcionesDiseno alPersonalizar={() => nuevo()} alElegirPlantilla={() => setEligiendoPlantilla(true)} ocupado={creando} />
        )}
      </section>

      {(proyectos.length > 0 || nuevoProyecto !== null) && (
        <section aria-label="Proyectos" className="mb-6">
          <h2 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">Proyectos</h2>
          {nuevoProyecto !== null && (
            <form
              className="mb-2 flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                crearProyecto();
              }}
            >
              <Input
                autoFocus
                aria-label="Nombre del proyecto"
                placeholder="Nombre del proyecto (por ejemplo, Hurley Trujillo)"
                value={nuevoProyecto}
                maxLength={120}
                onChange={(e) => setNuevoProyecto(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setNuevoProyecto(null)}
              />
              <Button type="submit" size="icon-sm" disabled={ocupado || !nuevoProyecto.trim()}>
                <Check />
                <span className="sr-only">Crear proyecto</span>
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setNuevoProyecto(null)}>
                <X />
                <span className="sr-only">Cancelar</span>
              </Button>
            </form>
          )}
          <ul className="flex flex-col gap-2">
            {proyectos.map((p) => (
              <li
                key={p.id}
                className="bg-card hover:border-primary/40 relative flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors"
              >
                <span className="bg-muted text-muted-foreground grid size-12 shrink-0 place-items-center rounded-md">
                  <FolderKanban className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/disenos/proyectos/${p.id}`}
                    className="block truncate text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {p.nombre}
                  </Link>
                  <p className="text-muted-foreground truncate text-xs">
                    {textoDeResumen(p.resumen)} · {momentoEnLima(p.actualizado_en)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {proyectos.length > 0 && disenos.length > 0 && (
        <h2 className="text-muted-foreground mb-2 text-xs font-medium tracking-wide uppercase">Diseños sueltos</h2>
      )}

      {disenos.length === 0 && proyectos.length > 0 ? null : disenos.length === 0 ? (
        <div className="grid min-h-[40vh] place-items-center rounded-lg border border-dashed p-6 text-center">
          <div className="max-w-sm">
            <Box className="text-muted-foreground mx-auto size-6" aria-hidden />
            <p className="mt-2 text-sm font-medium">Todavía no hay diseños</p>
            <p className="text-muted-foreground mt-1 text-sm">
              Crea uno y dile al asistente qué necesitas: una caja, un display, un porta afiches…
            </p>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {disenos.map((d) => {
            const enEdicion = editando?.id === d.id;
            return (
              <li
                key={d.id}
                className="bg-card hover:border-primary/40 group relative flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors"
              >
                <span className="from-muted/40 to-muted grid h-12 w-[4.8rem] shrink-0 place-items-center overflow-hidden rounded-md bg-gradient-to-b">
                  {d.miniatura ? (
                    // eslint-disable-next-line @next/next/no-img-element -- PNG chico ya del tamaño justo; no pasa por el optimizador.
                    <img src={d.miniatura} alt="" loading="lazy" className="h-full w-full object-contain" />
                  ) : (
                    <Box className="text-muted-foreground size-4" aria-hidden />
                  )}
                </span>
                {enEdicion ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      renombrar();
                    }}
                  >
                    <Input
                      autoFocus
                      aria-label="Nombre del diseño"
                      value={editando.nombre}
                      maxLength={120}
                      onChange={(e) => setEditando({ id: d.id, nombre: e.target.value })}
                      onKeyDown={(e) => e.key === "Escape" && setEditando(null)}
                    />
                    <Button type="submit" size="icon-sm" disabled={ocupado || !editando.nombre.trim()}>
                      <Check />
                      <span className="sr-only">Guardar nombre</span>
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => setEditando(null)}>
                      <X />
                      <span className="sr-only">Cancelar</span>
                    </Button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      {/* El enlace cubre la fila entera; los botones van por encima. */}
                      <Link
                        href={`/disenos/${d.id}`}
                        className="block truncate text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
                      >
                        {d.nombre}
                      </Link>
                      <p className="text-muted-foreground truncate text-xs">
                        {nombrePlantilla(d.plantilla)} · versión {d.version} · {momentoEnLima(d.actualizado_en)}
                      </p>
                    </div>
                    <div className="relative z-10 flex shrink-0 gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setEditando({ id: d.id, nombre: d.nombre })}
                      >
                        <Pencil />
                        <span className="sr-only">Cambiar el nombre de {d.nombre}</span>
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger render={<Button variant="ghost" size="icon-sm" />}>
                          <Trash2 />
                          <span className="sr-only">Eliminar {d.nombre}</span>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>¿Eliminar este diseño?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Se borra «{d.nombre}» con todas sus versiones y su conversación. No se
                              puede deshacer.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction variant="destructive" onClick={() => eliminar(d.id)}>
                              Eliminar
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
