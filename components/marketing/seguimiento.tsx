"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, BellRing, ListOrdered, Loader2, MessageCircle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  enviarRecordatoriosAccion,
  guardarPasosAccion,
  moverEtapaAccion,
  tableroSeguimientoAccion,
} from "@/app/(app)/marketing/acciones";
import {
  AYUDA_ETAPA,
  DIAS_ESPERA_MAX,
  ETAPAS_EMBUDO,
  ETIQUETA_ETAPA,
  ETIQUETA_MOTIVO,
  MOTIVOS_PERDIDA,
  PASO_MAXIMO,
  type CampanaMarketing,
  type EtapaEmbudo,
  type MotivoPerdida,
  type PlantillaMarketing,
  type TableroSeguimiento,
  type TarjetaSeguimiento,
} from "@/lib/marketing/tipos";
import { diaMesTexto, haceCuanto, numero } from "@/lib/formato";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BadgeEstadoEnvio, telefonoTexto, Vacio } from "./comun";

/** Color de la cabecera de cada columna. */
const TONO_ETAPA: Record<EtapaEmbudo, string> = {
  por_contactar: "bg-muted-foreground/40",
  contactado: "bg-sky-500",
  respondio: "bg-violet-500",
  calificado: "bg-amber-500",
  cotizado: "bg-orange-500",
  ganado: "bg-emerald-500",
  perdido: "bg-red-500",
};

/* ── Pestaña ───────────────────────────────────────────────────────────────── */

