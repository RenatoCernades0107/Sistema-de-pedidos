"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Box, FilePlus2, FileText, Link2, LoaderCircle, PackagePlus, UserPlus, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { abrirFormularioWhatsApp, descartarDisenoWhatsApp, finalizarDisenoWhatsApp } from "@/app/(app)/conversaciones/espacio-acciones";
import { cargarBorradorWhatsApp, eliminarBorradorWhatsApp } from "@/app/(app)/conversaciones/borradores-acciones";
import { Campo } from "@/components/ui/campo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormularioCliente } from "@/components/cotizaciones/crear-cliente";
import { DescartarBorrador } from "@/components/borradores/lista-borradores";
import { FormCotizacion } from "@/components/cotizaciones/form-cotizacion";
import { NuevoPedidoForm } from "@/components/nuevo-pedido-form";
import { DisenoProvider, useDiseno } from "@/components/disenos/diseno-contexto";
import { VistaDiseno } from "@/components/disenos/vista-diseno";
import { useOpcionesReferencia } from "@/components/chat/referencias/use-opciones";
import { NIVEL_RAIZ, recortar, type ReferenciaNueva } from "@/lib/chat/referencias";
import type { ContextoReferencia } from "@/lib/chat/tipos";
import type { FormNuevoClienteOdoo } from "@/lib/esquemas";
import type { ClienteOdoo } from "@/lib/odoo/tipos";
import { cn } from "@/lib/utils";

export type Herramienta = "cliente" | "cotizacion" | "pedido" | "diseno" | "seguimiento" | "envio";
const CREAR = [
  { tipo: "cliente", etiqueta: "Crear cliente", icono: UserPlus },
  { tipo: "cotizacion", etiqueta: "Crear cotización", icono: FilePlus2 },
  { tipo: "pedido", etiqueta: "Crear pedido", icono: PackagePlus },
  { tipo: "diseno", etiqueta: "Crear diseño", icono: Box },
] as const;
const ENVIAR = [
  { tipo: "seguimiento", etiqueta: "Enviar enlace de seguimiento", icono: Link2 },
  { tipo: "envio", etiqueta: "Enviar cotización", icono: FileText },
] as const;

