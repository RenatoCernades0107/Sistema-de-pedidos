"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Film, Image as ImageIcon, Paperclip, Pencil, Plus, RefreshCw, Send, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import {
  enviarAAprobacionAccion,
  guardarPlantillaAccion,
  sincronizarPlantillasAccion,
  urlMediaAccion,
} from "@/app/(app)/marketing/acciones";
import {
  PIE_BAJA,
  PLANTILLAS_SUGERIDAS,
  type EntradaPlantilla,
  type HeaderPlantilla,
  type PlantillaMarketing,
} from "@/lib/marketing/tipos";
import { clienteNavegador } from "@/lib/supabase-cliente";
import { diaMesTexto } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BadgeEstadoPlantilla, Vacio } from "./comun";

const BUCKET = "marketing";
const MAX_CUERPO = 1024;
const MAX_PIE = 60;

const HEADERS: Record<HeaderPlantilla, string> = { NONE: "Sin cabecera", IMAGE: "Foto", VIDEO: "Video" };

/** Límites de Meta para la cabecera. */
const MEDIA: Record<Exclude<HeaderPlantilla, "NONE">, { tipos: string[]; acepta: string; maxMb: number; texto: string }> = {
  IMAGE: { tipos: ["image/jpeg", "image/png"], acepta: "image/jpeg,image/png", maxMb: 5, texto: "JPG o PNG, hasta 5 MB" },
  VIDEO: { tipos: ["video/mp4"], acepta: "video/mp4", maxMb: 16, texto: "MP4, hasta 16 MB" },
};

/** Nombre en Meta: minúsculas, números y guion bajo. */
const nombreMeta = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .slice(0, 512);

const archivoSeguro = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .slice(-80);

