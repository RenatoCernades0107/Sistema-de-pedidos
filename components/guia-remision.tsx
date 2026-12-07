"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRightLeft, FileText, Loader2, RefreshCw, Search, Send, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import * as acciones from "@/app/(app)/acciones";
import * as guias from "@/app/(app)/guia-acciones";
import type { Pedido } from "@/lib/dominio";
import type { EstadoSunat } from "@/lib/guias";
import type { GuiaGuardada, PreparacionGuia } from "@/lib/guias-servidor";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

const ESTADOS: Record<EstadoSunat, { texto: string; clase: string }> = {
  sin_guia: { texto: "Sin guía", clase: "text-muted-foreground" },
  pendiente: { texto: "Por confirmar en SUNAT", clase: "text-st-observado" },
  aceptada: { texto: "Aceptada por SUNAT", clase: "text-st-entregado" },
  rechazada: { texto: "Rechazada", clase: "text-destructive" },
  desconocido: { texto: "Estado desconocido", clase: "text-st-observado" },
};

const MODOS = ["Transporte privado", "Transporte público"] as const;
type Modo = (typeof MODOS)[number];

/** La guía está disponible desde Listo y sigue disponible después de la entrega. */
export const llevaGuia = (p: Pedido) =>
  ["listo", "en_transito", "entregado"].includes(p.estado);

/**
 * La guía de remisión electrónica del pedido: su número, cómo la ve SUNAT y su
 * PDF para imprimir. Administración y Logística la emiten desde aquí; antes se
 * hacía en Odoo, en la entrega (pestaña «Personalización Peruana») y luego en
 * SUNAT → Guías electrónicas.
 */
export function PanelGuia({ pedido: p, guia }: { pedido: Pedido; guia: GuiaGuardada | null }) {
  const { permisos } = useStore();
  const [actualizando, iniciar] = useTransition();
  const estado = guia?.estado ?? "sin_guia";
  const puedeEmitir = permisos.editarEnvio && estado !== "aceptada";

  const actualizar = () =>
    iniciar(async () => {
      const r = await guias.actualizarGuia(p.codigo);
      if (r.ok) toast.success(`Guía: ${ESTADOS[r.guia.estado].texto.toLowerCase()}`);
      else toast.error("No se pudo consultar la guía", { description: r.error });
    });

  return (
    <section className="bg-card rounded-xl border" aria-label="Guía de remisión">
      <header className="flex min-h-10 items-center gap-2 border-b py-1 pr-2 pl-4">
        <h2 className="text-sm font-medium">Guía de remisión</h2>
        <div className="ml-auto flex items-center gap-1">
          {guia?.numero && permisos.editarEnvio && estado !== "aceptada" && (
            <Button variant="ghost" size="icon-sm" onClick={actualizar} disabled={actualizando} aria-label="Consultar estado en SUNAT" title="Consultar estado en SUNAT">
              <RefreshCw className={cn("size-3.5", actualizando && "animate-spin")} />
            </Button>
          )}
          {puedeEmitir && <EmitirGuia pedido={p} reintento={!!guia?.error || estado === "rechazada"} />}
        </div>
      </header>
      <div className="flex flex-col gap-2 p-3 px-4 text-sm">
        <p className="flex flex-wrap items-baseline gap-x-2">
          {guia?.numero ? <span className="tnum font-mono font-medium">{guia.numero}</span> : null}
          <span className={cn("text-xs font-medium", ESTADOS[estado].clase)}>{ESTADOS[estado].texto}</span>
          {guia?.entrega && <span className="text-muted-foreground text-xs">· {guia.entrega}</span>}
        </p>
        {guia?.respuesta && <p className="text-muted-foreground text-xs">{guia.respuesta}</p>}
        {guia?.error && (
          <p className="text-destructive flex items-start gap-1.5 text-xs">
            <TriangleAlert className="mt-0.5 size-3 shrink-0" />
            {guia.error}
          </p>
        )}
        {guia?.numero && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="gap-1.5" render={<a href={`/pedidos/${encodeURIComponent(p.codigo)}/guia`} target="_blank" rel="noopener" />} nativeButton={false}>
              <FileText className="size-3.5" />
              Ver PDF
            </Button>
            <Button variant="ghost" size="sm" render={<a href={`/pedidos/${encodeURIComponent(p.codigo)}/guia?descargar`} />} nativeButton={false}>
              Descargar
            </Button>
          </div>
        )}
        {!guia && !permisos.editarEnvio && (
          <p className="text-muted-foreground text-xs">Administración o Logística la emiten desde aquí.</p>
        )}
      </div>
    </section>
  );
}