export function PanelConversacion({
  conversacion, cliente, contexto, borradores, herramienta, alAbrir, alCerrarMovil, alElegirCliente, alLimpiarCliente, alInsertar,
}: {
  conversacion: { id: string; telefono: string | null };
  cliente: ClienteOdoo | null;
  contexto: ContextoReferencia | null;
  borradores: Set<string>;
  herramienta: Herramienta | null;
  alAbrir: (herramienta: Herramienta | null) => void;
  alCerrarMovil: () => void;
  alElegirCliente: (cliente: ClienteOdoo) => void;
  alLimpiarCliente: () => void;
  alInsertar: (referencia: ReferenciaNueva) => void;
}) {
  const volver = () => alAbrir(null);
  const seleccion = [...CREAR, ...ENVIAR].find((h) => h.tipo === herramienta);
  return (
    <aside aria-label="Acciones de la conversación" className="bg-card flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border">
      <div className="flex items-center gap-2 border-b px-3 py-3">
        {herramienta && <Button size="icon-sm" variant="ghost" onClick={volver} aria-label="Volver a las acciones"><ArrowLeft /></Button>}
        <h2 className="flex-1 text-sm font-semibold">{seleccion?.etiqueta ?? "Acciones"}</h2>
        <Button size="icon-sm" variant="ghost" className="lg:hidden" onClick={alCerrarMovil} aria-label="Volver al chat"><X /></Button>
      </div>
      {contexto && (
        <div className="bg-muted/40 flex items-center gap-2 border-b px-3 py-2 text-sm">
          <UserRound className="text-muted-foreground size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate" title={contexto.etiqueta}>{contexto.etiqueta}</span>
          <Button title="Quitar cliente seleccionado" aria-label="Quitar cliente seleccionado" size="icon-xs" variant="ghost" onClick={alLimpiarCliente}><X /></Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!herramienta && (
          <div className="space-y-5 p-3">
            {[{ grupo: "Crear", acciones: CREAR }, { grupo: "Enviar por WhatsApp", acciones: ENVIAR }].map(({ grupo, acciones }) => (
              <section key={grupo} aria-label={grupo} className="space-y-1.5">
                <h3 className="text-muted-foreground px-1 pb-1 text-xs font-medium">{grupo}</h3>
                {acciones.map(({ tipo, etiqueta, icono: Icono }) => (
                  <button key={tipo} type="button" onClick={() => alAbrir(tipo)}
                    className="hover:bg-accent focus-visible:ring-ring flex min-h-11 w-full items-center gap-2.5 rounded-xl border p-2 text-left text-sm font-medium outline-none focus-visible:ring-2">
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg",
                      grupo === "Crear" ? "bg-primary/10 text-primary" : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400")}>
                      <Icono className="size-4" aria-hidden />
                    </span>
                    <span className="flex-1">{etiqueta}</span>
                    {borradores.has(tipo) && <span className="text-muted-foreground pr-1 text-[10px]">Borrador</span>}
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
        {herramienta === "cliente" && <AltaCliente key={conversacion.id} conversacion={conversacion}
          alDescartar={volver} alCrear={(c) => { alElegirCliente(c); volver(); }} />}
        {(herramienta === "pedido" || herramienta === "cotizacion" || herramienta === "diseno") && (
          <AltaRegistro key={herramienta} conversacionId={conversacion.id} tipo={herramienta} cliente={cliente}
            alCerrar={herramienta === "diseno" ? () => { volver(); alCerrarMovil(); } : volver}
            alCotizar={(id) => { alInsertar({ tipo: "cotizacion", id, etiqueta: "Cotización nueva" }); }}
            alRegistrarPedido={(codigo) => { alInsertar({ tipo: "pedido", id: codigo, etiqueta: codigo, datos: { seguimiento: true } }); }}
            alDisenar={alInsertar} />
        )}
        {(herramienta === "seguimiento" || herramienta === "envio") && (
          <SelectorEnvio key={herramienta} tipo={herramienta === "seguimiento" ? "pedido" : "cotizacion"} contexto={contexto}
            alElegir={alInsertar} />
        )}
      </div>
    </aside>
  );
}

function Cargando() {
  return <div role="status" className="text-muted-foreground flex items-center gap-2 p-4 text-sm"><LoaderCircle className="size-4 animate-spin" /> Abriendo…</div>;
}

function ErrorCarga({ error, reintentar }: { error: string; reintentar: () => void }) {
  return <div role="alert" className="space-y-3 p-4 text-sm"><p className="text-destructive">{error}</p>
    <Button size="sm" variant="outline" onClick={reintentar}>Reintentar</Button></div>;
}

function AltaCliente({ conversacion, alCrear, alDescartar }: {
  conversacion: { id: string; telefono: string | null }; alCrear: (c: ClienteOdoo) => void; alDescartar: () => void;
}) {
  const [carga, setCarga] = useState<FormNuevoClienteOdoo | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void cargarBorradorWhatsApp(conversacion.id, "cliente").then(
      (datos) => { if (vigente) setCarga(datos as FormNuevoClienteOdoo | null); },
      () => { if (vigente) setError("No se pudo abrir el borrador de cliente."); },
    );
    return () => { vigente = false; };
  }, [conversacion.id, intento]);
  if (error) return <ErrorCarga error={error} reintentar={() => { setError(""); setIntento((n) => n + 1); }} />;
  if (carga === undefined) return <Cargando />;
  return <div className="p-4"><FormularioCliente textoInicial="" datosIniciales={carga} conversacion={conversacion}
    alCrear={alCrear} alDescartar={alDescartar} /></div>;
}

type CargaFormulario = Awaited<ReturnType<typeof abrirFormularioWhatsApp>>;

function AltaRegistro({
  conversacionId, tipo, cliente, alCerrar, alCotizar, alRegistrarPedido, alDisenar,
}: {
  conversacionId: string; tipo: "pedido" | "cotizacion" | "diseno"; cliente: ClienteOdoo | null; alCerrar: () => void;
  alCotizar: (id: string) => void; alRegistrarPedido: (codigo: string) => void; alDisenar: (r: ReferenciaNueva) => void;
}) {
  const [carga, setCarga] = useState<CargaFormulario | null>(null);
  const [creado, setCreado] = useState<{ id: string; etiqueta: string } | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void abrirFormularioWhatsApp(conversacionId, tipo).then(
      (r) => { if (vigente) setCarga(r); },
      () => { if (vigente) setCarga({ ok: false, error: "No se pudo abrir el formulario." }); },
    );
    return () => { vigente = false; };
  }, [conversacionId, tipo, intento]);
  if (!carga) return <Cargando />;
  if (!carga.ok) return <ErrorCarga error={carga.error} reintentar={() => { setCarga(null); setIntento((n) => n + 1); }} />;
  if (carga.tipo === "diseno") return <EditorDiseno carga={carga} conversacionId={conversacionId} alCerrar={alCerrar} alDisenar={alDisenar} />;
  if (creado) return (
    <div className="space-y-3 p-4">
      <p role="status" className="text-sm font-medium">{creado.etiqueta}</p>
      <Button size="sm" onClick={() => tipo === "pedido" ? alRegistrarPedido(creado.id) : alCotizar(creado.id)}>
        {tipo === "pedido" ? "Preparar enlace de seguimiento" : "Preparar cotización"}
      </Button>
    </div>
  );
  const { catalogo, config, terminados, diseno } = carga;
  const props = { catalogo, config, terminados, diseno, enConversacion: conversacionId, clienteInicial: cliente, alDescartar: alCerrar };
  return carga.tipo === "pedido"
    ? <NuevoPedidoForm {...props} usuarioBorrador={carga.usuarioId} borrador={carga.borrador} cuentasCobro={carga.cuentasCobro}
        alCrear={(codigo) => setCreado({ id: codigo, etiqueta: `Pedido ${codigo} registrado` })} />
    : <FormCotizacion {...props} borrador={carga.borrador}
        alCrear={(id) => setCreado({ id, etiqueta: "Cotización registrada" })} />;
}

function EditorDiseno({ carga, conversacionId, alCerrar, alDisenar }: {
  carga: Extract<CargaFormulario, { tipo: "diseno" }>;
  conversacionId: string;
  alCerrar: () => void;
  alDisenar: (r: ReferenciaNueva) => void;
}) {
  const { actual, diseno, material, materiales, catalogo, usuario, verCosto } = carga;
  return (
    <Dialog open onOpenChange={(abierto) => { if (!abierto) alCerrar(); }} triggerId={null}>
      <DialogContent showCloseButton={false} className="flex h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden p-0 sm:h-[min(880px,94dvh)] sm:max-w-[min(1320px,96vw)]">
        <DialogHeader className="sr-only">
          <DialogTitle>Diseñador 3D</DialogTitle>
          <DialogDescription>Editor del diseño de esta conversación.</DialogDescription>
        </DialogHeader>
        <DisenoProvider disenoId={actual.id} plantillas={diseno.plantillas}
          inicial={{ plantilla: actual.plantilla, parametros: actual.parametros, material, materiales }}
          catalogo={catalogo} corte={diseno.corte} costos={diseno.costos} versionInicial={actual.version} usuario={usuario}>
          <VistaDiseno disenoId={actual.id} nombreDiseno={actual.nombre} avisoMotor={diseno.avisoMotor}
            vigenteConFoto={actual.miniatura !== null} conHistorial verCosto={verCosto} sinAgregarACotizacion
            className="h-full"
            volver={<CerrarDiseno alCerrar={alCerrar} />}
            extra={<div className="flex shrink-0 flex-wrap justify-end gap-1">
              <DescartarDiseno conversacionId={conversacionId} alCerrar={alCerrar} />
              <FinalizarDiseno conversacionId={conversacionId} alDisenar={alDisenar} />
            </div>} />
        </DisenoProvider>
      </DialogContent>
    </Dialog>
  );
}

function DescartarDiseno({ conversacionId, alCerrar }: { conversacionId: string; alCerrar: () => void }) {
  const { esperarGuardado } = useDiseno();
  return <DescartarBorrador variante="secondary"
    descripcion="Se eliminará el diseño de esta conversación con todas sus versiones."
    descartar={async () => { await esperarGuardado(); return descartarDisenoWhatsApp(conversacionId); }}
    alDescartar={alCerrar} />;
}

function CerrarDiseno({ alCerrar }: { alCerrar: () => void }) {
  const { esperarGuardado } = useDiseno();
  return <Button variant="secondary" size="sm" aria-label="Volver al chat" onClick={() => void esperarGuardado().then(alCerrar)}>
    <ArrowLeft /> <span className="hidden sm:inline">Volver al chat</span>
  </Button>;
}

function FinalizarDiseno({ conversacionId, alDisenar }: { conversacionId: string; alDisenar: (r: ReferenciaNueva) => void }) {
  const { esperarGuardado } = useDiseno();
  const [pendiente, iniciar] = useTransition();
  return <Button variant="secondary" size="sm" disabled={pendiente} onClick={() => iniciar(async () => {
    await esperarGuardado();
    const r = await finalizarDisenoWhatsApp(conversacionId);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    const borrador = await eliminarBorradorWhatsApp(conversacionId, "diseno");
    if (!borrador.ok) {
      toast.error(borrador.error);
      return;
    }
    alDisenar({ tipo: "diseno", id: r.id, etiqueta: recortar(r.nombre), datos: { version: r.version } });
  })}>{pendiente ? "Guardando…" : "Finalizar e insertar"}</Button>;
}

function SelectorEnvio({ tipo, contexto, alElegir }: {
  tipo: "pedido" | "cotizacion"; contexto: ContextoReferencia | null; alElegir: (r: ReferenciaNueva) => void;
}) {
  const [consulta, setConsulta] = useState("");
  const [todos, setTodos] = useState(false);
  const cliente = !todos ? contexto : null;
  const { respuesta, error, cargando } = useOpcionesReferencia({ tipo, consulta, contexto: cliente ? [cliente] : [], nivel: NIVEL_RAIZ, whatsapp: true });
  return <div className="space-y-3 p-4">
    <Campo label={tipo === "pedido" ? "Buscar pedido" : "Buscar cotización"}>
      <Input value={consulta} onChange={(e) => setConsulta(e.target.value)} autoFocus
        placeholder={tipo === "pedido" ? "Código del pedido" : "Referencia o nombre del cliente"} />
    </Campo>
    {contexto && <Button variant="outline" size="sm" onClick={() => setTodos(!todos)}>{todos ? `Solo de ${contexto.etiqueta}` : "Buscar en todos"}</Button>}
    {cargando && <p role="status" className="text-muted-foreground text-xs">Buscando…</p>}
    {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
    {!cargando && !error && !respuesta?.opciones.length && <p className="text-muted-foreground text-sm">{respuesta?.aviso ?? "No se encontraron resultados."}</p>}
    <ul className="space-y-1.5">
      {respuesta?.opciones.map((o) => o.referencia && (
        <li key={o.clave}>
          <button type="button" disabled={cargando} className="hover:bg-accent focus-visible:ring-ring w-full rounded-lg border px-3 py-2 text-left text-sm outline-none focus-visible:ring-2"
            onClick={() => alElegir(tipo === "pedido" ? { ...o.referencia!, datos: { seguimiento: true } } : o.referencia!)}>
            <span className="block font-medium">{o.etiqueta}</span>
            {o.detalle && <span className="text-muted-foreground block text-xs">{o.detalle}</span>}
          </button>
        </li>
      ))}
    </ul>
  </div>;
}
