"use client";

/**
 * Corte láser con varias piezas: el cliente arma una lista (p. ej. 5 círculos
 * de Ø 15 cm y 5 rectángulos de 8 × 10 cm) del mismo material, ve cada pieza
 * en el plano 2D (o todas juntas a la misma escala) y obtiene un precio por
 * pieza y total. Reutiliza la plantilla `pieza-laser` y el panel genérico.
 */

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Box, Copy, FileQuestion, Info, LayoutGrid, Minus, Move3d, Plus, Ruler, ShoppingBag, Sparkles, Trash2, TrendingDown } from "lucide-react";
import type { LineaCarrito, Material, Valores, ValorParametro } from "@/lib/dominio/tipos";
import { hayErrores, valoresIniciales } from "@/lib/configurador/motor";
import { FIGURAS, piezaLaser } from "@/lib/configurador/plantillas/pieza-laser";
import { geometriaPieza } from "@/lib/configurador/plantillas/pieza-laser-geometria";
import { colorDe } from "@/lib/configurador/plantillas/comunes";
import { aConfiguracionLote, CAMPOS_COMUNES, MAX_TIPOS, nombrePieza, problemasLote, precioDeLote, sinComunes, soloComunes, valoresPieza, type PiezaLote } from "@/lib/laser/lote";
import { normalizar } from "@/lib/configurador/motor";
import { agregarLinea, fijarBorradorCotizacion, leerCarrito, nuevoId, reemplazarLinea } from "@/lib/carrito/carrito";
import { fechaEntrega, soles } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Boton } from "@/components/ui/boton";
import { SelloDemo } from "@/components/marca/demo";
import { PanelParametros } from "@/components/configurador/panel-parametros";
import { ControlChips } from "@/components/configurador/controles";
import { FiguraIcono } from "@/components/configurador/figura-icono";
import { VisorPieza } from "@/components/visor-2d/visor-pieza";
import { MiniPlano } from "@/components/visor-2d/mini-plano";

const VisorExtruido = dynamic(() => import("@/components/visor-3d/visor-extruido").then((m) => m.VisorExtruido), {
  ssr: false,
  loading: () => (
    <div className="grid size-full place-items-center bg-[#f4f6fa]">
      <Box className="size-6 animate-pulse text-primary" />
    </div>
  ),
});

const letra = (i: number) => String.fromCharCode(65 + i);

/** Medidas por defecto de cada figura al agregarla (mm). */
const NUEVA: Record<string, Valores> = {
  rectangulo: { figura: "rectangulo", ancho: 100, alto: 80, radioEsquinas: 0 },
  cuadrado: { figura: "cuadrado", lado: 100, radioEsquinas: 0 },
  circulo: { figura: "circulo", diametro: 100 },
  ovalo: { figura: "ovalo", ancho: 150, alto: 90 },
  triangulo: { figura: "triangulo", ancho: 120, alto: 100 },
  poligono: { figura: "poligono", lados: 6, diametroPoligono: 120 },
  anillo: { figura: "anillo", diametroExterior: 120, diametroInterior: 80 },
};

const EJEMPLOS: { id: string; etiqueta: string; piezas: Valores[]; comun?: Valores }[] = [
  {
    id: "mixto",
    etiqueta: "5 círculos Ø 15 cm + 5 rectángulos 8 × 10 cm",
    piezas: [
      { figura: "circulo", diametro: 150, cantidad: 5 },
      { figura: "rectangulo", ancho: 80, alto: 100, radioEsquinas: 0, cantidad: 5 },
    ],
  },
  {
    id: "placas",
    etiqueta: "Placas con tornillos (3 medidas)",
    piezas: [
      { figura: "rectangulo", ancho: 300, alto: 200, radioEsquinas: 8, perforaciones: true, patron: "esquinas-4", diametroPerforacion: 5, margenPerforacion: 12, cantidad: 4 },
      { figura: "rectangulo", ancho: 200, alto: 150, radioEsquinas: 8, perforaciones: true, patron: "esquinas-4", diametroPerforacion: 5, margenPerforacion: 12, cantidad: 6 },
      { figura: "rectangulo", ancho: 100, alto: 60, radioEsquinas: 5, perforaciones: true, patron: "laterales-2", diametroPerforacion: 4, margenPerforacion: 8, cantidad: 10 },
    ],
  },
  {
    id: "posavasos",
    etiqueta: "Posavasos y bases",
    comun: { color: "negro" },
    piezas: [
      { figura: "circulo", diametro: 100, cantidad: 12 },
      { figura: "poligono", lados: 6, diametroPoligono: 110, cantidad: 6 },
      { figura: "cuadrado", lado: 300, radioEsquinas: 15, cantidad: 2 },
    ],
  },
];

