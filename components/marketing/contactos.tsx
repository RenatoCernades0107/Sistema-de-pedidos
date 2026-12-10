"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CloudDownload, Download, Loader2, Mail, Pencil, Plus, Search, Sparkles, Square, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import {
  analizarContactoAccion,
  analizarPendientesAccion,
  guardarContactoAccion,
  importarOdooAccion,
} from "@/app/(app)/marketing/acciones";
import {
  ETIQUETA_SEGMENTO,
  ETIQUETA_TIPO_CONTACTO,
  SEGMENTOS,
  TIPOS_CONTACTO,
  type ContactoMarketing,
  type EntradaContactoManual,
  type Segmento,
  type TipoContacto,
} from "@/lib/marketing/tipos";
import {
  csvDeCorreos,
  ETIQUETA_FILTRO_CANAL,
  ETIQUETA_FILTRO_PERSONERIA,
  FILTROS_INICIALES,
  filtrarContactos,
  filtrosActivos,
  type FiltroCanal,
  type FiltroPersoneria,
  type FiltroSegmento,
  type FiltrosContacto,
  type FiltroTipo,
} from "@/lib/marketing/contactos";
import { fechaCompleta, numero } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { BadgeSegmento, BadgeTipo, telefonoTexto, Vacio } from "./comun";
import { DialogoClasificacion } from "./clasificacion";

const ETIQUETA_FILTRO_SEGMENTO: Record<Exclude<FiltroSegmento, Segmento>, string> = {
  todos: "Todos los segmentos",
  por_revisar: "Por revisar (sugeridos)",
  sin_analizar: "Sin analizar",
  error: "Con error al analizar",
};

/** Cuántos contactos se analizan por vuelta antes de refrescar la vista. */
const VUELTAS_POR_REFRESCO = 3;

