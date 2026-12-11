"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  Tv,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useStore } from "@/lib/store";
import { hoy } from "@/lib/fecha";
import {
  ALCANCES,
  ESTADOS,
  FILTRO_CLASE_ITEM,
  ORDEN_ESTADOS,
  alcanceDe,
  esTerminal,
  fechaCierreDe,
  rutaAlcance,
  sumarDias,
  type Alcance,
  type ClaseItem,
  type Estado,
} from "@/lib/dominio";
import { camposBuscables, coincide } from "@/lib/busqueda";
import { porUrgencia } from "@/lib/formato";
import { BARRA_ESTADO } from "@/components/estado-badge";
import { useEstadoVistaPedidos, VISTA_PEDIDOS_INICIAL, type RangoPedidos } from "@/components/estado-vista-pedidos";
import { PedidoCard } from "@/components/pedido-card";
import { PedidosKanban } from "@/components/pedidos-kanban";
import { PedidosTabla } from "@/components/pedidos-tabla";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** El rango solo recorta los cerrados, por su fecha de cierre: un activo pasa siempre. */
const RANGOS: Record<RangoPedidos, string> = {
  "7": "Cerrados: 7 días",
  "30": "Cerrados: 30 días",
  "90": "Cerrados: 90 días",
  todo: "Cerrados: todos",
};

/** Pedidos por página en la lista. Los cerrados, al fondo, caen en las últimas. */
const POR_PAGINA = 50;

/**
 * La única vista de pedidos. El alcance (Todos, Míos, Taller, Tienda, Logística)
 * vive en `?ver=` para que una recarga o un enlace compartido abran lo mismo; se
 * escribe con `replaceState`, que Next sincroniza con `useSearchParams` sin ir al
 * servidor.
 *
 * Los cerrados no tienen vista propia: van mezclados, al final del orden.
 */
