"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, Ban, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStore } from "@/lib/store";
import { FORMATO_COMPROBANTE, esquemaFormEstado } from "@/lib/esquemas";
import {
  ESTADOS,
  UBICACIONES,
  ofreceComprobante,
  requiereMotivo,
  transicionesValidas,
  type Estado,
  type Pedido,
  type Ubicacion,
} from "@/lib/dominio";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Campo as CampoBase } from "@/components/ui/campo";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EstadoBadge } from "@/components/estado-badge";

type Campos = z.infer<typeof esquemaFormEstado>;

/**
 * Los botones para mover el pedido de estado (van en la cabecera del detalle) y
 * los diálogos que piden lo que haga falta antes: el motivo, el comprobante, las
 * planchas o los materiales usados al pasar a Listo.
 */
export function MoverPedido({
  pedido: p,
  conMaterial = false,
  alPedirListo,
  className,
}: {
  pedido: Pedido;
  className?: string;
  /**
   * El pedido tiene cortes o productos terminados cuyo material todavía no se
   * descontó: antes de pasar a Listo hay que confirmar lo que de verdad se usó.
   */
  conMaterial?: boolean;
  /** Lleva a la vista de materiales, donde se confirma lo usado y se pasa a Listo. */
  alPedirListo?: () => void;
}) {
  const { permisos, pendiente, cambiarEstado } = useStore();
  const [destino, setDestino] = useState<Estado | null>(null);

  const validas = transicionesValidas(p);

  /* El comprobante solo lo escribe (y lo ve) Administración, y es opcional: al
     entregar se le ofrece anotarlo si el pedido todavía no lo tiene. */
  const puedeRegistrarComprobante = permisos.editarTodo;

  const pedirCambio = (nuevo: Estado) => {
    // El material sale del almacén al terminar: antes se confirma lo que de verdad se usó.
    if (nuevo === "listo" && conMaterial && alPedirListo) {
      alPedirListo();
      return;
    }
    if (pideDatosAlCambiar(p, nuevo, puedeRegistrarComprobante)) {
      setDestino(nuevo);
      return;
    }
    cambiarEstado(p.codigo, nuevo);
  };

  // Un pedido abierto que este rol no mueve (Ventas, uno que no es de tienda): sin botones.
  if (validas.length > 0 && !permisos.moverEstado(p)) return null;

  return (
    <>
      {validas.length === 0 ? (
        <p className={cn("text-muted-foreground flex items-center gap-2 text-sm", className)}>
          <Lock className="size-3.5 shrink-0" />
          {p.estado === "entregado"
            ? "Entregado: el pedido está cerrado."
            : "Anulado: el pedido está cerrado."}
        </p>
      ) : (
        <div role="group" aria-label="Mover el pedido a" className={cn("flex flex-wrap items-center gap-1.5", className)}>
          <span className="text-muted-foreground mr-0.5 text-xs">Mover a</span>
          {validas.map((e) => (
            <Button
              key={e}
              variant={e === "anulado" ? "destructive" : "outline"}
              size="sm"
              onClick={() => pedirCambio(e)}
              disabled={pendiente}
              className="gap-1.5"
            >
              {e === "anulado" ? <Ban className="size-3.5" /> : <ArrowRight className="size-3.5" />}
              {ESTADOS[e]}
            </Button>
          ))}
        </div>
      )}

      <DialogoCambioEstado pedido={p} destino={destino} alCerrar={() => setDestino(null)} />
    </>
  );
}

/**
 * Pasar a Anulado u Observado pide el motivo; pasar a Entregado ofrece anotar el
 * comprobante a quien puede escribirlo. El resto de cambios no pide nada.
 */
export const pideDatosAlCambiar = (p: Pedido, destino: Estado, puedeRegistrarComprobante: boolean) =>
  requiereMotivo(destino) ||
  puedeAnotarComprobante(p, destino, puedeRegistrarComprobante);

const puedeAnotarComprobante = (p: Pedido, destino: Estado, permiso: boolean) =>
  permiso && p.tipoDocumentoVenta !== "nota_venta" && ofreceComprobante(destino) && !p.tieneComprobante;

/**
 * El diálogo que pide lo que haga falta antes de mover el pedido: el motivo o el
 * comprobante. Lo usan los botones del detalle y el arrastre del kanban.
 */
