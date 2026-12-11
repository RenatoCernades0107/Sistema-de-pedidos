"use client";

/**
 * El modo TV de pedidos: un tablero para la tele del taller, al estilo de las
 * pantallas de cocina de comida rápida. Muestra lo que está en cola, lo que se
 * está trabajando y lo que está listo, y corta la pantalla con un aviso grande
 * (y un timbre) cuando entra un pedido, se asigna o se termina.
 *
 * Se diseña a 1920×1080 y se escala entero a la pantalla que toque: en una tele
 * de 50" se lee igual que en el monitor donde se probó. No se toca nada: se
 * actualiza solo cada `REFRESCO_MS`.
 */

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bell,
  CheckCircle2,
  Layers,
  LogOut,
  Maximize,
  Minimize,
  Package,
  Scissors,
  TriangleAlert,
  UserRound,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useStore } from "@/lib/store";
import { useRefrescoPeriodico } from "@/lib/use-refresco-periodico";
import { hoy } from "@/lib/fecha";
import { ALCANCES, sumarDias, type ClaseItem, type LugarEntrega, type Pedido } from "@/lib/dominio";
import { diaMesTexto, urgenciaDe } from "@/lib/formato";
import {
  TITULO_ALCANCE_TV,
  alcanceTV,
  alcancesTV,
  avisosEntre,
  columnasTV,
  duracionTexto,
  entroAEstado,
  iniciales,
  codigoTV,
  type AvisoTV,
} from "@/lib/pantalla-tv";
import logo from "@/public/logo-plexiacril.webp";

const ANCHO = 1920;
const ALTO = 1080;
const REFRESCO_MS = 20_000;
/** Cuánto se queda cada aviso en pantalla. */
const AVISO_MS = 9_000;
/** Cuánto dura la etiqueta NUEVO en la tarjeta de la cola. */
const NUEVO_MS = 10 * 60_000;

const ICONO_CLASE: Record<ClaseItem, LucideIcon> = {
  corte: Scissors,
  terminado: Package,
  producto: Layers,
};

const DESTINO: Record<LugarEntrega, string> = {
  tienda: "Tienda",
  taller: "Taller",
  domicilio: "Domicilio",
  agencia: "Agencia",
};

const COLORES_AVATAR = ["#ff9db0", "#8fe3b5", "#ffd27a", "#a9b8ff", "#7fd8f0", "#f5a3e6", "#c3e88d"];

function colorDe(nombre: string) {
  let h = 0;
  for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORES_AVATAR[h % COLORES_AVATAR.length];
}

/* ── Reloj: un tic cada 15 s basta para minutos y temporizadores ── */

const TIC_MS = 15_000;
function suscribirReloj(avisar: () => void) {
  const id = window.setInterval(avisar, TIC_MS);
  return () => window.clearInterval(id);
}
const leerReloj = () => Math.floor(Date.now() / TIC_MS) * TIC_MS;
/** En el servidor no hay hora: el reloj aparece al hidratar, sin desajustes. */
const relojServidor = () => null;

const horaLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const fechaLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  weekday: "long",
  day: "numeric",
  month: "long",
});
const diaSemana = new Intl.DateTimeFormat("es-PE", { timeZone: "UTC", weekday: "long" });

/** "Hoy", "mañana", "sábado"… para el día prometido. */
function cuandoTexto(iso: string) {
  const dia = iso.slice(0, 10);
  if (dia < hoy()) return "vencido";
  if (dia === hoy()) return "prometido";
  if (dia === sumarDias(hoy(), 1)) return "mañana";
  return diaSemana.format(new Date(`${dia}T12:00:00Z`));
}

/* ── Escala: el lienzo de 1920×1080 entra entero en la ventana ── */

