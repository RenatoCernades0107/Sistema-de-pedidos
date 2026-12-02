"use client";

/**
 * Configurador paramétrico: visor a la izquierda (3D por paneles, o plano 2D +
 * extrusión para piezas láser) y parámetros, precio y acciones a la derecha. En
 * móvil el visor queda fijo arriba y los parámetros se desplazan debajo, con
 * una barra de precio inferior.
 *
 * Todo se recalcula en cada cambio con lógica pura (motor + precio simulado);
 * el servidor vuelve a validar y valorar antes de aceptar un pedido.
 */

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Box,
  Eye,
  FileQuestion,
  Info,
  Layers,
  Maximize2,
  Move3d,
  Puzzle,
  RotateCcw,
  Ruler,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import type { IlustracionId, LineaCarrito, Material, Valores, ValorParametro } from "@/lib/dominio/tipos";
import { aConfiguracion, hayErrores, normalizar, validar, valoresIniciales } from "@/lib/configurador/motor";
import { plantillaPorId } from "@/lib/configurador/plantillas";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { colorDe, materialDe } from "@/lib/configurador/plantillas/comunes";
import { precioConfiguracion, reglasDe } from "@/lib/precios";
import { agregarLinea, fijarBorradorCotizacion, leerCarrito, nuevoId, reemplazarLinea } from "@/lib/carrito/carrito";
import { mm, soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Boton } from "@/components/ui/boton";
import type { Modo, Vista } from "@/components/visor-3d/escenario";
import type { AparienciaMaterial, OpcionesVisor } from "@/components/visor-3d/visor-piezas";
import { VisorPieza } from "@/components/visor-2d/visor-pieza";
import { SelloDemo } from "@/components/marca/demo";
import { PanelParametros } from "./panel-parametros";
import { ResumenPrecio } from "./resumen-precio";

function Cargando3D() {
  return (
    <div className="grid size-full place-items-center bg-[#f4f6fa] reticula">
      <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
        <Box className="size-6 animate-pulse text-primary" />
        Preparando vista 3D…
      </div>
    </div>
  );
}

const VisorPiezas = dynamic(() => import("@/components/visor-3d/visor-piezas").then((m) => m.VisorPiezas), { ssr: false, loading: Cargando3D });
const VisorExtruido = dynamic(() => import("@/components/visor-3d/visor-extruido").then((m) => m.VisorExtruido), { ssr: false, loading: Cargando3D });

export interface ProductoConfigurable {
  id: string;
  nombre: string;
  ilustracion: IlustracionId;
}

function BotonHerramienta({ activo, onClick, children, etiqueta }: { activo?: boolean; onClick: () => void; children: React.ReactNode; etiqueta: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      title={etiqueta}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
        activo ? "bg-primary text-primary-foreground" : "text-foreground/80 hover:bg-muted",
      )}
    >
      {children}
      <span className="hidden sm:inline">{etiqueta}</span>
    </button>
  );
}

const VISTAS: { id: Vista; etiqueta: string }[] = [
  { id: "iso", etiqueta: "Perspectiva" },
  { id: "frente", etiqueta: "Frente" },
  { id: "lateral", etiqueta: "Lateral" },
  { id: "superior", etiqueta: "Superior" },
];

