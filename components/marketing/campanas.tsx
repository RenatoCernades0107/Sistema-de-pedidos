"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ListOrdered, Loader2, Plus, Send, Users } from "lucide-react";
import { toast } from "sonner";
import {
  contarAudienciaAccion,
  crearCampanaAccion,
  estadoCampanaAccion,
  lanzarCampanaAccion,
  type ConteoAudiencia,
  type EstadoCampanaVista,
} from "@/app/(app)/marketing/acciones";
import {
  ETIQUETA_SEGMENTO,
  ETIQUETA_TIPO_CONTACTO,
  SEGMENTOS,
  META_CONTACTOS_DIA_7,
  DIAS_ENTRE_CAMPANAS,
  TIPOS_CONTACTO,
  type CampanaMarketing,
  type EstadoCampana,
  type PlantillaMarketing,
  type Segmento,
  type TipoContacto,
} from "@/lib/marketing/tipos";
import { diaMesTexto, fechaHora, numero } from "@/lib/formato";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BadgeEstadoEnvio, telefonoTexto, Vacio } from "./comun";
import { DialogoSecuencia } from "./seguimiento";

const SONDEO_MS = 5000;

const ESTADO_CAMPANA: Record<EstadoCampana, { texto: string; clase: string }> = {
  borrador: { texto: "Borrador", clase: "bg-muted text-muted-foreground" },
  enviando: { texto: "Enviando", clase: "bg-amber-500/15 text-amber-900 dark:text-amber-200" },
  terminada: { texto: "Terminada", clase: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200" },
};

export function Campanas({ campanas, plantillas }: { campanas: CampanaMarketing[]; plantillas: PlantillaMarketing[] }) {
  const [creando, setCreando] = useState(false);
  const aprobadas = plantillas.filter((p) => p.estado === "APPROVED");
  const nombrePlantilla = (id: string) => plantillas.find((p) => p.id === id)?.nombre ?? "Plantilla eliminada";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground text-sm">
          No se escribe dos veces al mismo contacto en {DIAS_ENTRE_CAMPANAS} días ni a quien pidió no recibir más. Los
          recordatorios de una misma campaña no cuentan para esa regla.
        </p>
        <Button className="ml-auto" onClick={() => setCreando(true)} disabled={aprobadas.length === 0}>
          <Plus />
          Nueva campaña
        </Button>
      </div>
      {aprobadas.length === 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Necesitas una plantilla aprobada por Meta para crear una campaña.
        </p>
      )}

      {campanas.length === 0 ? (
        <Vacio>Aún no hay campañas.</Vacio>
      ) : (
        <ul className="flex flex-col gap-3">
          {campanas.map((c) => (
            <TarjetaCampana key={c.id} campana={c} plantilla={nombrePlantilla(c.plantillaId)} plantillas={plantillas} />
          ))}
        </ul>
      )}

      {creando && <DialogoCampana plantillas={aprobadas} alCerrar={() => setCreando(false)} />}
    </div>
  );
}

