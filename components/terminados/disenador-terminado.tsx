"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, MessageSquare, LayoutGrid, Box, ChevronLeft, ChevronRight, CircleAlert, FolderOpen, ImagePlus, Info, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import {
  abrirDiseno,
  buscarMisDisenos,
  disenoParaPedido,
  eliminarDiseno,
  renombrarDiseno,
  type DisenoBuscado,
} from "@/app/(app)/disenos/acciones";
import { guardarMiniaturaProducto } from "@/app/(app)/disenos/miniaturas-acciones";
import { lineaDeDiseno } from "@/lib/cad/cotizar";
import { valoresPorDefecto } from "@/lib/cad/esquema";
import type { MaterialesPorCopia } from "@/lib/cad/materiales";
import type { MaterialDiseno, ParametrosCad, PlantillaCad, ResultadoGeneracion } from "@/lib/cad/tipos";
import type { GrupoPlancha } from "@/lib/cortes/catalogo";
import { momentoEnLima } from "@/lib/fecha";
import { money } from "@/lib/formato";
import type { BorradorDiseno } from "@/lib/borradores-editores";
import type { LineaTerminado } from "@/lib/lineas-cotizacion";
import {
  medidasDe,
  textoDeMedidaEstandar,
  type CatalogoTerminados,
  type MedidaEstandar,
  type ProductoEstandar,
} from "@/lib/terminados/catalogo";
import type { Medidas } from "@/lib/terminados/geometria";
import { MEDIDAS_DE_PLANTILLA, medidasAParametrosCad, parametrosCadDe } from "@/lib/terminados/plantilla-cad";
import { cn } from "@/lib/utils";
import { DisenoProvider, useDiseno, type CorteDiseno, type CostosDiseno } from "@/components/disenos/diseno-contexto";
import { useBloqueoDiseno, useCostoDiseno } from "@/components/disenos/panel-costo";
import { BOTON_CABECERA } from "@/components/disenos/estilos";
import { VistaDiseno } from "@/components/disenos/vista-diseno";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type TerminadoDeDiseno = Omit<LineaTerminado, "tipo" | "clave"> & { clave?: string };

/** Lo que llega del servidor para diseñar: las plantillas del motor y los precios de las planchas. */
export interface DatosDiseno {
  plantillas: PlantillaCad[];
  avisoMotor: string | null;
  corte: CorteDiseno;
  costos: CostosDiseno | null;
}

/** Las medidas de una fila del catálogo; en un cilindro, el largo es la altura. */
function medidasDeFila(m: MedidaEstandar, geometria: ProductoEstandar["geometria"]): Medidas {
  const base = medidasDe(m);
  if (geometria === "cilindro" && !base.altura && base.m1) return { diametro: base.diametro, altura: base.m1 };
  return base;
}

/**
 * El producto terminado de `/pedidos/nuevo`, a pantalla completa y con la misma
 * vista de `/disenos`: el menú con el chat a la izquierda y el modelo 3D a la
 * derecha. Lo que se arma queda guardado como diseño (con su chat y versiones)
 * y la línea del pedido se enlaza a su versión vigente.
 *
 * A diferencia de `/disenos`, aquí se elige la cantidad y el precio (el pie), y
 * la pestaña Modelo ofrece los productos del catálogo que tienen modelo 3D.
 */
export function DisenadorTerminado({
  disenoId,
  inicial,
  nuevo,
  datos,
  catalogo,
  terminados,
  linea,
  cliente,
  retomado = null,
  alCambiarBorrador,
  alCerrar,
  alAgregar,
}: {
  disenoId: string;
  /** Lo guardado del diseño, al editar una línea. `null`: uno recién creado. */
  inicial: {
    plantilla: string | null;
    parametros: ParametrosCad;
    material: MaterialDiseno | null;
    materiales?: MaterialesPorCopia;
  } | null;
  /** Si el diseño se creó al abrir: al cancelar, se borra. */
  nuevo: boolean;
  datos: DatosDiseno;
  catalogo: GrupoPlancha[];
  terminados: CatalogoTerminados;
  /** La línea que se edita, si es una edición. */
  linea: LineaTerminado | null;
  cliente?: string | null;
  /** Se retoma de un borrador del formulario: el producto, la cantidad y el precio que tenía. */
  retomado?: Pick<BorradorDiseno, "productoCodigo" | "cantidad" | "precio"> | null;
  /** Lo armado hasta ahora, para el borrador; `null` si no hay nada que perder. */
  alCambiarBorrador?: (borrador: BorradorDiseno | null) => void;
  alCerrar: () => void;
  alAgregar: (terminado: TerminadoDeDiseno) => void;
}) {
  // A pantalla completa sobre la app: la página de atrás no se desplaza.
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  const [productoCodigo, setProductoCodigo] = useState<string | null>(
    retomado ? retomado.productoCodigo : (linea?.productoCodigo ?? null),
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={linea ? "Editar producto terminado" : "Producto terminado"}
      className="bg-background fixed inset-0 z-50 flex flex-col"
    >
      <DisenoProvider
        disenoId={disenoId}
        plantillas={datos.plantillas}
        inicial={inicial ?? { plantilla: null, parametros: {}, material: null }}
        catalogo={catalogo}
        corte={datos.corte}
        costos={datos.costos}
        unidades={linea?.cantidad ?? 1}
      >
        <Contenido
          disenoId={disenoId}
          nuevo={nuevo}
          datos={datos}
          terminados={terminados}
          linea={linea}
          cliente={cliente}
          productoCodigo={productoCodigo}
          setProductoCodigo={setProductoCodigo}
          retomado={retomado}
          alCambiarBorrador={alCambiarBorrador}
          alCerrar={alCerrar}
          alAgregar={alAgregar}
        />
      </DisenoProvider>
    </div>,
    document.body,
  );
}