export function Seguimiento({
  campanas,
  plantillas,
}: {
  campanas: CampanaMarketing[];
  plantillas: PlantillaMarketing[];
}) {
  const lanzadas = campanas.filter((c) => c.estado !== "borrador");
  const [campanaId, setCampanaId] = useState(lanzadas[0]?.id ?? "");
  const elegida = lanzadas.find((c) => c.id === campanaId);

  if (lanzadas.length === 0) {
    return (
      <Vacio>
        <p>Aquí se sigue a cada contacto de una campaña, desde que recibe el mensaje hasta que compra o se pierde.</p>
        <p className="mt-1">Envía una campaña para ver su tablero.</p>
      </Vacio>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={campanaId} onValueChange={(v) => v && setCampanaId(v)}>
          <SelectTrigger className="w-full sm:w-80" aria-label="Campaña">
            <SelectValue>{elegida?.nombre ?? "Elige una campaña"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {lanzadas.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nombre}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {elegida && <Tablero key={elegida.id} campana={elegida} plantillas={plantillas} />}
    </div>
  );
}

/* ── Tablero ───────────────────────────────────────────────────────────────── */

function Tablero({ campana, plantillas }: { campana: CampanaMarketing; plantillas: PlantillaMarketing[] }) {
  const router = useRouter();
  const [tablero, setTablero] = useState<TableroSeguimiento | null>(null);
  const [cargando, setCargando] = useState(true);
  const [abierta, setAbierta] = useState<{ tarjeta: TarjetaSeguimiento; etapa: EtapaEmbudo } | null>(null);
  const [editandoSecuencia, setEditandoSecuencia] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, enviar] = useTransition();
  const [sobre, setSobre] = useState<EtapaEmbudo | null>(null);

  /** Trae el tablero; `setCargando(true)` lo pone quien llama (no dentro del efecto). */
  const traer = useCallback(async () => {
    const r = await tableroSeguimientoAccion(campana.id);
    setCargando(false);
    if (r.ok) setTablero(r.data);
    else toast.error(r.error);
  }, [campana.id]);

  const cargar = useCallback(async () => {
    setCargando(true);
    await traer();
  }, [traer]);

  // La primera carga (y al cambiar de campaña).
  useEffect(() => {
    let vivo = true;
    void tableroSeguimientoAccion(campana.id).then((r) => {
      if (!vivo) return;
      setCargando(false);
      if (r.ok) setTablero(r.data);
      else toast.error(r.error);
    });
    return () => {
      vivo = false;
    };
  }, [campana.id]);

  const nombrePlantilla = (id: string) => plantillas.find((p) => p.id === id)?.nombre ?? "plantilla eliminada";

  const mover = async (t: TarjetaSeguimiento, etapa: EtapaEmbudo, motivo: MotivoPerdida | null, nota: string | null) => {
    const anterior = tablero;
    // Optimista: la tarjeta cambia de columna enseguida.
    setTablero((tb) =>
      tb
        ? {
            ...tb,
            tarjetas: tb.tarjetas.map((x) =>
              x.contactoId === t.contactoId ? { ...x, etapa, motivoPerdida: motivo, nota } : x,
            ),
          }
        : tb,
    );
    const r = await moverEtapaAccion({
      campanaId: campana.id,
      contactoId: t.contactoId,
      etapa,
      motivoPerdida: motivo,
      nota,
    });
    if (!r.ok) {
      setTablero(anterior);
      toast.error(r.error);
      return false;
    }
    void cargar();
    return true;
  };

  /** Soltar en una columna: a "Perdido" pide el motivo; las demás se mueven directo. */
  const soltar = (contactoId: string, etapa: EtapaEmbudo) => {
    const t = tablero?.tarjetas.find((x) => x.contactoId === contactoId);
    if (!t || t.etapa === etapa) return;
    if (etapa === "perdido") setAbierta({ tarjeta: t, etapa });
    else void mover(t, etapa, null, t.nota);
  };

  const enviarRecordatorios = () =>
    enviar(async () => {
      const r = await enviarRecordatoriosAccion(campana.id);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setConfirmar(false);
      toast.success(`Enviando ${numero(r.data.encolados)} recordatorios`, {
        description: "Salen de a uno; el avance se ve en la pestaña Campañas.",
      });
      router.refresh();
      void cargar();
    });

  if (!tablero) {
    return (
      <div className="text-muted-foreground flex items-center gap-1.5 py-6 text-sm">
        <Loader2 className="size-4 animate-spin" /> Cargando tablero…
      </div>
    );
  }

  const porEtapa = new Map<EtapaEmbudo, TarjetaSeguimiento[]>(ETAPAS_EMBUDO.map((e) => [e, []]));
  for (const t of tablero.tarjetas) porEtapa.get(t.etapa)!.push(t);
  const listos = tablero.listosRecordatorio;
  const proximo = tablero.proximoRecordatorio;

  return (
    <div className="flex flex-col gap-3">
      {/* Secuencia y recordatorios */}
      <div className="bg-card flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3">
        <ol className="text-muted-foreground flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
          <li>
            <span className="text-foreground font-medium">1.</span> <span className="font-mono">{nombrePlantilla(campana.plantillaId)}</span>
          </li>
          {tablero.pasos.map((p) => (
            <li key={p.paso}>
              → <span className="text-foreground font-medium">{p.paso}.</span> a los {p.diasEspera} días ·{" "}
              <span className="font-mono">{nombrePlantilla(p.plantillaId)}</span>
            </li>
          ))}
          {tablero.pasos.length === 0 && <li>· sin recordatorios</li>}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void cargar()} disabled={cargando} aria-label="Recargar">
            <RefreshCw className={cn(cargando && "animate-spin")} />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setEditandoSecuencia(true)}>
            <ListOrdered />
            Secuencia
          </Button>
          <Button size="sm" onClick={() => setConfirmar(true)} disabled={listos === 0}>
            <BellRing />
            Enviar recordatorios{listos > 0 && ` (${numero(listos)})`}
          </Button>
        </div>
        {listos === 0 && proximo && (
          <p className="text-muted-foreground basis-full text-xs">
            Próximo recordatorio disponible el {diaMesTexto(proximo)}.
          </p>
        )}
      </div>

      {/* Columnas */}
      <div className="-mx-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
        <div className="flex min-w-max gap-3">
          {ETAPAS_EMBUDO.map((etapa) => {
            const tarjetas = porEtapa.get(etapa)!;
            return (
              <section
                key={etapa}
                aria-label={ETIQUETA_ETAPA[etapa]}
                className={cn(
                  "bg-muted/40 flex w-64 shrink-0 flex-col rounded-lg border transition-colors",
                  sobre === etapa && "border-primary bg-primary/5",
                )}
                onDragOver={(e) => {
                  e.preventDefault();
                  setSobre(etapa);
                }}
                onDragLeave={() => setSobre((s) => (s === etapa ? null : s))}
                onDrop={(e) => {
                  e.preventDefault();
                  setSobre(null);
                  soltar(e.dataTransfer.getData("text/plain"), etapa);
                }}
              >
                <header className="flex items-center gap-2 px-3 pt-2.5 pb-2" title={AYUDA_ETAPA[etapa]}>
                  <span className={cn("size-2 rounded-full", TONO_ETAPA[etapa])} aria-hidden />
                  <h3 className="text-sm font-medium">{ETIQUETA_ETAPA[etapa]}</h3>
                  <span className="text-muted-foreground ml-auto text-xs tabular-nums">{tarjetas.length}</span>
                </header>
                <ul className="flex min-h-24 flex-col gap-2 px-2 pb-2">
                  {tarjetas.map((t) => (
                    <TarjetaContacto
                      key={t.contactoId}
                      tarjeta={t}
                      totalPasos={tablero.pasos.length + 1}
                      alAbrir={() => setAbierta({ tarjeta: t, etapa: t.etapa })}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        Arrastra una tarjeta a otra columna o tócala para cambiar su etapa. Respondió, Contactado y Por contactar se
        actualizan solos con WhatsApp.
      </p>

      {abierta && (
        <DialogoTarjeta
          tarjeta={abierta.tarjeta}
          etapaInicial={abierta.etapa}
          alCerrar={() => setAbierta(null)}
          alGuardar={(etapa, motivo, nota) => mover(abierta.tarjeta, etapa, motivo, nota)}
        />
      )}

      {editandoSecuencia && (
        <DialogoSecuencia
          campana={campana}
          plantillas={plantillas}
          pasosIniciales={tablero.pasos.map((p) => ({ plantillaId: p.plantillaId, diasEspera: p.diasEspera }))}
          alCerrar={() => setEditandoSecuencia(false)}
          alGuardar={() => void cargar()}
        />
      )}

      <AlertDialog open={confirmar} onOpenChange={(v) => !v && !enviando && setConfirmar(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar {numero(listos)} recordatorios</AlertDialogTitle>
            <AlertDialogDescription>
              A los contactos que siguen sin responder y ya cumplieron los días de espera. Esta acción no se puede
              deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={enviando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={enviarRecordatorios} disabled={enviando}>
              {enviando ? <Loader2 className="animate-spin" /> : <BellRing />}
              Enviar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function TarjetaContacto({
  tarjeta: t,
  totalPasos,
  alAbrir,
}: {
  tarjeta: TarjetaSeguimiento;
  totalPasos: number;
  alAbrir: () => void;
}) {
  const listo = t.listo;
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", t.contactoId);
        e.dataTransfer.effectAllowed = "move";
      }}
    >
      <button
        type="button"
        onClick={alAbrir}
        className="bg-card hover:border-primary/50 flex w-full cursor-grab flex-col gap-1 rounded-md border p-2.5 text-left text-sm shadow-xs transition-colors active:cursor-grabbing"
      >
        <span className="truncate font-medium">{t.empresa || t.nombre}</span>
        {t.empresa && t.empresa !== t.nombre && (
          <span className="text-muted-foreground -mt-1 truncate text-xs">{t.nombre}</span>
        )}
        <span className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
          {t.pasoEnviado > 0 ? (
            <span className="tabular-nums">
              Mensaje {t.pasoEnviado}/{totalPasos}
            </span>
          ) : (
            <BadgeEstadoEnvio estado={t.ultimoEstado} />
          )}
          {t.pasoEnviado > 0 && t.etapa === "contactado" && <BadgeEstadoEnvio estado={t.ultimoEstado} />}
        </span>
        {t.etapa === "perdido" && t.motivoPerdida && (
          <span className="text-xs text-red-800 dark:text-red-300">{ETIQUETA_MOTIVO[t.motivoPerdida]}</span>
        )}
        {t.siguientePaso && t.siguienteDesde && (
          <span className={cn("text-xs", listo ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
            {listo ? `Listo para el mensaje ${t.siguientePaso}` : `Mensaje ${t.siguientePaso} el ${diaMesTexto(t.siguienteDesde)}`}
          </span>
        )}
        {t.nota && <span className="text-muted-foreground line-clamp-2 text-xs italic">{t.nota}</span>}
      </button>
    </li>
  );
}

/* ── Cambiar etapa ─────────────────────────────────────────────────────────── */

function DialogoTarjeta({
  tarjeta: t,
  etapaInicial,
  alCerrar,
  alGuardar,
}: {
  tarjeta: TarjetaSeguimiento;
  etapaInicial: EtapaEmbudo;
  alCerrar: () => void;
  alGuardar: (etapa: EtapaEmbudo, motivo: MotivoPerdida | null, nota: string | null) => Promise<boolean>;
}) {
  const [etapa, setEtapa] = useState<EtapaEmbudo>(etapaInicial);
  const [motivo, setMotivo] = useState<MotivoPerdida | null>(t.motivoPerdida);
  const [nota, setNota] = useState(t.nota ?? "");
  const [guardando, guardar] = useTransition();
  const valido = etapa !== "perdido" || !!motivo;

  const enviar = () =>
    guardar(async () => {
      const ok = await alGuardar(etapa, etapa === "perdido" ? motivo : null, nota.trim() || null);
      if (ok) alCerrar();
    });

  return (
    <Dialog open onOpenChange={(v) => !v && alCerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.empresa || t.nombre}</DialogTitle>
          <DialogDescription>
            {t.empresa && t.empresa !== t.nombre ? `${t.nombre} · ` : ""}
            {telefonoTexto(t.telefono)} · actualizado {haceCuanto(t.actualizadoEn)}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valido) enviar();
          }}
        >
          <a
            href={`https://wa.me/${t.telefono}`}
            target="_blank"
            rel="noreferrer"
            className="text-primary inline-flex items-center gap-1.5 text-sm hover:underline"
          >
            <MessageCircle className="size-4" />
            Abrir chat de WhatsApp
          </a>
          {t.noContactar && (
            <p className="rounded-md bg-red-500/10 px-2 py-1.5 text-xs text-red-900 dark:text-red-200">
              Pidió no recibir más mensajes: no le llegan recordatorios ni otras campañas.
            </p>
          )}
          <Campo label="Etapa" ayuda={AYUDA_ETAPA[etapa]}>
            <Select value={etapa} onValueChange={(v) => v && setEtapa(v as EtapaEmbudo)}>
              <SelectTrigger className="w-full">
                <SelectValue>{ETIQUETA_ETAPA[etapa]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ETAPAS_EMBUDO.map((e) => (
                  <SelectItem key={e} value={e}>
                    {ETIQUETA_ETAPA[e]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          {etapa === "perdido" && (
            <Campo label="Motivo" requerido>
              <Select value={motivo ?? ""} onValueChange={(v) => v && setMotivo(v as MotivoPerdida)}>
                <SelectTrigger className="w-full">
                  <SelectValue>{motivo ? ETIQUETA_MOTIVO[motivo] : "Elige el motivo"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {MOTIVOS_PERDIDA.map((m) => (
                    <SelectItem key={m} value={m}>
                      {ETIQUETA_MOTIVO[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
          )}
          <Campo label="Nota" ayuda="Lo que necesita: aplicación, medidas, cantidad, para cuándo.">
            <Textarea rows={3} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={2000} />
          </Campo>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={alCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !valido}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Secuencia ─────────────────────────────────────────────────────────────── */

type PasoEditable = { plantillaId: string; diasEspera: number | "" };

/**
 * Los recordatorios de una campaña. Se usa desde el tablero y desde la tarjeta
 * de la campaña; si no recibe los pasos, los carga.
 */
export function DialogoSecuencia({
  campana,
  plantillas,
  pasosIniciales,
  alCerrar,
  alGuardar,
}: {
  campana: CampanaMarketing;
  plantillas: PlantillaMarketing[];
  pasosIniciales?: { plantillaId: string; diasEspera: number }[];
  alCerrar: () => void;
  alGuardar?: () => void;
}) {
  const router = useRouter();
  const [pasos, setPasos] = useState<PasoEditable[] | null>(pasosIniciales ?? null);
  const [guardando, guardar] = useTransition();
  const aprobadas = plantillas.filter((p) => p.estado === "APPROVED");
  const nombre = (id: string) => plantillas.find((p) => p.id === id)?.nombre;

  useEffect(() => {
    if (pasosIniciales) return;
    let vivo = true;
    void tableroSeguimientoAccion(campana.id).then((r) => {
      if (!vivo) return;
      if (r.ok) setPasos(r.data.pasos.map((p) => ({ plantillaId: p.plantillaId, diasEspera: p.diasEspera })));
      else {
        toast.error(r.error);
        setPasos([]);
      }
    });
    return () => {
      vivo = false;
    };
  }, [campana.id, pasosIniciales]);

  const cambiar = (i: number, cambio: Partial<PasoEditable>) =>
    setPasos((ps) => ps && ps.map((p, j) => (j === i ? { ...p, ...cambio } : p)));

  const valido =
    !!pasos &&
    pasos.every(
      (p) => !!p.plantillaId && typeof p.diasEspera === "number" && p.diasEspera >= 1 && p.diasEspera <= DIAS_ESPERA_MAX,
    );

  const enviar = () =>
    guardar(async () => {
      const r = await guardarPasosAccion({ campanaId: campana.id, pasos });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(r.data.length ? `Secuencia con ${r.data.length + 1} mensajes` : "Sin recordatorios");
      alGuardar?.();
      alCerrar();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(v) => !v && alCerrar()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Secuencia de «{campana.nombre}»</DialogTitle>
          <DialogDescription>
            Cada recordatorio sale solo a quien sigue sin responder, los días indicados después del mensaje anterior.
            Si responde o lo mueves en el tablero, deja de recibirlos.
          </DialogDescription>
        </DialogHeader>
        {!pasos ? (
          <div className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Loader2 className="size-4 animate-spin" /> Cargando…
          </div>
        ) : (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (valido) enviar();
            }}
          >
            <div className="bg-muted/40 rounded-md border px-3 py-2 text-sm">
              <span className="text-muted-foreground">1. Mensaje inicial · </span>
              <span className="font-mono">{nombre(campana.plantillaId) ?? "plantilla eliminada"}</span>
            </div>
            {pasos.map((p, i) => (
              <div key={i} className="flex flex-col gap-2">
                <ArrowDown className="text-muted-foreground mx-auto size-4" aria-hidden />
                <div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
                  <span className="text-muted-foreground self-center text-sm font-medium tabular-nums">{i + 2}.</span>
                  <Campo label="Días después" className="w-24">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={DIAS_ESPERA_MAX}
                      value={p.diasEspera}
                      onChange={(e) => cambiar(i, { diasEspera: e.target.value === "" ? "" : Number(e.target.value) })}
                    />
                  </Campo>
                  <Campo label="Plantilla" className="min-w-0 flex-1">
                    <Select value={p.plantillaId} onValueChange={(v) => v && cambiar(i, { plantillaId: v })}>
                      <SelectTrigger className="w-full font-mono">
                        <SelectValue>{nombre(p.plantillaId) ?? "Elige una plantilla"}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {aprobadas.map((pl) => (
                          <SelectItem key={pl.id} value={pl.id} className="font-mono">
                            {pl.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Campo>
                  {i === pasos.length - 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setPasos((ps) => ps && ps.slice(0, -1))}
                      aria-label={`Quitar el mensaje ${i + 2}`}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {pasos.length < PASO_MAXIMO - 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={() =>
                  setPasos((ps) => ps && [...ps, { plantillaId: "", diasEspera: ps.length === 0 ? 4 : 6 }])
                }
                disabled={aprobadas.length === 0}
              >
                <Plus />
                Agregar recordatorio
              </Button>
            )}
            {aprobadas.length === 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Necesitas plantillas aprobadas por Meta para los recordatorios.
              </p>
            )}
            <DialogFooter className="mt-2">
              <Button type="button" variant="outline" onClick={alCerrar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={guardando || !valido}>
                {guardando ? "Guardando…" : "Guardar secuencia"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