function useEscala() {
  const [escala, setEscala] = useState(1);
  useEffect(() => {
    const medir = () => setEscala(Math.min(window.innerWidth / ANCHO, window.innerHeight / ALTO));
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);
  return escala;
}

/* ── Sonido: un timbre de dos notas, sin archivos ── */

function useTimbre() {
  const ctx = useRef<AudioContext | null>(null);
  const [activo, setActivo] = useState(false);

  const activar = useCallback(() => {
    if (!ctx.current) ctx.current = new AudioContext();
    void ctx.current.resume().then(() => setActivo(ctx.current?.state === "running"));
  }, []);

  // El navegador no deja sonar nada hasta que alguien toque la página. Si se
  // entró con el botón "Modo TV", ese clic ya cuenta.
  useEffect(() => {
    activar();
    window.addEventListener("pointerdown", activar);
    window.addEventListener("keydown", activar);
    return () => {
      window.removeEventListener("pointerdown", activar);
      window.removeEventListener("keydown", activar);
      void ctx.current?.close();
      ctx.current = null;
    };
  }, [activar]);

  const sonar = useCallback((notas: number[]) => {
    const c = ctx.current;
    if (!c || c.state !== "running") return;
    notas.forEach((frecuencia, i) => {
      const inicio = c.currentTime + i * 0.22;
      const osc = c.createOscillator();
      const vol = c.createGain();
      osc.type = "sine";
      osc.frequency.value = frecuencia;
      vol.gain.setValueAtTime(0.0001, inicio);
      vol.gain.exponentialRampToValueAtTime(0.35, inicio + 0.02);
      vol.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.9);
      osc.connect(vol).connect(c.destination);
      osc.start(inicio);
      osc.stop(inicio + 1);
    });
  }, []);

  return { activo, sonar };
}

/** La tele no se apaga sola mientras el tablero está abierto. */
function usePantallaEncendida() {
  useEffect(() => {
    let candado: WakeLockSentinel | null = null;
    const pedir = () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      navigator.wakeLock.request("screen").then(
        (c) => (candado = c),
        () => {},
      );
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      document.removeEventListener("visibilitychange", pedir);
      void candado?.release();
    };
  }, []);
}

/** Los controles y el cursor se esconden solos si nadie mueve el mouse. */
function useInactivo(ms: number) {
  const [inactivo, setInactivo] = useState(true);
  useEffect(() => {
    let t = 0;
    const mover = () => {
      setInactivo(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => setInactivo(true), ms);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerdown", mover);
    return () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerdown", mover);
      window.clearTimeout(t);
    };
  }, [ms]);
  return inactivo;
}

function suscribirPantallaCompleta(avisar: () => void) {
  document.addEventListener("fullscreenchange", avisar);
  return () => document.removeEventListener("fullscreenchange", avisar);
}

