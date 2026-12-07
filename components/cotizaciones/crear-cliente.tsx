"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { crearClienteOdoo } from "@/app/(app)/cotizaciones/acciones";
import { esquemaNuevoClienteOdoo, type FormNuevoClienteOdoo, type NuevoClienteOdoo } from "@/lib/esquemas";
import { rucValido, soloDigitos, tipoDeDocumento } from "@/lib/busqueda-inteligente";
import type { ClienteOdoo, ContactoOdoo } from "@/lib/odoo/tipos";
import { rucEnRegla, type RespuestaRuc } from "@/lib/ruc";
import { useBorrador } from "@/lib/use-borrador";
import { ControlesBorradorConversacion } from "@/components/borradores/lista-borradores";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Campo } from "@/components/ui/campo";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Lo que se escribió en el buscador decide dónde va: 8 u 11 dígitos son un
 * documento; cualquier otra cosa, el nombre. Así no hay que volver a teclearlo.
 */
export function prellenado(texto: string): FormNuevoClienteOdoo {
  const limpio = texto.trim();
  const esDocumento = tipoDeDocumento(limpio) !== null;
  return {
    nombre: esDocumento ? "" : limpio,
    documento: esDocumento ? soloDigitos(limpio) : "",
    direccion: "",
    ubigeo: "",
    telefono: "",
    email: "",
    contacto: { nombre: "", cargo: "", telefono: "", email: "" },
  };
}

/**
 * El cliente que no aparece se crea aquí mismo, sin salir de la cotización.
 * Se crea en Odoo y vuelve seleccionado. Si su RUC/DNI ya existía, Odoo no
 * duplica: se selecciona el que había y se avisa.
 */
export function CrearCliente({
  abierto,
  alCerrar,
  textoInicial,
  alCrear,
}: {
  abierto: boolean;
  alCerrar: () => void;
  textoInicial: string;
  alCrear: (cliente: ClienteOdoo, contacto?: ContactoOdoo | null) => void;
}) {
  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && alCerrar()} triggerId={null}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nuevo cliente</DialogTitle>
          <DialogDescription>
            Se crea en Odoo y queda elegido para esta cotización.
          </DialogDescription>
        </DialogHeader>
        {/* Se monta de nuevo con cada apertura: así el prellenado es el de ahora. */}
        {abierto && <FormularioCliente textoInicial={textoInicial} alCrear={alCrear} />}
      </DialogContent>
    </Dialog>
  );
}

