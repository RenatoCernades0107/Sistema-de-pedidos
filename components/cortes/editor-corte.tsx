"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Loader2, Plus, X } from "lucide-react";
import type { RespuestaPrecios } from "@/app/api/cortes/precios/route";
import {
  MODALIDADES,
  esMezcla,
  type CalculoCorte,
  type EleccionPlancha,
  type FijasCorte,
  type Modalidad,
  type PiezaPedida,
} from "@/lib/cortes/calcular";
import { colorDe, type GrupoPlancha } from "@/lib/cortes/catalogo";
import type { ConfigCortes } from "@/lib/cortes/config";
import { LUGARES_CORTE, lugarDeCorte, planchasPorFormato, planchasTexto, type LugarCorte } from "@/lib/cortes/guardado";
import { contenedoresDe } from "@/lib/sobrantes";
import { problemaForma } from "@/lib/cortes/figuras";
import {
  FILA_VACIA,
  aNumero,
  filaCompleta,
  filaRectangular,
  medirDibujo,
  piezaDeFila,
  type FilaPieza,
} from "@/lib/cortes/filas-piezas";
import { corteCambiado, estadoInicialCorte, filasEscritas, type BorradorCorte } from "@/lib/borradores-editores";
import { money } from "@/lib/formato";
import type { LineaCorte } from "@/lib/lineas-cotizacion";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Campo, Opciones } from "@/components/ui/campo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useCerrarConAviso } from "@/components/ui/confirmar-descarte";
import { OpcionesPlancha, faltantesDeStock, useStock, type OpcionSobrante } from "./opciones-plancha";
import { SelectorMaterialPasos } from "./selector-material-pasos";
import { PlanosPaginados } from "./planos-paginados";
import { DescargarDxf } from "./descargar-dxf";
import { FilaPiezaCorte } from "./fila-pieza";
import { CargarArchivoCorte } from "./cargar-archivo";
import type { EdicionPlano, MedidaEditable } from "./plano-editable";
import { useOpcionesCorte } from "./use-opciones-corte";

type CorteNuevo = Omit<LineaCorte, "tipo" | "clave"> & { clave?: string };

/**
 * Las filas que ya son una pieza (con sus medidas y su cantidad) y, por fila, lo
 * que impide cortarla: una figura imposible, o una que no sea rectángulo en un
 * corte manual. Las filas con problema no entran al cálculo.
 */
function piezasDe(filas: FilaPieza[], modalidad: Modalidad, espesorMm: number) {
  const piezas: PiezaPedida[] = [];
  /** De qué fila sale cada pieza (las filas incompletas o con problema no dan pieza). */
  const filaDePieza: number[] = [];
  const errores = new Map<number, string>();
  filas.forEach((f, i) => {
    const pieza = piezaDeFila(f);
    if (!pieza) return;
    if (modalidad === "manual" && !filaRectangular(f)) {
      errores.set(i, "Con corte manual solo salen rectángulos simples: esta pieza va con láser.");
      return;
    }
    const problema = pieza.forma ? problemaForma(pieza.forma, espesorMm) : null;
    if (problema) {
      errores.set(i, problema);
      return;
    }
    piezas.push(pieza);
    filaDePieza.push(i);
  });
  return { piezas, errores, filaDePieza };
}

/*
 * Las piezas fijas se recuerdan por FILA (`f<fila>#<copia>`): si una fila de
 * arriba queda incompleta, las piezas del cálculo se corren de número pero la
 * fija sigue siendo de su fila. Al calcular y al guardar se pasan a los números
 * de pieza, que son los del cálculo y los del servidor.
 */
const partesId = (id: string) => {
  const m = /^f(\d+)#(\d+)$/.exec(id);
  return m ? { n: Number(m[1]) - 1, copia: Number(m[2]) } : null;
};
function fijasDePiezas(fijas: FijasCorte | null, filaDePieza: number[]): FijasCorte | undefined {
  if (!fijas?.piezas.length) return undefined;
  const piezas = fijas.piezas.flatMap((f) => {
    const p = partesId(f.id);
    const j = p ? filaDePieza.indexOf(p.n) : -1;
    return j < 0 ? [] : [{ ...f, id: `f${j + 1}#${p!.copia}` }];
  });
  return piezas.length ? { formato: fijas.formato, piezas } : undefined;
}
const idDeFila = (id: string, filaDePieza: number[]) => {
  const p = partesId(id);
  const fila = p ? filaDePieza[p.n] : undefined;
  return fila === undefined ? null : `f${fila + 1}#${p!.copia}`;
};

