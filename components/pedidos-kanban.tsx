"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { ChevronLeft, ChevronRight, GripVertical, Layers, MapPin, Package, Puzzle, RotateCcw, Scissors, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useStore } from "@/lib/store";
import {
  ESTADOS,
  ORDEN_ESTADOS,
  esTerminal,
  rutaDetalleDesdeLista,
  transicionesValidas,
  type Alcance,
  type Estado,
  type Pedido,
  type TipoPedido,
} from "@/lib/dominio";
import {
  ETIQUETA_SEMAFORO,
  diaMes,
  semaforoDe,
  urgenciaDe,
  type Semaforo,
} from "@/lib/formato";
import { BARRA_ESTADO } from "@/components/estado-badge";
import { ResumenItems } from "@/components/resumen-items";
import { DialogoCambioEstado, pideDatosAlCambiar } from "@/components/acciones-pedido";

const PUNTO: Record<Estado, string> = BARRA_ESTADO;

const INDICADORES: { tipos: TipoPedido[]; etiqueta: string; icono: LucideIcon }[] = [
  { tipos: ["CL", "CM"], etiqueta: "Corte", icono: Scissors },
  { tipos: ["PT"], etiqueta: "Producto terminado", icono: Package },
  { tipos: ["SP"], etiqueta: "Planchas", icono: Layers },
  { tipos: ["AC"], etiqueta: "Accesorio", icono: Puzzle },
];

/** Verde a tiempo, naranja la víspera, rojo el día prometido en adelante. */
const SEMAFORO: Record<Semaforo, string> = {
  verde: "bg-st-entregado",
  naranja: "bg-st-en_transito",
  rojo: "bg-st-observado",
  cerrado: "bg-muted-foreground/30",
};

/**
 * Las columnas de cerrados crecen sin parar: en el tablero solo caben los más
 * recientes. El resto se ve en la lista, que va paginada.
 */
const LIMITE_CERRADOS = 10;

/* ── Orden de las columnas ──
   Cada quien acomoda el tablero a su trabajo: el orden se guarda en este
   navegador. Lo que se lee se limpia contra los estados que existen, así un
   estado nuevo aparece al final y uno que ya no existe no rompe nada. */

const CLAVE_ORDEN = "kanban-pedidos:orden-columnas";
const EVENTO_ORDEN = "kanban-pedidos:orden";

function leerOrden(guardado: string | null): Estado[] {
  if (!guardado) return ORDEN_ESTADOS;
  try {
    const valores: unknown = JSON.parse(guardado);
    if (!Array.isArray(valores)) return ORDEN_ESTADOS;
    const conocidos = valores.filter(
      (v, i): v is Estado => ORDEN_ESTADOS.includes(v as Estado) && valores.indexOf(v) === i,
    );
    return [...conocidos, ...ORDEN_ESTADOS.filter((e) => !conocidos.includes(e))];
  } catch {
    return ORDEN_ESTADOS;
  }
}

function suscribirOrden(avisar: () => void) {
  window.addEventListener("storage", avisar);
  window.addEventListener(EVENTO_ORDEN, avisar);
  return () => {
    window.removeEventListener("storage", avisar);
    window.removeEventListener(EVENTO_ORDEN, avisar);
  };
}

function useOrdenColumnas() {
  const guardado = useSyncExternalStore(
    suscribirOrden,
    () => window.localStorage.getItem(CLAVE_ORDEN),
    () => null,
  );
  const orden = useMemo(() => leerOrden(guardado), [guardado]);
  const guardar = useCallback((nuevo: Estado[] | null) => {
    if (nuevo === null) window.localStorage.removeItem(CLAVE_ORDEN);
    else window.localStorage.setItem(CLAVE_ORDEN, JSON.stringify(nuevo));
    window.dispatchEvent(new Event(EVENTO_ORDEN));
  }, []);
  return [orden, guardar, guardado !== null] as const;
}

/** `orden` con `estado` puesto en el lugar que ocupa `en`. */
function moverColumna(orden: Estado[], estado: Estado, en: Estado): Estado[] {
  const sin = orden.filter((e) => e !== estado);
  const i = orden.indexOf(en);
  sin.splice(i, 0, estado);
  return sin;
}