export function PantallaTV() {
  const { pedidos, permisos } = useStore();
  useRefrescoPeriodico(REFRESCO_MS);
  usePantallaEncendida();
  const escala = useEscala();
  const ahora = useSyncExternalStore(suscribirReloj, leerReloj, relojServidor);
  const inactivo = useInactivo(3_000);
  const { activo: sonidoActivo, sonar } = useTimbre();
  const enPantallaCompleta = useSyncExternalStore(
    suscribirPantallaCompleta,
    () => document.fullscreenElement !== null,
    () => false,
  );

  const delRol = useMemo(() => pedidos.filter(permisos.base), [pedidos, permisos]);

  /* Taller, tienda o los dos. Vive en `?ver=` para que la tele, al recargar,
     vuelva a lo mismo; se escribe con `replaceState`, sin ir al servidor. */
  const params = useSearchParams();
  const alcance = alcanceTV(permisos, params.get("ver"));
  const opciones = alcancesTV(permisos);
  const filtro = ALCANCES[alcance].filtro;
  const elegirAlcance = (a: (typeof opciones)[number]) =>
    window.history.replaceState(null, "", a === "todos" ? location.pathname : `${location.pathname}?ver=${a}`);
  const visibles = useMemo(() => delRol.filter(filtro), [delRol, filtro]);
  const columnas = useMemo(() => columnasTV(visibles), [visibles]);

  /* Avisos: se comparan los pedidos de este refresco con los del anterior.
     Se hace al pintar (y no en un efecto) para que el aviso salga en el mismo
     cuadro que la tarjeta nueva. */
  const [previos, setPrevios] = useState(delRol);
  const [avisos, setAvisos] = useState<AvisoTV[]>([]);
  const [nuevos, setNuevos] = useState<Map<string, number>>(() => new Map());
  const vistos = useRef(new Set<string>());
  if (delRol !== previos) {
    const llegaron = avisosEntre(new Map(previos.map((p) => [p.codigo, p])), delRol);
    setPrevios(delRol);
    if (llegaron.length > 0) {
      // Se compara todo lo del rol, no lo filtrado: cambiar de Taller a Tienda
      // no es que hayan llegado pedidos. Pero solo avisa lo que se está mirando.
      const aMostrar = llegaron.filter((a) => filtro(a.pedido));
      setAvisos((cola) => [...cola, ...aMostrar.filter((a) => !cola.some((c) => c.id === a.id))]);
      // El tic del reloj y no Date.now(): al pintar no se lee la hora.
      const marca = ahora ?? 0;
      setNuevos((m) => {
        const copia = new Map(m);
        for (const a of llegaron) if (a.tipo === "nuevo") copia.set(a.pedido.codigo, marca);
        return copia;
      });
    }
  }

  const aviso = avisos[0] ?? null;
  useEffect(() => {
    if (!aviso) return;
    if (!vistos.current.has(aviso.id)) {
      vistos.current.add(aviso.id);
      sonar(aviso.tipo === "listo" ? [784, 1047, 1319] : aviso.tipo === "nuevo" ? [880, 1175] : [660, 880]);
    }
    const t = window.setTimeout(() => setAvisos((cola) => cola.slice(1)), AVISO_MS);
    return () => window.clearTimeout(t);
  }, [aviso, sonar]);

  const esNuevo = (codigo: string) => {
    const desde = nuevos.get(codigo);
    return desde !== undefined && (ahora ?? desde) - desde < NUEVO_MS;
  };

  const alternarPantallaCompleta = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const salir = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
  };

  const { cola, trabajando, listos, detenidos, entregasHoy } = columnas;
  const verCliente = permisos.verCliente;

  // Lo que cabe en cada columna sin desbordar el lienzo.
  const compacto = trabajando.length > 4;
  const enTrabajo = trabajando.slice(0, compacto ? 6 : 4);
  const enCola = cola.slice(0, 6);
  const cabenListos = detenidos.length === 0 ? 7 : detenidos.length === 1 ? 5 : 4;
  const enListos = listos.slice(0, cabenListos);

  return (
    <div
      className={cn(
        "fixed inset-0 z-[100] overflow-hidden bg-[#070b24] text-[#f3f5ff]",
        inactivo && "cursor-none",
      )}
    >
      <div
        className="absolute top-1/2 left-1/2 flex flex-col"
        style={{
          width: ANCHO,
          height: ALTO,
          transform: `translate(-50%, -50%) scale(${escala})`,
          background:
            "radial-gradient(1200px 700px at 70% -10%, #1b2a7a 0%, transparent 60%), radial-gradient(900px 600px at -10% 110%, #1a1f5a 0%, transparent 55%), #0b1030",
        }}
      >
        {/* Cabecera */}
        <header className="flex h-[112px] shrink-0 items-center gap-9 border-b border-[#2a3672] bg-[#080c28]/55 px-12">
          <Image src={logo} alt="Plexiacril" priority className="h-[54px] w-auto brightness-0 invert" />
          <div className="h-[52px] w-px bg-[#2a3672]" />
          <div>
            <h1 className="text-[30px] leading-tight font-bold tracking-wide">Producción en vivo</h1>
            <p className="mt-0.5 text-[17px] font-medium tracking-[0.12em] text-[#9aa4d6] uppercase">
              {TITULO_ALCANCE_TV[alcance]} · Pedidos de hoy
            </p>
          </div>
          <div className="ml-auto flex gap-3.5">
            <Contador valor={cola.length} etiqueta="En cola" color="#8a93c7" />
            <Contador valor={trabajando.length} etiqueta="Trabajando" color="#4f6bff" />
            <Contador valor={listos.length} etiqueta="Listos" color="#f2d40c" />
            <Contador
              valor={detenidos.length}
              etiqueta={detenidos.length === 1 ? "Detenido" : "Detenidos"}
              color="#ff5a4e"
            />
          </div>
          <div className="ml-5 min-w-[260px] text-right">
            <p className="tnum text-[52px] leading-none font-extrabold tracking-wide">
              {ahora === null ? "--:--" : horaLima.format(ahora)}
            </p>
            <p className="mt-1 text-[17px] text-[#9aa4d6] first-letter:uppercase">
              {ahora === null ? " " : fechaLima.format(ahora)}
            </p>
          </div>
        </header>

        {/* Tablero */}
        <main className="grid min-h-0 flex-1 grid-cols-[1fr_1.75fr_1fr] gap-7 px-12 pt-7 pb-5">
          {/* En cola */}
          <section className="flex min-h-0 flex-col" aria-label="En cola">
            <CabeceraColumna titulo="En cola" n={cola.length} punto="#8a93c7" fondoN="#2a3270" />
            <ul className="flex min-h-0 flex-col gap-3.5">
              {enCola.map((p, i) => (
                <TarjetaCola
                  key={p.codigo}
                  pedido={p}
                  nuevo={esNuevo(p.codigo)}
                  verCliente={verCliente}
                  tenue={i === 5 && cola.length > 6}
                />
              ))}
            </ul>
            {cola.length === 0 && <Vacio>Nada en cola</Vacio>}
            {cola.length > enCola.length && (
              <p className="mt-3 text-center text-[18px] text-[#9aa4d6]">
                +{cola.length - enCola.length} más en cola
              </p>
            )}
          </section>

          {/* Trabajando ahora */}
          <section className="flex min-h-0 flex-col" aria-label="Trabajando ahora">
            <CabeceraColumna titulo="Trabajando ahora" n={trabajando.length} vivo fondoN="#4f6bff" />
            <ul className={cn("grid grid-cols-2 content-start gap-[18px]", compacto && "gap-3.5")}>
              {enTrabajo.map((p) => (
                <TarjetaTrabajo
                  key={p.codigo}
                  pedido={p}
                  ahora={ahora}
                  compacto={compacto}
                  verCliente={verCliente}
                />
              ))}
            </ul>
            {trabajando.length === 0 && <Vacio>Nadie trabajando en este momento</Vacio>}
            {trabajando.length > enTrabajo.length && (
              <p className="mt-3 text-center text-[18px] text-[#9aa4d6]">
                +{trabajando.length - enTrabajo.length} más en proceso
              </p>
            )}
          </section>

          {/* Listos y detenidos */}
          <section
            className="flex min-h-0 flex-col rounded-[26px] border border-[#f2d40c]/35 bg-gradient-to-b from-[#f2d40c]/10 to-[#f2d40c]/[0.02] px-[22px] pt-[22px] pb-4"
            aria-label="Listos"
          >
            <CabeceraColumna
              titulo="Listos"
              n={listos.length}
              punto="#f2d40c"
              fondoN="#f2d40c"
              colorTitulo="#f2d40c"
              colorN="#1c1800"
            />
            <ul className="flex min-h-0 flex-col gap-3.5">
              {enListos.map((p, i) => (
                <TarjetaListo key={p.codigo} pedido={p} reciente={i < 2} verCliente={verCliente} />
              ))}
            </ul>
            {listos.length === 0 && <Vacio>Nada listo todavía</Vacio>}
            {listos.length > enListos.length && (
              <p className="mt-2.5 text-center text-[17px] text-[#f2d40c]/80">
                +{listos.length - enListos.length} listos más
              </p>
            )}
            {detenidos.length > 0 && (
              <div className="mt-auto space-y-2 rounded-[18px] border border-[#ff5a4e]/45 bg-[#ff5a4e]/12 px-5 py-4">
                <p className="flex items-center gap-2 text-[17px] font-extrabold tracking-[0.12em] text-[#ff5a4e] uppercase">
                  <TriangleAlert className="size-5" />
                  {detenidos.length === 1 ? "Detenido" : `Detenidos · ${detenidos.length}`}
                </p>
                {detenidos.slice(0, 2).map((p) => (
                  <p key={p.codigo} className="text-[19px] leading-snug">
                    <Codigo codigo={p.codigo} className="font-extrabold" />
                    {verCliente && <> · {p.cliente}</>}
                    <span className="block truncate text-[#ffb3ad]">
                      {p.motivo?.trim() || "Sin motivo anotado"}
                    </span>
                  </p>
                ))}
              </div>
            )}
          </section>
        </main>

        {/* Cinta de entregas de hoy */}
        <footer className="flex h-16 shrink-0 items-center gap-5 overflow-hidden border-t border-[#2a3672] bg-[#080c28]/75 pl-12 text-[20px] whitespace-nowrap text-[#c9d0f5]">
          <span className="relative z-10 shrink-0 rounded-[9px] bg-[#4f6bff] px-3.5 py-[7px] text-[16px] font-extrabold tracking-[0.1em] text-white uppercase shadow-[12px_0_24px_8px_#080c28]">
            Entregas hoy
          </span>
          {entregasHoy.length === 0 ? (
            <span className="text-[#9aa4d6]">No quedan entregas pendientes para hoy</span>
          ) : (
            <div className="min-w-0 flex-1 overflow-hidden">
              <div
                className="flex w-max animate-[tv-cinta_linear_infinite]"
                style={{ animationDuration: `${Math.max(30, entregasHoy.length * 9)}s` }}
              >
                {[0, 1].map((copia) => (
                  <div key={copia} className="flex shrink-0 items-center" aria-hidden={copia === 1}>
                    {entregasHoy.map((p) => (
                      <span key={p.codigo} className="flex items-center">
                        <Codigo codigo={p.codigo} className="font-semibold text-white" />
                        {verCliente && <span className="ml-2">{p.cliente}</span>}
                        <span className="mx-2 text-[#9aa4d6]">·</span>
                        <span className={p.estado === "listo" ? "text-[#f2d40c]" : ""}>
                          {DESTINO[p.entrega].toLowerCase()}
                          {p.estado === "listo" ? " · listo" : ""}
                        </span>
                        <span className="mx-8 text-[#2a3672]">|</span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </footer>

        {aviso && <Aviso key={aviso.id} aviso={aviso} verCliente={verCliente} />}
        {!sonidoActivo && (
          <p className="absolute bottom-[84px] left-1/2 flex -translate-x-1/2 items-center gap-2.5 rounded-2xl bg-black/60 px-5 py-3 text-[18px] text-white/80">
            <Volume2 className="size-5" />
            Toca la pantalla para activar el sonido de los avisos
          </p>
        )}
      </div>

      {/* Controles: solo aparecen al mover el mouse */}
      <div
        className={cn(
          "absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-white/15 bg-black/70 p-2 text-sm text-white backdrop-blur transition-opacity duration-300",
          inactivo ? "pointer-events-none opacity-0" : "opacity-100",
        )}
      >
        {opciones.length > 1 && (
          <div role="group" aria-label="Qué pedidos mostrar" className="flex rounded-xl bg-white/10 p-0.5">
            {opciones.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => elegirAlcance(a)}
                aria-pressed={alcance === a}
                className={cn(
                  "rounded-[10px] px-3 py-1.5 transition-colors",
                  alcance === a ? "bg-[#f2d40c] font-semibold text-[#1c1800]" : "text-white/80 hover:text-white",
                )}
              >
                {ALCANCES[a].corto}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={alternarPantallaCompleta}
          className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/10"
        >
          {enPantallaCompleta ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
          {enPantallaCompleta ? "Salir de pantalla completa" : "Pantalla completa"}
        </button>
        <Link
          href="/pedidos"
          onClick={salir}
          className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-white/10"
        >
          <LogOut className="size-4" />
          Volver a pedidos
        </Link>
      </div>

    </div>
  );
}

function Contador({ valor, etiqueta, color }: { valor: number; etiqueta: string; color: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[#2a3672] bg-[#18214f] px-5 py-2.5">
      <span className="size-3.5 rounded-full" style={{ background: color }} />
      <b className="tnum text-[34px] leading-none font-extrabold">{valor}</b>
      <span className="max-w-[110px] text-[15px] leading-tight tracking-wider text-[#9aa4d6] uppercase">
        {etiqueta}
      </span>
    </div>
  );
}

function CabeceraColumna({
  titulo,
  n,
  punto,
  vivo = false,
  fondoN,
  colorTitulo,
  colorN = "#fff",
}: {
  titulo: string;
  n: number;
  punto?: string;
  vivo?: boolean;
  fondoN: string;
  colorTitulo?: string;
  colorN?: string;
}) {
  return (
    <div className="mb-[18px] flex items-center gap-3.5">
      {vivo ? (
        <span className="relative flex size-[18px]">
          <span className="absolute inset-0 animate-ping rounded-full bg-[#3ddc84] opacity-60" />
          <span className="relative size-[18px] rounded-full bg-[#3ddc84]" />
        </span>
      ) : (
        <span className="size-[18px] rounded-full" style={{ background: punto }} />
      )}
      <h2 className="text-[28px] font-extrabold tracking-[0.07em] uppercase" style={{ color: colorTitulo }}>
        {titulo}
      </h2>
      <span
        className="tnum ml-auto grid h-11 min-w-[52px] place-items-center rounded-full px-3.5 text-[24px] font-extrabold"
        style={{ background: fondoN, color: colorN }}
      >
        {n}
      </span>
    </div>
  );
}

function Vacio({ children }: { children: React.ReactNode }) {
  return (
    <p className="grid h-40 place-items-center rounded-[18px] border border-dashed border-[#2a3672] text-[20px] text-[#9aa4d6]">
      {children}
    </p>
  );
}

/** El correlativo grande; el prefijo, si va, más chico para que el número siga mandando. */
function Codigo({ codigo, className }: { codigo: string; className?: string }) {
  const [prefijo, correlativo] = codigoTV(codigo);
  return (
    <span className={cn("tnum tracking-wide", className)}>
      {correlativo ? (
        <>
          {prefijo && <span className="mr-0.5 text-[0.6em] font-bold opacity-60">{prefijo}</span>}
          {correlativo}
        </>
      ) : (
        prefijo
      )}
    </span>
  );
}

function TarjetaCola({
  pedido: p,
  nuevo,
  verCliente,
  tenue,
}: {
  pedido: Pedido;
  nuevo: boolean;
  verCliente: boolean;
  tenue: boolean;
}) {
  const urgencia = urgenciaDe(p);
  return (
    <li
      className={cn(
        "flex items-center gap-4 rounded-[18px] border border-[#2a3672] bg-[#18214f] px-[22px] py-[17px]",
        nuevo && "border-[#f2d40c] shadow-[0_0_0_2px_rgba(242,212,12,.35),0_0_40px_-8px_rgba(242,212,12,.55)]",
        tenue && "opacity-55",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2.5 text-[27px] leading-tight font-extrabold">
          <Codigo codigo={p.codigo} />
          {nuevo && (
            <span className="animate-pulse rounded-lg bg-[#f2d40c] px-2.5 py-1 text-[14px] font-extrabold tracking-wider text-[#1c1800]">
              NUEVO
            </span>
          )}
        </p>
        <p className="mt-0.5 flex items-center gap-2 truncate text-[18px] text-[#9aa4d6]">
          {p.esProvincia && (
            <span className="shrink-0 rounded-lg bg-[#ffa23a]/15 px-2.5 py-0.5 text-[14px] font-bold tracking-wide text-[#ffa23a]">
              PROVINCIA
            </span>
          )}
          {verCliente && <span className="truncate">{p.cliente}</span>}
        </p>
      </div>
      <div className="shrink-0 text-right text-[16px] text-[#9aa4d6]">
        <b
          className={cn(
            "tnum block text-[20px]",
            urgencia === "vencido" ? "text-[#ff5a4e]" : urgencia === "hoy" ? "text-[#ffa23a]" : "text-[#f3f5ff]",
          )}
        >
          {urgencia === "hoy" ? "Hoy" : diaMesTexto(p.fechaPrometida)}
        </b>
        {cuandoTexto(p.fechaPrometida)}
      </div>
    </li>
  );
}

function TarjetaTrabajo({
  pedido: p,
  ahora,
  compacto,
  verCliente,
}: {
  pedido: Pedido;
  ahora: number | null;
  compacto: boolean;
  verCliente: boolean;
}) {
  const urgencia = urgenciaDe(p);
  const desde = entroAEstado(p, "en_proceso");
  const maxItems = compacto ? 1 : 2;
  const items = p.items.slice(0, maxItems);
  const resto = p.items.length - items.length;
  const borde = urgencia === "vencido" ? "#ff5a4e" : urgencia === "hoy" ? "#ffa23a" : "#4f6bff";

  return (
    <li
      className={cn(
        "relative overflow-hidden rounded-[22px] border border-[#33429a] bg-gradient-to-br from-[#1d2860] to-[#18214f]",
        compacto ? "px-6 py-4" : "px-6 pt-[22px] pb-5",
      )}
    >
      <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: borde }} />
      <Codigo codigo={p.codigo} className={cn("block leading-tight font-black", compacto ? "text-[30px]" : "text-[34px]")} />
      {/* La fecha va con el cliente y no con el código: "Vencido · 10 dic" no
          cabe al lado de un código entero. */}
      <div className="mt-1.5 flex items-center gap-3">
        <p className="min-w-0 flex-1 truncate text-[21px] text-[#c9d0f5]">
          {verCliente && p.cliente}
          {verCliente && p.esProvincia && p.envio ? ` · ${p.envio.provincia ?? p.envio.departamento}` : ""}
        </p>
        <span
          className={cn(
            "shrink-0 rounded-[10px] px-3 py-1 text-[17px] font-bold",
            urgencia === "vencido"
              ? "bg-[#ff5a4e]/16 text-[#ff5a4e]"
              : urgencia === "hoy"
                ? "bg-[#ffa23a]/16 text-[#ffa23a]"
                : "bg-white/7 text-[#9aa4d6]",
          )}
        >
          {urgencia === "vencido"
            ? `Vencido · ${diaMesTexto(p.fechaPrometida)}`
            : urgencia === "hoy"
              ? "Para hoy"
              : diaMesTexto(p.fechaPrometida)}
        </span>
      </div>

      <ul className={cn("flex flex-col gap-2", compacto ? "my-3" : "mt-4 mb-[18px]")}>
        {items.map((it) => {
          const Icono = ICONO_CLASE[it.clase];
          return (
            <li key={it.posicion} className="flex items-center gap-3 text-[20px] leading-snug">
              <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-[#4f6bff]/18 text-[#a9b8ff]">
                <Icono className="size-[18px]" />
              </span>
              <span className="line-clamp-2 min-w-0 flex-1">{it.nombre}</span>
              <b className="tnum shrink-0 text-[20px] font-extrabold text-[#f2d40c]">
                ×{it.cantidad.toLocaleString("es-PE")}
              </b>
            </li>
          );
        })}
        {items.length === 0 && (
          <li className="line-clamp-2 text-[19px] text-[#c9d0f5]">{p.detalle || "Sin detalle del trabajo"}</li>
        )}
        {resto > 0 && (
          <li className="pl-[46px] text-[17px] text-[#9aa4d6]">
            + {resto} {resto === 1 ? "ítem más" : "ítems más"}
          </li>
        )}
      </ul>

      <div className="flex items-center gap-3 border-t border-[#2a3672] pt-3.5">
        {p.responsable ? (
          <span
            className="grid size-[42px] shrink-0 place-items-center rounded-full text-[17px] font-extrabold text-[#0b1030]"
            style={{ background: colorDe(p.responsable) }}
          >
            {iniciales(p.responsable)}
          </span>
        ) : (
          <span className="grid size-[42px] shrink-0 place-items-center rounded-full bg-white/10 text-[#9aa4d6]">
            <UserRound className="size-5" />
          </span>
        )}
        <span className={cn("truncate text-[19px] font-semibold", !p.responsable && "text-[#9aa4d6]")}>
          {p.responsable ?? "Sin asignar"}
        </span>
        {desde !== null && ahora !== null && (
          <span className="tnum ml-auto flex shrink-0 items-center gap-2 text-[22px] font-extrabold">
            <span className="size-3 rounded-full bg-[#3ddc84] shadow-[0_0_0_6px_rgba(61,220,132,.18)]" />
            {duracionTexto(ahora - desde)}
          </span>
        )}
      </div>
    </li>
  );
}

function TarjetaListo({
  pedido: p,
  reciente,
  verCliente,
}: {
  pedido: Pedido;
  reciente: boolean;
  verCliente: boolean;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-3.5 rounded-[18px] px-[22px] py-3.5",
        reciente ? "bg-[#f2d40c] text-[#1c1800]" : "bg-[#f2d40c]/16 text-[#f2d40c]",
      )}
    >
      <div className="min-w-0 flex-1">
        <Codigo codigo={p.codigo} className="block text-[34px] leading-tight font-black" />
        {verCliente && <p className="truncate text-[17px] font-semibold opacity-75">{p.cliente}</p>}
      </div>
      <span
        className={cn(
          "shrink-0 rounded-[9px] px-2.5 py-1.5 text-[15px] font-extrabold tracking-wider uppercase",
          reciente ? "bg-black/12" : "bg-[#f2d40c]/15",
        )}
      >
        {DESTINO[p.entrega]}
      </span>
    </li>
  );
}

const ESTILO_AVISO = {
  nuevo: {
    etiqueta: "Nuevo pedido",
    icono: Bell,
    fondo: "linear-gradient(135deg, #fff6a8, #f2d40c 55%)",
    texto: "#1c1800",
    brillo: "rgba(242,212,12,.35)",
  },
  asignado: {
    etiqueta: "Pedido asignado",
    icono: UserRound,
    fondo: "linear-gradient(135deg, #b9c6ff, #6f86ff 60%)",
    texto: "#0b1030",
    brillo: "rgba(111,134,255,.4)",
  },
  listo: {
    etiqueta: "¡Pedido listo!",
    icono: CheckCircle2,
    fondo: "linear-gradient(135deg, #b8f5d2, #3ddc84 60%)",
    texto: "#062414",
    brillo: "rgba(61,220,132,.4)",
  },
} as const;

function Aviso({ aviso, verCliente }: { aviso: AvisoTV; verCliente: boolean }) {
  const p = aviso.pedido;
  const estilo = ESTILO_AVISO[aviso.tipo];
  const Icono = estilo.icono;
  const primero = p.items[0];
  const detalle =
    aviso.tipo === "asignado"
      ? `Ahora lo trabaja ${p.responsable ?? "alguien del taller"}`
      : aviso.tipo === "listo"
        ? `Para entregar en ${DESTINO[p.entrega].toLowerCase()}`
        : primero
          ? `${primero.nombre} ×${primero.cantidad.toLocaleString("es-PE")}${p.items.length > 1 ? ` · +${p.items.length - 1} más` : ""}`
          : `Para el ${diaMesTexto(p.fechaPrometida)}`;

  return (
    <div
      role="status"
      aria-live="assertive"
      className="animate-in fade-in slide-in-from-top-8 zoom-in-95 absolute top-[132px] right-12 flex w-[680px] gap-5 rounded-3xl px-[26px] py-6 duration-500"
      style={{
        background: estilo.fondo,
        color: estilo.texto,
        boxShadow: `0 30px 80px -20px rgba(0,0,0,.7), 0 0 0 6px ${estilo.brillo}, 0 0 90px ${estilo.brillo}`,
      }}
    >
      <span
        className="grid size-[72px] shrink-0 place-items-center rounded-[20px]"
        style={{ background: estilo.texto, color: "#fff" }}
      >
        <Icono className="size-9" />
      </span>
      <div className="min-w-0">
        <p className="text-[16px] font-extrabold tracking-[0.12em] uppercase opacity-70">{estilo.etiqueta}</p>
        <p className="mt-0.5 truncate text-[34px] leading-tight font-black">
          <Codigo codigo={p.codigo} />
          {verCliente && <> · {p.cliente}</>}
        </p>
        <p className="mt-1 line-clamp-2 text-[20px] font-semibold">{detalle}</p>
      </div>
    </div>
  );
}
