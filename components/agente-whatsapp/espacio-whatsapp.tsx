"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { AtSign, FileText, ImageIcon, Paperclip, PanelRight, SendHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { cancelarEnvioWhatsApp, cargarEspacioWhatsApp, elegirClienteWhatsApp, crearEnvioWhatsApp, enviarSiguienteWhatsApp, prepararMensajeWhatsApp } from "@/app/(app)/conversaciones/espacio-acciones";
import { eliminarBorradorWhatsApp } from "@/app/(app)/conversaciones/borradores-acciones";
import { CampoConReferencias } from "@/components/chat/referencias";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { IndicadorBorrador } from "@/components/borradores/lista-borradores";
import { fichaWhatsApp, MAX_ENVIO_WHATSAPP, partesWhatsApp, type MensajeBorrador } from "@/lib/agente-whatsapp/espacio";
import type { MensajePrueba, PruebaResumen } from "@/lib/agente-whatsapp/pruebas";
import { aGuardado, aliasLibre, aPantalla, partnerDeCliente, recortar, referenciasDe, reemplazar, type ReferenciaNueva } from "@/lib/chat/referencias";
import { MAX_REFERENCIAS, MAX_TEXTO, type ContextoReferencia } from "@/lib/chat/tipos";
import type { ClienteOdoo } from "@/lib/odoo/tipos";
import { useBorrador } from "@/lib/use-borrador";
import { ACEPTA_ADJUNTOS_ASESOR, BUCKET_ADJUNTOS_ASESOR, datosArchivoWhatsApp, esFotoWhatsApp, MAX_ADJUNTOS_ASESOR, type AdjuntoAsesor } from "@/lib/agente-whatsapp/adjuntos-asesor";
import { clienteNavegador } from "@/lib/supabase-cliente";
import { useAvisoSalida } from "@/lib/use-aviso-salida";
import { cn } from "@/lib/utils";
import { PanelConversacion, type Herramienta } from "./panel-conversacion";

const VACIO: MensajeBorrador = { texto: "", referencias: [] };
const SIN_ARCHIVOS: AdjuntoAsesor[] = [];
type Carga = Awaited<ReturnType<typeof cargarEspacioWhatsApp>>;

type Props = {
  conversacion: PruebaResumen;
  cabecera: (controles?: ReactNode) => ReactNode;
  children: ReactNode;
  alEnviar: (mensaje: MensajePrueba | null) => void;
};

export function EspacioWhatsApp(props: Props) {
  const { conversacion, cabecera, children } = props;
  const [carga, setCarga] = useState<Carga | null>(null);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    void cargarEspacioWhatsApp(conversacion.id).then(
      (r) => { if (vigente) setCarga(r); },
      () => { if (vigente) setCarga({ ok: false, error: "No se pudo abrir el espacio de trabajo." }); },
    );
    return () => { vigente = false; };
  }, [conversacion.id, intento]);
  if (carga?.ok) return <TrabajoWhatsApp {...props} inicial={carga} />;
  return <section className="bg-card flex h-full min-h-0 min-w-0 flex-col rounded-2xl border">
    {cabecera()}
    {children}
    <div className="text-muted-foreground flex flex-wrap items-center gap-3 border-t p-3 text-sm" role={carga ? "alert" : "status"}>
      {carga ? carga.error : "Abriendo acciones y borradores…"}
      {carga && <Button size="sm" variant="outline" onClick={() => { setCarga(null); setIntento((n) => n + 1); }}>Reintentar</Button>}
    </div>
  </section>;
}