/** Pasar a Listo con cortes o terminados descuenta material: eso se confirma en el detalle. */
const listoPorDetalle = (p: Pedido, destino: Estado) =>
  destino === "listo" && p.items.some((i) => i.clase === "corte" || i.clase === "terminado");

type Arrastre =
  | { tipo: "pedido"; pedido: Pedido; validas: Estado[] }
  | { tipo: "columna"; estado: Estado };

export function PedidosKanban({
  pedidos,
  alcance,
  estado: filtroEstado,
  alVerTodos,
}: {
  /** Ya ordenados: en los cerrados, el más reciente primero. */
  pedidos: Pedido[];
  alcance?: Alcance;
  estado: Estado | "todos";
  /** Pasa a la lista filtrada por ese estado. */
  alVerTodos?: (estado: Estado) => void;
}) {
  const { permisos, pendiente, cambiarEstado } = useStore();
  const router = useRouter();
  const [ordenGuardado, guardarOrden, ordenPropio] = useOrdenColumnas();
  /** Mientras se arrastra una columna, el orden se ve en vivo; se guarda al soltar. */
  const [ordenEnVivo, setOrdenEnVivo] = useState<Estado[] | null>(null);
  const orden = ordenEnVivo ?? ordenGuardado;
  const estados = filtroEstado === "todos" ? orden : [filtroEstado];

  const [arrastre, setArrastre] = useState<Arrastre | null>(null);
  /** La columna sobre la que está la tarjeta, para resaltarla. */
  const [sobre, setSobre] = useState<Estado | null>(null);
  /** El cambio que espera el motivo o el comprobante. */
  const [cambio, setCambio] = useState<{ pedido: Pedido; destino: Estado } | null>(null);

  const puedeRegistrarComprobante = permisos.editarTodo;
  const reordenable = filtroEstado === "todos";

  /** Con `guardar` en falso (se canceló con Escape o se soltó fuera), la columna vuelve a su lugar. */
  const terminarArrastre = (guardar = true) => {
    if (ordenEnVivo && guardar) guardarOrden(ordenEnVivo);
    setOrdenEnVivo(null);
    setArrastre(null);
    setSobre(null);
  };

  const soltarPedido = (p: Pedido, destino: Estado) => {
    if (listoPorDetalle(p, destino)) {
      toast.info(`Confirma el material usado para pasar ${p.codigo} a Listo`);
      const ruta = rutaDetalleDesdeLista(p.codigo, alcance);
      router.push(`${ruta}${ruta.includes("?") ? "&" : "?"}ver=materiales&listo=1`);
      return;
    }
    if (pideDatosAlCambiar(p, destino, puedeRegistrarComprobante)) {
      setCambio({ pedido: p, destino });
      return;
    }
    cambiarEstado(p.codigo, destino);
  };

  /** Desde el teclado: la columna cambia de lugar con su vecina. */
  const correrColumna = (estado: Estado, paso: -1 | 1) => {
    const i = orden.indexOf(estado);
    const vecina = orden[i + paso];
    if (vecina) guardarOrden(moverColumna(orden, estado, vecina));
  };

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 md:-mx-6 md:px-6">
      <div className="flex min-w-max gap-3">
        {estados.map((estado, posicion) => {
          const todos = pedidos.filter((p) => p.estado === estado);
          const columna = esTerminal(estado) ? todos.slice(0, LIMITE_CERRADOS) : todos;
          const ocultos = todos.length - columna.length;
          const conPedido = arrastre?.tipo === "pedido" ? arrastre : null;
          const recibe = conPedido !== null && conPedido.validas.includes(estado);
          const esOrigen = conPedido !== null && conPedido.pedido.estado === estado;
          const arrastrandoEsta = arrastre?.tipo === "columna" && arrastre.estado === estado;
          return (
            <motion.section
              key={estado}
              layout={reordenable ? "position" : false}
              transition={{ duration: 0.18 }}
              aria-label={ESTADOS[estado]}
              data-estado={estado}
              onDragOver={(ev) => {
                if (!arrastre) return;
                if (arrastre.tipo === "columna") {
                  ev.preventDefault();
                  ev.dataTransfer.dropEffect = "move";
                  if (arrastre.estado !== estado) {
                    setOrdenEnVivo(moverColumna(orden, arrastre.estado, estado));
                  }
                  return;
                }
                if (!recibe) return;
                ev.preventDefault();
                ev.dataTransfer.dropEffect = "move";
                if (sobre !== estado) setSobre(estado);
              }}
              onDragLeave={(ev) => {
                // Solo al salir de la columna, no al pasar entre sus tarjetas.
                if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
                  setSobre((s) => (s === estado ? null : s));
                }
              }}
              onDrop={(ev) => {
                ev.preventDefault();
                const actual = arrastre;
                terminarArrastre();
                if (actual?.tipo === "pedido" && actual.validas.includes(estado)) {
                  soltarPedido(actual.pedido, estado);
                }
              }}
              className={cn(
                "bg-muted/40 flex w-64 shrink-0 flex-col gap-2 rounded-xl border p-2 transition-[opacity,box-shadow,background-color]",
                conPedido && !recibe && !esOrigen && "opacity-40",
                recibe && "border-ring/50 border-dashed",
                recibe && sobre === estado && "bg-accent ring-ring/50 ring-2",
                arrastrandoEsta && "opacity-50",
              )}
            >
              <header
                draggable={reordenable}
                onDragStart={(ev) => {
                  ev.dataTransfer.effectAllowed = "move";
                  ev.dataTransfer.setData("text/plain", ESTADOS[estado]);
                  const seccion = ev.currentTarget.parentElement;
                  if (seccion) ev.dataTransfer.setDragImage(seccion, 24, 16);
                  setArrastre({ tipo: "columna", estado });
                }}
                onDragEnd={(ev) => terminarArrastre(ev.dataTransfer.dropEffect !== "none")}
                title={reordenable ? "Arrastra para cambiar la columna de lugar" : undefined}
                className={cn(
                  "group/cabecera flex items-center gap-2 px-1 py-1",
                  reordenable && "cursor-grab active:cursor-grabbing",
                )}
              >
                {reordenable && (
                  <GripVertical
                    className="text-muted-foreground/50 -mx-0.5 size-3.5 shrink-0"
                    aria-hidden
                  />
                )}
                <span
                  className={cn("size-2 rounded-full", PUNTO[estado])}
                  aria-hidden
                />
                <h3 className="text-xs font-medium">{ESTADOS[estado]}</h3>
                {reordenable && (
                  <span className="ml-auto flex opacity-0 transition-opacity group-hover/cabecera:opacity-100 focus-within:opacity-100">
                    <BotonCorrer
                      etiqueta={`Mover la columna ${ESTADOS[estado]} a la izquierda`}
                      disabled={posicion === 0}
                      onClick={() => correrColumna(estado, -1)}
                    >
                      <ChevronLeft className="size-3.5" />
                    </BotonCorrer>
                    <BotonCorrer
                      etiqueta={`Mover la columna ${ESTADOS[estado]} a la derecha`}
                      disabled={posicion === estados.length - 1}
                      onClick={() => correrColumna(estado, 1)}
                    >
                      <ChevronRight className="size-3.5" />
                    </BotonCorrer>
                  </span>
                )}
                <span className={cn("tnum text-muted-foreground text-xs", !reordenable && "ml-auto")}>
                  {todos.length}
                </span>
              </header>

              {columna.length === 0 ? (
                <p className="text-muted-foreground/70 rounded-lg border border-dashed py-6 text-center text-xs">
                  Sin pedidos
                </p>
              ) : (
                columna.map((p, i) => {
                  const validas = permisos.moverEstado(p) ? transicionesValidas(p) : [];
                  const movible = validas.length > 0 && !pendiente;
                  const arrastrandoEste = conPedido?.pedido.codigo === p.codigo;
                  const urgencia = urgenciaDe(p);
                  const alerta = urgencia === "vencido" ? "Vencido" : urgencia === "hoy" ? "Vence hoy" : null;
                  return (
                    <motion.div
                      key={p.codigo}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.16,
                        delay: Math.min(i * 0.02, 0.12),
                      }}
                    >
                      <Link
                        href={rutaDetalleDesdeLista(p.codigo, alcance)}
                        draggable={movible}
                        onDragStart={(ev) => {
                          if (!movible) {
                            ev.preventDefault();
                            return;
                          }
                          ev.dataTransfer.effectAllowed = "move";
                          ev.dataTransfer.setData("text/plain", p.codigo);
                          setArrastre({ tipo: "pedido", pedido: p, validas });
                        }}
                        onDragEnd={() => terminarArrastre()}
                        className={cn(
                          "bg-card hover:border-ring/40 focus-visible:ring-ring block rounded-lg border p-2.5 transition-[colors,opacity] focus-visible:ring-2 focus-visible:outline-none",
                          movible && "cursor-grab active:cursor-grabbing",
                          arrastrandoEste && "opacity-40",
                        )}
                      >
                        <p className="text-primary flex flex-wrap items-center justify-between gap-1 text-2xs font-medium tabular-nums">
                          {p.codigo}
                          {p.esProvincia && (
                            <span className="bg-st-en_transito/10 text-st-en_transito inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold">
                              <MapPin aria-hidden className="size-3" />
                              Provincia
                            </span>
                          )}
                        </p>
                        {permisos.verCliente && (
                          <p className="mt-1 line-clamp-2 text-xs font-medium">
                            {p.cliente}
                          </p>
                        )}

                        {/* El semáforo mira la fecha prometida; el nombre dice a
                            quién preguntarle. Juntos son la línea que se escanea
                            de un vistazo al repartir el trabajo del día. */}
                        <p
                          className={cn(
                            "flex items-center gap-1.5 text-xs",
                            permisos.verCliente ? "mt-1.5" : "mt-1",
                          )}
                        >
                          <span
                            className={cn(
                              "size-2 shrink-0 rounded-full",
                              SEMAFORO[semaforoDe(p)],
                            )}
                            aria-hidden
                          />
                          <span
                            className={cn(
                              "truncate",
                              p.responsable
                                ? "font-medium"
                                : "text-muted-foreground/70",
                            )}
                          >
                            {p.responsable ?? "Sin asignar"}
                          </span>
                          {!alerta && <span className="sr-only">· {ETIQUETA_SEMAFORO[semaforoDe(p)]}</span>}
                        </p>

                        <p className="text-muted-foreground mt-1.5 flex items-center gap-1.5 text-2xs">
                          <ResumenItems items={p.items} />
                          <span
                            className={cn(
                              "tnum ml-auto shrink-0 text-right",
                              urgencia === "vencido" && "text-st-observado font-medium",
                              urgencia === "hoy" && "text-st-en_transito font-medium",
                            )}
                          >
                            {alerta && <span>{alerta} · </span>}
                            {diaMes(p.fechaPrometida)}
                          </span>
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1 empty:hidden">
                          {INDICADORES.filter(({ tipos }) => tipos.some((tipo) => p.tipos.includes(tipo))).map(
                            ({ etiqueta, icono: Icono }) => (
                              <span key={etiqueta} className="bg-muted text-foreground/80 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs">
                                <Icono aria-hidden className="size-3 shrink-0" />
                                {etiqueta}
                              </span>
                            ),
                          )}
                        </div>
                      </Link>
                    </motion.div>
                  );
                })
              )}

              {ocultos > 0 && (
                <button
                  type="button"
                  onClick={() => alVerTodos?.(estado)}
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md px-1 py-1.5 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  Ver <span className="tnum">{ocultos}</span> más en la lista
                </button>
              )}
            </motion.section>
          );
        })}
      </div>

      {reordenable && ordenPropio && (
        <button
          type="button"
          onClick={() => guardarOrden(null)}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring mt-2 inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <RotateCcw className="size-3" />
          Restablecer el orden de las columnas
        </button>
      )}

      {cambio && (
        <DialogoCambioEstado
          pedido={cambio.pedido}
          destino={cambio.destino}
          alCerrar={() => setCambio(null)}
        />
      )}
    </div>
  );
}

function BotonCorrer({
  etiqueta,
  disabled,
  onClick,
  children,
}: {
  etiqueta: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      disabled={disabled}
      onClick={onClick}
      className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring rounded p-0.5 transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}