function Paso({ valor, alCambiar, etiqueta }: { valor: number; alCambiar: (n: number) => void; etiqueta: string }) {
  return (
    <div className="flex h-8 items-center rounded-lg border border-input bg-card" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="grid h-full w-7 place-items-center disabled:opacity-30" disabled={valor <= 1} onClick={() => alCambiar(valor - 1)} aria-label={`Menos ${etiqueta}`}>
        <Minus className="size-3" />
      </button>
      <input
        inputMode="numeric"
        value={valor}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ""));
          if (n > 0) alCambiar(Math.min(n, 2000));
        }}
        aria-label={`Cantidad de ${etiqueta}`}
        className="w-9 bg-transparent text-center font-mono text-sm font-semibold tabular-nums outline-none"
      />
      <button type="button" className="grid h-full w-7 place-items-center" onClick={() => alCambiar(Math.min(valor + 1, 2000))} aria-label={`Más ${etiqueta}`}>
        <Plus className="size-3" />
      </button>
    </div>
  );
}

export function EditorLote({ materiales }: { materiales: Material[] }) {
  const ctx = useMemo(() => ({ materiales }), [materiales]);
  const router = useRouter();
  const params = useSearchParams();
  const editarId = params.get("editar");

  const base = useMemo(() => valoresIniciales(piezaLaser, ctx), [ctx]);
  const [comun, setComun] = useState<Valores>(() => {
    const desdeUrl: Valores = {};
    for (const k of CAMPOS_COMUNES) if (params.get(k)) desdeUrl[k] = params.get(k)!;
    return soloComunes(normalizar(piezaLaser, { ...base, ...desdeUrl }, ctx));
  });
  const [piezas, setPiezas] = useState<PiezaLote[]>(() => {
    const fig = params.get("figura");
    const inicial = fig && NUEVA[fig] ? NUEVA[fig] : { figura: "rectangulo", ancho: 300, alto: 200, radioEsquinas: 10 };
    return [{ id: nuevoId(), valores: sinComunes(normalizar(piezaLaser, { ...base, ...inicial, cantidad: 1 }, ctx)) }];
  });
  const [sel, setSel] = useState<string>(() => piezas[0].id);
  const [enCm, setEnCm] = useState(true);
  const [vista, setVista] = useState<"pieza" | "todas" | "3d">("pieza");
  const [editando, setEditando] = useState<LineaCarrito | null>(null);

  // Edición desde el carrito.
  useEffect(() => {
    if (!editarId) return;
    const l = leerCarrito().find((x) => x.id === editarId);
    if (l?.tipo !== "laser-lote" || !l.configuracion?.piezas) return;
    // Carga única desde el almacén externo (localStorage).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditando(l);
    setComun(soloComunes(l.configuracion.valores));
    setPiezas(l.configuracion.piezas.map((p) => ({ id: p.id, valores: p.valores })));
    setSel(l.configuracion.piezas[0].id);
  }, [editarId]);

  const piezaSel = piezas.find((p) => p.id === sel) ?? piezas[0];
  const vSel = piezaSel ? valoresPieza(piezaSel, comun, ctx) : base;
  const geoSel = useMemo(() => geometriaPieza(vSel), [vSel]);
  const geos = useMemo(() => piezas.map((p) => geometriaPieza(valoresPieza(p, comun, ctx))), [piezas, comun, ctx]);
  const { porPieza, generales } = useMemo(() => problemasLote(piezas, comun, ctx), [piezas, comun, ctx]);
  const precio = useMemo(() => precioDeLote(piezas, comun, ctx), [piezas, comun, ctx]);
  const todos = [...generales, ...Object.values(porPieza).flat()];
  const conErrores = hayErrores(todos);
  const revision = todos.filter((p) => p.nivel === "revision");
  const color = colorDe({ ...comun }, ctx);
  const apariencia = { hex: color?.hex ?? "#dff1f7", acabado: color?.acabado ?? "transparente" };
  const unidad = enCm ? "cm" : "mm";

  function cambiarPieza(id: string, k: string, x: ValorParametro) {
    setPiezas((ps) => ps.map((p) => (p.id === id ? { ...p, valores: sinComunes(normalizar(piezaLaser, { ...p.valores, ...comun, [k]: x }, ctx)) } : p)));
  }
  function cambiarComun(k: string, x: ValorParametro) {
    const nuevo = soloComunes(normalizar(piezaLaser, { ...(piezas[0]?.valores ?? base), ...comun, [k]: x }, ctx));
    setComun(nuevo);
    setPiezas((ps) => ps.map((p) => ({ ...p, valores: sinComunes(normalizar(piezaLaser, { ...p.valores, ...nuevo }, ctx)) })));
  }
  function agregar(figura: string) {
    if (piezas.length >= MAX_TIPOS) return toast.error(`Máximo ${MAX_TIPOS} tipos de pieza por lista.`);
    const p = { id: nuevoId(), valores: sinComunes(normalizar(piezaLaser, { ...base, ...NUEVA[figura], cantidad: 1, ...comun }, ctx)) };
    setPiezas((ps) => [...ps, p]);
    setSel(p.id);
    setVista("pieza");
  }
  function duplicar(p: PiezaLote) {
    if (piezas.length >= MAX_TIPOS) return toast.error(`Máximo ${MAX_TIPOS} tipos de pieza por lista.`);
    const n = { id: nuevoId(), valores: { ...p.valores } };
    setPiezas((ps) => [...ps.slice(0, ps.indexOf(p) + 1), n, ...ps.slice(ps.indexOf(p) + 1)]);
    setSel(n.id);
  }
  function quitar(p: PiezaLote) {
    if (piezas.length === 1) return;
    const i = piezas.indexOf(p);
    const resto = piezas.filter((x) => x.id !== p.id);
    setPiezas(resto);
    if (sel === p.id) setSel(resto[Math.max(0, i - 1)].id);
  }
  function cargarEjemplo(e: (typeof EJEMPLOS)[number]) {
    const c = e.comun ? soloComunes(normalizar(piezaLaser, { ...base, ...comun, ...e.comun }, ctx)) : comun;
    const ps = e.piezas.map((v) => ({ id: nuevoId(), valores: sinComunes(normalizar(piezaLaser, { ...base, ...v, ...c }, ctx)) }));
    setComun(c);
    setPiezas(ps);
    setSel(ps[0].id);
    setVista("todas");
  }

  function construirLinea(id: string): LineaCarrito {
    const total = precio.totalPiezas;
    return {
      id,
      tipo: "laser-lote",
      productoId: "corte-laser",
      nombre: `Corte láser · ${piezas.length} tipo${piezas.length > 1 ? "s" : ""} de pieza (${total} pieza${total > 1 ? "s" : ""})`,
      resumen: [
        ...piezas.map((p, i) => `${letra(i)}. ${Number(valoresPieza(p, comun, ctx).cantidad)} × ${nombrePieza(valoresPieza(p, comun, ctx))}`),
        `${materiales.find((m) => m.id === comun.material)?.nombre} ${String(comun.espesor).replace(".", ",")} mm · ${color?.nombre}`,
      ],
      configuracion: aConfiguracionLote(piezas, comun, ctx),
      proceso: "corte-laser",
      cantidad: editando?.cantidad ?? 1,
      precioUnitario: precio.total,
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
    if (conErrores) return;
    if (editando) {
      reemplazarLinea(editando.id, construirLinea(editando.id));
      toast.success("Lista de corte actualizada en el carrito");
      router.push("/carrito");
      return;
    }
    const l = construirLinea(nuevoId());
    agregarLinea(l);
    toast.success("Lista de corte agregada al carrito", {
      description: `${precio.totalPiezas} piezas · ${soles(precio.total)} · precio demo`,
      action: { label: "Ver carrito", onClick: () => router.push("/carrito") },
    });
  }
  function cotizar() {
    if (conErrores) return;
    fijarBorradorCotizacion([construirLinea(nuevoId())]);
    router.push("/cotizacion?origen=configurador");
  }

  const mayor = Math.max(...geos.map((g) => Math.max(g.ancho, g.alto)), 1);

  return (
    <div className="contenedor pt-4 pb-28 lg:pt-8 lg:pb-12">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(380px,1fr)] lg:gap-10">
        {/* ── Visor ── */}
        <div className="sticky top-16 z-20 -mx-4 bg-background sm:mx-0 lg:top-24 lg:self-start">
          <div className="relative overflow-hidden border-b border-border bg-card sm:rounded-2xl sm:border lg:shadow-card">
            <div className="h-[40dvh] min-h-60 sm:h-[48dvh] lg:h-[calc(100dvh-14rem)] lg:max-h-[700px] lg:min-h-[440px]">
              {vista === "pieza" && <VisorPieza geometria={geoSel} material={apariencia} unidad={unidad} className="size-full" />}
              {vista === "3d" && <VisorExtruido geometria={geoSel} espesor={Number(comun.espesor)} material={apariencia} vista="iso" modo="realista" reinicio={0} className="size-full" />}
              {vista === "todas" && (
                <div className="flex size-full flex-wrap content-center items-end justify-center gap-x-6 gap-y-8 overflow-auto bg-[#fbfcfe] p-6 pt-16 reticula">
                  {piezas.map((p, i) => {
                    const g = geos[i];
                    const escala = 200 / mayor;
                    return (
                      <button key={p.id} type="button" onClick={() => { setSel(p.id); setVista("pieza"); }} className="group flex flex-col items-center gap-1.5" title="Ver esta pieza">
                        <MiniPlano geometria={g} color={apariencia.hex} opacidad={0.7} style={{ width: Math.max(g.ancho * escala, 18), height: Math.max(g.alto * escala, 18) }} className="transition-transform group-hover:scale-105" />
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", p.id === sel ? "bg-primary text-white" : "bg-card text-foreground shadow-sm")}>
                          {letra(i)} · ×{Number(p.valores.cantidad)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="absolute inset-x-2 top-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card/90 p-1 shadow-sm backdrop-blur" role="tablist">
                {([
                  ["pieza", Ruler, `Pieza ${letra(Math.max(0, piezas.indexOf(piezaSel)))}`],
                  ["todas", LayoutGrid, `Todas (${piezas.length})`],
                  ["3d", Move3d, "3D"],
                ] as const).map(([id, Icono, etq]) => (
                  <button key={id} type="button" role="tab" aria-selected={vista === id} onClick={() => setVista(id)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium", vista === id ? "bg-primary text-white" : "hover:bg-muted")}>
                    <Icono className="size-3.5" /> {etq}
                  </button>
                ))}
              </div>
              {vista !== "pieza" && vista !== "3d" ? null : (
                <span className="hidden rounded-lg border border-border bg-card/90 px-2 py-1.5 text-xs font-medium shadow-sm backdrop-blur sm:inline">{nombrePieza(vSel, unidad)}</span>
              )}
            </div>
            {vista === "todas" && <p className="absolute bottom-2 left-3 rounded-md bg-card/90 px-2 py-1 text-[11px] text-muted-foreground">Todas las piezas a la misma escala · toca una para editarla</p>}
          </div>
          <p className="mt-2 hidden text-xs text-muted-foreground lg:block">Plano referencial generado a partir de tus medidas. Antes de cortar, el equipo técnico valida la geometría.</p>
        </div>

        {/* ── Lista y parámetros ── */}
        <div className="flex flex-col gap-6">
          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                <Sparkles className="size-3" /> Corte láser a medida
              </span>
              {editando && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-foreground">Editando una lista del carrito</span>}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Piezas a medida</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">Arma tu lista de piezas: distintas figuras, medidas y cantidades, todas en el mismo material. El precio se calcula al instante.</p>
          </header>

          {!editando && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-muted-foreground">Empieza con un ejemplo</p>
              <div className="flex flex-wrap gap-1.5">
                {EJEMPLOS.map((e) => (
                  <button key={e.id} type="button" onClick={() => cargarEjemplo(e)} className="h-8 rounded-full border border-dashed border-primary/40 bg-primary-soft/40 px-3 text-xs font-medium text-primary hover:border-primary hover:bg-primary-soft">
                    {e.etiqueta}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1. Material común */}
          <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-labelledby="t-material">
            <h2 id="t-material" className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
              <span className="grid size-5 place-items-center rounded-full bg-primary-soft font-mono text-[10px] text-primary">1</span> Material para todas las piezas
            </h2>
            <ControlChips etiqueta="Material" valor={String(comun.material)} opciones={materiales.filter((m) => m.laser.compatible).map((m) => ({ valor: m.id, etiqueta: m.nombre, descripcion: m.descripcion }))} alCambiar={(x) => cambiarComun("material", x)} />
            <PanelParametros plantilla={piezaLaser} valores={{ ...(piezaSel?.valores ?? base), ...comun }} ctx={ctx} problemas={[]} alCambiar={cambiarComun} sinTitulos ocultar={piezaLaser.parametros.map((p) => p.id).filter((id) => id !== "espesor" && id !== "color")} />
            <details className="-mt-2 text-xs text-muted-foreground">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 hover:text-foreground">
                <Info className="size-3.5 shrink-0" /> ¿Por qué no aparecen PETG, policarbonato o PVC? · ¿Otro material? Arma otra lista.
              </summary>
              <ul className="mt-2 flex flex-col gap-1 pl-5">
                {materiales.filter((m) => !m.laser.compatible).map((m) => (
                  <li key={m.id}>
                    <b className="font-medium text-foreground">{m.nombre}:</b> {m.laser.nota}
                  </li>
                ))}
                <li>Compatibilidades de demostración: en producción se definen con las máquinas reales.</li>
              </ul>
            </details>
          </section>

          {/* 2. Lista de piezas */}
          <section className="flex flex-col gap-3" aria-labelledby="t-piezas">
            <div className="flex items-center justify-between gap-3">
              <h2 id="t-piezas" className="flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                <span className="grid size-5 place-items-center rounded-full bg-primary-soft font-mono text-[10px] text-primary">2</span> Tus piezas
              </h2>
              <div className="flex rounded-lg border border-border bg-card p-0.5 text-xs" role="radiogroup" aria-label="Unidad de las medidas">
                {(["cm", "mm"] as const).map((u) => (
                  <button key={u} type="button" role="radio" aria-checked={unidad === u} onClick={() => setEnCm(u === "cm")} className={cn("h-7 rounded-md px-2.5 font-medium", unidad === u ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground")}>
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <ol className="flex flex-col gap-2">
              {piezas.map((p, i) => {
                const v = valoresPieza(p, comun, ctx);
                const abierta = p.id === sel;
                const errores = porPieza[p.id]?.filter((x) => x.nivel === "error") ?? [];
                const lp = precio.piezas.find((x) => x.id === p.id);
                return (
                  <li key={p.id} className={cn("overflow-hidden rounded-2xl border bg-card transition-shadow", abierta ? "border-primary shadow-card ring-2 ring-primary/15" : errores.length ? "border-danger/50" : "border-border")}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={abierta}
                      onClick={() => {
                        setSel(p.id);
                        if (vista === "todas") setVista("pieza");
                      }}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSel(p.id))}
                      className="flex cursor-pointer items-center gap-3 p-3"
                    >
                      <span className={cn("grid size-6 shrink-0 place-items-center rounded-full font-mono text-[11px] font-semibold", abierta ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>{letra(i)}</span>
                      <MiniPlano geometria={geos[i]} color={apariencia.hex} className="size-11 shrink-0 rounded-lg bg-muted/50 p-1" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{nombrePieza(v, unidad)}</p>
                        <p className={cn("text-xs", errores.length ? "text-danger" : "text-muted-foreground")}>
                          {errores.length ? (
                            <span className="inline-flex items-center gap-1">
                              <AlertTriangle className="size-3" /> Revisa esta pieza
                            </span>
                          ) : lp ? (
                            `${soles(lp.unitario)} c/u · ${soles(lp.subtotal)}`
                          ) : null}
                        </p>
                      </div>
                      <Paso valor={Number(v.cantidad)} alCambiar={(n) => cambiarPieza(p.id, "cantidad", n)} etiqueta={`pieza ${letra(i)}`} />
                    </div>
                    {abierta && (
                      <div className="border-t border-border bg-background/60 px-4 pt-5 pb-2">
                        <PanelParametros plantilla={piezaLaser} valores={v} ctx={ctx} problemas={porPieza[p.id] ?? []} alCambiar={(k, x) => cambiarPieza(p.id, k, x)} ocultar={[...CAMPOS_COMUNES, "cantidad"]} enCm={enCm} />
                        {(porPieza[p.id] ?? []).filter((x) => !x.parametroId || x.nivel !== "error").map((x, j) => (
                          <p key={j} className={cn("mb-3 flex items-start gap-2 rounded-lg px-3 py-2 text-sm", x.nivel === "error" ? "bg-danger-soft text-danger" : x.nivel === "revision" ? "bg-primary-soft text-primary" : "bg-warning-soft text-warning")}>
                            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {x.mensaje}
                          </p>
                        ))}
                        <div className="flex justify-end gap-1 border-t border-border py-2">
                          <button type="button" onClick={() => duplicar(p)} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-primary hover:bg-primary-soft">
                            <Copy className="size-3.5" /> Duplicar
                          </button>
                          {piezas.length > 1 && (
                            <button type="button" onClick={() => quitar(p)} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground hover:bg-danger-soft hover:text-danger">
                              <Trash2 className="size-3.5" /> Quitar
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary-soft/30 p-3">
              <p className="text-xs font-medium text-primary">+ Agregar otra pieza</p>
              <div className="flex flex-wrap gap-1.5">
                {FIGURAS.map((f) => (
                  <button key={f.valor} type="button" onClick={() => agregar(f.valor)} className="flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pr-3 pl-1 text-xs font-medium hover:border-primary/50">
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

          {/* 3. Resumen */}
          <div id="resumen" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card" aria-live="polite">
            <p className="text-sm font-semibold">Resumen de tu lista</p>
            <ul className="flex flex-col gap-1.5 text-sm">
              {piezas.map((p, i) => {
                const v = valoresPieza(p, comun, ctx);
                const lp = precio.piezas.find((x) => x.id === p.id);
                return (
                  <li key={p.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-muted-foreground">
                      <b className="font-mono font-semibold text-foreground">{letra(i)}</b> · {Number(v.cantidad)} × {nombrePieza(v, unidad)}
                    </span>
                    <span className="shrink-0 tabular-nums">{lp ? soles(lp.subtotal) : "—"}</span>
                  </li>
                );
              })}
              <li className="flex justify-between gap-3 border-t border-border pt-1.5">
                <span className="text-muted-foreground">Preparación de archivo y máquina (una vez)</span>
                <span className="tabular-nums">{soles(precio.preparacion)}</span>
              </li>
              {precio.descuento > 0 && (
                <li className="flex justify-between gap-3 text-success">
                  <span className="flex items-center gap-1">
                    <TrendingDown className="size-3.5" /> Descuento por volumen ({precio.totalPiezas} piezas, −{Math.round(precio.descuentoPct * 100)} %)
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
            <div className="flex items-end justify-between gap-4 border-t border-border pt-4">
              <div>
                <p className="text-xs text-muted-foreground">
                  Total · {precio.totalPiezas} pieza{precio.totalPiezas > 1 ? "s" : ""} · IGV incluido ({soles(precio.igv)})
                </p>
                <p className={cn("text-3xl font-semibold tracking-tight tabular-nums", conErrores && "text-muted-foreground line-through decoration-1")}>{soles(precio.total)}</p>
              </div>
              <SelloDemo className="mb-1.5" />
            </div>
            <p className="text-xs text-muted-foreground" suppressHydrationWarning>
              Corte en {precio.plazoDias} días hábiles · listo aprox. el {fechaEntrega(precio.plazoDias)}
            </p>
            <div className="flex flex-col gap-2">
              <Boton tamano="lg" onClick={revision.length ? cotizar : alCarrito} disabled={conErrores}>
                {revision.length ? <FileQuestion /> : <ShoppingBag />} {revision.length ? "Solicitar cotización" : editando ? "Guardar cambios en el carrito" : "Agregar lista al carrito"}
              </Boton>
              <Boton tamano="lg" variante="secundario" onClick={revision.length ? alCarrito : cotizar} disabled={conErrores}>
                {revision.length ? <ShoppingBag /> : <FileQuestion />} {revision.length ? "Agregar al carrito para cotizar" : "Solicitar cotización formal"}
              </Boton>
              {conErrores && <p className="text-center text-xs text-danger">Hay piezas con medidas por corregir (marcadas en rojo).</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Barra inferior móvil */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 shadow-float backdrop-blur lg:hidden">
        <div className="flex items-center gap-3">
          <a href="#resumen" className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {piezas.length} tipo{piezas.length > 1 ? "s" : ""} · {precio.totalPiezas} piezas <SelloDemo className="px-1 text-[9px]" />
            </span>
            <span className={cn("text-lg leading-tight font-semibold tabular-nums", conErrores && "text-muted-foreground line-through")}>{soles(precio.total)}</span>
          </a>
          <Boton onClick={revision.length ? cotizar : alCarrito} disabled={conErrores} className="h-11">
            {revision.length ? <FileQuestion /> : <ShoppingBag />} {revision.length ? "Cotizar" : editando ? "Guardar" : "Agregar"}
          </Boton>
        </div>
      </div>
    </div>
  );
}