function TarjetaCampana({
  campana: inicial,
  plantilla,
  plantillas,
}: {
  campana: CampanaMarketing;
  plantilla: string;
  plantillas: PlantillaMarketing[];
}) {
  const router = useRouter();
  const [secuencia, setSecuencia] = useState(false);
  const [vista, setVista] = useState<EstadoCampanaVista | null>(null);
  const [abierta, setAbierta] = useState(false);
  const [confirmar, setConfirmar] = useState<ConteoAudiencia | null>(null);
  const [contando, contar] = useTransition();
  const [lanzando, lanzar] = useTransition();

  const campana = vista?.campana ?? inicial;
  const estado = campana.estado;

  const cargar = useCallback(async () => {
    const r = await estadoCampanaAccion(inicial.id);
    if (r.ok) setVista(r.data);
    return r;
  }, [inicial.id]);

  // Carga el avance de las que ya salieron y lo sigue cada 5 s mientras se envía.
  useEffect(() => {
    if (estado === "borrador") return;
    let vivo = true;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const ciclo = async () => {
      const r = await cargar();
      if (!vivo) return;
      const sigue = r.ok ? r.data.campana?.estado === "enviando" : estado === "enviando";
      if (sigue) temporizador = setTimeout(ciclo, SONDEO_MS);
      else if (estado === "enviando") router.refresh();
    };
    void ciclo();
    return () => {
      vivo = false;
      clearTimeout(temporizador);
    };
  }, [estado, cargar, router]);

  const pedirConfirmacion = () =>
    contar(async () => {
      const r = await contarAudienciaAccion({ audiencia: campana.audiencia, segmentos: campana.segmentos });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.data.elegibles === 0) {
        toast.error("No hay contactos a quienes enviar.", { description: detalleExcluidos(r.data) });
        return;
      }
      setConfirmar(r.data);
    });

  const enviar = () =>
    lanzar(async () => {
      const r = await lanzarCampanaAccion(campana.id);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setConfirmar(null);
      toast.success(`Enviando a ${numero(r.data.encolados)} contactos`);
      setVista((v) => (v ? { ...v, campana: { ...campana, estado: "enviando" } } : v));
      router.refresh();
    });

  const resumen = vista?.resumen;
  const alcanzados = resumen ? resumen.enviado + resumen.entregado + resumen.leido + resumen.respondio : 0;
  const pct = Math.min(100, Math.round((alcanzados / META_CONTACTOS_DIA_7) * 100));
  const e = ESTADO_CAMPANA[estado];

  return (
    <li className="bg-card rounded-lg border">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 p-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{campana.nombre}</span>
            <Badge className={e.clase}>
              {estado === "enviando" && <Loader2 className="animate-spin" />}
              {e.texto}
            </Badge>
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs">
            <span className="font-mono">{plantilla}</span> · {campana.audiencia.map((t) => ETIQUETA_TIPO_CONTACTO[t]).join(", ")}
            {campana.segmentos.length > 0 && ` (${campana.segmentos.map((s) => ETIQUETA_SEGMENTO[s]).join(", ")})`} ·{" "}
            {diaMesTexto(campana.creadoEn)}
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={() => setSecuencia(true)}>
          <ListOrdered />
          Secuencia
        </Button>
        {estado === "borrador" ? (
          <Button onClick={pedirConfirmacion} disabled={contando}>
            {contando ? <Loader2 className="animate-spin" /> : <Send />}
            Enviar
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta}>
            Detalle
            <ChevronDown className={cn("transition-transform", abierta && "rotate-180")} />
          </Button>
        )}
      </div>

      {estado !== "borrador" && (
        <div className="flex flex-col gap-2 border-t px-3 py-2.5">
          {resumen ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Chip etiqueta="Enviados" valor={alcanzados} total={resumen.total} />
                <Chip etiqueta="Entregados" valor={resumen.entregado + resumen.leido + resumen.respondio} />
                <Chip etiqueta="Leídos" valor={resumen.leido + resumen.respondio} />
                <Chip etiqueta="Respondieron" valor={resumen.respondio} destacado />
                <Chip etiqueta="Fallos" valor={resumen.fallo} alerta={resumen.fallo > 0} />
                {resumen.pendiente > 0 && <Chip etiqueta="En cola" valor={resumen.pendiente} />}
              </div>
              <div className="flex items-center gap-2">
                <div
                  className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full"
                  role="progressbar"
                  aria-valuenow={alcanzados}
                  aria-valuemax={META_CONTACTOS_DIA_7}
                  aria-label="Avance hacia la meta"
                >
                  <div className="bg-primary h-full rounded-full transition-[width]" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {alcanzados}/{META_CONTACTOS_DIA_7} meta
                </span>
              </div>
            </>
          ) : (
            <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
              <Loader2 className="size-3.5 animate-spin" /> Cargando avance…
            </div>
          )}
        </div>
      )}

      {abierta && vista && (
        <div className="max-h-96 overflow-y-auto border-t">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contacto</TableHead>
                <TableHead>Mensaje</TableHead>
                <TableHead>Teléfono</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="text-right">Actualizado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vista.envios.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-muted-foreground py-6 text-center">
                    Sin envíos.
                  </TableCell>
                </TableRow>
              )}
              {vista.envios.map((env) => (
                <TableRow key={env.id}>
                  <TableCell className="max-w-56 truncate">{env.contactoNombre}</TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{env.paso}</TableCell>
                  <TableCell className="tabular-nums">{telefonoTexto(env.telefono)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <BadgeEstadoEnvio estado={env.estado} />
                      {env.error && (
                        <span className="text-destructive max-w-64 truncate text-xs" title={env.error}>
                          {env.error}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right text-xs tabular-nums">
                    {fechaHora(env.actualizadoEn)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {secuencia && (
        <DialogoSecuencia campana={campana} plantillas={plantillas} alCerrar={() => setSecuencia(false)} />
      )}

      <AlertDialog open={!!confirmar} onOpenChange={(v) => !v && !lanzando && setConfirmar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar «{campana.nombre}»</AlertDialogTitle>
            <AlertDialogDescription>
              Se enviará a {numero(confirmar?.elegibles ?? 0)} contactos. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmar && detalleExcluidos(confirmar) && (
            <p className="text-muted-foreground text-xs">Quedan fuera: {detalleExcluidos(confirmar)}.</p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={lanzando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={enviar} disabled={lanzando}>
              {lanzando ? <Loader2 className="animate-spin" /> : <Send />}
              Enviar a {numero(confirmar?.elegibles ?? 0)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function detalleExcluidos(c: ConteoAudiencia): string {
  const partes = [
    c.sinTelefono > 0 && `${c.sinTelefono} sin teléfono`,
    c.noContactar > 0 && `${c.noContactar} no contactar`,
    c.recientes > 0 && `${c.recientes} contactados hace menos de ${DIAS_ENTRE_CAMPANAS} días`,
    c.sinConfirmar > 0 && `${c.sinConfirmar} sin segmento confirmado`,
  ].filter(Boolean);
  return partes.join(" · ");
}

function Chip({
  etiqueta,
  valor,
  total,
  destacado,
  alerta,
}: {
  etiqueta: string;
  valor: number;
  total?: number;
  destacado?: boolean;
  alerta?: boolean;
}) {
  return (
    <span
      className={cn(
        "bg-muted/60 inline-flex items-baseline gap-1.5 rounded-md px-2 py-1 text-xs",
        destacado && valor > 0 && "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200",
        alerta && "bg-red-500/15 text-red-900 dark:text-red-200",
      )}
    >
      <span className="text-muted-foreground">{etiqueta}</span>
      <span className="font-semibold tabular-nums">
        {numero(valor)}
        {total != null && <span className="text-muted-foreground font-normal">/{numero(total)}</span>}
      </span>
    </span>
  );
}

function DialogoCampana({ plantillas, alCerrar }: { plantillas: PlantillaMarketing[]; alCerrar: () => void }) {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [plantillaId, setPlantillaId] = useState(plantillas[0]?.id ?? "");
  const [audiencia, setAudiencia] = useState<TipoContacto[]>(["cliente_pc"]);
  const [segmentos, setSegmentos] = useState<Segmento[]>([]);
  const [conteo, setConteo] = useState<ConteoAudiencia | null>(null);
  const [contando, setContando] = useState(false);
  const [guardando, guardar] = useTransition();

  // Cuenta la audiencia cada vez que cambia la selección (con una pausa corta).
  useEffect(() => {
    if (audiencia.length === 0) return;
    let vivo = true;
    const t = setTimeout(async () => {
      setContando(true);
      const r = await contarAudienciaAccion({ audiencia, segmentos });
      if (!vivo) return;
      setContando(false);
      setConteo(r.ok ? r.data : null);
    }, 250);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [audiencia, segmentos]);

  const alternar = (t: TipoContacto, si: boolean) =>
    setAudiencia((a) => (si ? TIPOS_CONTACTO.filter((x) => x === t || a.includes(x)) : a.filter((x) => x !== t)));

  const alternarSegmento = (s: Segmento, si: boolean) =>
    setSegmentos((a) => (si ? SEGMENTOS.filter((x) => x === s || a.includes(x)) : a.filter((x) => x !== s)));

  const elegida = plantillas.find((p) => p.id === plantillaId);
  const valido = !!nombre.trim() && !!plantillaId && audiencia.length > 0;

  const enviar = () =>
    guardar(async () => {
      const r = await crearCampanaAccion({ nombre, plantillaId, audiencia, segmentos });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Campaña creada", { description: "Revísala y pulsa Enviar cuando esté lista." });
      alCerrar();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(v) => !v && alCerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nueva campaña</DialogTitle>
          <DialogDescription>Se crea como borrador; nada sale hasta que pulses Enviar.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valido) enviar();
          }}
        >
          <Campo label="Nombre" requerido>
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Liquidación PC · clientes" autoFocus />
          </Campo>
          <Campo label="Plantilla aprobada" requerido>
            <Select value={plantillaId} onValueChange={(v) => v && setPlantillaId(v)}>
              <SelectTrigger className="w-full font-mono">
                <SelectValue>{elegida?.nombre ?? "Elige una plantilla"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {plantillas.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="font-mono">
                    {p.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <Campo label="Audiencia" grupo>
            <div className="flex flex-col gap-2">
              {TIPOS_CONTACTO.map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={audiencia.includes(t)} onCheckedChange={(v) => alternar(t, v === true)} />
                  {ETIQUETA_TIPO_CONTACTO[t]}
                </label>
              ))}
            </div>
          </Campo>
          <Campo
            label="Segmentos"
            grupo
            ayuda={
              segmentos.length === 0
                ? "Sin marcar: va a todos los segmentos."
                : "Solo contactos con el segmento confirmado."
            }
          >
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              {SEGMENTOS.map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={segmentos.includes(s)} onCheckedChange={(v) => alternarSegmento(s, v === true)} />
                  {ETIQUETA_SEGMENTO[s]}
                </label>
              ))}
            </div>
          </Campo>
          <div className="bg-muted/50 flex items-start gap-2 rounded-lg px-3 py-2 text-sm">
            <Users className="text-muted-foreground mt-0.5 size-4 shrink-0" />
            {audiencia.length === 0 ? (
              <span className="text-muted-foreground">Elige al menos un tipo de contacto.</span>
            ) : conteo ? (
              <div className={cn("transition-opacity", contando && "opacity-60")}>
                <span className="font-semibold tabular-nums">{numero(conteo.elegibles)}</span> contactos recibirán el
                mensaje
                {detalleExcluidos(conteo) && (
                  <div className="text-muted-foreground text-xs">Quedan fuera: {detalleExcluidos(conteo)}</div>
                )}
              </div>
            ) : (
              <span className="text-muted-foreground">{contando ? "Contando…" : "No se pudo contar la audiencia."}</span>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={alCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !valido}>
              {guardando ? "Creando…" : "Crear campaña"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