/* ── Precios y stock ───────────────────────────────────────────────────────── */

type Precios = RespuestaPrecios["precios"];
type Sobrantes = RespuestaPrecios["sobrantes"];
const SIN_SOBRANTES: Sobrantes = { taller: [], tienda: [] };

/** Los precios de un material no cambian mientras se arma un corte: se piden una vez. */
const preciosVistos = new Map<string, { precios: Precios; sobrantes: Sobrantes }>();

export function usePrecios(grupoId: string | null) {
  const [estado, setEstado] = useState<{
    grupoId: string;
    precios: Precios | null;
    sobrantes: Sobrantes;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (!grupoId) return;
    const visto = preciosVistos.get(grupoId);
    if (visto) return;

    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(`/api/cortes/precios?grupo=${grupoId}`, { signal: ctrl.signal });
        const json = (await res.json()) as RespuestaPrecios & { error?: string };
        if (!res.ok) {
          setEstado({ grupoId, precios: null, sobrantes: SIN_SOBRANTES, error: json.error ?? "No se pudieron leer los precios." });
          return;
        }
        preciosVistos.set(grupoId, { precios: json.precios, sobrantes: json.sobrantes ?? SIN_SOBRANTES });
        setEstado({ grupoId, precios: json.precios, sobrantes: json.sobrantes ?? SIN_SOBRANTES, error: null });
      } catch {
        if (!ctrl.signal.aborted) {
          setEstado({ grupoId, precios: null, sobrantes: SIN_SOBRANTES, error: "No se pudieron leer los precios. Revisa la conexión." });
        }
      }
    })();
    return () => ctrl.abort();
  }, [grupoId]);

  const nada = { precios: null, sobrantes: SIN_SOBRANTES, error: null };
  if (!grupoId) return nada;
  const visto = preciosVistos.get(grupoId);
  if (visto) return { ...visto, error: null };
  return estado?.grupoId === grupoId ? estado : nada;
}

/* ── El editor ─────────────────────────────────────────────────────────────── */

/**
 * Arma un corte a medida: de qué material, cómo se corta y qué piezas.
 *
 * El cálculo corre aquí mismo, a cada tecla, sobre todos los formatos de plancha
 * de ese material. De ahí salen los tres más convenientes, y solo por esos se le
 * pregunta a Odoo si hay stock —una vez, por los tres—. Queda elegido el más
 * pequeño que tenga planchas suficientes.
 *
 * Lo que se lleva armado viaja al borrador del formulario (`alCambiarBorrador`):
 * si se sale a mitad, al retomar el borrador el editor abre como quedó.
 */