export function Configurador({
  plantillaId,
  materiales,
  producto,
  rutaBase,
}: {
  plantillaId: string;
  materiales: Material[];
  producto: ProductoConfigurable;
  /** Ruta del configurador, para volver a editar desde el carrito. */
  rutaBase: string;
}) {
  const plantilla = plantillaPorId(plantillaId)!;
  const ctx = useMemo(() => ({ materiales }), [materiales]);
  const esLaser = plantilla.id === "pieza-laser";
  const router = useRouter();
  const params = useSearchParams();
  const editarId = params.get("editar");

  const [valores, setValores] = useState<Valores>(() => {
    // Parámetros iniciales desde la URL (p. ej., "cortar a medida" desde una plancha).
    const desdeUrl: Valores = {};
    for (const p of plantilla.parametros) {
      const q = params.get(p.id);
      if (q === null) continue;
      desdeUrl[p.id] = p.tipo === "numero" ? Number(q) : p.tipo === "booleano" ? q === "1" : q;
    }
    const preset = plantilla.presets?.find((x) => x.id === params.get("preset"));
    return valoresIniciales(plantilla, ctx, { ...(preset?.valores ?? {}), ...desdeUrl });
  });
  const [editando, setEditando] = useState<LineaCarrito | null>(null);

  // Edición desde el carrito: carga la configuración guardada.
  useEffect(() => {
    if (!editarId) return;
    const linea = leerCarrito().find((l) => l.id === editarId);
    if (linea?.configuracion?.plantillaId === plantilla.id) {
      // Sincroniza el estado con un almacén externo (localStorage) una sola vez.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEditando(linea);
      setValores(valoresIniciales(plantilla, ctx, { ...linea.configuracion.valores, cantidad: linea.cantidad }));
    }
  }, [editarId, plantilla, ctx]);

  const cambiar = useCallback(
    (id: string, v: ValorParametro) => setValores((prev) => normalizar(plantilla, { ...prev, [id]: v }, ctx)),
    [plantilla, ctx],
  );

  const problemas = useMemo(() => validar(plantilla, valores, ctx), [plantilla, valores, ctx]);
  const conErrores = hayErrores(problemas);
  const revision = problemas.filter((p) => p.nivel === "revision");
  const precio = useMemo(() => precioConfiguracion(plantilla, valores, ctx), [plantilla, valores, ctx]);
  const geometria = useMemo(() => (esLaser ? null : plantilla.geometria?.(valores, ctx) ?? null), [esLaser, plantilla, valores, ctx]);
  const pieza = useMemo(() => (esLaser ? geometriaPieza(valores) : null), [esLaser, valores]);
  const resumen = useMemo(() => plantilla.resumen(valores, ctx), [plantilla, valores, ctx]);
  const color = colorDe(valores, ctx);
  const apariencia: AparienciaMaterial = { hex: color?.hex ?? "#dff1f7", acabado: color?.acabado ?? "transparente" };

  const [opciones, setOpciones] = useState<OpcionesVisor>({ vista: "iso", modo: "realista", cotas: true, despiece: false, accesorios: true, reinicio: 0 });
  const [vista2D, setVista2D] = useState<"plano" | "3d">("plano");
  const setOp = (c: Partial<OpcionesVisor>) => setOpciones((o) => ({ ...o, ...c }));

  function construirLinea(id: string): LineaCarrito {
    return {
      id,
      tipo: esLaser ? "laser-figura" : "personalizado",
      productoId: producto.id,
      nombre: esLaser ? `Corte láser · ${resumen[0].split(" · ")[0]}` : producto.nombre,
      resumen,
      configuracion: aConfiguracion(plantilla, valores, ctx, reglasDe(plantilla)),
      proceso: plantilla.proceso,
      cantidad: Number(valores.cantidad) || 1,
      precioUnitario: precio.unitario,
      precioEstimado: false,
      requiereRevision: revision.length > 0,
      motivoRevision: revision[0]?.mensaje,
      plazoDias: precio.plazoDias,
      tono: apariencia.hex,
      ilustracion: producto.ilustracion,
      rutaEdicion: `${rutaBase}?editar=${id}`,
      creadaEn: new Date().toISOString(),
    };
  }

  function agregar() {
    if (conErrores) return;
    if (editando) {
      reemplazarLinea(editando.id, construirLinea(editando.id));
      toast.success("Configuración actualizada en el carrito");
      router.push("/carrito");
      return;
    }
    const linea = construirLinea(nuevoId());
    agregarLinea(linea);
    toast.success(`${linea.nombre} agregado al carrito`, {
      description: `${linea.cantidad} × ${soles(linea.precioUnitario)} · precio demo`,
      action: { label: "Ver carrito", onClick: () => router.push("/carrito") },
    });
  }

  function cotizar() {
    if (conErrores) return;
    fijarBorradorCotizacion([construirLinea(nuevoId())]);
    router.push("/cotizacion?origen=configurador");
  }

  const material = materialDe(valores, ctx);

  return (
    <div className="contenedor pt-4 pb-28 lg:pt-8 lg:pb-12">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)] lg:gap-10">
        {/* ── Visor ── */}
        <div className="sticky top-16 z-20 -mx-4 bg-background sm:mx-0 lg:top-24 lg:self-start">
          <div className="relative overflow-hidden border-b border-border bg-card sm:rounded-2xl sm:border lg:shadow-card">
            <div className="h-[42dvh] min-h-64 sm:h-[50dvh] lg:h-[calc(100dvh-14rem)] lg:max-h-[720px] lg:min-h-[460px]">
              {esLaser && pieza ? (
                vista2D === "plano" ? (
                  <VisorPieza geometria={pieza} material={apariencia} className="size-full" />
                ) : (
                  <VisorExtruido geometria={pieza} espesor={Number(valores.espesor)} material={apariencia} vista={opciones.vista} modo={opciones.modo} reinicio={opciones.reinicio} className="size-full" />
                )
              ) : geometria ? (
                <VisorPiezas geometria={geometria} material={apariencia} opciones={opciones} className="size-full" />
              ) : null}
            </div>
            {/* Barra de herramientas */}
            <div className="absolute inset-x-2 top-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card/90 p-1 shadow-sm backdrop-blur">
                {esLaser && (
                  <>
                    <BotonHerramienta activo={vista2D === "plano"} onClick={() => setVista2D("plano")} etiqueta="Plano 2D">
                      <Ruler className="size-3.5" />
                    </BotonHerramienta>
                    <BotonHerramienta activo={vista2D === "3d"} onClick={() => setVista2D("3d")} etiqueta="Vista 3D">
                      <Move3d className="size-3.5" />
                    </BotonHerramienta>
                  </>
                )}
                {!esLaser && (
                  <>
                    <BotonHerramienta activo={opciones.cotas} onClick={() => setOp({ cotas: !opciones.cotas })} etiqueta="Cotas">
                      <Ruler className="size-3.5" />
                    </BotonHerramienta>
                    <BotonHerramienta activo={opciones.despiece} onClick={() => setOp({ despiece: !opciones.despiece })} etiqueta="Despiece">
                      <Puzzle className="size-3.5" />
                    </BotonHerramienta>
                    <BotonHerramienta activo={opciones.accesorios} onClick={() => setOp({ accesorios: !opciones.accesorios })} etiqueta="Accesorios">
                      <Layers className="size-3.5" />
                    </BotonHerramienta>
                  </>
                )}
                {(!esLaser || vista2D === "3d") && (
                  <BotonHerramienta activo={opciones.modo === "tecnico"} onClick={() => setOp({ modo: opciones.modo === "tecnico" ? "realista" : ("tecnico" as Modo) })} etiqueta="Técnica">
                    <Eye className="size-3.5" />
                  </BotonHerramienta>
                )}
              </div>
              {(!esLaser || vista2D === "3d") && (
                <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card/90 p-1 shadow-sm backdrop-blur">
                  <select
                    aria-label="Vista de cámara"
                    value={opciones.vista}
                    onChange={(e) => setOp({ vista: e.target.value as Vista })}
                    className="h-8 rounded-lg bg-transparent px-2 text-xs font-medium outline-none hover:bg-muted"
                  >
                    {VISTAS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.etiqueta}
                      </option>
                    ))}
                  </select>
                  <BotonHerramienta onClick={() => setOp({ reinicio: opciones.reinicio + 1, vista: "iso" })} etiqueta="Restablecer">
                    <RotateCcw className="size-3.5" />
                  </BotonHerramienta>
                </div>
              )}
            </div>
            {/* Pie del visor */}
            <div className="pointer-events-none absolute inset-x-3 bottom-3 hidden items-end justify-between gap-2 lg:flex">
              <div className="pointer-events-auto flex flex-wrap gap-1.5">
                {esLaser && pieza ? (
                  <>
                    <Dato etiqueta="Envolvente" valor={`${Math.round(pieza.ancho)} × ${Math.round(pieza.alto)} mm`} />
                    <Dato etiqueta="Corte" valor={`${(pieza.perimetroMm / 1000).toFixed(2).replace(".", ",")} m`} />
                    <Dato etiqueta="Área" valor={`${(pieza.areaMm2 / 100).toFixed(1).replace(".", ",")} cm²`} />
                    <Dato etiqueta="Contornos" valor={String(pieza.inicios)} />
                  </>
                ) : (
                  <>
                  <Dato etiqueta="Espesor" valor={mm(Number(valores.espesor))} />
                  <Dato etiqueta="Piezas" valor={String(geometria?.piezas.filter((x) => x.dePlancha).length ?? 0)} />
                </>
                )}
              </div>
              <p className="hidden items-center gap-1 rounded-md bg-card/80 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur sm:flex">
                {esLaser && vista2D === "plano" ? (
                  <>
                    <Maximize2 className="size-3" /> Plano a escala · retícula de {Math.max(pieza!.ancho, pieza!.alto) > 600 ? 50 : Math.max(pieza!.ancho, pieza!.alto) > 200 ? 10 : 5} mm
                  </>
                ) : (
                  <>
                    <Move3d className="size-3" /> Arrastra para girar · rueda o pellizco para acercar
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto border-b border-border bg-card px-4 py-2 lg:hidden">
              {esLaser && pieza ? (
                <>
                  <Dato etiqueta="Envolvente" valor={`${Math.round(pieza.ancho)} × ${Math.round(pieza.alto)} mm`} />
                  <Dato etiqueta="Corte" valor={`${(pieza.perimetroMm / 1000).toFixed(2).replace(".", ",")} m`} />
                  <Dato etiqueta="Área" valor={`${(pieza.areaMm2 / 100).toFixed(1).replace(".", ",")} cm²`} />
                  <Dato etiqueta="Contornos" valor={String(pieza.inicios)} />
                </>
              ) : (
                <>
                  <Dato etiqueta="Espesor" valor={mm(Number(valores.espesor))} />
                  <Dato etiqueta="Piezas" valor={String(geometria?.piezas.filter((x) => x.dePlancha).length ?? 0)} />
                </>
              )}
          </div>
          <p className="mt-2 hidden text-xs text-muted-foreground lg:block">
            Representación referencial generada a partir de tus medidas. No es un plano de fabricación: el diseño final se valida técnicamente antes de producir.
          </p>
        </div>

        {/* ── Parámetros ── */}
        <div className="flex flex-col gap-6">
          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                <Sparkles className="size-3" /> {esLaser ? "Corte láser a medida" : "Diseño a medida"}
              </span>
              {editando && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-foreground">Editando una línea del carrito</span>}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{plantilla.nombre}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{plantilla.descripcion}</p>
          </header>

          {plantilla.presets && !editando && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-muted-foreground">Empieza con un ejemplo</p>
              <div className="flex flex-wrap gap-1.5">
                {plantilla.presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setValores(valoresIniciales(plantilla, ctx, { ...p.valores, cantidad: valores.cantidad }))}
                    className="h-8 rounded-full border border-dashed border-primary/40 bg-primary-soft/40 px-3 text-xs font-medium text-primary transition-colors hover:border-primary hover:bg-primary-soft"
                  >
                    {p.etiqueta}
                  </button>
                ))}
              </div>
            </div>
          )}

          <PanelParametros plantilla={plantilla} valores={valores} ctx={ctx} problemas={problemas} alCambiar={cambiar} />

          {material && esLaser && (
            <p className="-mt-2 flex items-start gap-2 rounded-lg bg-muted/70 px-3 py-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Solo se muestran habilitados los materiales y espesores compatibles con nuestras máquinas láser (configuración de demostración).
            </p>
          )}

          {/* Avisos */}
          {problemas.filter((p) => !p.parametroId || p.nivel !== "error").length > 0 && (
            <ul className="flex flex-col gap-2">
              {problemas
                .filter((p) => !p.parametroId || p.nivel !== "error")
                .map((p, i) => (
                  <li
                    key={i}
                    className={cn(
                      "flex items-start gap-2 rounded-lg px-3 py-2 text-sm",
                      p.nivel === "error" ? "bg-danger-soft text-danger" : p.nivel === "revision" ? "bg-primary-soft text-primary" : "bg-warning-soft text-warning",
                    )}
                  >
                    {p.nivel === "revision" ? <FileQuestion className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
                    {p.mensaje}
                  </li>
                ))}
            </ul>
          )}

          {/* Resumen y acciones */}
          <div id="resumen" className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-card">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold">Tu configuración</p>
              <ul className="text-sm text-muted-foreground">
                {resumen.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
            <ResumenPrecio precio={precio} bloqueado={conErrores} />
            <div className="flex flex-col gap-2">
              {revision.length > 0 ? (
                <>
                  <Boton tamano="lg" onClick={cotizar} disabled={conErrores}>
                    <FileQuestion /> Solicitar cotización
                  </Boton>
                  <Boton tamano="lg" variante="secundario" onClick={agregar} disabled={conErrores}>
                    <ShoppingBag /> {editando ? "Guardar cambios" : "Agregar al carrito para cotizar"}
                  </Boton>
                </>
              ) : (
                <>
                  <Boton tamano="lg" onClick={agregar} disabled={conErrores}>
                    <ShoppingBag /> {editando ? "Guardar cambios en el carrito" : "Agregar al carrito"}
                  </Boton>
                  <Boton tamano="lg" variante="secundario" onClick={cotizar} disabled={conErrores}>
                    <FileQuestion /> Solicitar cotización formal
                  </Boton>
                </>
              )}
              {conErrores && <p className="text-center text-xs text-danger">Corrige lo marcado para continuar.</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Barra inferior móvil */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 shadow-float backdrop-blur lg:hidden">
        <div className="flex items-center gap-3">
          <a href="#resumen" className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {precio.cantidad} u. · IGV incl. <SelloDemo className="px-1 text-[9px]" />
            </span>
            <span className={cn("text-lg leading-tight font-semibold tabular-nums", conErrores && "text-muted-foreground line-through")}>{soles(precio.total)}</span>
          </a>
          <Boton onClick={revision.length ? cotizar : agregar} disabled={conErrores} className="h-11">
            {revision.length ? <FileQuestion /> : <ShoppingBag />}
            {revision.length ? "Cotizar" : editando ? "Guardar" : "Agregar"}
          </Boton>
        </div>
      </div>
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card/90 px-2 py-1 text-[11px] whitespace-nowrap shadow-sm backdrop-blur">
      <span className="text-muted-foreground">{etiqueta}</span>
      <span className="font-mono font-semibold tabular-nums">{valor}</span>
    </span>
  );
}
