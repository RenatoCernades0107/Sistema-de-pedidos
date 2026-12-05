"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Pencil } from "lucide-react";
import { useStore } from "@/lib/store";
import { esquemaFormDatos, esquemaFormEnvio, FORMATO_DOCUMENTO } from "@/lib/esquemas";
import { fechaCompleta } from "@/lib/formato";
import {
  DOCUMENTOS,
  LUGARES,
  PLAZOS,
  admiteDecimales,
  unidadDe,
  venceCreditoEl,
  type LugarEntrega,
  type Pedido,
  type PlazoCredito,
  type ProductoTerminado,
  type TipoDocumento,
  type TipoPedido,
} from "@/lib/dominio";
import { camposCambiados, fotoDeDatos, fotoDeEnvio } from "@/lib/version-edicion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Campo, Opciones } from "@/components/ui/campo";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Otra persona cambió lo que este formulario va a escribir: así no se puede guardar. */
function AvisoDeCambio({ campos, onCargar }: { campos: string[]; onCargar: () => void }) {
  if (campos.length === 0) return null;

  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/5 flex flex-col items-start gap-2 rounded-md border p-3 text-sm"
    >
      <p>
        El pedido cambió mientras lo editabas: <strong>{campos.join(", ")}</strong>. Para no
        borrar ese cambio, carga los datos actuales y vuelve a escribir lo tuyo.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onCargar}>
        Cargar datos actuales
      </Button>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   Datos del pedido — solo Administración
   ──────────────────────────────────────────────────────────── */

const esquemaDatos = esquemaFormDatos;

type CamposDatos = z.input<typeof esquemaDatos>;

