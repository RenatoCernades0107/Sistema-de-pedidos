"use client";

/**
 * Corte láser a medida: el cliente elige el material, agrega formas
 * (rectángulo, círculo…) y en cada forma escribe sus medidas con su cantidad,
 * fila por fila, como en el formulario de cortes del sistema. El optimizador de
 * guillotina del sistema acomoda las piezas en la plancha y define el material
 * que se cobra; el precio se actualiza con cada cambio.
 */

import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, FileQuestion, LayoutGrid, Leaf, Plus, Ruler, ShoppingBag, Trash2, TrendingDown, X } from "lucide-react";
import type { LineaCarrito, Material, Valores, ValorParametro } from "@/lib/dominio/tipos";
import { hayErrores, limites, normalizar, valoresIniciales } from "@/lib/configurador/motor";
import { FIGURAS, piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { colorDe } from "@/lib/configurador/plantillas/comunes";
import {
  aConfiguracionLote,
  CAMPOS_COMUNES,
  MAX_TIPOS,
  nombrePieza,
  problemasLote,
  problemasOptimizacion,
  precioDeLote,
  soloComunes,
  valoresPieza,
} from "@/lib/laser/lote";
import { agrupar, aplanar, etiquetaFila, MEDIDAS, MEDIDAS_INICIALES, type Grupo } from "@/lib/laser/grupos";
import { agregarLinea, fijarBorradorCotizacion, leerCarrito, nuevoId, reemplazarLinea } from "@/lib/carrito/carrito";
import { fechaEntrega, soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Boton } from "@/components/ui/boton";
import { SelloDemo } from "@/components/marca/demo";
import { PanelParametros } from "@/components/configurador/panel-parametros";
import { ControlChips, ControlColor } from "@/components/configurador/controles";
import { FiguraIcono } from "@/components/configurador/figura-icono";
import { opcionesDe } from "@/lib/configurador/motor";
import { VisorPieza } from "@/components/visor-2d/visor-pieza";
import { CampoPaso } from "./campo-paso";
import { PlanchasOptimizadas, type InfoPieza } from "./planchas-optimizadas";
import type { Problema } from "@/lib/configurador/tipos";
import { useCotizacionServidor } from "@/lib/laser/usar-cotizacion";
import { piezasParaCotizar } from "@/lib/laser/cotizar";

const COLORES = ["#1f15c4", "#c2410c", "#15803d", "#be185d", "#0e7490", "#7c3aed", "#a16207"];
const OPCIONES_INICIALES: Valores = { lados: 6, tipoTriangulo: "isosceles", radioEsquinas: 0, perforaciones: false, diametroPerforacion: 5, margenPerforacion: 12 };
const EXTRAS_PARAM = ["radioEsquinas", "perforaciones", "patron", "diametroPerforacion", "margenPerforacion"];

/** "5 planchas + 1/2 de plancha + 2 × 1/8 de plancha" (cualquier fracción que use el sistema) */
function resumenPlanchas(cobros: string[]) {
  const enteras = cobros.filter((c) => c === "1").length;
  const partes = cobros.filter((c) => c !== "1");
  const out = enteras ? [`${enteras} plancha${enteras > 1 ? "s" : ""}`] : [];
  const valor = (f: string) => { const [a, b] = f.split("/").map(Number); return b ? a / b : 0; };
  for (const f of [...new Set(partes)].sort((a, b) => valor(b) - valor(a))) {
    const n = partes.filter((c) => c === f).length;
    out.push(`${n > 1 ? `${n} × ` : ""}${f} de plancha`);
  }
  return out.join(" + ");
}

function nuevoGrupo(figura: string, filas?: Grupo["filas"], id = nuevoId()): Grupo {
  return {
    id,
    figura,
    opciones: { ...OPCIONES_INICIALES },
    conExtras: false,
    filas: filas ?? [{ id: nuevoId(), cantidad: 1, medidas: { ...MEDIDAS_INICIALES[figura] } }],
  };
}

/**
 * `servidor`: el precio y el acomodo los calcula el sistema (datos reales). Si
 * no, se calculan en el navegador con las reglas de demostración.
 */
export function EditorLote({ materiales, servidor = false }: { materiales: Material[]; servidor?: boolean }) {
  const ctx = useMemo(() => ({ materiales }), [materiales]);
  const router = useRouter();
  const params = useSearchParams();
  const editarId = params.get("editar");
  const base = useMemo(() => valoresIniciales(piezaLaser, ctx), [ctx]);
  const laser = materiales.filter((m) => m.laser.compatible);

  const [comun, setComun] = useState<Valores>(() => {
    const desdeUrl: Valores = {};
    for (const k of CAMPOS_COMUNES) if (params.get(k)) desdeUrl[k] = params.get(k)!;
    return soloComunes(normalizar(piezaLaser, { ...base, ...desdeUrl }, ctx));
  });
  const [grupos, setGrupos] = useState<Grupo[]>(() => {
    const fig = params.get("figura");
    // Identificadores fijos en el estado inicial: deben coincidir entre el servidor y el navegador.
    const figura = fig && MEDIDAS[fig] ? fig : "rectangulo";
    return [nuevoGrupo(figura, [{ id: "inicial", cantidad: 1, medidas: { ...MEDIDAS_INICIALES[figura] } }], "grupo-inicial")];
  });
  const [enCm, setEnCm] = useState(true);
  const [vista, setVista] = useState<"plancha" | "pieza">("plancha");
  const [sel, setSel] = useState<string>(() => grupos[0].filas[0].id);
  const [editando, setEditando] = useState<LineaCarrito | null>(null);
  /** true: el cliente se lleva los retazos; false: Plexiacril los recicla. */
  const [retazos, setRetazos] = useState(true);
  const focoPendiente = useRef<string | null>(null);

  useEffect(() => {
    if (!editarId) return;
    const l = leerCarrito().find((x) => x.id === editarId);
    if (l?.tipo !== "laser-lote" || !l.configuracion?.piezas) return;
    // Carga única desde el almacén externo (localStorage).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditando(l);
    setComun(soloComunes(l.configuracion.valores));
    setRetazos(l.configuracion.valores.retazos !== false);
    const gs = agrupar(l.configuracion.piezas.map((p) => ({ id: p.id, valores: p.valores })));
    setGrupos(gs);
    setSel(gs[0].filas[0].id);
  }, [editarId]);

  const piezas = useMemo(() => aplanar(grupos), [grupos]);
  const piezasDiferidas = useDeferredValue(piezas);
  const comunDiferido = useDeferredValue(comun);
  const precio = useMemo(() => precioDeLote(piezasDiferidas, comunDiferido, ctx), [piezasDiferidas, comunDiferido, ctx]);
  const aCotizar = useMemo(() => piezasParaCotizar(piezas, comun), [piezas, comun]);
  const srv = useCotizacionServidor(
    servidor,
    { material: String(comun.material), espesor: Number(comun.espesor), color: String(comun.color), piezas: aCotizar.piezas },
    aCotizar.ids,
  );
  const calculando = servidor ? srv.cargando : piezasDiferidas !== piezas || comunDiferido !== comun;
  const { porPieza, generales } = useMemo(() => problemasLote(piezas, comun, ctx), [piezas, comun, ctx]);
  const porOpt = useMemo(() => (servidor ? {} : problemasOptimizacion(precio.optimizacion)), [servidor, precio.optimizacion]);
  const problemasDe = (id: string) => [...(porPieza[id] ?? []), ...(porOpt[id] ?? [])];
  const delServidor: Problema[] = servidor && srv.problema && !srv.cargando ? [{ nivel: "error", mensaje: srv.problema }] : [];
  const todos = [...generales, ...delServidor, ...piezas.flatMap((p) => problemasDe(p.id))];
  /** Lo que se muestra como total: el del sistema o el de demostración. */
  const total = servidor ? (srv.cotizacion?.total ?? 0) : precio.total;
  const sinPrecio = servidor && !srv.listo;
  const conErrores = hayErrores(todos);
  const revision = todos.filter((p) => p.nivel === "revision");
  const color = colorDe({ ...comun }, ctx);
  const apariencia = { hex: color?.hex ?? "#dff1f7", acabado: color?.acabado ?? "transparente" };
  const unidad = enCm ? "cm" : "mm";
  const k = enCm ? 10 : 1;

  const etiquetas = useMemo(() => {
    const m: Record<string, string> = {};
    grupos.forEach((g, gi) => g.filas.forEach((f, fi) => (m[f.id] = etiquetaFila(gi, fi))));
    return m;
  }, [grupos]);
  const infos = useMemo(() => {
    const m: Record<string, InfoPieza> = {};
    grupos.forEach((g, gi) =>
      g.filas.forEach((f, fi) => {
        const p = piezas.find((x) => x.id === f.id)!;
        m[f.id] = { geometria: geometriaPieza(valoresPieza(p, comun, ctx)), etiqueta: etiquetaFila(gi, fi), color: COLORES[gi % COLORES.length] };
      }),
    );
    return m;
  }, [grupos, piezas, comun, ctx]);
  const piezaSel = piezas.find((p) => p.id === sel) ?? piezas[0];

  // ── Cambios ──
  const actualizarGrupo = (gid: string, f: (g: Grupo) => Grupo) => setGrupos((gs) => gs.map((g) => (g.id === gid ? f(g) : g)));

  /** Normaliza una fila con la plantilla (límites, mínimos) y guarda solo sus medidas. */
  function fijarFila(g: Grupo, filaId: string, cambio: Valores) {
    actualizarGrupo(g.id, (gr) => ({
      ...gr,
      filas: gr.filas.map((f) => {
        if (f.id !== filaId) return f;
        const crudo = aplanar([{ ...gr, filas: [{ ...f, medidas: { ...f.medidas, ...cambio }, cantidad: Number(cambio.cantidad ?? f.cantidad) }] }])[0];
        const v = normalizar(piezaLaser, { ...crudo.valores, ...comun }, ctx);
        return { ...f, cantidad: Number(v.cantidad), medidas: Object.fromEntries(MEDIDAS[gr.figura].map((c) => [c.id, v[c.id]])) };
      }),
    }));
  }
  function fijarOpcion(g: Grupo, clave: string, x: ValorParametro) {
    actualizarGrupo(g.id, (gr) => {
      const v = normalizar(piezaLaser, { ...aplanar([{ ...gr, conExtras: true }])[0].valores, ...comun, [clave]: x }, ctx);
      const opciones = { ...gr.opciones };
      for (const c of [clave, ...EXTRAS_PARAM, "lados", "tipoTriangulo"]) if (v[c] !== undefined) opciones[c] = v[c];
      return { ...gr, opciones };
    });
  }
  function cambiarComun(clave: string, x: ValorParametro) {
    setComun(soloComunes(normalizar(piezaLaser, { ...base, ...comun, [clave]: x }, ctx)));
  }
  function agregarFila(g: Grupo) {
    if (piezas.length >= MAX_TIPOS) return toast.error(`Máximo ${MAX_TIPOS} medidas por lista.`);
    const ultima = g.filas.at(-1);
    const fila = { id: nuevoId(), cantidad: 1, medidas: { ...(ultima?.medidas ?? MEDIDAS_INICIALES[g.figura]) } };
    actualizarGrupo(g.id, (gr) => ({ ...gr, filas: [...gr.filas, fila] }));
    focoPendiente.current = fila.id;
    setSel(fila.id);
  }
  function quitarFila(g: Grupo, filaId: string) {
    if (g.filas.length === 1) {
      if (grupos.length === 1) return;
      setGrupos((gs) => gs.filter((x) => x.id !== g.id));
      return;
    }
    actualizarGrupo(g.id, (gr) => ({ ...gr, filas: gr.filas.filter((f) => f.id !== filaId) }));
  }
  function agregarForma(figura: string) {
    if (piezas.length >= MAX_TIPOS) return toast.error(`Máximo ${MAX_TIPOS} medidas por lista.`);
    const g = nuevoGrupo(figura);
    setGrupos((gs) => [...gs, g]);
    focoPendiente.current = g.filas[0].id;
    setSel(g.filas[0].id);
  }

  // Foco en la cantidad de la fila recién agregada.
  useEffect(() => {
    const id = focoPendiente.current;
    if (!id) return;
    focoPendiente.current = null;
    document.querySelector<HTMLInputElement>(`[data-fila="${id}"] input`)?.focus();
  });

  // ── Carrito ──
  function construirLinea(id: string): LineaCarrito {
    // Precio recalculado con los valores actuales (el de pantalla puede ir un instante atrás).
    const precio = precioDeLote(piezas, comun, ctx);
    const total = precio.totalPiezas;
    return {
      id,
      tipo: "laser-lote",
      productoId: "corte-laser",
      nombre: `Corte láser · ${piezas.length} medida${piezas.length > 1 ? "s" : ""} (${total} pieza${total > 1 ? "s" : ""})`,
      resumen: [
        ...piezas.map((p) => `${etiquetas[p.id]}. ${Number(p.valores.cantidad)} × ${nombrePieza(valoresPieza(p, comun, ctx))}`),
        `${materiales.find((m) => m.id === comun.material)?.nombre} ${String(comun.espesor).replace(".", ",")} mm · ${color?.nombre}`,
        retazos ? "Retazos: se entregan al cliente" : "Retazos: los recicla Plexiacril ♻",
      ],
      configuracion: (() => {
        const c = aConfiguracionLote(piezas, comun, ctx);
        return { ...c, valores: { ...c.valores, retazos } };
      })(),
      proceso: "corte-laser",
      cantidad: editando?.cantidad ?? 1,
      precioUnitario: servidor ? srv.cotizacion!.total : precio.total,
      precioEstimado: false,
      requiereRevision: revision.length > 0,
      motivoRevision: revision[0]?.mensaje,
      plazoDias: precio.plazoDias,
      tono: apariencia.hex,
      ilustracion: "laser",
      rutaEdicion: `/corte-laser/figuras?editar=${id}`,
      creadaEn: new Date().toISOString(),
    };
  }
  function alCarrito() {
    if (conErrores || sinPrecio) return;
    if (editando) {
      reemplazarLinea(editando.id, construirLinea(editando.id));
      toast.success("Lista de corte actualizada en el carrito");
      router.push("/carrito");
      return;
    }
    const linea = construirLinea(nuevoId());
    agregarLinea(linea);
    toast.success("Lista de corte agregada al carrito", {
      description: `${linea.configuracion?.piezas?.reduce((s, p) => s + Number(p.valores.cantidad), 0)} piezas · ${soles(linea.precioUnitario)}${servidor ? "" : " · precio demo"}`,
      action: { label: "Ver carrito", onClick: () => router.push("/carrito") },
    });
  }
  function cotizar() {
    if (conErrores || sinPrecio) return;
    fijarBorradorCotizacion([construirLinea(nuevoId())]);
    router.push("/cotizacion?origen=configurador");
  }

  const o = servidor ? srv.optimizacion : precio.optimizacion;
  const espesorParam = piezaLaser.parametros.find((p) => p.id === "espesor")!;
  const colorParam = piezaLaser.parametros.find((p) => p.id === "color")!;
  const vComun = { ...base, ...comun };
  const accionPrincipal = revision.length ? cotizar : alCarrito;

  return (
    <div className="contenedor pt-4 pb-28 lg:pt-6 lg:pb-12">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(400px,1fr)] lg:gap-10">
        {/* ── Visor: acomodo en plancha / pieza ── */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-2xl border border-border bg-card lg:shadow-card">
            <div className="flex items-center justify-between gap-2 border-b border-border p-2">
              <div className="flex gap-0.5" role="tablist">
                {(
                  [
                    ["plancha", LayoutGrid, "Acomodo en plancha"],
                    ["pieza", Ruler, `Pieza ${etiquetas[piezaSel?.id] ?? ""}`],
                  ] as const
                ).map(([id, Icono, etq]) => (
                  <button key={id} type="button" role="tab" aria-selected={vista === id} onClick={() => setVista(id)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium", vista === id ? "bg-primary text-white" : "hover:bg-muted")}>
                    <Icono className="size-3.5" /> {etq}
                  </button>
                ))}
              </div>
              {o && !o.estimado && vista === "plancha" && (
                <span className="text-xs text-muted-foreground">
                  {o.planchas.length} plancha{o.planchas.length === 1 ? "" : "s"} · aprovechamiento {Math.round((o.m2Piezas / Math.max(o.m2Cobrados, 1e-9)) * 100)} %
                </span>
              )}
            </div>
            <div className={cn("h-[42dvh] min-h-64 overflow-auto bg-[#fbfcfe] lg:h-[calc(100dvh-13rem)] lg:max-h-[720px]", calculando && "opacity-60 transition-opacity")}>
              {vista === "plancha" && o ? (
                <PlanchasOptimizadas o={o} piezas={infos} seleccion={sel} className="p-4" />
              ) : piezaSel ? (
                <VisorPieza geometria={infos[piezaSel.id].geometria} material={apariencia} unidad={unidad} className="size-full" />
              ) : null}
            </div>
          </div>
          <p className="mt-2 hidden text-xs text-muted-foreground lg:block">
            {servidor
              ? "Precio y acomodo calculados por nuestro sistema de cortes (cada pieza ocupa su rectángulo envolvente). El equipo técnico valida la geometría antes de cortar."
              : "Acomodo calculado con el optimizador de cortes (cada pieza ocupa su rectángulo envolvente). El equipo técnico valida la geometría antes de cortar."}
          </p>
        </div>

        {/* ── Formulario ── */}
        <div className="flex flex-col gap-5">
          <header className="flex flex-col gap-1">
            {editando && <span className="w-fit rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-foreground">Editando una lista del carrito</span>}
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Corte láser a medida</h1>
            <p className="text-sm text-muted-foreground">Elige el material y escribe tus piezas: cantidad y medidas.</p>
          </header>

          {/* 1. Material */}
          <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4" aria-label="Material">
            <ControlChips etiqueta="Material" valor={String(comun.material)} opciones={laser.map((m) => ({ valor: m.id, etiqueta: m.nombre }))} alCambiar={(x) => cambiarComun("material", x)} />
            <ControlChips etiqueta="Espesor" valor={String(comun.espesor)} opciones={opcionesDe(espesorParam, vComun, ctx)} alCambiar={(x) => cambiarComun("espesor", x)} />
            <ControlColor etiqueta="Color" valor={String(comun.color)} opciones={opcionesDe(colorParam, vComun, ctx)} alCambiar={(x) => cambiarComun("color", x)} />
          </section>

          {/* 2. Piezas */}
          <section className="flex flex-col gap-3" aria-label="Piezas">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Piezas</h2>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                Medidas en
                <div className="flex rounded-lg border border-border bg-card p-0.5" role="radiogroup" aria-label="Unidad de las medidas">
                  {(["cm", "mm"] as const).map((u) => (
                    <button key={u} type="button" role="radio" aria-checked={unidad === u} onClick={() => setEnCm(u === "cm")} className={cn("h-7 rounded-md px-2.5 font-medium", unidad === u ? "bg-primary text-white" : "hover:text-foreground")}>
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {grupos.map((g, gi) => {
              const fig = FIGURAS.find((f) => f.valor === g.figura)!;
              const campos = MEDIDAS[g.figura];
              const colorG = COLORES[gi % COLORES.length];
              const vGrupo = { ...aplanar([g])[0]?.valores, ...comun };
              return (
                <article key={g.id} className="rounded-2xl border border-border bg-card">
                  <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3">
                    <span className="grid size-7 place-items-center rounded-lg font-mono text-xs font-bold text-white" style={{ background: colorG }}>
                      {String.fromCharCode(65 + gi)}
                    </span>
                    <FiguraIcono figura={g.figura} className="size-7" />
                    <h3 className="font-semibold">{fig.etiqueta}s</h3>
                    {g.figura === "poligono" && (
                      <CampoPaso className="ml-auto w-32" etiqueta="Lados" valor={Number(g.opciones.lados)} min={5} max={12} alCambiar={(x) => fijarOpcion(g, "lados", x)} />
                    )}
                    {g.figura === "triangulo" && (
                      <div className="ml-auto flex gap-1">
                        {[
                          ["isosceles", "Isósceles"],
                          ["rectangulo", "Rectángulo"],
                        ].map(([v, e]) => (
                          <button key={v} type="button" onClick={() => fijarOpcion(g, "tipoTriangulo", v)} className={cn("h-7 rounded-full border px-2.5 text-xs font-medium", g.opciones.tipoTriangulo === v ? "border-primary bg-primary text-white" : "border-border")}>
                            {e}
                          </button>
                        ))}
                      </div>
                    )}
                    {grupos.length > 1 && (
                      <button type="button" onClick={() => setGrupos((gs) => gs.filter((x) => x.id !== g.id))} className={cn("grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-danger-soft hover:text-danger", g.figura !== "poligono" && g.figura !== "triangulo" && "ml-auto")} aria-label={`Quitar ${fig.etiqueta.toLowerCase()}s`}>
                        <X className="size-4" />
                      </button>
                    )}
                  </header>

                  <ol className="flex flex-col gap-2 px-4 py-3">
                    {g.filas.map((f, fi) => {
                      const p = piezas.find((x) => x.id === f.id)!;
                      const v = valoresPieza(p, comun, ctx);
                      const errores = problemasDe(f.id).filter((x) => x.nivel === "error");
                      const lp = servidor ? undefined : precio.piezas.find((x) => x.id === f.id);
                      const esUltima = gi === grupos.length - 1 && fi === g.filas.length - 1;
                      return (
                        <li key={f.id} className={cn("rounded-xl p-2 transition-colors", sel === f.id ? "bg-primary-soft/50" : "hover:bg-muted/50")} onFocusCapture={() => setSel(f.id)} onClick={() => setSel(f.id)}>
                          <div data-fila={f.id}>
                            <div className="mb-1 flex items-center justify-between sm:hidden">
                              <span className="font-mono text-xs font-bold" style={{ color: colorG }}>
                                {etiquetaFila(gi, fi)}
                              </span>
                            <button type="button" onClick={() => quitarFila(g, f.id)} disabled={g.filas.length === 1 && grupos.length === 1} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-danger-soft hover:text-danger disabled:invisible" aria-label={`Quitar la medida ${etiquetaFila(gi, fi)}`}>
                              <Trash2 className="size-4" />
                            </button>
                            </div>
                            <div
                              className="grid grid-cols-[repeat(var(--m),minmax(0,1fr))] items-end gap-2 sm:grid-cols-[auto_minmax(0,0.9fr)_repeat(var(--n),minmax(0,1fr))_auto]"
                              style={{ ["--n" as string]: campos.length, ["--m" as string]: campos.length + 1 }}
                            >
                              <span className="mb-2.5 hidden font-mono text-xs font-bold sm:block" style={{ color: colorG }}>
                                {etiquetaFila(gi, fi)}
                              </span>
                            <CampoPaso etiqueta="Cantidad" valor={f.cantidad} min={1} max={2000} alCambiar={(x) => fijarFila(g, f.id, { cantidad: Math.round(x) })} sufijo="u" />
                            {campos.map((c, ci) => {
                              const par = piezaLaser.parametros.find((x) => x.id === c.id)!;
                              const l = limites(par, v, ctx)!;
                              return (
                                <CampoPaso
                                  key={c.id}
                                  etiqueta={c.etiqueta}
                                  valor={Math.round((Number(v[c.id]) / k) * 10) / 10}
                                  min={Math.round((l.min / k) * 10) / 10}
                                  max={Math.round((l.max / k) * 10) / 10}
                                  sufijo={unidad}
                                  error={errores.length > 0}
                                  alCambiar={(x) => fijarFila(g, f.id, { [c.id]: Math.round(x * k * 10) / 10 })}
                                  alEnter={ci === campos.length - 1 && fi === g.filas.length - 1 ? () => agregarFila(g) : undefined}
                                />
                              );
                            })}
                            <button type="button" onClick={() => quitarFila(g, f.id)} disabled={g.filas.length === 1 && grupos.length === 1} className="mb-1 hidden size-8 sm:grid place-items-center rounded-lg text-muted-foreground hover:bg-danger-soft hover:text-danger disabled:invisible" aria-label={`Quitar la medida ${etiquetaFila(gi, fi)}`}>
                              <Trash2 className="size-4" />
                            </button>
                            </div>
                          </div>
                          <p className={cn("mt-1 text-xs sm:pl-7", errores.length ? "text-danger" : "text-muted-foreground")}>
                            {errores.length ? (
                              <span className="inline-flex items-start gap-1">
                                <AlertTriangle className="mt-px size-3 shrink-0" /> {errores[0].mensaje}
                              </span>
                            ) : lp ? (
                              <>
                                {nombrePieza(v, unidad)} · {soles(lp.unitario)} c/u · <b className="font-medium text-foreground">{soles(lp.subtotal)}</b>
                              </>
                            ) : null}
                            {esUltima && !errores.length && <span className="sr-only">Enter en la última medida agrega otra fila.</span>}
                          </p>
                        </li>
                      );
                    })}
                  </ol>

                  <div className="flex flex-col gap-3 border-t border-border px-4 py-3">
                    <button type="button" onClick={() => agregarFila(g)} className="inline-flex w-fit items-center gap-1.5 rounded-lg text-sm font-medium text-primary hover:underline">
                      <Plus className="size-4" /> Otra medida de {fig.etiqueta.toLowerCase()}
                    </button>
                    {g.figura !== "anillo" && (
                      <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                        <input type="checkbox" checked={g.conExtras} onChange={(e) => actualizarGrupo(g.id, (gr) => ({ ...gr, conExtras: e.target.checked }))} className="size-4 accent-[var(--primary)]" />
                        ¿Quieres {g.figura === "rectangulo" || g.figura === "cuadrado" ? "esquinas redondeadas o perforaciones" : "perforaciones"}?
                      </label>
                    )}
                    {g.conExtras && g.figura !== "anillo" && (
                      <div className="rounded-xl bg-muted/50 px-3 pt-3">
                        <PanelParametros
                          plantilla={piezaLaser}
                          valores={vGrupo}
                          ctx={ctx}
                          problemas={[]}
                          alCambiar={(clave, x) => fijarOpcion(g, clave, x)}
                          ocultar={piezaLaser.parametros.map((x) => x.id).filter((id) => !EXTRAS_PARAM.includes(id))}
                          enCm={enCm}
                          sinTitulos
                          sinDeslizador
                        />
                        <p className="pb-3 text-xs text-muted-foreground">Se aplica a todas las medidas de esta forma.</p>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}

            <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary-soft/30 p-3">
              <p className="text-xs font-medium text-primary">Agregar otra forma</p>
              <div className="flex flex-wrap gap-1.5">
                {FIGURAS.map((f) => (
                  <button key={f.valor} type="button" onClick={() => agregarForma(f.valor)} className="flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pr-3 pl-1 text-xs font-medium hover:border-primary/50">
                    <FiguraIcono figura={f.valor} className="size-6" /> {f.etiqueta}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {generales.map((x, i) => (
            <p key={i} className={cn("flex items-start gap-2 rounded-lg px-3 py-2 text-sm", x.nivel === "error" ? "bg-danger-soft text-danger" : "bg-primary-soft text-primary")}>
              <FileQuestion className="mt-0.5 size-4 shrink-0" /> {x.mensaje}
            </p>
          ))}

          {/* Retazos */}
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4" aria-labelledby="t-retazos">
            <h2 id="t-retazos" className="text-sm font-semibold">
              ¿Te quedas con tus retazos?
            </h2>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="t-retazos">
              {[
                { v: true, t: "Sí, entréguenmelos" },
                { v: false, t: "No, recíclenlos" },
              ].map((o) => (
                <button
                  key={String(o.v)}
                  type="button"
                  role="radio"
                  aria-checked={retazos === o.v}
                  onClick={() => setRetazos(o.v)}
                  className={cn(
                    "h-10 rounded-xl border text-sm font-medium transition-colors",
                    retazos === o.v ? (o.v ? "border-primary bg-primary-soft text-primary" : "border-success bg-success-soft text-success") : "border-border hover:border-primary/40",
                  )}
                >
                  {o.t}
                </button>
              ))}
            </div>
            {!retazos && (
              <p className="flex items-start gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm text-success animate-aparecer">
                <Leaf className="mt-0.5 size-4 shrink-0" /> Nosotros los reciclamos. ¡Gracias por ayudar al medio ambiente!
              </p>
            )}
          </section>

          {/* 3. Resumen */}
          <div id="resumen" className={cn("flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-card", calculando && "opacity-70")} aria-live="polite">
{servidor ? (
            <ul className="flex flex-col gap-1.5 text-sm">
              <li className="text-muted-foreground">
                {precio.totalPiezas} pieza{precio.totalPiezas === 1 ? "" : "s"} ({piezas.length} medida{piezas.length === 1 ? "" : "s"})
              </li>
              <li className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  Material{o && o.planchas.length > 0 && <>: {resumenPlanchas(o.planchas.map((p) => p.cobro.nombre))} de {o.plancha.ancho} × {o.plancha.alto} cm</>}
                </span>
                <span className="tabular-nums">{srv.cotizacion ? soles(srv.cotizacion.material) : "—"}</span>
              </li>
              <li className="flex justify-between gap-3">
                <span className="text-muted-foreground">Corte láser</span>
                <span className="tabular-nums">{srv.cotizacion ? soles(srv.cotizacion.servicio) : "—"}</span>
              </li>
            </ul>
            ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              <li className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  {precio.totalPiezas} pieza{precio.totalPiezas === 1 ? "" : "s"} ({piezas.length} medida{piezas.length === 1 ? "" : "s"})
                </span>
                <span className="tabular-nums">{soles(precio.piezas.reduce((s, p) => s + p.subtotal, 0))}</span>
              </li>
              {o && !o.estimado && (
                <li className="text-xs text-muted-foreground">
                  Material incluido: {resumenPlanchas(o.planchas.map((p) => p.cobro.nombre))} de {o.plancha.ancho} × {o.plancha.alto} cm
                </li>
              )}
              <li className="flex justify-between gap-3">
                <span className="text-muted-foreground">Preparación del trabajo</span>
                <span className="tabular-nums">{soles(precio.preparacion)}</span>
              </li>
              {precio.descuento > 0 && (
                <li className="flex justify-between gap-3 text-success">
                  <span className="flex items-center gap-1">
                    <TrendingDown className="size-3.5" /> Descuento por volumen (−{Math.round(precio.descuentoPct * 100)} %)
                  </span>
                  <span className="tabular-nums">−{soles(precio.descuento)}</span>
                </li>
              )}
              {precio.ajusteMinimo > 0 && (
                <li className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Ajuste a pedido mínimo</span>
                  <span className="tabular-nums">{soles(precio.ajusteMinimo)}</span>
                </li>
              )}
            </ul>
            )}
            <div className="flex items-end justify-between gap-4 border-t border-border pt-3">
              <div>
                <p className="text-xs text-muted-foreground">Total · IGV incluido</p>
                <p className={cn("text-3xl font-semibold tracking-tight tabular-nums", conErrores && "text-muted-foreground line-through decoration-1")}>{servidor && !srv.cotizacion ? "Calculando…" : soles(total)}</p>
                <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                  Listo aprox. el {fechaEntrega(precio.plazoDias)}
                </p>
              </div>
              <SelloDemo className="mb-1.5" />
            </div>
            <div className="flex flex-col gap-2">
              <Boton tamano="lg" onClick={accionPrincipal} disabled={conErrores || sinPrecio}>
                {revision.length ? <FileQuestion /> : <ShoppingBag />} {revision.length ? "Solicitar cotización" : editando ? "Guardar cambios en el carrito" : "Agregar al carrito"}
              </Boton>
              <Boton tamano="lg" variante="secundario" onClick={revision.length ? alCarrito : cotizar} disabled={conErrores || sinPrecio}>
                {revision.length ? <ShoppingBag /> : <FileQuestion />} {revision.length ? "Agregar al carrito para cotizar" : "Solicitar cotización formal"}
              </Boton>
              {conErrores && (
                <p className="text-center text-xs text-danger">{delServidor[0]?.mensaje ?? "Hay medidas por corregir (marcadas en rojo)."}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Barra inferior móvil */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 shadow-float backdrop-blur lg:hidden">
        <div className="flex items-center gap-3">
          <a href="#resumen" className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {precio.totalPiezas} piezas <SelloDemo className="px-1 text-[9px]" />
            </span>
            <span className={cn("text-lg leading-tight font-semibold tabular-nums", conErrores && "text-muted-foreground line-through")}>{servidor && !srv.cotizacion ? "…" : soles(total)}</span>
          </a>
          <Boton onClick={accionPrincipal} disabled={conErrores || sinPrecio} className="h-11">
            {revision.length ? <FileQuestion /> : <ShoppingBag />} {revision.length ? "Cotizar" : editando ? "Guardar" : "Agregar"}
          </Boton>
        </div>
      </div>
    </div>
  );
}