/** Descarga un texto como archivo (CSV con BOM para que Excel lea bien las tildes). */
function descargar(nombre: string, contenido: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", contenido], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

export function Contactos({ contactos }: { contactos: ContactoMarketing[] }) {
  const router = useRouter();
  const [filtros, setFiltros] = useState<FiltrosContacto>(FILTROS_INICIALES);
  const { tipo, segmento, canal, personeria, busqueda, soloContactables } = filtros;
  const filtrar = <K extends keyof FiltrosContacto>(k: K, v: FiltrosContacto[K]) =>
    setFiltros((f) => ({ ...f, [k]: v }));
  const setSegmento = (v: FiltroSegmento) => filtrar("segmento", v);
  const [revisando, setRevisando] = useState<string | null>(null);
  const [analizando, setAnalizando] = useState<Record<string, boolean>>({});
  const [lote, setLote] = useState<{ hechos: number; errores: number; total: number } | null>(null);
  const detener = useRef(false);
  const [editando, setEditando] = useState<ContactoMarketing | "nuevo" | null>(null);
  const [importando, importar] = useTransition();
  const [, cambiar] = useTransition();
  // Cambios optimistas del "no contactar" mientras vuelve la página.
  const [noContactar, setNoContactar] = useState<Record<string, boolean>>({});

  const filtrados = useMemo(() => filtrarContactos(contactos, filtros), [contactos, filtros]);
  const activos = filtrosActivos(filtros);
  const correosExportables = new Set(filtrados.filter((c) => c.email && !c.noContactar).map((c) => c.email)).size;

  const exportarCorreos = () => {
    descargar(
      `correos-marketing-${new Date().toISOString().slice(0, 10)}.csv`,
      csvDeCorreos(filtrados, (s) => ETIQUETA_SEGMENTO[s]),
    );
    toast.success(`${correosExportables} correos exportados`, {
      description: "Súbelos a tu herramienta de correo (Mailchimp, Brevo…). No van los marcados «no contactar».",
    });
  };

  const sinTelefono = contactos.filter((c) => !c.telefono).length;
  const sinAnalizar = contactos.filter((c) => c.clasificacionEstado === "sin_analizar").length;
  const porRevisar = contactos.filter((c) => c.clasificacionEstado === "sugerido").length;
  const enRevision = revisando ? contactos.find((c) => c.id === revisando) ?? null : null;

  const analizarUno = async (c: ContactoMarketing) => {
    setAnalizando((m) => ({ ...m, [c.id]: true }));
    const r = await analizarContactoAccion(c.id);
    setAnalizando((m) => ({ ...m, [c.id]: false }));
    if (!r.ok) {
      toast.error(`${c.nombre}: ${r.error}`);
    } else {
      toast.success(`${c.nombre}: ${r.data.segmento ? ETIQUETA_SEGMENTO[r.data.segmento] : "analizado"}`, {
        description: "Revísalo y confírmalo.",
        action: { label: "Revisar", onClick: () => setRevisando(c.id) },
      });
    }
    router.refresh();
  };

  /** Analiza los no clasificados de a pocos, mientras la pestaña siga abierta. */
  const analizarTodos = async () => {
    detener.current = false;
    const avance = { hechos: 0, errores: 0, total: sinAnalizar };
    setLote({ ...avance });
    try {
      for (let vuelta = 1; !detener.current; vuelta++) {
        const r = await analizarPendientesAccion();
        if (!r.ok) {
          toast.error(r.error);
          break;
        }
        avance.hechos += r.data.analizados + r.data.conError;
        avance.errores += r.data.conError;
        setLote({ ...avance });
        if (r.data.quedan === 0 || r.data.analizados + r.data.conError === 0) break;
        if (vuelta % VUELTAS_POR_REFRESCO === 0) router.refresh();
      }
      if (!detener.current) {
        toast.success(`Análisis terminado: ${avance.hechos - avance.errores} por revisar`, {
          description: avance.errores ? `${avance.errores} con error (reintenta uno por uno).` : undefined,
        });
      }
    } finally {
      setLote(null);
      router.refresh();
    }
  };

  const importarOdoo = () =>
    importar(async () => {
      const r = await importarOdooAccion();
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const { encontrados, conTelefono, conCorreo, nuevos, actualizados } = r.data;
      toast.success(`Odoo: ${encontrados} clientes de policarbonato`, {
        description: `${nuevos} nuevos · ${actualizados} actualizados · ${conTelefono} con teléfono · ${conCorreo} con correo`,
      });
      router.refresh();
    });

  const alternarNoContactar = (c: ContactoMarketing, valor: boolean) => {
    setNoContactar((m) => ({ ...m, [c.id]: valor }));
    cambiar(async () => {
      const r = await guardarContactoAccion({
        id: c.id,
        nombre: c.nombre,
        empresa: c.empresa,
        telefono: c.telefono,
        email: c.email,
        tipo: c.tipo,
        notas: c.notas,
        noContactar: valor,
      } satisfies EntradaContactoManual);
      if (!r.ok) {
        toast.error(r.error);
        setNoContactar((m) => ({ ...m, [c.id]: !valor }));
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            value={busqueda}
            onChange={(e) => filtrar("busqueda", e.target.value)}
            placeholder="Buscar nombre, empresa, teléfono, correo o RUC"
            className="pl-8"
            aria-label="Buscar contacto"
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {lote ? (
            <Button variant="outline" onClick={() => (detener.current = true)}>
              <Square />
              Detener ({lote.hechos}/{lote.total})
            </Button>
          ) : (
            <Button variant="outline" onClick={analizarTodos} disabled={sinAnalizar === 0}>
              <Sparkles />
              Analizar no clasificados ({sinAnalizar})
            </Button>
          )}
          <Button variant="outline" onClick={importarOdoo} disabled={importando}>
            <CloudDownload />
            {importando ? "Importando…" : "Importar desde Odoo"}
          </Button>
          <Button onClick={() => setEditando("nuevo")}>
            <Plus />
            Agregar contacto
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={tipo} onValueChange={(v) => v && filtrar("tipo", v as FiltroTipo)}>
          <SelectTrigger className="w-auto min-w-44" aria-label="Tipo de contacto">
            <SelectValue>{tipo === "todos" ? "Todos los tipos" : ETIQUETA_TIPO_CONTACTO[tipo]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los tipos</SelectItem>
            {TIPOS_CONTACTO.map((t) => (
              <SelectItem key={t} value={t}>
                {ETIQUETA_TIPO_CONTACTO[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={segmento} onValueChange={(v) => v && setSegmento(v as FiltroSegmento)}>
          <SelectTrigger className="w-auto min-w-48" aria-label="Segmento">
            <SelectValue>
              {(SEGMENTOS as readonly string[]).includes(segmento)
                ? ETIQUETA_SEGMENTO[segmento as Segmento]
                : ETIQUETA_FILTRO_SEGMENTO[segmento as Exclude<FiltroSegmento, Segmento>]}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(["todos", "por_revisar", "sin_analizar", "error"] as const).map((f) => (
              <SelectItem key={f} value={f}>
                {ETIQUETA_FILTRO_SEGMENTO[f]}
              </SelectItem>
            ))}
            {SEGMENTOS.map((s) => (
              <SelectItem key={s} value={s}>
                {ETIQUETA_SEGMENTO[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={personeria} onValueChange={(v) => v && filtrar("personeria", v as FiltroPersoneria)}>
          <SelectTrigger className="w-auto min-w-44" aria-label="Negocio o persona">
            <SelectValue>{ETIQUETA_FILTRO_PERSONERIA[personeria]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ETIQUETA_FILTRO_PERSONERIA) as FiltroPersoneria[]).map((p) => (
              <SelectItem key={p} value={p}>
                {ETIQUETA_FILTRO_PERSONERIA[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={canal} onValueChange={(v) => v && filtrar("canal", v as FiltroCanal)}>
          <SelectTrigger className="w-auto min-w-48" aria-label="Teléfono y correo">
            <SelectValue>{ETIQUETA_FILTRO_CANAL[canal]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ETIQUETA_FILTRO_CANAL) as FiltroCanal[]).map((f) => (
              <SelectItem key={f} value={f}>
                {ETIQUETA_FILTRO_CANAL[f]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-1.5 text-sm">
          <Checkbox checked={soloContactables} onCheckedChange={(v) => filtrar("soloContactables", v === true)} />
          Ocultar «no contactar»
        </label>
        {activos > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setFiltros((f) => ({ ...FILTROS_INICIALES, busqueda: f.busqueda }))}>
            <X />
            Quitar filtros ({activos})
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={exportarCorreos}
          disabled={correosExportables === 0}
          title="Descarga en CSV los correos de los contactos filtrados, para una campaña por correo"
        >
          <Download />
          Exportar correos ({correosExportables})
        </Button>
      </div>

      {sinTelefono > 0 && (
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <TriangleAlert className="size-3.5 text-amber-600" />
          {sinTelefono === 1 ? "1 contacto no tiene teléfono" : `${sinTelefono} contactos no tienen teléfono`}: no
          recibirán campañas hasta completarlo.
        </p>
      )}

      {lote && (
        <div className="bg-muted/50 flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
          <Loader2 className="size-4 animate-spin" />
          Analizando con IA: {lote.hechos} de {lote.total}
          {lote.errores > 0 && <span className="text-red-700 dark:text-red-400">· {lote.errores} con error</span>}
          <span className="text-muted-foreground text-xs">— deja esta pestaña abierta; si la cierras, sigue luego con el mismo botón.</span>
        </div>
      )}
      {!lote && porRevisar > 0 && segmento !== "por_revisar" && (
        <p className="flex items-center gap-1.5 text-xs">
          <Sparkles className="size-3.5 text-indigo-600" />
          {porRevisar === 1 ? "1 contacto tiene" : `${porRevisar} contactos tienen`} un segmento sugerido por la IA.
          <button className="font-medium underline underline-offset-2" onClick={() => setSegmento("por_revisar")}>
            Revisarlos
          </button>
        </p>
      )}

      {contactos.length === 0 ? (
        <Vacio>Aún no hay contactos. Importa los clientes de policarbonato desde Odoo o agrega uno a mano.</Vacio>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Teléfono / correo</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Segmento</TableHead>
                <TableHead className="text-right">Última compra PC</TableHead>
                <TableHead className="text-right">Unidades</TableHead>
                <TableHead className="text-center">No contactar</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrados.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="text-muted-foreground py-8 text-center">
                    Ningún contacto coincide con el filtro.
                  </TableCell>
                </TableRow>
              )}
              {filtrados.map((c) => {
                const bloqueado = noContactar[c.id] ?? c.noContactar;
                return (
                  <TableRow
                    key={c.id}
                    className={cn(!c.telefono && "bg-amber-500/5", bloqueado && "text-muted-foreground")}
                  >
                    <TableCell className="max-w-64">
                      <div className="truncate font-medium">{c.nombre}</div>
                      {c.empresa && <div className="text-muted-foreground truncate text-xs">{c.empresa}</div>}
                    </TableCell>
                    <TableCell className="max-w-56 tabular-nums">
                      {c.telefono ? (
                        telefonoTexto(c.telefono)
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                          <TriangleAlert className="size-3.5" />
                          Falta teléfono
                        </span>
                      )}
                      {c.email && (
                        <div className="text-muted-foreground flex items-center gap-1 text-xs" title={c.email}>
                          <Mail className="size-3 shrink-0" />
                          <span className="truncate">{c.email}</span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <BadgeTipo tipo={c.tipo} />
                      <div className="text-muted-foreground mt-0.5 text-[11px]">
                        {c.origen === "odoo" ? "Odoo" : "Manual"}
                        {c.ruc && ` · RUC ${c.ruc}`}
                      </div>
                    </TableCell>
                    <TableCell>
                      <button
                        className="cursor-pointer text-left"
                        onClick={() => setRevisando(c.id)}
                        title={c.clasificacionResumen ?? c.clasificacionError ?? "Clasificar a mano"}
                      >
                        <BadgeSegmento segmento={c.segmento} estado={c.clasificacionEstado} />
                      </button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.ultimaCompraPc ? fechaCompleta(c.ultimaCompraPc) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.unidadesPc != null ? numero(c.unidadesPc) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-center">
                      <Checkbox
                        checked={bloqueado}
                        onCheckedChange={(v) => alternarNoContactar(c, v === true)}
                        aria-label={`No contactar a ${c.nombre}`}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => analizarUno(c)}
                          disabled={!!analizando[c.id] || !!lote}
                          aria-label={`Analizar ${c.nombre} con IA`}
                          title="Buscar su web y redes y sugerir el segmento"
                        >
                          {analizando[c.id] ? <Loader2 className="animate-spin" /> : <Sparkles />}
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setEditando(c)} aria-label={`Editar ${c.nombre}`}>
                          <Pencil />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {contactos.length > 0 && (
        <p className="text-muted-foreground text-xs tabular-nums">
          {filtrados.length === contactos.length
            ? `${contactos.length} contactos`
            : `${filtrados.length} de ${contactos.length} contactos`}
        </p>
      )}

      {enRevision && (
        <DialogoClasificacion
          key={`${enRevision.id}-${enRevision.clasificadoEn}`}
          contacto={enRevision}
          analizando={!!analizando[enRevision.id]}
          alAnalizar={() => analizarUno(enRevision)}
          alCerrar={() => setRevisando(null)}
        />
      )}
      {editando && (
        <DialogoContacto
          key={editando === "nuevo" ? "nuevo" : editando.id}
          contacto={editando === "nuevo" ? null : editando}
          alCerrar={() => setEditando(null)}
        />
      )}
    </div>
  );
}

function DialogoContacto({ contacto, alCerrar }: { contacto: ContactoMarketing | null; alCerrar: () => void }) {
  const router = useRouter();
  const [guardando, guardar] = useTransition();
  const [datos, setDatos] = useState({
    nombre: contacto?.nombre ?? "",
    empresa: contacto?.empresa ?? "",
    telefono: contacto?.telefono ? telefonoTexto(contacto.telefono) : "",
    email: contacto?.email ?? "",
    tipo: contacto?.tipo ?? ("recicladora" as TipoContacto),
    notas: contacto?.notas ?? "",
  });
  const cambiar = <K extends keyof typeof datos>(k: K, v: (typeof datos)[K]) => setDatos((d) => ({ ...d, [k]: v }));

  const enviar = () =>
    guardar(async () => {
      const r = await guardarContactoAccion({
        id: contacto?.id,
        nombre: datos.nombre,
        empresa: datos.empresa || null,
        telefono: datos.telefono || null,
        email: datos.email || null,
        tipo: datos.tipo,
        notas: datos.notas || null,
        noContactar: contacto?.noContactar ?? false,
      } satisfies EntradaContactoManual);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(contacto ? "Contacto actualizado" : "Contacto agregado");
      alCerrar();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(v) => !v && alCerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{contacto ? "Editar contacto" : "Agregar contacto"}</DialogTitle>
          <DialogDescription>
            Recicladoras y prospectos que no están en Odoo. El teléfono debe tener WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            enviar();
          }}
        >
          <Campo label="Nombre" requerido>
            <Input value={datos.nombre} onChange={(e) => cambiar("nombre", e.target.value)} autoFocus />
          </Campo>
          <Campo label="Empresa">
            <Input value={datos.empresa} onChange={(e) => cambiar("empresa", e.target.value)} />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Teléfono" ayuda="Celular de 9 dígitos o con +51.">
              <Input
                value={datos.telefono}
                onChange={(e) => cambiar("telefono", e.target.value)}
                inputMode="tel"
                placeholder="987 654 321"
              />
            </Campo>
            <Campo label="Tipo">
              <Select value={datos.tipo} onValueChange={(v) => v && cambiar("tipo", v as TipoContacto)}>
                <SelectTrigger className="w-full">
                  <SelectValue>{ETIQUETA_TIPO_CONTACTO[datos.tipo]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_CONTACTO.map((t) => (
                    <SelectItem key={t} value={t}>
                      {ETIQUETA_TIPO_CONTACTO[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
          </div>
          <Campo label="Correo">
            <Input
              type="email"
              value={datos.email}
              onChange={(e) => cambiar("email", e.target.value)}
              placeholder="ventas@empresa.pe"
            />
          </Campo>
          <Campo label="Notas">
            <Textarea rows={3} value={datos.notas} onChange={(e) => cambiar("notas", e.target.value)} />
          </Campo>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={alCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !datos.nombre.trim()}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