export function EditarDatos({ pedido: p }: { pedido: Pedido }) {
  const { editarDatos, pendiente } = useStore();
  const [abierto, setAbierto] = useState(false);
  // Lo que se veía al cargar el formulario; `p` se sigue refrescando por debajo.
  const [alAbrir, setAlAbrir] = useState(() => fotoDeDatos(p));

  const form = useForm<CamposDatos>({
    resolver: zodResolver(esquemaDatos),
    mode: "onTouched",
    defaultValues: valoresDe(p),
  });

  const tipos = (form.watch("tipos") ?? []) as TipoPedido[];
  const entrega = form.watch("entrega");
  const plazoCredito = Number(form.watch("plazoCredito")) || null;
  // El tipo del pedido sale de sus líneas y no se edita: solo decide si la cantidad admite decimales.
  const decimales = admiteDecimales(tipos);

  const cargar = () => {
    form.reset(valoresDe(p));
    setAlAbrir(fotoDeDatos(p));
  };
  const abrir = (v: boolean) => {
    if (v) cargar();
    setAbierto(v);
  };
  // Mientras se guarda, `p` lleva el parche optimista con lo propio: no cuenta.
  const ajenos = abierto && !pendiente ? camposCambiados(alAbrir, fotoDeDatos(p)) : [];

  const guardar = form.handleSubmit(async (v) => {
    const resultado = await editarDatos(p.codigo, {
      cliente: v.cliente,
      telefonoCliente: v.telefonoCliente || null,
      tipos: v.tipos as TipoPedido[],
      producto: v.tipos.includes("PT")
        ? ((v.producto ?? null) as ProductoTerminado | null)
        : null,
      cantidad: Number(v.cantidad),
      entrega: v.entrega,
      direccion: v.entrega === "domicilio" ? (v.direccion ?? null) : null,
      detalle: v.detalle ?? "",
      observaciones: v.observaciones || null,
      notasEntrega: v.notasEntrega || null,
      ordenCompra: v.ordenCompra || null,
      plazoCredito:
        p.tipoPago === "credito" ? ((Number(v.plazoCredito) || null) as PlazoCredito | null) : null,
    }, alAbrir);
    // Solo se cierra si la base aceptó: si no, lo escrito se perdería.
    if (resultado.ok) setAbierto(false);
  });

  return (
    <Dialog open={abierto} onOpenChange={abrir}>
      <DialogTrigger
        render={<Button variant="outline" size="sm" className="gap-1.5" />}
        nativeButton
      >
        <Pencil className="size-3.5" />
        Editar
      </DialogTrigger>

      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar datos del pedido</DialogTitle>
          <DialogDescription>
            Cada campo que cambies queda registrado en la auditoría con tu nombre.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={guardar} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo label="Cliente" requerido error={form.formState.errors.cliente?.message}>
              <Input
                aria-invalid={!!form.formState.errors.cliente}
                {...form.register("cliente")}
              />
            </Campo>

            <Campo label="Teléfono del cliente">
              <Input
                inputMode="tel"
                placeholder="9XX XXX XXX"
                className="tnum"
                {...form.register("telefonoCliente")}
              />
            </Campo>
          </div>

          <Campo
            label={`Cantidad (${unidadDe(tipos)})`}
            requerido
            error={form.formState.errors.cantidad?.message}
          >
            <Input
              type="number"
              min={decimales ? 0.01 : 1}
              step={decimales ? 0.01 : 1}
              className="tnum max-w-32"
              aria-invalid={!!form.formState.errors.cantidad}
              {...form.register("cantidad")}
            />
          </Campo>

          <Campo grupo label="Lugar de entrega" requerido>
            {p.esProvincia ? (
              <>
                <p className="text-sm">Agencia</p>
                <p className="text-muted-foreground text-xs">
                  Es un pedido a provincia: la entrega va por agencia y no se cambia desde aquí.
                </p>
              </>
            ) : (
              <Opciones
                valores={[entrega]}
                onToggle={(v) => form.setValue("entrega", v as LugarEntrega)}
                opciones={(["tienda", "taller", "domicilio"] as LugarEntrega[]).map((v) => ({
                  valor: v,
                  label: LUGARES[v],
                }))}
              />
            )}
          </Campo>

          {!p.esProvincia && entrega === "domicilio" && (
            <Campo
              label="Dirección de entrega"
              requerido
              error={form.formState.errors.direccion?.message}
            >
              <Input
                placeholder="Calle, número, distrito"
                aria-invalid={!!form.formState.errors.direccion}
                {...form.register("direccion")}
              />
            </Campo>
          )}

          <Campo grupo label="Fecha prometida">
            <p className="tnum text-sm">{fechaCompleta(p.fechaPrometida)}</p>
            <p className="text-muted-foreground text-xs">
              Se fija al registrar el pedido y ya no se cambia: es el compromiso
              con el cliente y por él se ordena el trabajo del taller.
            </p>
          </Campo>

          {p.tipoPago === "credito" && (
            <Campo
              grupo
              label="Plazo del crédito"
              error={form.formState.errors.plazoCredito?.message}
            >
              <Opciones
                valores={plazoCredito ? [String(plazoCredito)] : []}
                onToggle={(v) => form.setValue("plazoCredito", Number(v))}
                opciones={PLAZOS.map((d) => ({
                  valor: String(d),
                  label: d === 1 ? "1 día" : `${d} días`,
                }))}
              />
              <p className="text-muted-foreground text-xs">
                {plazoCredito
                  ? `Vence el ${fechaCompleta(
                      venceCreditoEl({ ...p, plazoCredito: plazoCredito as PlazoCredito })!,
                    )}, contado desde el registro.`
                  : "Días desde el registro del pedido."}
              </p>
            </Campo>
          )}

          <Campo label="Detalle">
            <Textarea
              rows={3}
              placeholder="Ej. 5 Acrílico Alfa 5mm transparente F7"
              {...form.register("detalle")}
            />
            <p className="text-muted-foreground text-xs">
              Orden sugerido: Cantidad · Material · Marca · Espesor · Color · Formato. El texto
              es libre.
            </p>
          </Campo>

          <Campo label="Observaciones">
            <Textarea
              rows={2}
              placeholder="Notas e incidencias del pedido"
              {...form.register("observaciones")}
            />
          </Campo>

          <Campo label="Notas de la entrega" ayuda="Quién lo entrega y cómo.">
            <Textarea
              rows={2}
              placeholder="Ej. lo lleva Juan en la movilidad; entregar en recepción"
              {...form.register("notasEntrega")}
            />
          </Campo>

          {p.tipoDocumentoVenta !== "nota_venta" && <Campo
            label="Orden de compra"
            ayuda="Opcional. Si está, su número sale en la factura."
            error={form.formState.errors.ordenCompra?.message}
          >
            <Input
              type="text"
              maxLength={60}
              autoComplete="off"
              placeholder="Ej. OC-4500012345"
              aria-invalid={!!form.formState.errors.ordenCompra}
              {...form.register("ordenCompra")}
            />
          </Campo>}

          <AvisoDeCambio campos={ajenos} onCargar={cargar} />

          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />} nativeButton>
              Cancelar
            </DialogClose>
            <Button type="submit" disabled={pendiente || ajenos.length > 0}>
              {pendiente ? "Guardando…" : "Guardar cambios"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const valoresDe = (p: Pedido): CamposDatos => ({
  cliente: p.cliente,
  telefonoCliente: p.telefonoCliente ?? "",
  tipos: p.tipos,
  producto: p.producto ?? undefined,
  cantidad: p.cantidad,
  entrega: p.entrega,
  direccion: p.direccion ?? "",
  detalle: p.detalle,
  observaciones: p.observaciones ?? "",
  notasEntrega: p.notasEntrega ?? "",
  ordenCompra: p.ordenCompra ?? "",
  plazoCredito: p.plazoCredito ?? undefined,
});

/* ────────────────────────────────────────────────────────────
   Envío a provincia — Administración y Logística
   ──────────────────────────────────────────────────────────── */

const esquemaEnvio = esquemaFormEnvio;

type CamposEnvio = z.input<typeof esquemaEnvio>;

export function EditarEnvio({ pedido: p }: { pedido: Pedido }) {
  const { editarEnvio, pendiente, ubigeo } = useStore();
  const [abierto, setAbierto] = useState(false);
  const [alAbrir, setAlAbrir] = useState(() => fotoDeEnvio(p));

  const form = useForm<CamposEnvio>({
    resolver: zodResolver(esquemaEnvio),
    mode: "onTouched",
    defaultValues: envioDe(p),
  });

  const tipoDocumento = (form.watch("tipoDocumento") ?? "DNI") as TipoDocumento;
  const documento = FORMATO_DOCUMENTO[tipoDocumento];

  /* La provincia cuelga del departamento con una FK compuesta: elegir "Trujillo"
     bajo Piura es un 23503, así que la lista se recorta al departamento elegido. */
  const departamentoId = Number(form.watch("departamentoId")) || null;
  const provinciaId = Number(form.watch("provinciaId")) || null;
  const provincias = ubigeo.find((d) => d.id === departamentoId)?.provincias ?? [];
  const distritoId = Number(form.watch("distritoId")) || null;
  const distritos = provincias.find((x) => x.id === provinciaId)?.distritos ?? [];

  const cargar = () => {
    form.reset(envioDe(p));
    setAlAbrir(fotoDeEnvio(p));
  };
  const abrir = (v: boolean) => {
    if (v) cargar();
    setAbierto(v);
  };
  const ajenos = abierto && !pendiente ? camposCambiados(alAbrir, fotoDeEnvio(p)) : [];

  const guardar = form.handleSubmit(async (v) => {
    const resultado = await editarEnvio(p.codigo, {
      departamentoId: Number(v.departamentoId),
      provinciaId: Number(v.provinciaId) || null,
      distritoId: (Number(v.provinciaId) && Number(v.distritoId)) || null,
      agencia: v.agencia || null,
      personaQueRecoge: v.personaQueRecoge || null,
      tipoDocumento: v.tipoDocumento,
      numeroDocumento: v.numeroDocumento || null,
      telefono: v.telefono || null,
      montoFlete: Number(v.montoFlete),
      fletePagado: !!v.fletePagado,
      observacionesEnvio: v.observacionesEnvio || null,
    }, alAbrir);
    if (resultado.ok) setAbierto(false);
  });

  return (
    <Dialog open={abierto} onOpenChange={abrir}>
      <DialogTrigger
        render={<Button variant="outline" size="sm" className="gap-1.5" />}
        nativeButton
      >
        <Pencil className="size-3.5" />
        Editar
      </DialogTrigger>

      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar envío a provincia</DialogTitle>
          <DialogDescription>
            Datos de la agencia y de quién recoge. Queda todo en la auditoría.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={guardar} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo
              label="Departamento"
              requerido
              error={form.formState.errors.departamentoId?.message}
            >
              <Select
                value={departamentoId ? String(departamentoId) : ""}
                onValueChange={(v) => {
                  if (!v) return;
                  form.setValue("departamentoId", Number(v), { shouldValidate: true });
                  // Cambiar de departamento invalida la provincia y el distrito anteriores.
                  form.setValue("provinciaId", undefined);
                  form.setValue("distritoId", undefined);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {ubigeo.find((d) => d.id === departamentoId)?.nombre ?? "Selecciona…"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {ubigeo.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
            <Campo label="Provincia">
              <Select
                value={provinciaId ? String(provinciaId) : ""}
                disabled={!departamentoId}
                onValueChange={(v) => {
                  if (!v) return;
                  form.setValue("provinciaId", Number(v));
                  form.setValue("distritoId", undefined);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {provincias.find((x) => x.id === provinciaId)?.nombre ??
                      (departamentoId ? "Selecciona…" : "Elige el departamento")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {provincias.map((x) => (
                    <SelectItem key={x.id} value={String(x.id)}>
                      {x.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
            <Campo label="Distrito (opcional)">
              <Select
                value={distritoId ? String(distritoId) : ""}
                disabled={!provinciaId}
                onValueChange={(v) => form.setValue("distritoId", v ? Number(v) : undefined)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {distritos.find((x) => x.id === distritoId)?.nombre ??
                      (provinciaId ? "Selecciona…" : "Elige la provincia")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {distritos.map((x) => (
                    <SelectItem key={x.id} value={String(x.id)}>
                      {x.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
          </div>

          <Campo label="Nombre de la agencia">
            <Input placeholder="Ej. Shalom - Trujillo Centro" {...form.register("agencia")} />
          </Campo>

          <Campo label="Persona que recoge">
            <Input placeholder="Nombre completo" {...form.register("personaQueRecoge")} />
          </Campo>

          <div className="grid gap-4 sm:grid-cols-2">
            <Campo label="Tipo de documento">
              <Select
                value={tipoDocumento}
                onValueChange={(v) => {
                  if (!v) return;
                  form.setValue("tipoDocumento", v as TipoDocumento);
                  form.clearErrors("numeroDocumento");
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>{DOCUMENTOS[tipoDocumento]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(DOCUMENTOS).map(([v, l]) => (
                    <SelectItem key={v} value={v}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
            <Campo
              label="Número de documento del que recoge"
              error={form.formState.errors.numeroDocumento?.message}
            >
              <Input
                inputMode={tipoDocumento === "DNI" ? "numeric" : "text"}
                maxLength={documento.largo}
                placeholder={documento.ayuda}
                className="tnum"
                aria-invalid={!!form.formState.errors.numeroDocumento}
                {...form.register("numeroDocumento")}
              />
            </Campo>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Campo label="Teléfono">
              <Input inputMode="tel" placeholder="9XX XXX XXX" {...form.register("telefono")} />
            </Campo>
            <Campo label="Monto del flete" error={form.formState.errors.montoFlete?.message}>
              <Input
                type="number"
                min={0}
                step="0.01"
                className="tnum"
                aria-invalid={!!form.formState.errors.montoFlete}
                {...form.register("montoFlete")}
              />
            </Campo>
          </div>

          <Campo grupo label="Estado del flete">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <Checkbox
                checked={!!form.watch("fletePagado")}
                onCheckedChange={(v) => form.setValue("fletePagado", v === true)}
              />
              El flete ya está pagado
            </label>
          </Campo>

          <Campo label="Observaciones del envío">
            <Textarea
              rows={2}
              placeholder="Indicaciones para la agencia"
              {...form.register("observacionesEnvio")}
            />
          </Campo>

          <AvisoDeCambio campos={ajenos} onCargar={cargar} />

          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />} nativeButton>
              Cancelar
            </DialogClose>
            <Button type="submit" disabled={pendiente || ajenos.length > 0}>
              {pendiente ? "Guardando…" : "Guardar cambios"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const envioDe = (p: Pedido): CamposEnvio => ({
  departamentoId: p.envio?.departamentoId ?? undefined,
  provinciaId: p.envio?.provinciaId ?? undefined,
  distritoId: p.envio?.distritoId ?? undefined,
  agencia: p.envio?.agencia ?? "",
  personaQueRecoge: p.envio?.personaQueRecoge ?? "",
  tipoDocumento: p.envio?.tipoDocumento ?? "DNI",
  numeroDocumento: p.envio?.numeroDocumento ?? "",
  telefono: p.envio?.telefono ?? "",
  montoFlete: p.envio?.montoFlete ?? 0,
  fletePagado: p.envio?.fletePagado ?? false,
  observacionesEnvio: p.envio?.observacionesEnvio ?? "",
});