function Contenido({
  disenoId,
  nuevo,
  datos,
  terminados,
  linea,
  cliente,
  productoCodigo,
  setProductoCodigo,
  retomado,
  alCambiarBorrador,
  alCerrar,
  alAgregar,
}: {
  disenoId: string;
  nuevo: boolean;
  datos: DatosDiseno;
  terminados: CatalogoTerminados;
  linea: LineaTerminado | null;
  cliente?: string | null;
  productoCodigo: string | null;
  setProductoCodigo: (c: string | null) => void;
  retomado: Pick<BorradorDiseno, "productoCodigo" | "cantidad" | "precio"> | null;
  alCambiarBorrador?: (borrador: BorradorDiseno | null) => void;
  alCerrar: () => void;
  alAgregar: (terminado: TerminadoDeDiseno) => void;
}) {
  const { plantilla, plantillas, resultado, versionVigente, material } = useDiseno();
  const [modo, setModo] = useState<"inicio" | "catalogo" | "chat" | "plantilla">(() => {
    if (nuevo && !linea && !retomado) return "inicio";
    try {
      const anterior = localStorage.getItem(`plexi:modo-diseno:${disenoId}`);
      if (anterior === "chat" || anterior === "plantilla") return anterior;
    } catch { /* El almacenamiento del navegador es opcional. */ }
    return productoCodigo ? "plantilla" : "chat";
  });
  useEffect(() => {
    if (modo !== "plantilla" && modo !== "chat") return;
    try {
      localStorage.setItem(`plexi:modo-diseno:${disenoId}`, modo);
    } catch { /* El editor también funciona con el almacenamiento bloqueado. */ }
  }, [disenoId, modo]);
  const [regresoCatalogo, setRegresoCatalogo] = useState<"inicio" | "plantilla">("inicio");
  const [confirmando, setConfirmando] = useState(false);
  /* Cómo abrió: si al volver algo cambió (el modelo, el producto del catálogo,
     una versión guardada desde aquí, la cantidad o el precio), se pregunta antes. */
  const [alAbrir] = useState(() => ({ plantilla, versionVigente, productoCodigo, material: JSON.stringify(material) }));
  const [pieCambiado, setPieCambiado] = useState(false);
  /** La cantidad y el precio del pie, tal como se escriben: para el borrador. */
  const [pie, setPie] = useState<{ cantidad: string; precio: string } | null>(null);
  const cambiado =
    // Lo retomado de un borrador ya es trabajo hecho: cerrar pregunta antes.
    !!retomado ||
    pieCambiado ||
    plantilla !== alAbrir.plantilla ||
    versionVigente !== alAbrir.versionVigente ||
    productoCodigo !== alAbrir.productoCodigo ||
    JSON.stringify(material) !== alAbrir.material;

  // El producto del catálogo vale mientras el diseño siga en su plantilla (el chat puede cambiarla).
  // Si se llegó al modelo por el chat, el producto es el primero del catálogo con esa plantilla:
  // de él salen el nombre y el factor del precio sugerido.
  const producto =
    terminados.productos.find((p) => p.codigo === productoCodigo && p.plantillaCad === plantilla) ??
    (plantilla ? (terminados.productos.find((p) => p.activo && p.plantillaCad === plantilla) ?? null) : null);
  const nombre = producto?.nombre ?? plantillas.find((p) => p.codigo === plantilla)?.nombre ?? linea?.nombre ?? null;

  /* Lo mismo que se perdería al cancelar es lo que se lleva el borrador del formulario.
     El diseño en sí ya se guarda solo: aquí van cuál es, el producto y el pie. */
  const porPerder = cambiado || (nuevo && !!resultado);
  // Hasta que el pie diga su cantidad y precio no se informa nada (ni que no hay nada).
  const enBorrador = !pie ? undefined : porPerder ? JSON.stringify([productoCodigo, pie.cantidad, pie.precio]) : null;
  const reportar = useRef(alCambiarBorrador);
  useEffect(() => {
    reportar.current = alCambiarBorrador;
  });
  const clave = linea?.clave ?? null;
  useEffect(() => {
    if (enBorrador === undefined) return;
    if (enBorrador === null) return reportar.current?.(null);
    const [codigo, cantidad, precio] = JSON.parse(enBorrador) as [string | null, string, string];
    reportar.current?.({ tipo: "diseno", disenoId, nuevo, clave, productoCodigo: codigo, cantidad, precio });
  }, [enBorrador, disenoId, nuevo, clave]);

  /** Cancelar: un diseño recién creado se borra; si ya se eligió o cambió algo, se pregunta antes. */
  const cancelar = () => {
    if (porPerder) return setConfirmando(true);
    descartar();
  };
  const descartar = () => {
    if (nuevo) void eliminarDiseno(disenoId).catch(() => {});
    alCerrar();
  };

  return (
    <>
      {modo === "inicio" || modo === "catalogo" ? (
        <main className="bg-background flex h-dvh flex-col">
          <header className="bg-header text-header-foreground flex min-h-11 items-center gap-3 px-3">
            <Button variant="ghost" size="sm" className={BOTON_CABECERA} onClick={modo === "catalogo" ? () => setModo(regresoCatalogo) : cancelar}>
              <ArrowLeft />{modo === "catalogo" ? "Volver" : "Volver al pedido"}
            </Button>
            <strong className="text-sm">Producto terminado</strong>
          </header>
          <div className="flex-1 overflow-auto">
            <div className={cn("mx-auto w-full px-5 py-10 sm:px-8", modo === "inicio" ? "max-w-4xl sm:pt-[14vh]" : "max-w-6xl")}>
              <h1 className="mb-7 text-3xl font-semibold tracking-tight">{modo === "inicio" ? "¿Cómo quieres empezar?" : "Elige una plantilla"}</h1>
              {modo === "inicio" ? <div className="grid gap-4 sm:grid-cols-2">
                {([
                  ["chat", MessageSquare, "Diseño personalizado", "Describe en el chat la pieza o el producto que necesitas."],
                  ["catalogo", LayoutGrid, "Plantilla", "Explora los modelos por categoría y ajusta sus medidas."],
                ] as const).map(([destino, Icono, titulo, detalle]) => (
                  <button key={destino} type="button" onClick={() => setModo(destino)} className="group bg-card hover:border-primary focus-visible:ring-primary relative flex flex-col items-start rounded-2xl border p-6 text-left shadow-sm transition-colors focus-visible:ring-2 sm:p-8">
                    <Icono className="text-primary bg-primary/10 mb-7 size-12 rounded-xl p-3" />
                    <span className="text-xl font-semibold">{titulo}</span>
                    <span className="text-muted-foreground mt-2 text-sm">{detalle}</span>
                    <ArrowRight className="text-primary absolute top-7 right-7 size-5 transition-transform group-hover:translate-x-1" />
                  </button>
                ))}
              </div> : <ModeloCatalogo disenoId={disenoId} terminados={terminados} productoCodigo={productoCodigo}
                alElegir={(codigo) => { setProductoCodigo(codigo); setModo("plantilla"); }} />}
            </div>
          </div>
        </main>
      ) : <VistaDiseno
        modo={modo}
        medidas={modo === "plantilla" && producto && <MedidasProducto producto={producto} />}
        disenoId={disenoId}
        nombreModelo={nombre}
        avisoMotor={datos.avisoMotor}
        sinAgregarACotizacion
        className="h-dvh md:h-dvh"
        volver={
          <Button variant="ghost" size="sm" className={BOTON_CABECERA} onClick={cancelar}>
            <ArrowLeft />
            <span className="hidden sm:inline">Volver al pedido</span>
          </Button>
        }
        titulo={
          <>
            {linea ? "Editar producto terminado" : "Producto terminado"}
            {/* El separador se sigue leyendo: el título accesible es "Producto terminado · nombre". */}
            {nombre && <span className="sr-only"> · </span>}
            {nombre && (
              <span className="ml-2 rounded-full bg-white/15 px-2 py-0.5 text-xs font-medium">
                {nombre}
              </span>
            )}
          </>
        }
        extra={<>
          {modo === "plantilla" && (
            <Button size="sm" variant="ghost" className={BOTON_CABECERA} onClick={() => {
              setRegresoCatalogo("plantilla");
              setModo("catalogo");
            }}>
              <LayoutGrid /> Cambiar modelo
            </Button>
          )}
          {cliente && (
            <span className="text-header-foreground/85 hidden max-w-64 truncate rounded-full border border-white/30 px-2.5 py-0.5 text-xs md:inline">
              Pedido de {cliente}
            </span>
          )}
        </>}
        pie={
          <PieTerminado
            disenoId={disenoId}
            nuevo={nuevo}
            linea={linea}
            producto={producto}
            factor={terminados.tipos.find((t) => t.codigo === producto?.tipo)?.factor ?? 1}
            nombre={nombre}
            inicial={pie ?? retomado}
            alCancelar={cancelar}
            alAgregar={alAgregar}
            alCambiar={setPieCambiado}
            alEscribir={setPie}
          />
        }
      />}

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{nuevo ? "¿Descartar este producto?" : "¿Descartar los cambios?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {nuevo
                ? "No se agrega al pedido y se borra el diseño con su conversación."
                : "La línea del pedido se queda como estaba: la cantidad, el precio y el modelo que cambiaste no se aplican."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Seguir diseñando</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={descartar}>
              Descartar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Pestaña Modelo del pedido: los productos del catálogo que el motor dibuja
 * (los demás no se ofrecen), por tipo, con sus medidas estándar.
 */
/** El valor del selector de tipo que abre los diseños guardados. */
const MIS_DISENOS = "__mis-disenos__";

async function fotoModelo(plantilla: string, parametros: ParametrosCad, signal?: AbortSignal) {
  const r = await fetch("/api/cad/generar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plantilla, parametros }),
    signal,
  });
  if (!r.ok) throw new Error(`El motor respondió ${r.status}.`);
  const resultado = (await r.json()) as ResultadoGeneracion;
  const { renderizarMiniatura } = await import("@/lib/cad/miniatura");
  return renderizarMiniatura(resultado.glb_base64);
}

function ModeloCatalogo({
  disenoId,
  terminados,
  productoCodigo,
  alElegir,
}: {
  disenoId: string;
  terminados: CatalogoTerminados;
  productoCodigo: string | null;
  alElegir: (codigo: string | null) => void;
}) {
  const { plantillas, plantilla, aplicar, cargando, grupo } = useDiseno();

  const conModelo = useMemo(() => {
    const codigos = new Set(plantillas.map((p) => p.codigo));
    return terminados.productos.filter((p) => p.activo && p.plantillaCad && codigos.has(p.plantillaCad));
  }, [terminados, plantillas]);
  const tipos = terminados.tipos.filter((t) => conModelo.some((p) => p.tipo === t.codigo));

  const elegido = conModelo.find((p) => p.codigo === productoCodigo) ?? null;
  const [tipo, setTipo] = useState<string>(elegido?.tipo ?? tipos[0]?.codigo ?? MIS_DISENOS);
  const opciones = [
    ...tipos.map((t) => ({ valor: t.codigo, nombre: t.nombre })),
    { valor: MIS_DISENOS, nombre: "Mis diseños" },
  ];
  const delTipo = conModelo.filter((p) => p.tipo === tipo);

  const esquemaDe = (codigo: string) => plantillas.find((p) => p.codigo === codigo)?.esquema;

  /** Los parámetros del producto en su primera medida estándar: con los que abre y con los que se fotografía. */
  const parametrosIniciales = (p: ProductoEstandar & { plantillaCad: string }): ParametrosCad => {
    const primera = p.medidas[0];
    const params = parametrosCadDe(p, primera ? medidasDeFila(primera, p.geometria) : {}, {
      espesorMm: grupo?.espesorMm,
    });
    return { ...valoresPorDefecto(esquemaDe(p.plantillaCad)), ...params };
  };

  const elegirProducto = (p: ProductoEstandar) => {
    if (!p.plantillaCad) return;
    alElegir(p.codigo);
    void aplicar(p.plantillaCad, parametrosIniciales({ ...p, plantillaCad: p.plantillaCad }));
  };

  // Las fotos que se van sacando aquí, por código, para verlas sin recargar.
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const fotoDe = (p: ProductoEstandar) => fotos[p.codigo] ?? p.miniatura;
  const [previas, setPrevias] = useState<Record<string, string>>({});
  const pendientesVisibles = JSON.stringify(delTipo.flatMap(p =>
    !fotoDe(p) && p.plantillaCad ? [{
      codigo: p.codigo, plantilla: p.plantillaCad, parametros: parametrosIniciales({ ...p, plantillaCad: p.plantillaCad }),
    }] : [],
  ));
  useEffect(() => {
    const abortar = new AbortController();
    const urls: string[] = [];
    const pendientes = JSON.parse(pendientesVisibles) as { codigo: string; plantilla: string; parametros: ParametrosCad }[];
    async function cargar() {
      setPrevias({});
      for (const p of pendientes) {
        try {
          const blob = await fotoModelo(p.plantilla, p.parametros, abortar.signal);
          if (abortar.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          setPrevias(anteriores => ({ ...anteriores, [p.codigo]: url }));
        } catch {
          if (abortar.signal.aborted) return;
        }
      }
    }
    void cargar();
    return () => {
      abortar.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [pendientesVisibles]);
  const sinFoto = conModelo.filter((p) => !fotoDe(p));
  const [fotografiando, setFotografiando] = useState<{ hechas: number; total: number } | null>(null);

  /**
   * Saca la foto de cada producto que no tiene: lo genera con el motor en su
   * primera medida estándar (sin tocar el diseño abierto) y guarda el PNG. Uno
   * por uno, para no saturar el motor.
   */
  const generarFotos = async () => {
    const pendientes = sinFoto;
    setFotografiando({ hechas: 0, total: pendientes.length });
    let fallidas = 0;
    for (const [i, p] of pendientes.entries()) {
      try {
        const plantillaCad = p.plantillaCad!;
        const blob = await fotoModelo(plantillaCad, parametrosIniciales({ ...p, plantillaCad }));
        const form = new FormData();
        form.set("codigo", p.codigo);
        form.set("archivo", blob, "miniatura.png");
        const url = await guardarMiniaturaProducto(form);
        setFotos((f) => ({ ...f, [p.codigo]: url }));
      } catch (e) {
        fallidas++;
        console.error(`[terminados] miniatura de ${p.codigo}`, e);
      }
      setFotografiando({ hechas: i + 1, total: pendientes.length });
    }
    setFotografiando(null);
    if (fallidas > 0) toast.error(`No se pudo sacar la foto de ${fallidas} producto${fallidas === 1 ? "" : "s"}.`);
    else toast.success("Miniaturas listas.");
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-muted-foreground min-w-0 flex-1 text-sm">
          Selecciona una categoría para ver sus modelos.
        </p>
        {tipo !== MIS_DISENOS && (sinFoto.length > 0 || fotografiando) && (
          <Button type="button" variant="outline" size="sm" onClick={generarFotos} disabled={fotografiando !== null}>
            {fotografiando ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}
            {fotografiando
              ? `Generando miniaturas ${fotografiando.hechas}/${fotografiando.total}`
              : `Generar miniaturas (${sinFoto.length})`}
          </Button>
        )}
      </div>

      {/* En celular, un desplegable; desde sm, botones del mismo ancho que llenan la fila. */}
      <Select value={tipo} onValueChange={(v) => v && setTipo(v)}>
        <SelectTrigger className="h-9 w-full sm:hidden" aria-label="Tipo">
          <SelectValue>{opciones.find((o) => o.valor === tipo)?.nombre}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {opciones.map((o) => (
            <SelectItem key={o.valor} value={o.valor}>
              {o.nombre}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div
        role="group"
        aria-label="Tipo"
        className="hidden grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-1.5 sm:grid"
      >
        {opciones.map((o) => (
          <button
            key={o.valor}
            type="button"
            aria-pressed={o.valor === tipo}
            onClick={() => setTipo(o.valor)}
            className={cn(
              "flex h-9 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm transition-colors",
              o.valor === tipo ? "bg-primary border-primary text-primary-foreground font-medium" : "bg-card hover:bg-muted",
            )}
          >
            {o.valor === MIS_DISENOS && <FolderOpen className="size-4 shrink-0" aria-hidden />}
            <span className="truncate">{o.nombre}</span>
          </button>
        ))}
      </div>

      {tipo === MIS_DISENOS ? (
        <MisDisenos disenoId={disenoId} alElegir={() => alElegir(null)} />
      ) : conModelo.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Ningún producto del catálogo tiene modelo 3D todavía. Descríbelo en el chat: el asistente elige la plantilla.
        </p>
      ) : (
        <>
          <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Modelos">
            {delTipo.map((p) => {
              const actual = p.codigo === elegido?.codigo && p.plantillaCad === plantilla;
              return (
                <li key={p.codigo}>
                  <button
                    type="button"
                    disabled={cargando}
                    aria-pressed={actual}
                    onClick={() => elegirProducto(p)}
                    className={cn(
                      "bg-card hover:border-primary/40 focus-visible:ring-ring flex h-full w-full flex-col overflow-hidden rounded-xl border text-left transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60",
                      actual && "border-primary ring-primary/20 ring-2",
                    )}
                  >
                    <span className="from-muted/40 to-muted grid h-44 w-full place-items-center overflow-hidden bg-gradient-to-b">
                      {(fotoDe(p) || previas[p.codigo]) ? (
                        // eslint-disable-next-line @next/next/no-img-element -- PNG chico ya del tamaño justo; no pasa por el optimizador.
                        <img src={fotoDe(p) || previas[p.codigo]} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
                      ) : (
                        <Box className={cn("size-8", actual ? "text-primary" : "text-muted-foreground/70")} aria-hidden />
                      )}
                    </span>
                    <span className="px-3 py-2">
                      <span className="block text-sm font-medium">{p.nombre}</span>
                      <span className="text-muted-foreground block font-mono text-xs">{p.codigo}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** "300 × 200 × 150 mm": las medidas principales de la plantilla, si las tiene. */
function MedidasProducto({ producto: elegido }: { producto: ProductoEstandar }) {
  const { aplicar, plantilla, parametros, cargando, plantillas } = useDiseno();
  const esquemaDe = (codigo: string) => plantillas.find(p => p.codigo === codigo)?.esquema;
  const elegirMedida = (p: ProductoEstandar, m: MedidaEstandar) => {
    if (!p.plantillaCad) return;
    const base = plantilla === p.plantillaCad ? parametros : valoresPorDefecto(esquemaDe(p.plantillaCad));
    void aplicar(p.plantillaCad, { ...base, ...medidasAParametrosCad(p.plantillaCad, medidasDeFila(m, p.geometria)) });
  };

  /** La medida estándar que coincide con los parámetros vigentes, si alguna. */
  const medidaActual = (p: ProductoEstandar) =>
    p.plantillaCad === plantilla
      ? p.medidas.find((m) => {
          const esperado = medidasAParametrosCad(p.plantillaCad!, medidasDeFila(m, p.geometria));
          const claves = Object.keys(esperado);
          return claves.length > 0 && claves.every((k) => Number(parametros[k]) === esperado[k]);
        })?.id
      : undefined;

  return <div className="mb-4">
          {elegido && elegido.plantillaCad === plantilla && elegido.medidas.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium">Medida estándar</p>
              <div className="flex flex-wrap gap-1.5">
                {elegido.medidas.map((m) => {
                  const on = medidaActual(elegido) === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={cargando}
                      aria-pressed={on}
                      onClick={() => elegirMedida(elegido, m)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-sm tabular-nums transition-colors disabled:opacity-60",
                        on ? "bg-primary border-primary text-primary-foreground font-medium" : "bg-card hover:bg-muted",
                      )}
                    >
                      {textoDeMedidaEstandar(m)}
                    </button>
                  );
                })}
              </div>
              <p className="text-muted-foreground mt-1.5 text-xs">También puedes introducir tus propias medidas.</p>
            </div>
          )}
  </div>;
}

function resumenMedidas(plantilla: string, parametros: ParametrosCad): string | null {
  const valores = Object.values(MEDIDAS_DE_PLANTILLA[plantilla] ?? {})
    .map((n) => (n ? parametros[n] : undefined))
    .filter((v): v is number => typeof v === "number");
  return valores.length > 0 ? `${valores.join(" × ")} mm` : null;
}

/**
 * Los diseños guardados, para partir de uno: se copian su plantilla, sus
 * medidas y su material al diseño del pedido. El original no se toca.
 */
function MisDisenos({ disenoId, alElegir }: { disenoId: string; alElegir: () => void }) {
  const { plantillas, aplicar, mostrarMaterial, cargando } = useDiseno();
  const [texto, setTexto] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  // Lo último que llegó, con la consulta que lo pidió: si ya no es la vigente, se está leyendo.
  const [datos, setDatos] = useState<{
    clave: string;
    disenos: DisenoBuscado[];
    total: number;
    paginas: number;
  } | null>(null);
  const [elegido, setElegido] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const pedido = useRef(0);
  const clave = `${pagina}|${busqueda}`;
  const leyendo = datos?.clave !== clave;

  // La búsqueda espera a que se deje de escribir; una nueva vuelve a la primera página.
  useEffect(() => {
    const t = setTimeout(() => {
      setBusqueda(texto.trim());
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [texto]);

  useEffect(() => {
    // Solo vale la última respuesta: las anteriores llegan tarde y se ignoran.
    const este = ++pedido.current;
    const consulta = `${pagina}|${busqueda}`;
    buscarMisDisenos({ texto: busqueda, pagina, excluir: disenoId })
      .then((r) => {
        if (este === pedido.current) setDatos({ ...r, clave: consulta });
      })
      .catch((e) => {
        if (este !== pedido.current) return;
        toast.error(e instanceof Error ? e.message : "No se pudieron leer tus diseños.");
        // Sin esto quedaría "leyendo" para siempre: se deja lo anterior como vigente.
        setDatos((d) => (d ? { ...d, clave: consulta } : { clave: consulta, disenos: [], total: 0, paginas: 1 }));
      });
  }, [busqueda, pagina, disenoId]);

  const usar = async (d: DisenoBuscado) => {
    if (cargando || abriendo) return;
    setAbriendo(d.id);
    try {
      const base = await abrirDiseno(d.id);
      if (!base.plantilla) throw new Error("Ese diseño no tiene modelo todavía.");
      // El material primero, sin guardar: `aplicar` guarda la versión nueva con él.
      mostrarMaterial(base.material, base.materiales);
      alElegir();
      await aplicar(base.plantilla, base.parametros);
      setElegido(d.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo usar ese diseño.");
    } finally {
      setAbriendo(null);
    }
  };

  const nombrePlantilla = (codigo: string) => plantillas.find((p) => p.codigo === codigo)?.nombre ?? codigo;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
          aria-hidden
        />
        <Input
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar por nombre o medidas (200x150)"
          aria-label="Buscar en mis diseños"
          maxLength={80}
          className="h-8 pl-8 text-sm"
        />
      </div>

      {datos === null ? (
        <div className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando tus diseños…
        </div>
      ) : datos.disenos.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          {busqueda ? "No hay diseños que coincidan." : "Todavía no tienes diseños guardados con modelo."}
        </p>
      ) : (
        <ul
          className={cn("grid gap-2 transition-opacity sm:grid-cols-2", leyendo && "opacity-60")}
          aria-label="Mis diseños"
          aria-busy={leyendo}
        >
          {datos.disenos.map((d) => {
            const medidas = resumenMedidas(d.plantilla, d.parametros);
            const actual = elegido === d.id;
            return (
              <li key={d.id}>
                <button
                  type="button"
                  disabled={cargando || !!abriendo}
                  aria-pressed={actual}
                  onClick={() => void usar(d)}
                  className={cn(
                    "bg-card hover:border-primary/40 focus-visible:ring-ring flex h-full w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60",
                    actual && "border-primary ring-primary/20 ring-2",
                  )}
                >
                  {abriendo === d.id ? (
                    <Loader2 className="text-primary mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
                  ) : (
                    <Box
                      className={cn("mt-0.5 size-4 shrink-0", actual ? "text-primary" : "text-muted-foreground/70")}
                      aria-hidden
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{d.nombre}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {nombrePlantilla(d.plantilla)}
                      {medidas && <span className="tabular-nums"> · {medidas}</span>}
                    </span>
                    <span className="text-muted-foreground/80 block truncate text-xs">
                      {momentoEnLima(d.actualizadoEn)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {datos && datos.paginas > 1 && (
        <nav aria-label="Páginas" className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagina <= 1 || leyendo}
            onClick={() => setPagina((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft /> Anterior
          </Button>
          <span className="text-muted-foreground text-xs tabular-nums">
            Página {pagina} de {datos.paginas} · {datos.total} diseños
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagina >= datos.paginas || leyendo}
            onClick={() => setPagina((p) => Math.min(datos.paginas, p + 1))}
          >
            Siguiente <ChevronRight />
          </Button>
        </nav>
      )}
    </div>
  );
}

/** El pie del pedido: cuántas, a cuánto, y agregar. */
function PieTerminado({
  disenoId,
  nuevo,
  linea,
  producto,
  factor,
  nombre,
  inicial,
  alCancelar,
  alAgregar,
  alCambiar,
  alEscribir,
}: {
  disenoId: string;
  nuevo: boolean;
  linea: LineaTerminado | null;
  producto: ProductoEstandar | null;
  factor: number;
  nombre: string | null;
  /** La cantidad y el precio retomados de un borrador. */
  inicial: { cantidad: string; precio: string } | null;
  alCancelar: () => void;
  alAgregar: (terminado: TerminadoDeDiseno) => void;
  /** Si la cantidad o el precio ya no son los de la apertura. */
  alCambiar: (cambiado: boolean) => void;
  /** La cantidad y el precio tal como se escriben. */
  alEscribir: (pie: { cantidad: string; precio: string }) => void;
}) {
  const { cargando, esperarGuardado, catalogo, setUnidades } = useDiseno();
  const costo = useCostoDiseno();
  const bloqueo = useBloqueoDiseno();
  const [alAbrir] = useState({
    cantidad: linea ? String(linea.cantidad) : "1",
    precio: linea ? String(linea.precioUnitario) : "",
  });
  const [cantidad, setCantidad] = useState(inicial?.cantidad ?? alAbrir.cantidad);
  const [precio, setPrecio] = useState(inicial?.precio ?? alAbrir.precio);
  const [agregando, setAgregando] = useState(false);
  const pieCambiado = cantidad !== alAbrir.cantidad || precio !== alAbrir.precio;
  useEffect(() => alCambiar(pieCambiado), [pieCambiado, alCambiar]);
  useEffect(() => alEscribir({ cantidad, precio }), [cantidad, precio, alEscribir]);

  const unidades = Math.floor(Number(cantidad) || 0);
  // Planchas, DXF y costo se acomodan para el lote: un poco después de teclear,
  // para no reacomodar en cada dígito.
  useEffect(() => {
    if (unidades < 1) return;
    const t = setTimeout(() => setUnidades(unidades), 300);
    return () => clearTimeout(t);
  }, [unidades, setUnidades]);
  // El costo/u es el del lote repartido; mientras se acomoda, el que hay.
  const costoUnidad = costo ? costo.porUnidad : null;
  const sugerido = costoUnidad !== null ? Math.round(costoUnidad * (factor > 0 ? factor : 1) * 100) / 100 : null;
  const precioFinal = precio.trim() === "" ? sugerido : Number(precio.replace(",", "."));
  const precioValido = precioFinal !== null && Number.isFinite(precioFinal) && precioFinal >= 0;
  const margen =
    precioValido && costoUnidad !== null && precioFinal! > 0 ? (precioFinal! - costoUnidad) / precioFinal! : null;
  const subtotal = precioValido ? Math.round(unidades * precioFinal! * 100) / 100 : 0;

  const falta =
    bloqueo ??
    (unidades < 1 ? "Escribe la cantidad." : !precioValido ? (precio.trim() ? "El precio no es válido." : "Escribe el precio.") : null);

  const agregar = async () => {
    if (falta || agregando) return;
    setAgregando(true);
    try {
      // La versión que se enlaza es la vigente: primero que termine de guardarse.
      await esperarGuardado();
      const r = await disenoParaPedido(disenoId);
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const titulo = (nombre ?? r.diseno.nombre).trim() || "Producto terminado";
      // Un diseño recién creado se llama "Diseño sin nombre": que en /disenos se reconozca.
      if (nuevo) void renombrarDiseno(disenoId, titulo).catch(() => {});
      const grupo = catalogo.find((g) => g.id === r.diseno.grupo?.id) ?? r.diseno.grupo;
      const base = lineaDeDiseno(
        { ...r.diseno, grupo },
        { cantidad: unidades, precioUnitario: precioFinal, nombre: titulo, tipoCodigo: producto?.tipo ?? null },
      );
      alAgregar({
        ...base,
        clave: linea?.clave,
        // Las notas de la línea, si ya tenía; si no, las del diseño (otras planchas).
        notas: linea?.notas || base.notas,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo agregar el producto.");
    } finally {
      setAgregando(false);
    }
  };

  const celda = "flex flex-col gap-1";
  const etiqueta = "text-muted-foreground flex h-4 items-center gap-1 text-xs leading-4 font-medium";

  // Una sola fila, blanca. El pie solo ocupa la columna izquierda, así que lo que
  // se esconde o baja de línea depende de su propio ancho, no del de la ventana.
  return (
    <div className="@container">
      <div className="flex flex-col gap-2 px-4 py-3">
        {falta && (
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs" role="status">
            <CircleAlert className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{falta}</span>
          </p>
        )}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className={celda}>
            <label htmlFor="terminado-cantidad" className={etiqueta}>
              Cantidad <span className="text-destructive">*</span>
            </label>
            <div className="border-input focus-within:border-ring focus-within:ring-ring/50 flex h-9 items-center overflow-hidden rounded-lg border focus-within:ring-3">
              <button
                type="button"
                aria-label="Una menos"
                className="text-muted-foreground hover:bg-muted h-full w-8"
                onClick={() => setCantidad(String(Math.max(1, unidades - 1)))}
              >
                −
              </button>
              <input
                id="terminado-cantidad"
                inputMode="numeric"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))}
                className="w-10 bg-transparent text-center text-sm font-medium tabular-nums outline-none"
              />
              <button
                type="button"
                aria-label="Una más"
                className="text-muted-foreground hover:bg-muted h-full w-8"
                onClick={() => setCantidad(String(unidades + 1))}
              >
                +
              </button>
            </div>
          </div>
          <div className={celda}>
            <label htmlFor="terminado-precio" className={etiqueta}>
              Precio unitario
              {sugerido !== null && (
                <Info className="size-3" aria-label={`Sugerido: costo × ${factor}`}>
                  <title>{`Sugerido: ${money(sugerido)} (costo × ${factor})`}</title>
                </Info>
              )}
            </label>
            <Input
              id="terminado-precio"
              inputMode="decimal"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
              placeholder={sugerido !== null ? String(sugerido) : "0.00"}
              className={cn(
                "h-9 w-28 tabular-nums",
                precio.trim() && !precioValido && "border-destructive ring-destructive/40 ring-2",
              )}
            />
          </div>
          <div className={cn(celda, "hidden @md:flex")} title="Material y corte láser de una unidad.">
            <span className={etiqueta}>Costo/u</span>
            <span className="text-muted-foreground flex h-9 items-center text-sm tabular-nums" data-testid="costo-unidad">
              {costoUnidad !== null ? money(costoUnidad) : "—"}
            </span>
          </div>
          <div className={cn(celda, "hidden @md:flex")} title="Lo que queda del precio después del costo.">
            <span className={etiqueta}>Margen</span>
            <span
              className={cn(
                "flex h-9 items-center text-sm font-medium tabular-nums",
                margen === null
                  ? "text-muted-foreground font-normal"
                  : margen < 0
                    ? "text-destructive"
                    : "text-st-entregado",
              )}
              data-testid="margen-terminado"
            >
              {margen === null ? "—" : `${Math.round(margen * 100)}%`}
            </span>
          </div>
          <div className={cn(celda, "ml-auto items-end")}>
            <span className={etiqueta}>Subtotal</span>
            <span className="flex h-9 items-center text-xl font-semibold tabular-nums" data-testid="subtotal-terminado">
              {money(subtotal)}
            </span>
          </div>
          {/* Con poco ancho, los botones bajan a su propia fila y se reparten el espacio. */}
          <div className="flex basis-full gap-2 @3xl:basis-auto">
            <Button type="button" variant="outline" size="lg" onClick={alCancelar} className="h-9 flex-1 @3xl:flex-none">
              Cancelar
            </Button>
            <Button
              type="button"
              size="lg"
              onClick={() => void agregar()}
              disabled={!!falta || agregando || cargando}
              className="h-9 flex-1 font-semibold @3xl:flex-none"
            >
              {agregando && <Loader2 className="animate-spin" aria-hidden />}
              {linea ? "Guardar cambios" : "Agregar al pedido"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