export function DialogoCambioEstado({
  pedido: p,
  destino,
  alCerrar,
}: {
  pedido: Pedido;
  /** A dónde va el pedido. `null`: el diálogo está cerrado. */
  destino: Estado | null;
  alCerrar: () => void;
}) {
  const { permisos, pendiente, cambiarEstado } = useStore();
  const puedeRegistrarComprobante = permisos.editarTodo;

  const form = useForm<Campos>({
    resolver: zodResolver(esquemaFormEstado),
    defaultValues: { motivo: "", numeroComprobante: "" },
  });

  // Cada vez que se abre hacia un destino, el formulario empieza vacío.
  const { reset } = form;
  useEffect(() => {
    if (destino) reset({ motivo: "", numeroComprobante: "" });
  }, [destino, reset]);

  const confirmar = form.handleSubmit(async (valores) => {
    if (!destino) return;
    if (requiereMotivo(destino) && !valores.motivo) {
      form.setError("motivo", { message: "El motivo es obligatorio" });
      return;
    }
    const resultado = await cambiarEstado(p.codigo, destino, {
      motivo: valores.motivo,
      numeroComprobante: valores.numeroComprobante,
    });
    // El diálogo solo se cierra si la base aceptó el cambio: si no, el motivo que
    // acaba de escribirse se perdería y habría que teclearlo otra vez.
    if (resultado.ok) alCerrar();
  });

  /* Este diálogo no lo abre un DialogTrigger sino el botón de la transición (o
     el arrastre del kanban), así que Base UI necesita `triggerId={null}` para no
     quedarse esperando un trigger que no existe. Sin eso no abre nunca. */
  return (
    <Dialog
      open={destino !== null}
      onOpenChange={(v) => !v && alCerrar()}
      triggerId={null}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Pasar a {destino && ESTADOS[destino]}
            {destino && <EstadoBadge estado={destino} size="sm" />}
          </DialogTitle>
          <DialogDescription>
            {destino && requiereMotivo(destino)
              ? "Este cambio queda en el historial del pedido, así que el motivo es obligatorio."
              : "Si ya tienes el número de comprobante, anótalo. Puedes dejarlo vacío."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={confirmar} className="flex flex-col gap-4" noValidate>
          {destino && requiereMotivo(destino) && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="motivo">Motivo</Label>
              <Textarea
                id="motivo"
                rows={3}
                autoFocus
                placeholder="Qué pasó y desde cuándo"
                aria-invalid={!!form.formState.errors.motivo}
                {...form.register("motivo")}
              />
              {form.formState.errors.motivo && (
                <p className="text-destructive text-xs">
                  {form.formState.errors.motivo.message}
                </p>
              )}
            </div>
          )}

          {destino && puedeAnotarComprobante(p, destino, puedeRegistrarComprobante) && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="comprobante">
                Número de comprobante{" "}
                <span className="text-muted-foreground font-normal">(opcional)</span>
              </Label>
              <Input
                id="comprobante"
                autoFocus
                placeholder={FORMATO_COMPROBANTE.ejemplo}
                className="font-mono"
                aria-invalid={!!form.formState.errors.numeroComprobante}
                {...form.register("numeroComprobante")}
              />
              {form.formState.errors.numeroComprobante && (
                <p className="text-destructive text-xs">
                  {form.formState.errors.numeroComprobante.message}
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>
              Cancelar
            </DialogClose>
            <Button type="submit" disabled={pendiente}>
              {pendiente ? "Guardando…" : "Confirmar cambio"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Dónde está el pedido y quién lo atiende en el taller. */
export function AsignacionPedido({ pedido: p }: { pedido: Pedido }) {
  const { permisos, trabajadores, pendiente, cambiarUbicacion, asignarResponsable } = useStore();
  return (
    <section className="bg-card rounded-xl border p-3" aria-label="Ubicación y responsable">
      <div className="grid grid-cols-2 gap-2">
        <Campo
          etiqueta="Ubicación actual"
          bloqueado={!permisos.editarUbicacion}
        >
          {permisos.editarUbicacion ? (
            <Select
              value={p.ubicacion}
              disabled={pendiente}
              onValueChange={(v) =>
                v && cambiarUbicacion(p.codigo, v as Ubicacion)
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>{UBICACIONES[p.ubicacion]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(UBICACIONES) as Ubicacion[]).map((u) => (
                  <SelectItem key={u} value={u}>
                    {UBICACIONES[u]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-sm">{UBICACIONES[p.ubicacion]}</p>
          )}
        </Campo>

        <Campo
          etiqueta="Responsable"
          bloqueado={!permisos.asignarResponsable}
        >
          {permisos.asignarResponsable ? (
            <Select
              value={p.responsableId ?? "sin"}
              disabled={pendiente}
              onValueChange={(v) =>
                v && asignarResponsable(p.codigo, v === "sin" ? null : v)
              }
            >
              <SelectTrigger size="sm" className="w-full">
                <SelectValue>{p.responsable ?? "Sin asignar"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sin">Sin asignar</SelectItem>
                {trabajadores.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p
              className={cn(
                "text-sm",
                !p.responsable && "text-muted-foreground",
              )}
            >
              {p.responsable ?? "Sin asignar"}
            </p>
          )}
        </Campo>
      </div>
    </section>
  );
}

/**
 * Bloqueado, el valor es un párrafo y no hay control al que apuntar: el conjunto
 * se nombra como grupo. Editable, es un `Select` y la etiqueta se enlaza con su
 * disparador.
 */
function Campo({
  etiqueta,
  bloqueado,
  children,
}: {
  etiqueta: string;
  bloqueado?: boolean;
  children: React.ReactNode;
}) {
  return (
    <CampoBase
      grupo={bloqueado}
      claseEtiqueta="eyebrow flex items-center gap-1.5"
      label={
        <>
          {etiqueta}
          {bloqueado && (
            <Lock className="size-3 opacity-60" role="img" aria-label="solo lectura" />
          )}
        </>
      }
    >
      {children}
    </CampoBase>
  );
}