export function FormularioCliente({
  textoInicial,
  alCrear,
  datosIniciales,
  conversacion,
  alDescartar,
}: {
  textoInicial: string;
  alCrear: (cliente: ClienteOdoo, contacto?: ContactoOdoo | null) => void;
  datosIniciales?: FormNuevoClienteOdoo | null;
  conversacion?: { id: string; telefono: string | null };
  alDescartar?: () => void;
}) {
  const [pendiente, iniciar] = useTransition();
  const valores = {
    ...prellenado(textoInicial),
    telefono: conversacion?.telefono ?? "",
    ...datosIniciales,
  };
  const form = useForm<FormNuevoClienteOdoo, unknown, NuevoClienteOdoo>({
    resolver: zodResolver(esquemaNuevoClienteOdoo),
    mode: "onTouched",
    defaultValues: valores,
  });
  const errores = form.formState.errors;
  const campos = useWatch({ control: form.control });
  const autoguardado = useBorrador({
    tipo: "cliente",
    enConversacion: conversacion?.id,
    idInicial: datosIniciales && conversacion ? conversacion.id : null,
    datos: {
      nombre: campos.nombre ?? "",
      documento: campos.documento ?? "",
      direccion: campos.direccion ?? "",
      ubigeo: campos.ubigeo ?? "",
      telefono: campos.telefono ?? "",
      email: campos.email ?? "",
      contacto: {
        nombre: campos.contacto?.nombre ?? "",
        cargo: campos.contacto?.cargo ?? "",
        telefono: campos.contacto?.telefono ?? "",
        email: campos.contacto?.email ?? "",
      },
    },
    conContenido: !!datosIniciales || form.formState.isDirty,
    activo: !!conversacion,
  });

  /* Con 11 dígitos válidos se pregunta por el RUC y se completan nombre y
     dirección. Lo que el usuario ya escribió no se pisa. Si la consulta falla,
     el formulario sigue siendo de llenado manual. */
  const documento = useWatch({ control: form.control, name: "documento" });
  type Resultado = { ruc: string; ok: RespuestaRuc | null; mensaje?: string };
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const direccionAutocompletada = useRef<{ ruc: string; direccion?: string; ubigeo?: string } | null>(null);
  const ruc = soloDigitos(documento ?? "");
  const rucConsultable = ruc.length === 11 && rucValido(ruc);
  // Un RUC 20 es una empresa: su teléfono y correo son de la persona que la atiende.
  const esEmpresa = ruc.length === 11 && ruc.startsWith("20");
  // Si el RUC deja de ser de empresa, lo escrito como contacto se descarta: oculto, no debe bloquear el envío.
  useEffect(() => {
    if (!esEmpresa) form.resetField("contacto");
  }, [esEmpresa, form]);
  /* Con 8 dígitos se pregunta por el DNI y se completa el nombre (no pisa lo escrito). */
  type ResultadoDni = { dni: string; nombre?: string; mensaje?: string };
  const [resultadoDni, setResultadoDni] = useState<ResultadoDni | null>(null);
  const dniConsultable = ruc.length === 8;
  useEffect(() => {
    if (!dniConsultable) return;
    const dni = ruc;
    const control = new AbortController();
    (async () => {
      try {
        const r = await fetch(`/api/clientes/dni/${dni}`, { signal: control.signal });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.nombre) {
          setResultadoDni({ dni, mensaje: j?.error ?? "No se pudo consultar el DNI." });
          return;
        }
        if (!form.getValues("nombre")?.trim()) form.setValue("nombre", j.nombre, { shouldValidate: true });
        setResultadoDni({ dni, nombre: j.nombre });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setResultadoDni({ dni, mensaje: "No se pudo consultar el DNI." });
      }
    })();
    return () => control.abort();
  }, [ruc, dniConsultable, form]);
  useEffect(() => {
    const anterior = direccionAutocompletada.current;
    if (anterior && anterior.ruc !== ruc) {
      if (anterior.direccion && anterior.direccion === form.getValues("direccion")) form.setValue("direccion", "");
      if (anterior.ubigeo && anterior.ubigeo === form.getValues("ubigeo")) form.setValue("ubigeo", "");
      direccionAutocompletada.current = null;
    }
    if (!rucConsultable) return;
    const control = new AbortController();
    (async () => {
      try {
        const r = await fetch(`/api/clientes/ruc/${ruc}`, { signal: control.signal });
        const j = await r.json().catch(() => null);
        if (control.signal.aborted) return;
        if (!r.ok || !j?.razon_social) {
          setResultado({ ruc, ok: null, mensaje: j?.error ?? "No se pudo consultar el RUC." });
          return;
        }
        const datos = j as RespuestaRuc;
        if (!form.getValues("nombre")?.trim()) form.setValue("nombre", datos.razon_social, { shouldValidate: true });
        const completada: NonNullable<typeof direccionAutocompletada.current> = { ruc };
        if (!form.getValues("direccion")?.trim() && datos.direccion) {
          form.setValue("direccion", datos.direccion);
          completada.direccion = datos.direccion;
        }
        if (datos.direccion && form.getValues("direccion")?.trim() === datos.direccion
          && !form.getValues("ubigeo")?.trim() && /^\d{6}$/.test(datos.ubigeo)) {
          form.setValue("ubigeo", datos.ubigeo, { shouldValidate: true });
          completada.ubigeo = datos.ubigeo;
        }
        direccionAutocompletada.current = completada;
        setResultado({ ruc, ok: datos });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setResultado({ ruc, ok: null, mensaje: "No se pudo consultar el RUC." });
      }
    })();
    return () => control.abort();
  }, [ruc, rucConsultable, form]);
  const consulta: ConsultaRuc = dniConsultable
    ? resultadoDni?.dni !== ruc
      ? { tipo: "buscando", documento: "DNI en RENIEC" }
      : resultadoDni.nombre
        ? { tipo: "dni", nombre: resultadoDni.nombre }
        : { tipo: "error", mensaje: resultadoDni.mensaje ?? "" }
    : !rucConsultable
    ? { tipo: "nada" }
    : resultado?.ruc !== ruc
      ? { tipo: "buscando", documento: "RUC en SUNAT" }
      : resultado.ok
        ? { tipo: "ok", ruc: resultado.ok }
        : { tipo: "error", mensaje: resultado.mensaje ?? "" };

  const consultandoRuc = rucConsultable && consulta.tipo === "buscando";
  const enviar = form.handleSubmit(() => {
    if (consultandoRuc) return;
    iniciar(async () => {
      // Se manda lo tecleado, no lo que devolvió el resolver: este ya pasó por
      // los `transform` del esquema ("" → null) y el servidor, que valida otra
      // vez con el mismo esquema, rechazaría ese null ("Invalid input").
      const crudo = form.getValues();
      // Lo que no corresponde al tipo de cliente no viaja, aunque se haya tecleado antes de cambiar el RUC.
      const r = await crearClienteOdoo(
        esEmpresa ? { ...crudo, telefono: "", email: "" } : { ...crudo, contacto: undefined },
      );
      if (!r.ok) {
        toast.error("No se pudo crear el cliente", { description: r.error });
        return;
      }
      if (r.existia) {
        toast.info("Ese cliente ya estaba en Odoo", {
          description: `Se eligió ${r.cliente.nombre}, que tiene ese documento.`,
        });
      } else {
        toast.success("Cliente creado en Odoo", { description: r.cliente.nombre });
      }
      if (r.errorContacto) {
        toast.warning("La empresa se creó, pero no su contacto", {
          description: `${r.errorContacto} Agrégalo después desde la empresa.`,
        });
      }
      if (conversacion && !r.errorContacto) await autoguardado.terminar();
      alCrear(r.cliente, r.contacto);
    });
  });

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      <Campo
        label="RUC o DNI"
        ayuda="Opcional. Con un RUC de 11 dígitos o un DNI de 8 se completan los datos desde SUNAT o RENIEC."
        error={errores.documento?.message}
      >
        <Input
          inputMode="numeric"
          maxLength={11}
          className="tnum"
          autoFocus
          aria-invalid={!!errores.documento}
          {...form.register("documento")}
        />
      </Campo>
      <EstadoRuc consulta={consulta} />
      <Campo label="Nombre o razón social" requerido error={errores.nombre?.message}>
        <Input
          placeholder="Ej. Corporación Andina SAC"
          aria-invalid={!!errores.nombre}
          {...form.register("nombre")}
        />
      </Campo>
      <Campo label="Dirección" error={errores.direccion?.message}>
        <Input placeholder="Calle, número y referencias" aria-invalid={!!errores.direccion} {...form.register("direccion")} />
      </Campo>
      <Campo
        label="Ubigeo del distrito"
        requerido={!!campos.direccion?.trim()}
        ayuda="Código INEI de seis dígitos. Odoo completa el distrito, la provincia y el departamento."
        error={errores.ubigeo?.message}
      >
        <Input inputMode="numeric" maxLength={6} aria-invalid={!!errores.ubigeo} {...form.register("ubigeo")} />
      </Campo>
      {esEmpresa ? (
        <fieldset className="flex flex-col gap-4 rounded-lg border p-3" data-testid="contacto-nuevo">
          <legend className="text-muted-foreground px-1 text-sm font-medium">Persona de contacto</legend>
          <p className="text-muted-foreground -mt-1 text-xs">
            Quien atiende por la empresa. El teléfono y el correo son suyos. Puedes agregar más personas después.
          </p>
          <Campo label="Nombre" error={errores.contacto?.nombre?.message}>
            <Input
              placeholder="opcional"
              aria-invalid={!!errores.contacto?.nombre}
              {...form.register("contacto.nombre")}
            />
          </Campo>
          <Campo label="Cargo" error={errores.contacto?.cargo?.message}>
            <Input placeholder="Ej. Compras" {...form.register("contacto.cargo")} />
          </Campo>
          <Campo label="Teléfono" error={errores.contacto?.telefono?.message}>
            <Input inputMode="tel" placeholder="9XX XXX XXX" className="tnum" {...form.register("contacto.telefono")} />
          </Campo>
          <Campo label="Correo" error={errores.contacto?.email?.message}>
            <Input type="email" inputMode="email" placeholder="opcional" {...form.register("contacto.email")} />
          </Campo>
        </fieldset>
      ) : (
        <>
          <Campo label="Teléfono" error={errores.telefono?.message}>
            <Input inputMode="tel" placeholder="9XX XXX XXX" className="tnum" {...form.register("telefono")} />
          </Campo>
          <Campo label="Correo" error={errores.email?.message}>
            <Input type="email" inputMode="email" placeholder="opcional" {...form.register("email")} />
          </Campo>
        </>
      )}

      {conversacion ? <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-3">
        {alDescartar && <ControlesBorradorConversacion borrador={autoguardado} alDescartar={alDescartar} />}
        <Button type="submit" disabled={pendiente || consultandoRuc}>{pendiente ? "Creando en Odoo…" : "Crear cliente"}</Button>
      </div> : <DialogFooter>
        <DialogClose render={<Button variant="outline" type="button" />}>Cancelar</DialogClose>
        <Button type="submit" disabled={pendiente || consultandoRuc}>
          {pendiente ? "Creando en Odoo…" : "Crear cliente"}
        </Button>
      </DialogFooter>}
    </form>
  );
}