/** El cuerpo con {{nombre}} resaltado, como se verá con el nombre de cada contacto. */
function CuerpoConVariables({ texto }: { texto: string }) {
  const partes = texto.split(/(\{\{\s*nombre\s*\}\})/g);
  return (
    <>
      {partes.map((p, i) =>
        /^\{\{/.test(p) ? (
          <span key={i} className="bg-primary/10 text-primary rounded px-0.5 font-medium">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

export function Plantillas({ plantillas }: { plantillas: PlantillaMarketing[] }) {
  const router = useRouter();
  /** El formulario abierto: `editar` = cambiar un borrador que ya existe (el nombre no se toca). */
  const [dialogo, setDialogo] = useState<{ inicial: EntradaPlantilla; editar: boolean } | null>(null);
  const setNueva = (inicial: EntradaPlantilla) => setDialogo({ inicial, editar: false });
  const [sincronizando, sincronizar] = useTransition();
  const [enviando, setEnviando] = useState<string | null>(null);
  const [, enviar] = useTransition();

  const actualizar = () =>
    sincronizar(async () => {
      const r = await sincronizarPlantillasAccion();
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(r.data.actualizadas === 0 ? "Sin cambios en Meta" : `${r.data.actualizadas} plantillas actualizadas`);
      router.refresh();
    });

  const aprobar = (p: PlantillaMarketing) => {
    setEnviando(p.id);
    enviar(async () => {
      const r = await enviarAAprobacionAccion(p.id);
      setEnviando(null);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Enviada a Meta", { description: "La revisión suele tardar de minutos a 24 horas." });
      router.refresh();
    });
  };

  const hayPendientes = plantillas.some((p) => p.estado === "PENDING");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground text-sm">
          Plantillas de marketing: Meta las revisa antes de poder usarlas en una campaña.
        </p>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" onClick={actualizar} disabled={sincronizando}>
            <RefreshCw className={cn(sincronizando && "animate-spin")} />
            Actualizar estados
            {hayPendientes && <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />}
          </Button>
          <Button onClick={() => setNueva({ nombre: "", cuerpo: "", pie: PIE_BAJA, headerTipo: "NONE" })}>
            <Plus />
            Nueva plantilla
          </Button>
        </div>
      </div>

      {plantillas.length === 0 ? (
        <Vacio>
          <p>Aún no hay plantillas.</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {PLANTILLAS_SUGERIDAS.map((s) => (
              <Button key={s.nombre} variant="outline" size="sm" onClick={() => setNueva(s)}>
                <Sparkles />
                {s.nombre}
              </Button>
            ))}
          </div>
        </Vacio>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {plantillas.map((p) => (
            <li key={p.id} className="bg-card flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-sm font-medium">{p.nombre}</div>
                  <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                    {p.headerTipo === "IMAGE" && <ImageIcon className="size-3" />}
                    {p.headerTipo === "VIDEO" && <Film className="size-3" />}
                    {HEADERS[p.headerTipo]} · {p.idioma} · {diaMesTexto(p.creadoEn)}
                  </div>
                </div>
                <BadgeEstadoPlantilla estado={p.estado} />
              </div>
              <p className="text-foreground/90 line-clamp-4 text-sm whitespace-pre-wrap">
                <CuerpoConVariables texto={p.cuerpo} />
              </p>
              {p.pie && <p className="text-muted-foreground text-xs">{p.pie}</p>}
              {p.estado === "REJECTED" && p.motivoRechazo && (
                <p className="rounded-md bg-red-500/10 px-2 py-1.5 text-xs text-red-900 dark:text-red-200">
                  Motivo: {p.motivoRechazo}
                </p>
              )}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                {p.mediaPath && <VerMedia path={p.mediaPath} tipo={p.headerTipo} />}
                <div className="ml-auto flex gap-2">
                  {p.estado === "REJECTED" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setNueva({
                          nombre: `${p.nombre}_v2`,
                          cuerpo: p.cuerpo,
                          pie: p.pie,
                          headerTipo: p.headerTipo,
                          mediaPath: p.mediaPath,
                        })
                      }
                    >
                      Corregir como nueva
                    </Button>
                  )}
                  {p.estado === "BORRADOR" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setDialogo({
                          inicial: {
                            nombre: p.nombre,
                            cuerpo: p.cuerpo,
                            pie: p.pie,
                            headerTipo: p.headerTipo,
                            mediaPath: p.mediaPath,
                          },
                          editar: true,
                        })
                      }
                      disabled={enviando === p.id}
                    >
                      <Pencil />
                      Editar
                    </Button>
                  )}
                  {p.estado === "BORRADOR" && (
                    <Button size="sm" onClick={() => aprobar(p)} disabled={enviando === p.id}>
                      <Send />
                      {enviando === p.id ? "Enviando…" : "Enviar a aprobación"}
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {dialogo && (
        <DialogoPlantilla
          key={`${dialogo.editar ? "editar" : "nueva"}:${dialogo.inicial.nombre}`}
          inicial={dialogo.inicial}
          editar={dialogo.editar}
          alCerrar={() => setDialogo(null)}
        />
      )}
    </div>
  );
}

function VerMedia({ path, tipo }: { path: string; tipo: HeaderPlantilla }) {
  const [cargando, cargar] = useTransition();
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto px-0"
      disabled={cargando}
      onClick={() =>
        cargar(async () => {
          const url = await urlMediaAccion(path);
          if (!url) {
            toast.error("No se pudo abrir el archivo.");
            return;
          }
          window.open(url, "_blank", "noopener");
        })
      }
    >
      <Paperclip />
      {tipo === "VIDEO" ? "Ver video" : "Ver foto"}
    </Button>
  );
}

/**
 * Crea una plantilla o edita un borrador. Al editar, el nombre queda fijo: el
 * servidor reemplaza el borrador por nombre, y un nombre nuevo crearía otra
 * plantilla dejando la anterior suelta.
 */
function DialogoPlantilla({
  inicial,
  editar = false,
  alCerrar,
}: {
  inicial: EntradaPlantilla;
  editar?: boolean;
  alCerrar: () => void;
}) {
  const router = useRouter();
  const [datos, setDatos] = useState({
    nombre: inicial.nombre,
    cuerpo: inicial.cuerpo,
    pie: inicial.pie ?? "",
    headerTipo: inicial.headerTipo,
  });
  const [mediaPath, setMediaPath] = useState<string | null>(inicial.mediaPath ?? null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [guardando, guardar] = useTransition();
  const entradaArchivo = useRef<HTMLInputElement>(null);

  // Libera la vista previa local al cerrar.
  const urlLocal = useRef<string | null>(null);
  const ponerVistaPrevia = (f: File | null) => {
    if (urlLocal.current) URL.revokeObjectURL(urlLocal.current);
    urlLocal.current = f ? URL.createObjectURL(f) : null;
    setVistaPrevia(urlLocal.current);
  };
  useEffect(
    () => () => {
      if (urlLocal.current) URL.revokeObjectURL(urlLocal.current);
    },
    [],
  );

  const cambiar = <K extends keyof typeof datos>(k: K, v: (typeof datos)[K]) => setDatos((d) => ({ ...d, [k]: v }));

  const usarSugerida = (s: EntradaPlantilla) => {
    setDatos({ nombre: s.nombre, cuerpo: s.cuerpo, pie: s.pie ?? "", headerTipo: s.headerTipo });
    if (s.headerTipo !== datos.headerTipo) quitarArchivo();
  };

  const quitarArchivo = () => {
    setArchivo(null);
    ponerVistaPrevia(null);
    setMediaPath(null);
    if (entradaArchivo.current) entradaArchivo.current.value = "";
  };

  const limites = datos.headerTipo === "NONE" ? null : MEDIA[datos.headerTipo];

  const elegirArchivo = (f: File | undefined) => {
    if (!f || !limites) return;
    if (!limites.tipos.includes(f.type)) {
      toast.error(`Formato no admitido: ${limites.texto}.`);
      return;
    }
    if (f.size > limites.maxMb * 1024 * 1024) {
      toast.error(`El archivo pesa más de ${limites.maxMb} MB.`);
      return;
    }
    setMediaPath(null);
    setArchivo(f);
    ponerVistaPrevia(f);
  };

  const tieneNombre = /\{\{\s*nombre\s*\}\}/.test(datos.cuerpo);
  const largo = datos.cuerpo.length;
  const faltaMedia = datos.headerTipo !== "NONE" && !archivo && !mediaPath;
  const valido = !!datos.nombre && !!datos.cuerpo.trim() && largo <= MAX_CUERPO && datos.pie.length <= MAX_PIE && !faltaMedia;

  const enviar = () =>
    guardar(async () => {
      let path = datos.headerTipo === "NONE" ? null : mediaPath;
      if (datos.headerTipo !== "NONE" && archivo) {
        setSubiendo(true);
        const ruta = `plantillas/${crypto.randomUUID()}-${archivoSeguro(archivo.name)}`;
        const { error } = await clienteNavegador()
          .storage.from(BUCKET)
          .upload(ruta, archivo, { contentType: archivo.type, upsert: false });
        setSubiendo(false);
        if (error) {
          toast.error(`No se pudo subir el archivo: ${error.message}`);
          return;
        }
        path = ruta;
        setMediaPath(ruta);
        setArchivo(null);
      }
      const r = await guardarPlantillaAccion({
        nombre: datos.nombre,
        cuerpo: datos.cuerpo,
        pie: datos.pie || null,
        headerTipo: datos.headerTipo,
        mediaPath: path,
      } satisfies EntradaPlantilla);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(editar ? "Borrador actualizado" : "Plantilla guardada como borrador", {
        description: "Envíala a aprobación cuando esté lista.",
      });
      alCerrar();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(v) => !v && alCerrar()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editar ? "Editar borrador" : "Nueva plantilla"}</DialogTitle>
          <DialogDescription>
            {editar
              ? "Los cambios reemplazan este borrador. Sigue sin enviarse a Meta."
              : "Categoría marketing, en español. Se guarda como borrador."}
          </DialogDescription>
        </DialogHeader>

        {!editar && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-xs">Partir de:</span>
            {PLANTILLAS_SUGERIDAS.map((s) => (
              <Button
                key={s.nombre}
                type="button"
                variant={datos.nombre === s.nombre ? "secondary" : "outline"}
                size="xs"
                onClick={() => usarSugerida(s)}
              >
                <Sparkles />
                {s.nombre}
              </Button>
            ))}
          </div>
        )}

        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valido) enviar();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Campo
              label="Nombre"
              requerido
              ayuda={editar ? "El nombre no cambia al editar." : "Minúsculas, números y guion bajo."}
            >
              <Input
                value={datos.nombre}
                readOnly={editar}
                onChange={(e) => cambiar("nombre", nombreMeta(e.target.value))}
                className="font-mono"
                placeholder="liquidacion_pc_clientes"
              />
            </Campo>
            <Campo label="Cabecera">
              <Select
                value={datos.headerTipo}
                onValueChange={(v) => {
                  if (!v) return;
                  cambiar("headerTipo", v as HeaderPlantilla);
                  quitarArchivo();
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{HEADERS[datos.headerTipo]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(HEADERS) as HeaderPlantilla[]).map((h) => (
                    <SelectItem key={h} value={h}>
                      {HEADERS[h]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
          </div>

          {limites && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">
                {datos.headerTipo === "VIDEO" ? "Video" : "Foto"} <span className="text-destructive">*</span>
              </span>
              {vistaPrevia || mediaPath ? (
                <div className="bg-muted/40 flex items-center gap-3 rounded-lg border p-2">
                  {vistaPrevia ? (
                    datos.headerTipo === "VIDEO" ? (
                      <video src={vistaPrevia} className="h-24 rounded-md bg-black" controls muted />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
                      <img src={vistaPrevia} alt="" className="h-24 rounded-md object-cover" />
                    )
                  ) : (
                    <VerMedia path={mediaPath!} tipo={datos.headerTipo} />
                  )}
                  <div className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                    {archivo ? `${archivo.name} · ${(archivo.size / 1024 / 1024).toFixed(1)} MB` : "Archivo ya subido"}
                  </div>
                  <Button type="button" variant="ghost" size="icon" onClick={quitarArchivo} aria-label="Quitar archivo">
                    <X />
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => entradaArchivo.current?.click()}
                  className="text-muted-foreground hover:bg-muted/50 flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-5 text-sm transition-colors"
                >
                  {datos.headerTipo === "VIDEO" ? <Film className="size-4" /> : <ImageIcon className="size-4" />}
                  Elegir archivo · {limites.texto}
                </button>
              )}
              <input
                ref={entradaArchivo}
                type="file"
                accept={limites.acepta}
                className="hidden"
                onChange={(e) => elegirArchivo(e.target.files?.[0])}
              />
            </div>
          )}

          <Campo label="Mensaje" requerido>
            <Textarea rows={7} value={datos.cuerpo} onChange={(e) => cambiar("cuerpo", e.target.value)} />
          </Campo>
          <div className="-mt-1.5 flex items-center justify-between gap-2 text-xs">
            <span className={cn("text-muted-foreground", !tieneNombre && datos.cuerpo && "text-amber-700 dark:text-amber-400")}>
              Usa <code className="bg-muted rounded px-1">{"{{nombre}}"}</code> para el nombre de cada contacto.
              {!tieneNombre && datos.cuerpo && " Este mensaje no lo usa."}
            </span>
            <span className={cn("text-muted-foreground tabular-nums", largo > MAX_CUERPO && "text-destructive font-medium")}>
              {largo}/{MAX_CUERPO}
            </span>
          </div>

          <Campo label="Pie" ayuda={`Texto gris al final, hasta ${MAX_PIE} caracteres. Incluye cómo darse de baja.`}>
            <Input value={datos.pie} onChange={(e) => cambiar("pie", e.target.value)} maxLength={MAX_PIE} />
          </Campo>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={alCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !valido}>
              {subiendo ? "Subiendo archivo…" : guardando ? "Guardando…" : "Guardar borrador"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