function TrabajoWhatsApp({ conversacion, cabecera, children, alEnviar, inicial }: Props & { inicial: Extract<Carga, { ok: true }> }) {
  const id = conversacion.id;
  const [mensaje, setMensaje] = useState(inicial.mensaje ?? VACIO);
  const [modificado, setModificado] = useState(false);
  const [cliente, setCliente] = useState(inicial.cliente);
  const [clienteTemporal, setClienteTemporal] = useState<ContextoReferencia | null>(null);
  const versionCliente = useRef(0);
  const contexto: ContextoReferencia | null = cliente
    ? { tipo: "cliente", id: String(cliente.id), etiqueta: recortar(cliente.nombre) }
    : clienteTemporal;
  const [herramienta, setHerramienta] = useState<Herramienta | null>(null);
  const [panelMovil, setPanelMovil] = useState(false);
  const [borradores, setBorradores] = useState(new Set(inicial.borradores));
  const [previa, setPrevia] = useState<{ texto: string; cotizaciones: { id: string; texto: string }[] } | null>(null);
  const [envio, setEnvio] = useState(inicial.envio?.pendientes ?? null);
  const [subiendo, setSubiendo] = useState(false);
  const subiendoRef = useRef(false);
  const montado = useRef(true);
  const [pendiente, iniciar] = useTransition();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const inputArchivos = useRef<HTMLInputElement>(null);
  const archivos = mensaje.archivos ?? SIN_ARCHIVOS;
  const tieneMensaje = !!mensaje.texto.trim() || archivos.length > 0;
  useAvisoSalida(subiendo);
  useEffect(() => {
    montado.current = true;
    return () => { montado.current = false; };
  }, []);
  const guardado = useBorrador({
    tipo: "mensaje", enConversacion: id, idInicial: inicial.mensaje ? id : null,
    datos: mensaje, conContenido: modificado, activo: envio === null,
  });

  const cambiarMensaje = (texto: string, referencias: MensajeBorrador["referencias"]) => {
    setMensaje((m) => ({ ...m, texto, referencias }));
    setModificado(true);
  };

  const agregarArchivos = async (lista: File[]) => {
    if (subiendoRef.current || pendiente || envio !== null || !lista.length) return;
    const espacios = MAX_ADJUNTOS_ASESOR - archivos.length;
    if (lista.length > espacios) toast.info(`Puedes adjuntar hasta ${MAX_ADJUNTOS_ASESOR} archivos a la vez.`);
    if (espacios <= 0) return;
    subiendoRef.current = true;
    setSubiendo(true);
    const bucket = clienteNavegador().storage.from(BUCKET_ADJUNTOS_ASESOR);
    try {
      for (const archivo of lista.slice(0, espacios)) {
        const datos = datosArchivoWhatsApp(archivo);
        if (!datos.ok) {
          toast.error(archivo.name || "Archivo inválido", { description: datos.error });
          continue;
        }
        const ruta = `${inicial.usuarioId}/${id}/${crypto.randomUUID()}`;
        const subida = await bucket.upload(ruta, archivo, { contentType: datos.mime }).catch(() => null);
        if (!subida || subida.error) {
          toast.error(`No se pudo adjuntar ${archivo.name}.`);
          continue;
        }
        if (!montado.current) {
          await bucket.remove([ruta]).catch(() => {});
          return;
        }
        const nombre = archivo.name.replace(/[\p{Cc}/\\]/gu, "").slice(0, 200).trim() || "Archivo";
        const adjunto = { ruta, nombre, mime: datos.mime, tamano: datos.tamano };
        setMensaje((m) => ({ ...m, archivos: [...(m.archivos ?? []), adjunto] }));
        setModificado(true);
      }
    } finally {
      subiendoRef.current = false;
      setSubiendo(false);
    }
  };

  const quitarArchivo = (ruta: string) => {
    setMensaje((m) => ({ ...m, archivos: m.archivos?.filter((a) => a.ruta !== ruta) }));
    setModificado(true);
    void clienteNavegador().storage.from(BUCKET_ADJUNTOS_ASESOR).remove([ruta]).catch(() => {});
  };

  const guardarCliente = (partner: number, elegido?: ClienteOdoo) => {
    const version = ++versionCliente.current;
    if (elegido) setCliente(elegido);
    void elegirClienteWhatsApp(id, partner).then((r) => {
      if (version !== versionCliente.current) return;
      if (r.ok) setCliente(r.cliente);
      else toast.error(r.error);
    }, () => toast.error("No se pudo guardar la selección de cliente."));
  };

  const limpiarCliente = () => {
    versionCliente.current++;
    setCliente(null);
    setClienteTemporal(null);
    void eliminarBorradorWhatsApp(id, "contexto").then((r) => { if (!r.ok) toast.error(r.error); });
  };

  const abrirHerramienta = (siguiente: Herramienta | null) => {
    setHerramienta(siguiente);
    if (siguiente) return;
    void cargarEspacioWhatsApp(id).then((r) => { if (r.ok) setBorradores(new Set(r.borradores)); }).catch(() => {});
  };

  const agregarReferencia = (r: ReferenciaNueva) => {
    if (envio !== null || pendiente) return toast.info("Termina el envío en curso para insertar otra referencia.");
    if (mensaje.referencias.length >= MAX_REFERENCIAS) return toast.info("El mensaje ya tiene el máximo de referencias.");
    const alias = aliasLibre(mensaje.texto, mensaje.referencias);
    const nuevo = [mensaje.texto.trimEnd(), `@${alias} `].filter(Boolean).join("\n");
    if (nuevo.length > MAX_TEXTO) return toast.info("El borrador ya tiene el máximo de caracteres.");
    cambiarMensaje(nuevo, [...mensaje.referencias, { ...r, alias }]);
    abrirHerramienta(null);
    setPanelMovil(false);
    requestAnimationFrame(() => textarea.current?.focus());
  };

  const abrirArroba = () => {
    const pantalla = aPantalla(mensaje.texto, mensaje.referencias, fichaWhatsApp);
    const inicio = pantalla.texto.length;
    const texto = inicio && !/\s$/.test(pantalla.texto) ? " @" : "@";
    if (mensaje.texto.length + texto.length > MAX_TEXTO) return;
    const nueva = reemplazar(pantalla, inicio, inicio, texto);
    cambiarMensaje(aGuardado(nueva), referenciasDe(nueva));
    requestAnimationFrame(() => {
      textarea.current?.setSelectionRange(nueva.texto.length, nueva.texto.length);
      textarea.current?.focus();
    });
  };

  const despachar = async (pendientes: number) => {
    setEnvio(pendientes);
    do {
      const r = await enviarSiguienteWhatsApp(id);
      if (!r.ok) {
        toast.error("Envío pendiente", { description: r.error });
        return;
      }
      alEnviar(r.mensaje);
      for (const aviso of r.avisos) toast.warning(aviso);
      pendientes = r.pendientes;
      setEnvio(pendientes);
    } while (pendientes > 0);
    setEnvio(null);
    setMensaje(VACIO);
    setModificado(false);
  };

  const enviar = async (texto: string, cotizaciones: string[]) => {
    await guardado.guardarAhora();
    const r = await crearEnvioWhatsApp(id, { texto, cotizaciones, archivos });
    if (!r.ok) return toast.error(r.error);
    setPrevia(null);
    await despachar(r.pendientes);
  };

  const revisar = () => {
    if (pendiente || subiendoRef.current || envio !== null || !tieneMensaje) return;
    iniciar(async () => {
      try {
        if (!mensaje.referencias.length) {
          if (archivos.length) setPrevia({ texto: mensaje.texto, cotizaciones: [] });
          else await enviar(mensaje.texto, []);
          return;
        }
        const r = await prepararMensajeWhatsApp(id, mensaje, window.location.origin);
        if (!r.ok) {
          toast.error("No se pudo preparar el mensaje", { description: r.error });
          return;
        }
        setPrevia(r);
      } catch {
        toast.error("No se pudo completar la acción. Revisa la conexión.");
      }
    });
  };

  const partesPrevias = previa ? partesWhatsApp(previa.texto) : [];
  const formularioGrande = herramienta === "pedido" || herramienta === "cotizacion";
  return (
    <div className={cn("grid h-full min-h-0 min-w-0 gap-3",
      formularioGrande ? "lg:grid-cols-[minmax(320px,0.85fr)_minmax(400px,1.15fr)]" : "lg:grid-cols-[minmax(0,1fr)_minmax(240px,19rem)]")}>
      <section className={cn("bg-card flex h-full min-h-0 min-w-0 flex-col rounded-2xl border", panelMovil && "hidden lg:flex")}>
        {cabecera(<Button variant="outline" size="icon-sm" className="lg:hidden" aria-label="Acciones de la conversación"
          aria-expanded={panelMovil} onClick={() => setPanelMovil(true)}><PanelRight /></Button>)}
        {children}
        <div className="relative rounded-b-2xl border-t bg-[#f0f2f5] px-3 py-2.5 dark:bg-[#202c33]">
          {envio !== null ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p role="status">{pendiente ? "Enviando…" : envio === 1 ? "1 mensaje pendiente" : `${envio} mensajes pendientes`}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={pendiente} onClick={() => iniciar(async () => {
                  const r = await cancelarEnvioWhatsApp(id);
                  if (!r.ok) {
                    toast.error(r.error);
                    return;
                  }
                  if (r.archivos) setMensaje((m) => ({ ...m, archivos: r.archivos ?? [] }));
                  setEnvio(null);
                })}>Cancelar envío pendiente</Button>
                <Button size="sm" disabled={pendiente} onClick={() => iniciar(async () => {
                  await despachar(envio).catch(() => toast.error("No se pudo confirmar el envío. Revisa el historial."));
                })}>Reintentar</Button>
              </div>
            </div>
          ) : (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); revisar(); }}>
              {archivos.length > 0 && <ul aria-label="Archivos adjuntos" className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {archivos.map((a) => {
                  const Icono = esFotoWhatsApp(a.mime) ? ImageIcon : FileText;
                  return <li key={a.ruta} className="bg-background flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border pl-2 text-xs">
                    <Icono className="text-muted-foreground size-4 shrink-0" aria-hidden />
                    <span className="max-w-36 truncate" title={a.nombre}>{a.nombre}</span>
                    <Button size="icon-xs" type="button" variant="ghost" onClick={() => quitarArchivo(a.ruta)}
                      disabled={pendiente || subiendo} aria-label={`Quitar ${a.nombre}`}><X /></Button>
                  </li>;
                })}
              </ul>}
              {subiendo && <p role="status" className="text-muted-foreground text-xs">Adjuntando archivos…</p>}
              <div className="flex items-end gap-1 sm:gap-2">
                <Button type="button" variant="ghost" size="icon-sm" title="Insertar referencia" aria-label="Insertar referencia"
                  disabled={pendiente} onClick={abrirArroba}><AtSign /></Button>
                <Button type="button" variant="ghost" size="icon-sm" title="Adjuntar fotos o archivos" aria-label="Adjuntar fotos o archivos"
                  disabled={pendiente || subiendo} onClick={() => inputArchivos.current?.click()}><Paperclip /></Button>
                <input ref={inputArchivos} type="file" multiple accept={ACEPTA_ADJUNTOS_ASESOR} className="sr-only" tabIndex={-1}
                  aria-label="Elegir fotos o archivos" onChange={(e) => {
                    void agregarArchivos(Array.from(e.currentTarget.files ?? []));
                    e.currentTarget.value = "";
                  }} />
                <CampoConReferencias whatsapp valor={mensaje.texto} referencias={mensaje.referencias} clienteContexto={contexto}
                  textoFicha={fichaWhatsApp}
                  ref={textarea} onCambio={cambiarMensaje} onEnviar={revisar} disabled={pendiente}
                  onPegarArchivos={(f) => void agregarArchivos(f)}
                  placeholder="Responder como asesor… (@ para buscar)"
                  className="rounded-xl"
                  alElegirReferencia={(r) => {
                    if (r.tipo !== "cliente") return;
                    const partner = partnerDeCliente(r.id);
                    if (partner) guardarCliente(partner);
                    else {
                      limpiarCliente();
                      setClienteTemporal({ tipo: "cliente", id: r.id, etiqueta: r.etiqueta });
                    }
                  }} />
                <Button type="submit" size="icon-lg" title={mensaje.referencias.length || archivos.length ? "Revisar envío" : "Enviar respuesta"}
                  aria-label={mensaje.referencias.length || archivos.length ? "Revisar envío" : "Enviar respuesta"} disabled={pendiente || subiendo || !tieneMensaje}
                  className="shrink-0 rounded-full bg-[#007b65] text-white hover:bg-[#006452]"><SendHorizontal /></Button>
              </div>
            </form>
          )}
          {envio === null && modificado && <div className="flex justify-end pt-1">
            {guardado.estado === "error"
              ? <Button variant="ghost" size="xs" onClick={() => void guardado.guardarAhora()}>Reintentar guardado</Button>
              : <IndicadorBorrador estado={guardado.estado} />}
          </div>}
        </div>
      </section>
      <div className={cn("h-full min-h-0 min-w-0", panelMovil ? "block" : "hidden lg:block")}>
        <PanelConversacion conversacion={conversacion} cliente={cliente} contexto={contexto} borradores={borradores}
          herramienta={herramienta} alAbrir={abrirHerramienta} alCerrarMovil={() => setPanelMovil(false)}
          alElegirCliente={(c) => guardarCliente(c.id, c)} alLimpiarCliente={limpiarCliente} alInsertar={agregarReferencia} />
      </div>
      <Dialog open={!!previa} onOpenChange={(abierto) => { if (!abierto && !pendiente) setPrevia(null); }} triggerId={null}>
        {previa && <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Revisar mensaje de WhatsApp</DialogTitle>
            <DialogDescription>Para {conversacion.titulo}{conversacion.telefono ? ` · ${conversacion.telefono}` : ""}</DialogDescription>
          </DialogHeader>
          <Textarea aria-label="Texto que recibirá el cliente" disabled={pendiente} value={previa.texto}
            maxLength={MAX_ENVIO_WHATSAPP} onChange={(e) => setPrevia({ ...previa, texto: e.target.value })}
            className="min-h-28 max-h-[38dvh] resize-none" />
          {archivos.length > 0 && <ul aria-label="Archivos que recibirá el cliente" className="space-y-1 text-sm">
            {archivos.map((a) => <li key={a.ruta} className="break-all">{a.nombre}</li>)}
          </ul>}
          {partesPrevias.length > 1 && <details className="rounded-lg border px-3 py-2">
            <summary className="cursor-pointer text-sm">{partesPrevias.length} mensajes · Ver cómo se dividen</summary>
            <ol className="mt-2 max-h-48 space-y-2 overflow-y-auto">
              {partesPrevias.map((parte, i) => <li key={i} className="bg-muted rounded-md p-2 text-xs break-words whitespace-pre-wrap">{parte}</li>)}
            </ol>
          </details>}
          <DialogFooter>
            <Button variant="outline" disabled={pendiente} onClick={() => setPrevia(null)}>Volver</Button>
            <Button disabled={pendiente || (!previa.texto.trim() && !archivos.length)} onClick={() => iniciar(async () => {
              await enviar(previa.texto, previa.cotizaciones.filter((c) => previa.texto.includes(c.texto)).map((c) => c.id))
                .catch(() => toast.error("No se pudo confirmar el envío. Revisa el historial."));
            })}>{pendiente ? "Enviando…" : "Enviar por WhatsApp"}</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </div>
  );
}