type ConsultaRuc =
  | { tipo: "nada" }
  | { tipo: "buscando"; documento: string }
  | { tipo: "dni"; nombre: string }
  | { tipo: "ok"; ruc: RespuestaRuc }
  | { tipo: "error"; mensaje: string };

function EstadoRuc({ consulta }: { consulta: ConsultaRuc }) {
  if (consulta.tipo === "nada") return null;
  if (consulta.tipo === "buscando")
    return <p className="text-sm text-muted-foreground" role="status">Consultando {consulta.documento}…</p>;
  if (consulta.tipo === "dni")
    return <p className="text-sm text-emerald-700" role="status">RENIEC: {consulta.nombre}</p>;
  if (consulta.tipo === "error")
    return <p className="text-sm text-muted-foreground" role="status">{consulta.mensaje}</p>;
  const { ruc } = consulta;
  const enRegla = rucEnRegla(ruc);
  return (
    <p
      role="status"
      className={enRegla ? "text-sm text-emerald-700" : "text-sm font-medium text-amber-700"}
    >
      {enRegla
        ? `SUNAT: ${ruc.estado} · ${ruc.condicion}`
        : `Ojo, en SUNAT figura ${ruc.estado || "sin estado"} · ${ruc.condicion || "sin condición"}. Puedes crearlo igual.`}
    </p>
  );
}