export function EditorCorte({
  catalogo,
  config,
  inicial,
  borrador = null,
  alCambiarBorrador,
  alGuardar,
  alCerrar,
}: {
  catalogo: GrupoPlancha[];
  config: ConfigCortes;
  /** El corte que se está editando; `null` para uno nuevo. */
  inicial: LineaCorte | null;
  /** Lo que quedó a medias en un borrador: el editor arranca así. */
  borrador?: BorradorCorte | null;
  /** Lo armado hasta ahora, para el borrador; `null` si no hay nada que perder. */
  alCambiarBorrador?: (borrador: BorradorCorte | null) => void;
  alGuardar: (corte: CorteNuevo) => void;
  alCerrar: () => void;
}) {
  /** Cómo abrió (la línea o vacío) y cómo arranca (eso, o lo del borrador). */
  const [alAbrir] = useState(() => estadoInicialCorte(inicial));
  const [arranque] = useState(() => estadoInicialCorte(inicial, borrador));
  const [grupoId, setGrupoId] = useState<string | null>(arranque.grupoId);
  const [modalidad, setModalidad] = useState<Modalidad>(arranque.modalidad);
  /** Dónde se hace un corte manual. El láser va siempre al taller. */
  const [lugarManual, setLugarManual] = useState<LugarCorte>(arranque.lugar);
  const lugar = lugarDeCorte({ modalidad, lugar: lugarManual });
  const [filas, setFilas] = useState<FilaPieza[]>(arranque.filas);
  /** Las filas con sus esquinas y orificios a la vista: las que ya tienen alguno, al abrir. */
  const [abiertas, setAbiertas] = useState<Set<number>>(
    () => new Set(arranque.filas.flatMap((f, i) => (f.perforar || f.radio ? [i] : []))),
  );
  /** La plancha o el sobrante que eligió la persona. Mientras sea `null`, manda la sugerencia. */
  const [eleccion, setEleccion] = useState<EleccionPlancha | null>(arranque.eleccion);
  /**
   * Los formatos con que puede calcular el optimizador, por código. `null`:
   * todos los del material (lo normal). Se fija al marcar o desmarcar alguno.
   */
  const [permitidos, setPermitidos] = useState<string[] | null>(arranque.permitidos);
  /** Sugerir la mejor opción aunque haya que comprar planchas: el stock solo se avisa. */
  const [ignorarStock, setIgnorarStock] = useState(arranque.ignorarStock);
  /** Las piezas puestas a mano en el plano (por fila: ver `fijasDePiezas`). */
  const [fijas, setFijas] = useState<FijasCorte | null>(arranque.fijas ?? null);

  const anchos = useRef(new Map<number, HTMLInputElement>());
  /**
   * La fila que tiene que recibir el foco en cuanto exista. No se puede enfocar
   * en el momento: la fila todavía no está pintada cuando se pide.
   */
  const porEnfocar = useRef<number | null>(null);

  const grupo = catalogo.find((g) => g.id === grupoId) ?? null;
  const { precios, sobrantes, error: errorPrecios } = usePrecios(grupoId);
  const { piezas, errores, filaDePieza } = useMemo(
    () => piezasDe(filas, modalidad, grupo?.espesorMm ?? 0),
    [filas, modalidad, grupo?.espesorMm],
  );
  const fijasPiezas = useMemo(() => fijasDePiezas(fijas, filaDePieza), [fijas, filaDePieza]);
  const entrada = useMemo(
    () =>
      grupo
        ? {
            piezas,
            espesorMm: grupo.espesorMm,
            modalidad,
            rotable: grupo.rotable,
            ...(fijasPiezas ? { fijas: fijasPiezas } : {}),
          }
        : null,
    [grupo, piezas, modalidad, fijasPiezas],
  );
  /** Todos los formatos del material que Odoo vende. */
  const todosLosFormatos = useMemo(
    () =>
      grupo && precios
        ? grupo.formatos
            .filter((f) => precios[f.codigo])
            .map((f) => ({ codigo: f.codigo, ancho: f.anchoCm, alto: f.largoCm, precio: precios[f.codigo].precio }))
        : [],
    [grupo, precios],
  );
  /** Los que se dejan usar al optimizador: solo con ellos se calcula y se combina. */
  const formatos = useMemo(() => {
    if (!permitidos) return todosLosFormatos;
    const elegidos = todosLosFormatos.filter((f) => permitidos.includes(f.codigo));
    // Si ninguno de los marcados existe ya (otro material, salió del catálogo), todos.
    return elegidos.length > 0 ? elegidos : todosLosFormatos;
  }, [todosLosFormatos, permitidos]);
  const usaTodos = formatos.length === todosLosFormatos.length;

  const cambiarPermitido = (codigo: string, usar: boolean) => {
    const actuales = formatos.map((f) => f.codigo);
    const nuevos = usar ? [...actuales, codigo] : actuales.filter((c) => c !== codigo);
    if (nuevos.length === 0) return;
    // Todos marcados es lo mismo que no limitar: así un formato nuevo del catálogo entra solo.
    setPermitidos(nuevos.length === todosLosFormatos.length ? null : nuevos);
    // Un formato elegido a mano que se desmarca deja de valer: vuelve a la sugerencia.
    if (!usar && eleccion?.tipo === "formato" && eleccion.codigo === codigo) soltarEleccion();
  };

  /** Vuelve a la sugerencia: las piezas puestas a mano eran de la plancha elegida. */
  const soltarEleccion = () => {
    setEleccion(null);
    setFijas(null);
  };
  /** Otra plancha elegida: las fijas solo valen en el formato donde se pusieron. */
  const elegirPlancha = (e: EleccionPlancha | null) => {
    setEleccion(e);
    if (!(e?.tipo === "formato" && e.codigo === fijas?.formato)) setFijas(null);
  };
  // Los sobrantes del almacén donde se corta.
  const delAlmacen = useMemo(
    () => (grupo?.sobrantesActivo ? sobrantes[lugar] : []),
    [grupo, sobrantes, lugar],
  );

  /*
   * El cálculo pesado (sugerencia, cada formato, cada sobrante) corre en un Web
   * Worker tras una pausa corta al escribir: las teclas no esperan al optimizador.
   */
  const pedido = useMemo(
    () => (entrada ? { entrada, formatos, config, sobrantes: contenedoresDe(delAlmacen) } : null),
    [entrada, formatos, config, delAlmacen],
  );
  const { calculos, porFormato, porSobrante, pedido: calculado, calculando } = useOpcionesCorte(pedido);
  /** La figura de cada pieza del cálculo a la vista, para dibujarla en el plano. */
  const formas = useMemo(() => (calculado?.entrada.piezas ?? []).map((p) => p.forma), [calculado]);

  /** Cada sobrante, primero él y lo demás de la plancha más chica que sirva. */
  const opcionesSobrante: OpcionSobrante[] = useMemo(
    () =>
      delAlmacen.map((s) => {
        const i = calculado?.sobrantes.findIndex((c) => c.id === s.codigo) ?? -1;
        return { codigo: s.codigo, largo: s.largo, ancho: s.ancho, calculo: i >= 0 ? (porSobrante[i] ?? null) : null };
      }),
    [delAlmacen, calculado, porSobrante],
  );

  const { stock, porAlmacen, validando, fallo: falloStock } = useStock(formatos.map((f) => f.codigo));

  // Cada formato que abre, con su propio stock.
  const alcanza = (c: CalculoCorte) =>
    planchasPorFormato(c).every(({ formato, cantidad }) => {
      const hay = stock?.[formato.codigo];
      return typeof hay === "number" && hay >= cantidad;
    });
  /*
   * La sugerencia es la mejor que sale del stock. Si ninguna alcanza (o Odoo no
   * contesta), la mejor igual: se avisa cuántas planchas hay que comprar, pero
   * no se pierde la venta. Con `ignorarStock`, la mejor sin mirar el stock.
   * Mientras se valida el stock no se sugiere nada, salvo si se ignora.
   */
  const mejor = calculos.find((c) => !c.problema) ?? null;
  const sugerido = ignorarStock
    ? mejor
    : stock
      ? (calculos.find((c) => !c.problema && alcanza(c)) ?? mejor)
      : falloStock
        ? mejor
        : null;
  const elegido =
    eleccion === null
      ? sugerido
      : eleccion.tipo === "formato"
        ? (porFormato.find((c) => c.formato.codigo === eleccion.codigo) ?? null)
        : (opcionesSobrante.find((o) => o.codigo === eleccion.codigo)?.calculo ?? null);

  /** Lo que falta en el almacén para cortar lo elegido, por formato. Sin dato de Odoo, nada. */
  const porComprar = elegido && stock ? faltantesDeStock(elegido, stock) : [];

  const sinOdoo = grupo && precios ? grupo.formatos.filter((f) => !precios[f.codigo]) : [];
  const listo = !!grupo && !!elegido && !elegido.problema && errores.size === 0 && !calculando;

  const elegirGrupo = (g: GrupoPlancha) => {
    setGrupoId(g.id);
    soltarEleccion();
    setPermitidos(null);
    // Con el material elegido, lo siguiente son las medidas.
    porEnfocar.current = 0;
  };

  const cambiarFila = (i: number, fila: FilaPieza) => {
    setFilas((fs) => fs.map((f, j) => (j === i ? fila : f)));
    // Con piezas puestas a mano se sigue en la plancha elegida: el resto se reacomoda.
    if (!fijas) setEleccion(null);
  };

  const quitarFila = (i: number) => {
    setFilas((fs) => fs.filter((_, j) => j !== i));
    // Las de abajo suben un lugar.
    setAbiertas((a) => new Set([...a].flatMap((j) => (j < i ? [j] : j > i ? [j - 1] : []))));
    if (fijas) {
      // Las fijas de esa fila se van; las de abajo suben con su fila.
      const piezas = fijas.piezas.flatMap((f) => {
        const p = partesId(f.id);
        if (!p || p.n === i) return [];
        return [{ ...f, id: p.n > i ? `f${p.n}#${p.copia}` : f.id }];
      });
      setFijas(piezas.length ? { ...fijas, piezas } : null);
    } else setEleccion(null);
  };

  const agregarFila = () => {
    porEnfocar.current = filas.length;
    setFilas((fs) => [...fs, FILA_VACIA]);
  };

  /** Un archivo cargado: en la fila vacía del final, o en una nueva. */
  const agregarArchivo = (fila: FilaPieza) => {
    setFilas((fs) => {
      const ultima = fs[fs.length - 1];
      return ultima && filasEscritas([ultima]).length === 0 ? [...fs.slice(0, -1), fila] : [...fs, fila];
    });
    if (!fijas) setEleccion(null);
  };

  /** Enter en la cantidad: otra medida. Así se dictan las piezas sin soltar el teclado. */
  const enterEnCantidad = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const f = filas[i];
    if (i === filas.length - 1 && filaCompleta(f)) agregarFila();
    else anchos.current.get(i + 1)?.focus();
  };

  const guardar = () => {
    if (!grupo || !elegido || !listo) return;
    alGuardar({
      clave: inicial?.clave,
      grupoId: grupo.id,
      material: grupo.material,
      color: colorDe(grupo),
      espesorMm: grupo.espesorMm,
      rotable: grupo.rotable,
      modalidad,
      lugar,
      piezas,
      eleccion,
      formatosPermitidos: usaTodos ? null : formatos.map((f) => f.codigo),
      fijas: fijasPiezas && eleccion?.tipo === "formato" ? fijasPiezas : null,
      calculo: elegido,
    });
  };

  /* ── Mover y medir en el plano ── */

  /** Por qué no se puede poner a mano en el plano a la vista; `null` si se puede. */
  const bloqueoEdicion = !elegido
    ? null
    : esMezcla(elegido)
      ? "Para mover piezas a mano, elige un solo formato de plancha (esta sugerencia mezcla formatos)."
      : elegido.planchas.some((p) => p.origen.tipo !== "plancha")
        ? "Para mover piezas a mano, elige una plancha nueva (esta opción usa sobrantes del almacén)."
        : null;

  const filaDeId = (id: string) => {
    const f = idDeFila(id, filaDePieza);
    return f ? partesId(f)!.n : -1;
  };
  const edicion: EdicionPlano | undefined = elegido
    ? {
        fijas: new Set(fijasPiezas?.piezas.map((f) => f.id) ?? []),
        margen: config.corte.margen,
        rotable: !!grupo?.rotable,
        medida: (id): MedidaEditable | null => {
          const i = filaDeId(id);
          const f = filas[i];
          if (!f) return null;
          const figura = f.figura ?? "rectangulo";
          const ancho = aNumero(f.ancho);
          const uniforme = figura === "cuadrado" || figura === "circulo" || figura === "poligono";
          const alto = uniforme ? ancho : aNumero(f.alto);
          return {
            ancho,
            alto,
            redimensionable: figura !== "anillo" && !(figura === "rectangulo" && f.perforar),
            soloProporcional: uniforme,
            ...(figura === "archivo" ? { proporcional: f.proporcional !== false } : {}),
          };
        },
        alMover: (id, plancha, x, y, rotada) => {
          const idFila = idDeFila(id, filaDePieza);
          if (!idFila) return;
          const codigo = elegido.formato.codigo;
          setEleccion({ tipo: "formato", codigo });
          setFijas((actual) => {
            const otras = actual?.formato === codigo ? actual.piezas.filter((f) => f.id !== idFila) : [];
            return { formato: codigo, piezas: [...otras, { id: idFila, plancha, x, y, rotada }] };
          });
        },
        alMedir: (id, ancho, alto) => {
          const i = filaDeId(id);
          const f = filas[i];
          if (!f) return;
          const t = (x: number) => String(+x.toFixed(2));
          const figura = f.figura ?? "rectangulo";
          // El plano ya resolvió la proporción: aquí van las dos medidas tal cual.
          if (figura === "cuadrado" || figura === "circulo" || figura === "poligono") cambiarFila(i, { ...f, ancho: t(ancho) });
          else cambiarFila(i, { ...f, ancho: t(ancho), alto: t(alto) });
        },
        alProporcional: (id, v) => {
          const i = filaDeId(id);
          const f = filas[i];
          if (f) cambiarFila(i, v ? medirDibujo({ ...f, proporcional: true }, "ancho", f.ancho) : { ...f, proporcional: false });
        },
        alSoltar: (id) => {
          const idFila = idDeFila(id, filaDePieza);
          setFijas((actual) => {
            const piezas = actual?.piezas.filter((f) => f.id !== idFila) ?? [];
            return actual && piezas.length ? { ...actual, piezas } : null;
          });
        },
        alSoltarTodas: () => setFijas(null),
      }
    : undefined;

  /* Cerrar con medidas escritas o el material cambiado pregunta antes: se perdería. */
  const actual = { grupoId, modalidad, lugar: lugarManual, filas, eleccion, permitidos, ignorarStock, fijas };
  const sucio = corteCambiado(actual, alAbrir);

  /* Lo mismo que se perdería al cerrar es lo que se lleva el borrador del formulario. */
  const enBorrador = sucio ? JSON.stringify(actual) : null;
  const reportar = useRef(alCambiarBorrador);
  useEffect(() => {
    reportar.current = alCambiarBorrador;
  });
  useEffect(() => {
    reportar.current?.(
      enBorrador ? { tipo: "corte", clave: inicial?.clave ?? null, ...(JSON.parse(enBorrador) as typeof actual) } : null,
    );
  }, [enBorrador, inicial?.clave]);
  const { pedirCierre, dialogo } = useCerrarConAviso(sucio, alCerrar, {
    titulo: inicial ? "¿Descartar los cambios del corte?" : "¿Descartar este corte?",
    descripcion: inicial
      ? "El corte se queda como estaba y lo que cambiaste se pierde."
      : "No se agrega y las medidas que escribiste se pierden.",
  });

  return (
    <>
    {dialogo}
    <Dialog open onOpenChange={(abierto) => !abierto && pedirCierre()}>
      <DialogContent
        className="flex max-h-[92dvh] flex-col gap-0 p-0 sm:max-w-3xl lg:max-w-7xl"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            // Que no llegue al formulario de debajo: aquí Ctrl+Enter agrega el corte.
            e.preventDefault();
            e.stopPropagation();
            guardar();
          }
        }}
      >
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle>{inicial ? "Editar corte" : "Corte a medida"}</DialogTitle>
          <DialogDescription>
            Elige el material y las piezas, de la figura que sean. La plancha, el precio y el stock los resuelve el sistema.
          </DialogDescription>
        </DialogHeader>

        {/*
          Dos columnas desde `lg`: a la izquierda el formulario y a la derecha el
          plano, cada una con su propio scroll para ver el plano mientras se
          escriben las piezas. Por debajo de `lg` se apilan y scrollea todo junto.
        */}
        <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:overflow-hidden">
        <div className="flex flex-col gap-5 px-5 py-4 lg:min-h-0 lg:overflow-y-auto">
          {/* 1. Material */}
          <SelectorMaterialPasos
            catalogo={catalogo}
            grupo={grupo}
            alElegir={elegirGrupo}
            alCambiar={() => {
              setGrupoId(null);
              soltarEleccion();
            }}
            autoFocus
          />

          {grupo && (
            <>
              {/* 2. Cómo se corta */}
              <Campo grupo label="Tipo de corte">
                <Opciones
                  valores={[modalidad]}
                  onToggle={(v) => {
                    setModalidad(v as Modalidad);
                    soltarEleccion();
                  }}
                  opciones={Object.entries(MODALIDADES).map(([valor, label]) => ({ valor, label }))}
                />
              </Campo>
              {modalidad === "manual" ? (
                <Campo grupo label="Dónde se corta">
                  <Opciones
                    valores={[lugarManual]}
                    onToggle={(v) => {
                      setLugarManual(v as LugarCorte);
                      soltarEleccion();
                    }}
                    opciones={Object.entries(LUGARES_CORTE).map(([valor, label]) => ({ valor, label }))}
                  />
                </Campo>
              ) : (
                <p className="text-muted-foreground -mt-2 text-xs">El corte láser se hace en el taller.</p>
              )}

              {/* 3. Piezas */}
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-medium">
                  Piezas <span className="text-muted-foreground font-normal">(medidas en centímetros)</span>
                </p>
                <ol className="flex flex-col gap-2.5">
                  {filas.map((f, i) => (
                    <FilaPiezaCorte
                      key={i}
                      fila={f}
                      numero={i + 1}
                      soloRectangulo={modalidad === "manual"}
                      abierta={abiertas.has(i)}
                      error={errores.get(i) ?? null}
                      refPrimera={(el) => {
                        if (!el) {
                          anchos.current.delete(i);
                          return;
                        }
                        anchos.current.set(i, el);
                        if (porEnfocar.current === i) {
                          porEnfocar.current = null;
                          el.focus();
                        }
                      }}
                      alCambiar={(fila) => cambiarFila(i, fila)}
                      alAbrir={(abrir) =>
                        setAbiertas((a) => {
                          const b = new Set(a);
                          if (abrir) b.add(i);
                          else b.delete(i);
                          return b;
                        })
                      }
                      alQuitar={filas.length > 1 ? () => quitarFila(i) : undefined}
                      alEnterCantidad={(e) => enterEnCantidad(e, i)}
                    />
                  ))}
                </ol>
                <div className="flex flex-wrap items-start gap-x-3">
                  <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-2 gap-1" onClick={agregarFila}>
                    <Plus />
                    Otra medida
                  </Button>
                  {modalidad === "laser" && <CargarArchivoCorte alCargar={agregarArchivo} />}
                </div>
              </div>

              {/* 4. Formatos */}
              {errorPrecios && (
                <p role="alert" className="text-destructive text-sm">
                  {errorPrecios}
                </p>
              )}
              {!precios && !errorPrecios && (
                <p className="text-muted-foreground flex items-center gap-2 text-sm">
                  <Loader2 className="size-4 animate-spin" />
                  Leyendo los precios de las planchas…
                </p>
              )}
              {precios && piezas.length === 0 && (
                <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-5 text-center text-sm">
                  Elige la figura y escribe las medidas y la cantidad de cada pieza para ver qué plancha conviene.
                </p>
              )}
              {precios && piezas.length > 0 && !calculando && calculos.length === 0 && (
                <p role="alert" className="text-destructive text-sm">
                  Ninguna plancha de este material existe en Odoo con su código. Revisa el catálogo en Configuración.
                </p>
              )}

              {todosLosFormatos.length > 1 && piezas.length > 0 && (
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="text-xs font-medium">
                    Formatos a usar{" "}
                    <span className="text-muted-foreground font-normal">
                      · el optimizador calcula y combina solo con los marcados
                    </span>
                  </legend>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5" data-testid="formatos-permitidos">
                    {todosLosFormatos.map((f) => {
                      const marcado = formatos.some((x) => x.codigo === f.codigo);
                      return (
                        <label key={f.codigo} className="flex cursor-pointer items-center gap-2 text-xs">
                          <Checkbox
                            checked={marcado}
                            // El último marcado no se desmarca: sin formatos no hay cálculo.
                            disabled={marcado && formatos.length === 1}
                            onCheckedChange={(v) => cambiarPermitido(f.codigo, v === true)}
                          />
                          <span className="tnum">
                            {f.ancho}×{f.alto}
                          </span>
                          <span className="text-muted-foreground font-mono">{f.codigo}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              {porFormato.length > 0 && (
                <div className="flex flex-col gap-2">
                  <OpcionesPlancha
                    formatos={porFormato}
                    sobrantes={opcionesSobrante}
                    almacenSobrantes={lugar}
                    sugerido={sugerido}
                    eleccion={eleccion}
                    alElegir={elegirPlancha}
                    stock={stock}
                    porAlmacen={porAlmacen}
                    validando={validando}
                    falloStock={falloStock}
                    ignorarStock={ignorarStock}
                    alIgnorarStock={(v) => {
                      setIgnorarStock(v);
                      soltarEleccion();
                    }}
                  />
                  {sinOdoo.length > 0 && (
                    <p className="text-muted-foreground text-xs">
                      Sin producto en Odoo, y por eso fuera de la comparación: {sinOdoo.map((f) => f.codigo).join(", ")}.
                    </p>
                  )}
                </div>
              )}

              {/* 5. El elegido, en detalle */}
              {elegido && !elegido.problema && (
                <div className="flex flex-col gap-3">
                  <dl className="bg-muted/30 flex flex-col gap-1 rounded-lg border px-3 py-2.5 text-sm">
                    {elegido.desglose.map((d, i) => (
                      <div key={i} className={cn("flex items-baseline justify-between gap-4", d.esTotal && "border-t pt-1.5")}>
                        <dt className={d.esTotal ? "font-medium" : "text-muted-foreground"}>{d.etiqueta}</dt>
                        <dd className={cn("tnum shrink-0", d.esTotal && "text-base font-semibold")}>{money(d.monto)}</dd>
                      </div>
                    ))}
                  </dl>
                  {porComprar.length > 0 && (
                    <p role="status" className="text-st-observado bg-st-observado-soft rounded-lg px-3 py-2 text-xs">
                      <span className="font-medium">Hay que comprar </span>
                      {porComprar
                        .map(
                          (f) =>
                            `${f.faltan} ${f.faltan === 1 ? "plancha" : "planchas"} ${f.codigo} (${f.ancho}×${f.alto}; hay ${f.hay}, se necesitan ${f.necesita})`,
                        )
                        .join(" y ")}
                      .
                    </p>
                  )}
                  {elegido.planchas.some((p) => p.origen.tipo === "sobrante") && (
                    <p className="text-muted-foreground text-xs">
                      El precio es el de planchas nuevas; el corte sale en parte de sobrantes del almacén, que quedan
                      reservados al registrar el pedido.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* El plano: a la derecha en pantallas anchas, debajo en el celular. */}
        <div className="bg-muted/20 relative border-t px-5 py-4 lg:min-h-0 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          {calculando && piezas.length > 0 && (
            <p
              role="status"
              className="text-muted-foreground bg-background/90 absolute top-2 right-3 z-10 flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
            >
              <Loader2 className="size-3.5 animate-spin" />
              Calculando…
            </p>
          )}
          {elegido && fijas && elegido.problema && (
            <p role="alert" className="text-destructive mb-2 text-xs">
              {elegido.problema}{" "}
              <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={() => setFijas(null)}>
                Soltar las piezas puestas a mano
              </Button>
            </p>
          )}
          {elegido && (!elegido.problema || (fijas && elegido.planchas.length > 0)) ? (
            <>
              {/* El láser lee un DXF: todo el corte en uno o una plancha por archivo. */}
              {modalidad === "laser" && !elegido.problema && (
                <div className="mb-3 flex justify-end">
                  <DescargarDxf
                    planchas={elegido.planchas}
                    kerfCm={config.corte.kerfLaser}
                    formas={formas}
                    nombre={["corte", grupo?.material, grupo ? colorDe(grupo) : null, grupo ? `${grupo.espesorMm}mm` : null]}
                  />
                </div>
              )}
              <PlanosPaginados
                planchas={elegido.planchas}
                formas={formas}
                edicion={edicion}
                bloqueoEdicion={bloqueoEdicion}
              />
            </>
          ) : (
            <p className="text-muted-foreground hidden min-h-48 items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center text-sm lg:flex lg:h-full">
              El plano del corte aparecerá aquí cuando haya piezas y una plancha elegida.
            </p>
          )}
        </div>
        </div>

        <DialogFooter className="m-0 flex-row items-center border-t px-5 py-3">
          <div className="min-w-0 flex-1">
            {elegido && !elegido.problema ? (
              <>
                <p className="text-muted-foreground text-xs">
                  {planchasTexto(elegido)} · {elegido.piezas} {elegido.piezas === 1 ? "pieza" : "piezas"}
                </p>
                <p className="tnum text-lg leading-tight font-semibold" data-testid="total-corte">
                  {money(elegido.total)}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground text-xs">{elegido?.problema ?? "Todavía no hay un corte que agregar."}</p>
            )}
          </div>
          {/* En el celular basta la X de arriba: aquí el ancho es para el total. */}
          <Button type="button" variant="ghost" onClick={pedirCierre} className="hidden sm:inline-flex">
            <X />
            Cancelar
          </Button>
          <Button type="button" onClick={guardar} disabled={!listo}>
            {inicial ? "Guardar corte" : "Agregar corte"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