/** El enlace a Almacén con la transferencia ya llena: de dónde hay hacia el almacén de la entrega. */
function enlaceTransferencia(prep: PreparacionGuia, codigo: string, desdeId: string, lineas: { productoId: number; cantidad: number }[]) {
  const q = new URLSearchParams({
    vista: "movimientos",
    transferir: "1",
    desde: desdeId,
    ...(prep.almacenEntregaId ? { hacia: prep.almacenEntregaId } : {}),
    lineas: lineas.map((l) => `${l.productoId}:${Math.ceil(l.cantidad)}`).join(","),
    pedido: prep.pedidoId,
    motivo: `Para la guía del pedido ${codigo}`,
  });
  return `/almacen?${q.toString()}`;
}

function EmitirGuia({ pedido: p, reintento }: { pedido: Pedido; reintento: boolean }) {
  const entregado = p.estado === "entregado";
  const [abierto, setAbierto] = useState(false);
  const [prep, setPrep] = useState<PreparacionGuia | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [cargando, iniciarCarga] = useTransition();
  const [enviando, iniciarEnvio] = useTransition();
  const [reintentando, iniciarReintento] = useTransition();

  const [peso, setPeso] = useState("");
  const [fechaTraslado, setFechaTraslado] = useState("");
  const [modalidad, setModalidad] = useState("VENTA");
  const [modo, setModo] = useState<Modo>("Transporte privado");
  const [m1, setM1] = useState(true);
  const [tipoRef, setTipoRef] = useState<"FACTURA" | "BOLETA" | "">("");
  const [numeroRef, setNumeroRef] = useState("");
  const [nota, setNota] = useState("");
  const [otraDireccion, setOtraDireccion] = useState(false);
  const [direccionLlegada, setDireccionLlegada] = useState("");
  const [ubigeoLlegada, setUbigeoLlegada] = useState("");
  const [error, setError] = useState<string | null>(null);
  // El transportista (transporte público) o el conductor y el vehículo (privado).
  const [ruc, setRuc] = useState("");
  const [razonSocial, setRazonSocial] = useState("");
  const [mtc, setMtc] = useState("");
  const [tipoDocConductor, setTipoDocConductor] = useState<"DNI" | "CE">("DNI");
  const [docConductor, setDocConductor] = useState("");
  const [nombresConductor, setNombresConductor] = useState("");
  const [apellidosConductor, setApellidosConductor] = useState("");
  const [licencia, setLicencia] = useState("");
  const [placa, setPlaca] = useState("");
  const [buscandoRuc, iniciarRuc] = useTransition();

  const cargar = () =>
    iniciarCarga(async () => {
      setErrorCarga(null);
      setPrep(null);
      const r = await guias.prepararGuia(p.codigo);
      if (!r.ok) {
        setErrorCarga(r.error);
        return;
      }
      setPrep(r);
      setPeso(r.pesoSugerido > 0 ? String(r.pesoSugerido) : "");
      setFechaTraslado(entregado ? "" : r.hoy);
      setTipoRef(r.referencia?.tipo ?? "");
      setNumeroRef(r.referencia?.numero ?? "");
      setNota(r.nota);
      setOtraDireccion(false);
      setDireccionLlegada(p.esProvincia ? "" : (p.direccion ?? ""));
      setUbigeoLlegada("");
      setError(null);
      // Lo de la última guía: casi siempre es el mismo transportista o el mismo conductor.
      const t = r.transporteAnterior;
      setModo(t?.modo === "Transporte público" ? "Transporte público" : "Transporte privado");
      setM1(t?.vehiculoM1 ?? true);
      setRuc(t?.transportista?.ruc ?? "");
      setRazonSocial(t?.transportista?.razonSocial ?? "");
      setMtc(t?.transportista?.registroMtc ?? "");
      setTipoDocConductor(t?.conductor?.tipoDocumento ?? "DNI");
      setDocConductor(t?.conductor?.numero ?? "");
      setNombresConductor(t?.conductor?.nombres ?? "");
      setApellidosConductor(t?.conductor?.apellidos ?? "");
      setLicencia(t?.conductor?.licencia ?? "");
      setPlaca(t?.placa ?? "");
    });

  const abrir = (v: boolean) => {
    setAbierto(v);
    if (v) cargar();
  };

  const reintentarStock = () =>
    iniciarReintento(async () => {
      const r = await acciones.reintentarOdooDePedido({ codigo: p.codigo });
      if (r.ok) toast.success("La entrega se validó en Odoo");
      else toast.error("La entrega sigue sin validarse", { description: r.error });
      cargar();
    });

  const validada = !!prep?.entrega?.validada;
  const fechaMinimaTraslado = entregado ? undefined : prep?.hoy;
  const publico = modo === "Transporte público";
  // Con vehículo M1 o L, SUNAT no pide conductor ni placa en el transporte privado.
  const pideConductor = !publico && !m1;

  // Un RUC que ya salió en otra guía trae solo la razón social y el registro MTC.
  const cambiarRuc = (valor: string) => {
    const nuevo = valor.replace(/\D/g, "");
    setRuc(nuevo);
    if (nuevo.length !== 11) return;
    void guias.buscarTransportista(nuevo).then((t) => {
      if (!t) return;
      setRazonSocial(t.razonSocial);
      setMtc(t.registroMtc ?? "");
    });
  };

  const buscarRuc = () =>
    iniciarRuc(async () => {
      const guardado = await guias.buscarTransportista(ruc);
      if (guardado) {
        setRazonSocial(guardado.razonSocial);
        setMtc((m) => m || guardado.registroMtc || "");
        return;
      }
      const r = await guias.consultarRucTransportista(ruc);
      if (r.ok) setRazonSocial(r.razonSocial);
      else toast.error("No se encontró el RUC", { description: r.error });
    });

  const transporte = () => {
    const hayConductor = [docConductor, nombresConductor, apellidosConductor, licencia].some((x) => x.trim());
    return {
      transportista: publico ? { ruc: ruc.trim(), razonSocial: razonSocial.trim(), registroMtc: mtc.trim() || null } : null,
      conductor:
        !publico && (pideConductor || hayConductor)
          ? {
              tipoDocumento: tipoDocConductor,
              numero: docConductor.trim(),
              nombres: nombresConductor.trim(),
              apellidos: apellidosConductor.trim(),
              licencia: licencia.trim() || null,
            }
          : null,
      placa: !publico && placa.trim() ? placa.trim().toUpperCase() : null,
    };
  };

  const emitir = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prep) return;
    const pesoNum = Number(peso.replace(",", "."));
    if (!(pesoNum > 0)) return setError("Escribe el peso bruto en kg.");
    if (!fechaTraslado) return setError("Elige la fecha de traslado.");
    if (fechaMinimaTraslado && fechaTraslado < fechaMinimaTraslado) {
      return setError("La fecha de traslado no puede ser anterior a hoy.");
    }
    if (numeroRef.trim() && !tipoRef) return setError("Elige si la referencia es factura o boleta.");
    const cambiarLlegada = otraDireccion && !prep.guia?.numero;
    if (cambiarLlegada && (!direccionLlegada.trim() || !/^\d{6}$/.test(ubigeoLlegada))) {
      return setError("Completa la dirección de llegada y el ubigeo de seis dígitos del distrito.");
    }
    if (publico && (!/^\d{11}$/.test(ruc.trim()) || razonSocial.trim().length < 3)) {
      return setError("Pon el RUC y la razón social del transportista.");
    }
    if (pideConductor && (!docConductor.trim() || !nombresConductor.trim() || !apellidosConductor.trim() || !licencia.trim() || !placa.trim())) {
      return setError("Pon el conductor (documento, nombres, apellidos y licencia) y la placa del vehículo.");
    }
    setError(null);
    iniciarEnvio(async () => {
      const r = await guias.emitirGuia({
        codigo: p.codigo,
        pesoBruto: pesoNum,
        fechaTraslado,
        fechaEmision: prep.hoy,
        modalidad,
        modoTransporte: modo,
        vehiculoM1: m1,
        nota,
        llegada: cambiarLlegada ? { direccion: direccionLlegada.trim(), ubigeo: ubigeoLlegada } : null,
        referencia: tipoRef && numeroRef.trim() ? { tipo: tipoRef, numero: numeroRef.trim().toUpperCase() } : null,
        transporte: transporte(),
      });
      if (!r.ok) {
        if ("guia" in r && r.guia?.numero) setPrep({ ...prep, guia: r.guia });
        setError(r.error);
        toast.error("La guía no salió", { description: r.error });
        return;
      }
      const e = r.guia.estado;
      if (r.guia.numero) setPrep({ ...prep, guia: r.guia });
      if (e === "aceptada") toast.success(`Guía ${r.guia.numero} aceptada por SUNAT`);
      else if (e === "rechazada") toast.error(`SUNAT rechazó la guía ${r.guia.numero ?? ""}`, { description: r.guia.respuesta ?? r.guia.codigoError ?? undefined });
      else toast.success(`Guía ${r.guia.numero ?? ""} enviada`, { description: "SUNAT todavía no responde: consulta el estado en un momento." });
      if (r.aviso) toast.warning(r.aviso);
      if (e !== "rechazada") setAbierto(false);
    });
  };

  return (
    <Dialog open={abierto} onOpenChange={abrir}>
      <DialogTrigger render={<Button variant="outline" size="sm" className="gap-1.5" />} nativeButton>
        <Send className="size-3.5" />
        {reintento ? "Reintentar" : "Emitir"}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Guía de remisión electrónica</DialogTitle>
          <DialogDescription>
            Se llena la entrega en Odoo (pestaña «Personalización Peruana»), se genera la guía y se envía a SUNAT.
          </DialogDescription>
        </DialogHeader>

        {cargando && !prep && (
          <p className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
            <Loader2 className="size-4 animate-spin" /> Leyendo la entrega en Odoo…
          </p>
        )}
        {errorCarga && (
          <div className="flex flex-col gap-2">
            <p className="text-destructive text-sm">{errorCarga}</p>
            <Button variant="outline" size="sm" className="self-start" onClick={cargar}>Reintentar</Button>
          </div>
        )}

        {prep && (
          <form onSubmit={emitir} noValidate className="flex flex-col gap-4">
            <EstadoEntrega prep={prep} codigo={p.codigo} reintentando={reintentando} alReintentar={reintentarStock} />

            {prep.guia?.numero && (
              <p className="bg-muted rounded-lg p-2.5 text-xs">
                Esta entrega ya tiene la guía <span className="font-mono font-medium">{prep.guia.numero}</span>
                {prep.guia.estadoTexto && ` (${prep.guia.estadoTexto})`}: no se genera otra, solo se vuelve a enviar a SUNAT.
              </p>
            )}

            {!prep.guia?.numero && prep.entrega && (
              <fieldset className="flex flex-col gap-3 rounded-lg border p-3" disabled={enviando}>
                <legend className="px-1 text-sm font-medium">Dirección de llegada</legend>
                <p className="text-muted-foreground whitespace-pre-line text-sm">
                  {prep.direccionLlegada || "La entrega de Odoo no tiene una dirección visible."}
                </p>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={otraDireccion} onCheckedChange={(v) => setOtraDireccion(v === true)} />
                  Usar otra dirección de llegada
                </label>
                {otraDireccion && (
                  <>
                    <Campo label="Calle, número y referencias" requerido>
                      <Input value={direccionLlegada} onChange={(e) => setDireccionLlegada(e.target.value)} maxLength={250} placeholder="Ej. Av. Industrial 350, almacén 2" />
                    </Campo>
                    <Campo label="Ubigeo del distrito de llegada" requerido ayuda="Código de seis dígitos del distrito de destino.">
                      <Input inputMode="numeric" value={ubigeoLlegada} onChange={(e) => setUbigeoLlegada(e.target.value.replace(/\D/g, ""))} maxLength={6} placeholder="Ej. 150101" />
                    </Campo>
                  </>
                )}
              </fieldset>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Campo label="Peso bruto (kg)" requerido ayuda={prep.pesoSugerido > 0 ? `Sugerido: ${prep.pesoSugerido} kg` : undefined}>
                <Input inputMode="decimal" value={peso} onChange={(e) => setPeso(e.target.value)} placeholder="Ej. 26" />
              </Campo>
              <Campo
                label="Fecha de traslado"
                requerido
                ayuda={entregado ? "Indica la fecha en que se inició el traslado." : undefined}
              >
                <Input type="date" min={fechaMinimaTraslado} value={fechaTraslado} onChange={(e) => setFechaTraslado(e.target.value)} />
              </Campo>
              <Campo label="Modalidad del traslado">
                <Input value={modalidad} onChange={(e) => setModalidad(e.target.value.toUpperCase())} />
              </Campo>
              <Campo label="Modo de transporte">
                <Select value={modo} onValueChange={(v) => v && setModo(v as Modo)}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{modo}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {MODOS.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Campo>
            </div>
            <DetallePeso prep={prep} />

            <fieldset className="flex flex-col gap-3 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">{publico ? "Transportista" : "Conductor y vehículo"}</legend>
              {!publico && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={m1} onCheckedChange={(v) => setM1(v === true)} />
                  Transporte con vehículo M1 o L
                </label>
              )}
              {publico ? (
                <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                  <Campo label="RUC" requerido>
                    <div className="flex gap-1">
                      <Input inputMode="numeric" maxLength={11} value={ruc} onChange={(e) => cambiarRuc(e.target.value)} className="font-mono" />
                      <Button type="button" variant="outline" size="icon" onClick={buscarRuc} disabled={ruc.length !== 11 || buscandoRuc} aria-label="Buscar razón social en SUNAT" title="Buscar en SUNAT">
                        {buscandoRuc ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                      </Button>
                    </div>
                  </Campo>
                  <Campo label="Razón social" requerido>
                    <Input value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} placeholder="Ej. Shalom Empresarial S.A.C." />
                  </Campo>
                  <Campo label="N° registro MTC">
                    <Input value={mtc} onChange={(e) => setMtc(e.target.value)} />
                  </Campo>
                </div>
              ) : (
                <>
                  {m1 && (
                    <p className="text-muted-foreground text-xs">Con vehículo M1 o L, SUNAT no pide conductor ni placa: llénalos solo si quieres que salgan.</p>
                  )}
                  <div className="grid gap-3 sm:grid-cols-[6rem_1fr]">
                    <Campo label="Documento" requerido={pideConductor}>
                      <Select value={tipoDocConductor} onValueChange={(v) => v && setTipoDocConductor(v as "DNI" | "CE")}>
                        <SelectTrigger className="w-full">
                          <SelectValue>{tipoDocConductor}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="DNI">DNI</SelectItem>
                          <SelectItem value="CE">CE</SelectItem>
                        </SelectContent>
                      </Select>
                    </Campo>
                    <Campo label="Número" requerido={pideConductor}>
                      <Input value={docConductor} onChange={(e) => setDocConductor(e.target.value.trim())} className="font-mono" maxLength={12} />
                    </Campo>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Campo label="Nombres" requerido={pideConductor}>
                      <Input value={nombresConductor} onChange={(e) => setNombresConductor(e.target.value)} />
                    </Campo>
                    <Campo label="Apellidos" requerido={pideConductor}>
                      <Input value={apellidosConductor} onChange={(e) => setApellidosConductor(e.target.value)} />
                    </Campo>
                    <Campo label="Licencia de conducir" requerido={pideConductor}>
                      <Input value={licencia} onChange={(e) => setLicencia(e.target.value.toUpperCase())} className="font-mono" placeholder="Q12345678" />
                    </Campo>
                    <Campo label="Placa del vehículo" requerido={pideConductor}>
                      <Input value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} className="font-mono" placeholder="ABC-123" maxLength={8} />
                    </Campo>
                  </div>
                </>
              )}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
              <Campo label="Referencia">
                <Select value={tipoRef} onValueChange={(v) => setTipoRef((v as "FACTURA" | "BOLETA") ?? "")}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{tipoRef || "Ninguna"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FACTURA">FACTURA</SelectItem>
                    <SelectItem value="BOLETA">BOLETA</SelectItem>
                  </SelectContent>
                </Select>
              </Campo>
              <Campo label="Documento" ayuda={prep.referencia ? "El comprobante emitido del pedido." : "El pedido no tiene comprobante emitido desde la app."}>
                <Input value={numeroRef} onChange={(e) => setNumeroRef(e.target.value)} placeholder="F010-00038699" className="font-mono" />
              </Campo>
            </div>

            <Campo label={p.esProvincia ? "Nota (agencia, destino y quién recoge)" : "Nota del traslado"}>
              <Textarea rows={3} value={nota} onChange={(e) => setNota(e.target.value)} />
            </Campo>

            {error && <p className="text-destructive text-sm">{error}</p>}

            <DialogFooter>
              <DialogClose render={<Button variant="outline" type="button" />}>Cancelar</DialogClose>
              <Button type="submit" disabled={!validada || enviando} className="gap-1.5">
                {enviando ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                {prep.guia?.numero ? "Enviar a SUNAT" : "Generar y enviar a SUNAT"}
              </Button>
            </DialogFooter>
            {validada && (
              <p className="text-muted-foreground -mt-2 text-right text-xs">Lo que se envía a SUNAT no se puede deshacer.</p>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * La entrega en Odoo. La guía sale de una entrega validada (el stock ya bajó). Si
 * no lo está y es por falta de stock en su almacén, qué falta y dónde hay, con la
 * transferencia lista para enviar desde Almacén. No se mueve nada solo.
 */
function EstadoEntrega({
  prep,
  codigo,
  reintentando,
  alReintentar,
}: {
  prep: PreparacionGuia;
  codigo: string;
  reintentando: boolean;
  alReintentar: () => void;
}) {
  if (!prep.entrega) {
    return <p className="text-destructive text-sm">La venta no tiene una entrega en Odoo.</p>;
  }
  if (prep.entrega.validada) {
    return (
      <p className="text-muted-foreground text-xs">
        Entrega <span className="font-mono">{prep.entrega.nombre}</span> desde {prep.entrega.ubicacion ?? "su almacén"} · validada.
      </p>
    );
  }

  // Lo que falta, agrupado por el almacén de donde se puede traer.
  const porOrigen = new Map<string, { almacen: string; lineas: { productoId: number; cantidad: number }[] }>();
  for (const f of prep.faltantes) {
    let pendiente = f.falta;
    for (const d of f.dondeHay) {
      if (pendiente <= 0) break;
      const q = Math.min(pendiente, d.cantidad);
      const g = porOrigen.get(d.almacenId) ?? { almacen: d.almacen, lineas: [] };
      g.lineas.push({ productoId: f.productoId, cantidad: q });
      porOrigen.set(d.almacenId, g);
      pendiente -= q;
    }
  }

  return (
    <section className="border-st-observado/25 bg-st-observado-soft flex flex-col gap-2 rounded-xl border p-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <TriangleAlert className="text-st-observado size-4" />
        La entrega {prep.entrega.nombre} todavía no se validó
      </p>
      <p className="text-xs">
        La guía sale de una entrega validada. Odoo la saca de <strong>{prep.entrega.ubicacion ?? "su almacén"}</strong>
        {prep.faltantes.length ? " y ahí no alcanza:" : "."}
      </p>
      {prep.faltantes.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs">
          {prep.faltantes.map((f) => (
            <li key={f.productoId}>
              <span className="font-medium">{f.producto}</span> · pide {f.cantidad}, hay {Math.max(0, f.enOrigen)}, faltan{" "}
              <span className="tnum font-semibold">{f.falta}</span>
              {f.dondeHay.length ? (
                <span className="text-muted-foreground">
                  {" "}· hay en {f.dondeHay.map((d) => `${d.almacen} (${d.cantidad})`).join(", ")}
                </span>
              ) : (
                <span className="text-st-observado"> · no hay en otro almacén</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {prep.errorStock && !prep.faltantes.length && <p className="text-xs">{prep.errorStock}</p>}
      <div className="flex flex-wrap gap-2">
        {[...porOrigen].map(([desdeId, g]) => (
          <Button
            key={desdeId}
            variant="outline"
            size="sm"
            className="gap-1.5"
            render={<Link href={enlaceTransferencia(prep, codigo, desdeId, g.lineas)} target="_blank" />}
            nativeButton={false}
          >
            <ArrowRightLeft className="size-3.5" />
            Transferir desde {g.almacen}
          </Button>
        ))}
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={alReintentar} disabled={reintentando}>
          <RefreshCw className={cn("size-3.5", reintentando && "animate-spin")} />
          Validar la entrega
        </Button>
      </div>
      {porOrigen.size > 0 && (
        <p className="text-muted-foreground text-xs">
          La transferencia se envía y se <strong>recibe</strong> en Almacén → Movimientos; recién entonces se puede validar la entrega.
        </p>
      )}
    </section>
  );
}

/** De dónde sale el peso sugerido: espesor × ancho × largo × densidad, o el peso del producto en Odoo. */
function DetallePeso({ prep }: { prep: PreparacionGuia }) {
  if (!prep.detallePeso.length && !prep.sinPeso.length && !prep.sinDensidad.length) return null;
  return (
    <details className="text-xs">
      <summary className="text-muted-foreground cursor-pointer">
        Cómo se calculó el peso (espesor × ancho × largo × densidad)
      </summary>
      <ul className="mt-1.5 flex flex-col gap-0.5">
        {prep.detallePeso.map((d, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span>{d.descripcion}</span>
            <span className="tnum shrink-0">{d.kg} kg</span>
          </li>
        ))}
      </ul>
      {prep.sinDensidad.length > 0 && (
        <p className="text-st-observado mt-1.5">
          Sin densidad en Configuración → Planchas: {prep.sinDensidad.join(", ")}.
        </p>
      )}
      {prep.sinPeso.length > 0 && (
        <p className="text-st-observado mt-1">
          Sin peso (no suma): {prep.sinPeso.slice(0, 4).join(", ")}
          {prep.sinPeso.length > 4 ? "…" : ""}. Revisa el total.
        </p>
      )}
    </details>
  );
}