/** `borradores`: los pedidos a medio llenar de quien mira, arriba de todo. */
export function VistaPedidos({ borradores }: { borradores?: React.ReactNode } = {}) {
  const { pedidos, permisos, trabajadores } = useStore();
  const params = useSearchParams();
  const alcance = alcanceDe(permisos, params.get("ver"));
  const desde = alcance === permisos.alcances[0] ? undefined : alcance;
  const [vista, setVista] = useEstadoVistaPedidos();
  const { modo, q, estado, clase, responsable, rango, pagina } = vista;
  const [mostrarFiltros, setMostrarFiltros] = useState(false);

  const actualizarFiltros = (cambios: Partial<Omit<typeof vista, "pagina">>) =>
    setVista((actual) => ({ ...actual, ...cambios, pagina: 1 }));

  const elegirAlcance = (a: Alcance) => {
    if (a === alcance) return;
    actualizarFiltros({});
    window.history.replaceState(null, "", rutaAlcance(permisos, a));
  };

  const config = ALCANCES[alcance];

  /** Lo que le toca al rol, sin filtro de alcance: de aquí salen los contadores. */
  const delRol = useMemo(() => pedidos.filter(permisos.base), [pedidos, permisos]);

  const activosPorAlcance = useMemo(() => {
    const m = new Map<Alcance, number>();
    for (const a of permisos.alcances) {
      m.set(a, delRol.filter((p) => !esTerminal(p.estado) && ALCANCES[a].filtro(p)).length);
    }
    return m;
  }, [delRol, permisos.alcances]);

  const base = useMemo(() => delRol.filter(config.filtro), [delRol, config]);

  const filtrados = useMemo(() => {
    const desde = rango === "todo" ? null : sumarDias(hoy(), -Number(rango));
    return base
      .filter((p) => {
        if (estado !== "todos" && p.estado !== estado) return false;
        if (clase !== "todos" && !p.items.some((i) => i.clase === clase)) return false;
        if (responsable !== "todos") {
          if (responsable === "sin" ? p.responsable !== null : p.responsable !== responsable)
            return false;
        }
        if (desde && esTerminal(p.estado)) {
          const cierre = fechaCierreDe(p);
          if (!cierre || cierre < desde) return false;
        }
        if (!coincide(camposBuscables(p, permisos), q)) return false;
        return true;
      })
      .sort(porUrgencia);
  }, [base, estado, clase, responsable, q, rango, permisos]);

  const conteos = useMemo(() => {
    const m = new Map<Estado, number>();
    for (const p of base) m.set(p.estado, (m.get(p.estado) ?? 0) + 1);
    return m;
  }, [base]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const enPagina = filtrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);
  // "24 ago" es ambiguo en cuanto asoma un pedido de otro año.
  const año = hoy().slice(0, 4);
  const conAño = enPagina.some((p) => p.fechaPrometida.slice(0, 4) !== año);

  const filtrosSecundarios = [clase !== "todos", responsable !== "todos", rango !== "todo"].filter(Boolean).length;
  const hayFiltros = q !== "" || estado !== "todos" || filtrosSecundarios > 0;
  const limpiar = () => setVista({ ...VISTA_PEDIDOS_INICIAL, modo });

  const irAPagina = (n: number) => {
    setVista((actual) => ({ ...actual, pagina: n }));
    document.getElementById("contenido")?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="px-4 py-5 md:px-6 md:py-6">
      <header className="mb-4 flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">Pedidos</h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            {config.descripcion} ·{" "}
            <span className="tnum text-foreground font-medium">{filtrados.length}</span> de{" "}
            <span className="tnum">{base.length}</span>
          </p>
        </div>
        <div className="flex-1" />
        {/* Para la tele del taller; abre con el alcance que se está mirando. La
            pantalla completa se pide aquí porque el navegador solo la concede
            con un clic de por medio. */}
        <Button
          render={<Link href={alcance === "taller" || alcance === "tienda" ? `/pedidos/tv?ver=${alcance}` : "/pedidos/tv"} />}
          nativeButton={false}
          variant="outline"
          onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
          className="gap-1.5 max-md:hidden"
        >
          <Tv className="size-4" />
          Modo TV
        </Button>
        {permisos.crearPedido && (
          <Button
            render={<Link href="/pedidos/nuevo" />}
            nativeButton={false}
            className="gap-1.5 max-md:hidden"
          >
            <Plus className="size-4" />
            Nuevo pedido
          </Button>
        )}
      </header>

      {borradores}

      {/* Alcance: antes eran vistas separadas en el menú. Con uno solo (el taller)
          no hay nada que elegir. El número cuenta solo lo abierto. */}
      {permisos.alcances.length > 1 && (
        <div
          role="group"
          aria-label="Alcance"
          className="-mx-4 mb-3 flex gap-1 overflow-x-auto px-4 md:-mx-6 md:px-6"
        >
          <div className="flex shrink-0 rounded-lg border p-0.5">
            {permisos.alcances.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => elegirAlcance(a)}
                aria-pressed={alcance === a}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors",
                  "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
                  alcance === a
                    ? "bg-secondary text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {ALCANCES[a].corto}
                <span className="tnum text-muted-foreground text-xs">
                  {activosPorAlcance.get(a) ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full xl:w-auto xl:min-w-56 xl:max-w-xs xl:flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => actualizarFiltros({ q: e.target.value })}
            placeholder={
              permisos.verCliente
                ? "Buscar código, cliente o responsable…"
                : "Buscar código, trabajo o responsable…"
            }
            className="h-10 pl-8.5"
            aria-label="Buscar pedidos"
          />
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => setMostrarFiltros((abiertos) => !abiertos)}
          aria-expanded={mostrarFiltros}
          aria-controls="filtros-secundarios-pedidos"
          className="h-10 gap-1.5 xl:hidden"
        >
          <SlidersHorizontal className="size-4" />
          Filtros
          {filtrosSecundarios > 0 && <span className="tnum rounded-full bg-muted px-1.5 text-xs">{filtrosSecundarios}</span>}
        </Button>
        <div
          id="filtros-secundarios-pedidos"
          className={cn(
            "order-last w-full flex-wrap gap-2 rounded-lg border p-2 xl:order-none xl:w-auto xl:border-0 xl:p-0",
            mostrarFiltros ? "flex" : "hidden xl:flex",
          )}
        >
          <Select value={clase} onValueChange={(v) => actualizarFiltros({ clase: (v ?? "todos") as ClaseItem | "todos" })}>
            <SelectTrigger size="sm" className="h-10 w-full sm:w-auto sm:min-w-[9.5rem] xl:h-9" aria-label="Ítems del pedido">
              <SlidersHorizontal className="text-muted-foreground size-3.5" />
              <SelectValue>{clase === "todos" ? "Todos los ítems" : FILTRO_CLASE_ITEM[clase]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los ítems</SelectItem>
              {(Object.keys(FILTRO_CLASE_ITEM) as ClaseItem[]).map((c) => (
                <SelectItem key={c} value={c}>
                  {FILTRO_CLASE_ITEM[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={responsable} onValueChange={(v) => actualizarFiltros({ responsable: v ?? "todos" })}>
            <SelectTrigger size="sm" className="h-10 w-full sm:w-auto sm:min-w-[8.5rem] xl:h-9" aria-label="Responsable">
              <SelectValue>
                {responsable === "todos"
                  ? "Todo el taller"
                  : responsable === "sin"
                    ? "Sin asignar"
                    : responsable}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todo el taller</SelectItem>
              {trabajadores.map((t) => (
                <SelectItem key={t.id} value={t.nombre}>
                  {t.nombre}
                </SelectItem>
              ))}
              <SelectItem value="sin">Sin asignar</SelectItem>
            </SelectContent>
          </Select>

          {/* Los cerrados crecen sin parar: el rango los recorta sin tocar lo abierto. */}
          <Select value={rango} onValueChange={(v) => actualizarFiltros({ rango: (v ?? "todo") as RangoPedidos })}>
            <SelectTrigger
              size="sm"
              className="h-10 w-full sm:w-auto sm:min-w-[10rem] xl:h-9"
              aria-label="Rango de fechas de cierre"
            >
              <CalendarRange className="text-muted-foreground size-3.5" />
              <SelectValue>{RANGOS[rango]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(RANGOS) as RangoPedidos[]).map((r) => (
                <SelectItem key={r} value={r}>
                  {RANGOS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {hayFiltros && (
          <Button variant="ghost" onClick={limpiar} className="h-10 gap-1.5" aria-label="Limpiar filtros">
            <X className="size-4" />
            <span className="max-[400px]:sr-only">Limpiar</span>
          </Button>
        )}

        <div className="ml-auto flex rounded-lg border p-0.5">
          {(["lista", "kanban"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => actualizarFiltros({ modo: m })}
              aria-pressed={modo === m}
              className={cn(
                "flex min-h-8 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors max-xl:min-h-9",
                "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
                modo === m
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "lista" ? <List className="size-3.5" /> : <LayoutGrid className="size-3.5" />}
              <span className="max-[360px]:sr-only">{m === "lista" ? "Lista" : "Kanban"}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Chips de estado */}
      <div className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:-mx-6 md:px-6">
        <Chip activo={estado === "todos"} onClick={() => actualizarFiltros({ estado: "todos" })} total={base.length}>
          Todos
        </Chip>
        {ORDEN_ESTADOS.map((e) => (
          <Chip
            key={e}
            activo={estado === e}
            onClick={() => actualizarFiltros({ estado: estado === e ? "todos" : e })}
            total={conteos.get(e) ?? 0}
            punto={BARRA_ESTADO[e]}
          >
            {ESTADOS[e]}
          </Chip>
        ))}
      </div>

      {filtrados.length === 0 ? (
        <div className="bg-card grid place-items-center rounded-xl border py-16 text-center">
          <Search className="text-muted-foreground/40 size-6" />
          <p className="mt-3 text-sm font-medium">Ningún pedido coincide</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Prueba con otro término o quita los filtros.
          </p>
          {hayFiltros && (
            <Button variant="outline" size="sm" onClick={limpiar} className="mt-4">
              Limpiar filtros
            </Button>
          )}
        </div>
      ) : modo === "kanban" ? (
        <PedidosKanban
          pedidos={filtrados}
          alcance={desde}
          estado={estado}
          alVerTodos={(e) => actualizarFiltros({ estado: e, modo: "lista" })}
        />
      ) : (
        <>
          <div className="max-md:hidden">
            <PedidosTabla pedidos={enPagina} alcance={desde} conAño={conAño} />
          </div>
          <ul className="flex flex-col gap-2 md:hidden">
            {enPagina.map((p) => (
              <PedidoCard key={p.codigo} pedido={p} alcance={desde} conAño={conAño} />
            ))}
          </ul>
          {totalPaginas > 1 && (
            <Paginacion
              pagina={paginaActual}
              total={totalPaginas}
              desde={(paginaActual - 1) * POR_PAGINA + 1}
              hasta={(paginaActual - 1) * POR_PAGINA + enPagina.length}
              de={filtrados.length}
              irA={irAPagina}
            />
          )}
        </>
      )}
    </div>
  );
}

function Paginacion({
  pagina,
  total,
  desde,
  hasta,
  de,
  irA,
}: {
  pagina: number;
  total: number;
  desde: number;
  hasta: number;
  de: number;
  irA: (n: number) => void;
}) {
  return (
    <nav
      aria-label="Paginación"
      className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      <p className="text-muted-foreground">
        <span className="tnum text-foreground font-medium">
          {desde}–{hasta}
        </span>{" "}
        de <span className="tnum">{de}</span>
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => irA(pagina - 1)}
          disabled={pagina <= 1}
          className="gap-1"
        >
          <ChevronLeft className="size-3.5" />
          Anterior
        </Button>
        <span className="tnum text-muted-foreground px-1 text-xs">
          Página {pagina} de {total}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => irA(pagina + 1)}
          disabled={pagina >= total}
          className="gap-1"
        >
          Siguiente
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </nav>
  );
}

function Chip({
  activo,
  onClick,
  total,
  punto,
  children,
}: {
  activo: boolean;
  onClick: () => void;
  total: number;
  punto?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activo}
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs whitespace-nowrap transition-colors",
        "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none",
        activo
          ? "border-foreground/15 bg-foreground/[0.06] text-foreground font-medium"
          : "text-muted-foreground hover:text-foreground hover:border-foreground/15",
      )}
    >
      {punto && <span className={cn("size-1.5 rounded-full", punto)} aria-hidden />}
      {children}
      <span className="tnum text-muted-foreground">{total}</span>
    </button>
  );
}
