"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ChevronDown, CircleHelp, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { actualizarRotacion } from "@/app/(app)/metricas/acciones";
import { espesorTexto } from "@/lib/cortes/catalogo";
import { moneyEntero, numero } from "@/lib/formato";
import {
  CONCENTRACION_ALTA,
  CORTE_A,
  CORTE_B,
  MESES_SIN_MOVIMIENTO,
  calcularIndicadores,
  diasDelPeriodo,
  resumir,
  type ClaseAbc,
  type IndicadoresProducto,
} from "@/lib/rotacion";
import type { DatosRotacion } from "@/lib/rotacion-servidor";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilaKpis, Kpi, Seccion, Vacio } from "./piezas";

/** Una medida de plancha, de menor a mayor: "122×183" antes que "122×244". */
const porMedida = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

const PERIODOS_MESES = { "1": "Este mes", "3": "Últimos 3 meses", "6": "Últimos 6 meses", "12": "Últimos 12 meses" } as const;
const COBERTURAS = { "1": "1 mes", "2": "2 meses", "3": "3 meses" } as const;

type Orden = "producto" | "stock" | "salidas" | "mediana" | "promedio" | "rotacion" | "dias" | "valor" | "abc" | "reponer";

const DEC = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const veces = (n: number | null) => (n === null ? "—" : `${DEC.format(n)}×`);

/** Para ordenar: lo que no tiene valor (sin salidas, sin costo) va siempre al final. */
const clave: Record<Orden, (p: IndicadoresProducto) => number | string | null> = {
  producto: (p) => p.nombre,
  stock: (p) => p.stockActual,
  salidas: (p) => p.salidas,
  mediana: (p) => p.medianaMensual,
  promedio: (p) => p.ritmoMensual,
  rotacion: (p) => p.rotacionAnual,
  dias: (p) => p.diasDeInventario,
  valor: (p) => p.valorStock,
  abc: (p) => p.abc,
  reponer: (p) => p.reponer,
};

const TEXTO_REGULARIDAD = {
  concentrada: {
    etiqueta: "Concentrado en una venta",
    ayuda: (p: IndicadoresProducto) =>
      `Una sola salida de ${numero(p.mayorSalida)} fue el ${Math.round((p.concentracion ?? 0) * 100)} % de lo que salió. Revisa si se va a repetir antes de reponer.`,
  },
  esporadica: {
    etiqueta: "Esporádico",
    ayuda: (p: IndicadoresProducto) => `Salió en ${p.mesesConSalida} de ${p.mesesDelPeriodo} meses.`,
  },
  irregular: {
    etiqueta: "Irregular",
    ayuda: () => "Sale seguido, pero lo que sale cada mes varía mucho.",
  },
} as const;

const hace = (iso: string) =>
  new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

function EtiquetaAbc({ abc }: { abc: ClaseAbc | null }) {
  if (!abc) return <span className="text-muted-foreground">—</span>;
  return (
    <Badge variant={abc === "A" ? "default" : "secondary"} className="tnum">
      {abc}
    </Badge>
  );
}

/**
 * Un filtro de varios valores a la vez: se marcan los que se quieren ver y no
 * se cierra al marcar, para elegir varios de corrido. Sin nada marcado no filtra.
 */
function FiltroMultiple({
  etiqueta,
  opciones,
  elegidas,
  alCambiar,
}: {
  etiqueta: string;
  opciones: { valor: string; texto: string }[];
  elegidas: string[];
  alCambiar: (v: string[]) => void;
}) {
  const n = elegidas.length;
  const resumen = n === 0 ? "todos" : n === 1 ? (opciones.find((o) => o.valor === elegidas[0])?.texto ?? elegidas[0]) : `${n} elegidos`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="default" aria-label={`Filtrar por ${etiqueta.toLowerCase()}`} className={cn(n > 0 && "border-primary/50")}>
            {etiqueta}: {resumen}
            <ChevronDown className="text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="max-h-80 min-w-48 overflow-y-auto">
        {/* Base UI exige el label dentro de un grupo; suelto revienta al abrir el menú. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>{etiqueta}</DropdownMenuLabel>
          {opciones.length === 0 && <p className="text-muted-foreground px-2 py-1.5 text-xs">Sin opciones.</p>}
          {opciones.map((o) => (
            <DropdownMenuCheckboxItem
              key={o.valor}
              checked={elegidas.includes(o.valor)}
              closeOnClick={false}
              onCheckedChange={(marcada) => alCambiar(marcada ? [...elegidas, o.valor] : elegidas.filter((x) => x !== o.valor))}
            >
              {o.texto}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        {n > 0 && (
          <>
            <DropdownMenuSeparator />
            <button type="button" className="text-muted-foreground hover:text-foreground w-full px-2 py-1.5 text-left text-xs" onClick={() => alCambiar([])}>
              Quitar {etiqueta.toLowerCase()}
            </button>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Las tarjetas que explican cada número: qué es, de dónde sale y cómo se lee. */
function Guia({ periodo }: { periodo: string }) {
  const tarjetas: { titulo: string; texto: React.ReactNode }[] = [
    {
      titulo: "De dónde salen los datos",
      texto: (
        <>
          De Odoo, pero no en vivo: la app guarda un resumen de movimientos por producto y mes y lo rehace desde Odoo cada madrugada o cuando pulsas
          «Actualizar». Solo entran las planchas y los accesorios del Almacén. La hora de arriba es la de la última actualización.
        </>
      ),
    },
    {
      titulo: "Salidas",
      texto: (
        <>
          Todo lo que sacó stock de la empresa en el período elegido ({periodo.toLowerCase()}): ventas, consumo de producción y bajas o ajustes negativos, menos lo
          que los clientes devolvieron. Mover stock entre almacenes no cuenta. Pasa el mouse sobre una cifra para ver el desglose.
        </>
      ),
    },
    {
      titulo: "Rotación anual",
      texto: (
        <>
          Salidas ÷ stock promedio del período, llevado a un año para poder comparar períodos distintos. «10×» quiere decir que el stock se renovó unas 10 veces
          al año: más alto, más sano. El stock promedio sale de lo que había al abrir y cerrar cada mes.
        </>
      ),
    },
    {
      titulo: "Mediana, promedio y concentración",
      texto: (
        <>
          <strong>Prom./mes</strong> es lo que salió ÷ los meses del período. <strong>Mediana/mes</strong> es lo que salió en un mes típico: una venta mayorista grande sube el
          promedio pero casi no mueve la mediana, así que si son muy distintos, el producto tiene un pico. <strong>Concentración</strong> es qué parte de lo que salió fue
          una sola salida a un cliente; desde {Math.round(CONCENTRACION_ALTA * 100)} % la etiqueta dice «Concentrado en una venta». Se calcula con los meses completos
          (el mes en curso está a medias).
        </>
      ),
    },
    {
      titulo: "Regularidad",
      texto: (
        <>
          <strong>Concentrado en una venta</strong>: una salida pesa la mayor parte. <strong>Esporádico</strong>: salió en menos de la mitad de los meses.{" "}
          <strong>Irregular</strong>: sale seguido pero muy desparejo. Sin etiqueta: sale parejo. El total, la rotación y el ABC cuentan todo lo que salió; la
          regularidad te dice cuánto de eso se puede esperar que se repita.
        </>
      ),
    },
    {
      titulo: "Días de inventario",
      texto: (
        <>
          Stock de hoy ÷ lo que sale por día, con el ritmo de la <strong>mediana mensual</strong> (no del promedio, para que una venta grande no lo achique): cuántos
          días alcanzaría lo que hay si el ritmo no cambia. «—» si no hay un ritmo recurrente (no salió nada, o fue una sola venta).
        </>
      ),
    },
    {
      titulo: "Valor en stock",
      texto: (
        <>
          Stock de hoy × costo del producto en Odoo (<em>standard_price</em>). Un costo en 0 se trata como «sin costo»: el producto no suma al valor ni entra al ABC.
          Corrígelo en Odoo y actualiza.
        </>
      ),
    },
    {
      titulo: "ABC",
      texto: (
        <>
          Ordena los productos por el valor de lo que salió (salidas × costo). A: los que juntos hacen el {Math.round(CORTE_A * 100)} %. B: hasta el{" "}
          {Math.round(CORTE_B * 100)} %. C: el resto. Sin salidas o sin costo, no se clasifica.
        </>
      ),
    },
    {
      titulo: "Sin movimiento",
      texto: (
        <>
          Hay stock y la <strong>última salida fue hace {MESES_SIN_MOVIMIENTO} meses o más</strong> (o nunca salió). Mira los últimos {MESES_SIN_MOVIMIENTO} meses aunque
          el período elegido sea más largo: por eso un producto puede mostrar salidas y estar «sin movimiento» (salió antes, ya no). La etiqueta dice hace cuánto fue.
        </>
      ),
    },
    {
      titulo: "Reponer",
      texto: (
        <>
          Lo que sale en un mes típico (la mediana mensual) × los meses de cobertura elegidos − lo que hay hoy. Si la mediana es 0 pero hubo salidas, se usa el promedio
          sin la mayor salida. Es una sugerencia, no un pedido: no considera lo que ya viene en camino. Un producto sin movimiento no se repone.
        </>
      ),
    },
    {
      titulo: "Actualizar y Recargar 12 meses",
      texto: (
        <>
          <strong>Actualizar</strong> trae de Odoo solo los últimos 2 meses (rápido): sirve para ver lo de hoy y recoger reembolsos recientes.{" "}
          <strong>Recargar 12 meses</strong> rehace todo el año desde cero (más lento): úsalo si corrigiste algo antiguo en Odoo, como una devolución vieja, o si
          sospechas que el histórico no cuadra. Los meses cerrados no cambian solos.
        </>
      ),
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {tarjetas.map((t) => (
        <div key={t.titulo} className="bg-card rounded-xl border p-3.5">
          <p className="mb-1 text-sm font-medium">{t.titulo}</p>
          <p className="text-muted-foreground text-xs leading-relaxed">{t.texto}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * Rotación de inventario de las planchas y los accesorios: cuánto se mueve cada
 * uno, cuántos días alcanza lo que hay, cuánta plata está parada y qué conviene
 * reponer. Sale del histórico guardado (`rotacion_mensual`), no de Odoo en vivo;
 * "Actualizar" lo rehace desde Odoo.
 */
export function PestanaProductos({ datos, hoy }: { datos: DatosRotacion | null; hoy: string }) {
  const [meses, setMeses] = useState<keyof typeof PERIODOS_MESES>("3");
  const [cobertura, setCobertura] = useState<keyof typeof COBERTURAS>("2");
  const [tipo, setTipo] = useState<"todos" | "plancha" | "accesorio">("todos");
  const [materiales, setMateriales] = useState<string[]>([]);
  const [colores, setColores] = useState<string[]>([]);
  const [espesores, setEspesores] = useState<string[]>([]);
  const [formatos, setFormatos] = useState<string[]>([]);
  const [guiaAbierta, setGuiaAbierta] = useState(true);
  const [soloSinMovimiento, setSoloSinMovimiento] = useState(false);
  const [soloConcentrados, setSoloConcentrados] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState<{ por: Orden; asc: boolean }>({ por: "valor", asc: false });
  const [pendiente, iniciar] = useTransition();

  const calculo = useMemo(() => {
    if (!datos) return null;
    const filas = calcularIndicadores(datos.productos, new Map(Object.entries(datos.mensual)), {
      meses: Number(meses),
      cobertura: Number(cobertura),
      hoy,
    });
    return { filas, resumen: resumir(filas, diasDelPeriodo(hoy, Number(meses))) };
  }, [datos, meses, cobertura, hoy]);

  // Las opciones de cada filtro son las que existen entre las planchas.
  const opciones = useMemo(() => {
    const planchas = (calculo?.filas ?? []).filter((p) => p.material);
    const unicos = (campo: (p: IndicadoresProducto) => string | undefined) => [...new Set(planchas.flatMap((p) => campo(p) ?? []))];
    const texto = (v: string) => ({ valor: v, texto: v });
    return {
      materiales: unicos((p) => p.material).sort((a, b) => a.localeCompare(b, "es")).map(texto),
      colores: unicos((p) => p.color).sort((a, b) => a.localeCompare(b, "es")).map(texto),
      espesores: [...new Set(planchas.flatMap((p) => p.espesorMm ?? []))].sort((a, b) => a - b).map((mm) => ({ valor: String(mm), texto: espesorTexto(mm) })),
      formatos: unicos((p) => p.formato).sort(porMedida).map((f) => ({ valor: f, texto: `${f} cm` })),
    };
  }, [calculo]);

  const hayFiltroDePlancha = materiales.length + colores.length + espesores.length + formatos.length > 0;
  const hayFiltros = hayFiltroDePlancha || tipo !== "todos" || soloSinMovimiento || soloConcentrados || busqueda.trim() !== "";

  function quitarFiltros() {
    setMateriales([]);
    setColores([]);
    setEspesores([]);
    setFormatos([]);
    setTipo("todos");
    setSoloSinMovimiento(false);
    setSoloConcentrados(false);
    setBusqueda("");
  }

  // Los filtros de varias opciones: dentro de uno, "o"; entre filtros, "y". Un
  // accesorio no tiene material, color, espesor ni formato, así que con uno puesto no sale.
  const filtrados = useMemo(() => {
    if (!calculo) return [];
    const q = busqueda.trim().toLowerCase();
    const cumple = (elegidas: string[], valor: string | undefined) => elegidas.length === 0 || (valor !== undefined && elegidas.includes(valor));
    return calculo.filas.filter(
      (p) =>
        (tipo === "todos" || p.tipo === tipo) &&
        cumple(materiales, p.material) &&
        cumple(colores, p.color) &&
        cumple(espesores, p.espesorMm === undefined ? undefined : String(p.espesorMm)) &&
        cumple(formatos, p.formato) &&
        (!q || p.nombre.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)),
    );
  }, [calculo, tipo, materiales, colores, espesores, formatos, busqueda]);

  // Los totales de arriba siguen a los filtros: "¿cuánto tengo parado en acrílico de 3 mm?".
  const resumenFiltrado = useMemo(() => resumir(filtrados, diasDelPeriodo(hoy, Number(meses))), [filtrados, hoy, meses]);

  const visibles = useMemo(() => {
    const filas = filtrados.filter((p) => (!soloSinMovimiento || p.sinMovimiento) && (!soloConcentrados || p.regularidad === "concentrada"));
    const k = clave[orden.por];
    return [...filas].sort((a, b) => {
      const x = k(a);
      const y = k(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = typeof x === "string" ? x.localeCompare(String(y), "es") : x - (y as number);
      return orden.asc ? c : -c;
    });
  }, [filtrados, soloSinMovimiento, soloConcentrados, orden]);

  // Meses guardados antes de existir el detalle de ventas: la concentración no se puede calcular.
  const faltaDetalle = filtrados.some((p) => p.ventas > 0 && p.concentracion === null);

  function actualizar(completo: boolean) {
    iniciar(async () => {
      const r = await actualizarRotacion(completo);
      if (!r.ok) return void toast.error("No se pudo actualizar", { description: r.error });
      toast.success(`Rotación al día: ${r.productos} productos`, {
        description: r.sinOdoo.length ? `No están en Odoo: ${r.sinOdoo.join(", ")}` : undefined,
      });
    });
  }

  const boton = (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" disabled={pendiente} onClick={() => actualizar(false)}>
        <RefreshCw className={cn(pendiente && "animate-spin")} />
        {pendiente ? "Actualizando…" : "Actualizar desde Odoo"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pendiente}
        onClick={() => actualizar(true)}
        title="Rehace desde Odoo todo el histórico de 12 meses, no solo los últimos 2. Úsalo si corregiste algo antiguo en Odoo."
      >
        Recargar 12 meses
      </Button>
    </div>
  );

  if (!datos || datos.productos.length === 0) {
    return (
      <Seccion
        titulo="Rotación de productos"
        descripcion="Todavía no hay histórico guardado. La primera actualización trae los últimos 12 meses de Odoo; después el cron diario lo mantiene al día."
      >
        {boton}
      </Seccion>
    );
  }

  const filas = calculo!.filas;
  const resumen = resumenFiltrado;
  const encabezado = (por: Orden, texto: string, derecha = true) => (
    <TableHead
      className={cn(derecha && "text-right")}
      aria-sort={orden.por === por ? (orden.asc ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        className={cn("inline-flex items-center gap-1 whitespace-nowrap", derecha && "flex-row-reverse")}
        onClick={() => setOrden((o) => ({ por, asc: o.por === por ? !o.asc : por === "producto" }))}
      >
        {texto}
        {orden.por === por && (orden.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </TableHead>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={meses} onValueChange={(v) => setMeses((v as keyof typeof PERIODOS_MESES) ?? "3")}>
          <SelectTrigger className="w-auto min-w-[10.5rem]" aria-label="Período">
            <SelectValue>{PERIODOS_MESES[meses]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(PERIODOS_MESES).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex-1" />
        <p className="text-muted-foreground text-xs">
          Actualizado {datos.actualizadoEn ? hace(datos.actualizadoEn) : "nunca"}
        </p>
        {boton}
      </div>

      <FilaKpis className="lg:grid-cols-4 xl:grid-cols-4">
        <Kpi etiqueta="Valor en stock" valor={moneyEntero(resumen.valorStock)} detalle={`${filtrados.length} ${filtrados.length === 1 ? "producto" : "productos"}${hayFiltros ? ` de ${filas.length}` : ""}`} />
        <Kpi
          etiqueta="Rotación anual"
          valor={veces(resumen.rotacionAnual)}
          detalle={`salió ${moneyEntero(resumen.costoSalidas)} a costo`}
        />
        <Kpi
          etiqueta="Sin movimiento"
          valor={String(resumen.sinMovimiento)}
          detalle={`${moneyEntero(resumen.valorSinMovimiento)} parados`}
          alerta={resumen.sinMovimiento > 0}
        />
        <Kpi
          etiqueta="Sin costo en Odoo"
          valor={String(resumen.productosSinCosto)}
          detalle="costo en 0 o sin cargar: no suman al valor"
          alerta={resumen.productosSinCosto > 0}
        />
      </FilaKpis>

      <div className="flex flex-col gap-3">
        <Button size="sm" variant="ghost" className="self-start" aria-expanded={guiaAbierta} onClick={() => setGuiaAbierta((a) => !a)}>
          <CircleHelp />
          ¿De dónde sale cada número?
          <ChevronDown className={cn("transition-transform", guiaAbierta && "rotate-180")} />
        </Button>
        {guiaAbierta && <Guia periodo={PERIODOS_MESES[meses]} />}
      </div>

      {faltaDetalle && (
        <p className="bg-st-observado-soft text-st-observado rounded-lg px-3 py-2 text-xs">
          Algunos productos todavía no tienen el detalle de sus ventas (cuántas salidas y la mayor). Pulsa «Recargar 12 meses» una vez para calcular su concentración.
        </p>
      )}

      <Seccion
        titulo="Productos"
        descripcion="Pasa el mouse sobre las salidas para ver el desglose. Toca un encabezado para ordenar."
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1 sm:max-w-xs">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
            <Input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre o código"
              className="pl-8"
              aria-label="Buscar producto"
            />
          </div>
          <Select value={tipo} onValueChange={(v) => setTipo((v as typeof tipo) ?? "todos")}>
            <SelectTrigger className="w-auto min-w-32" aria-label="Tipo">
              <SelectValue>{{ todos: "Todos", plancha: "Planchas", accesorio: "Accesorios" }[tipo]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="plancha">Planchas</SelectItem>
              <SelectItem value="accesorio">Accesorios</SelectItem>
            </SelectContent>
          </Select>
          <Select value={cobertura} onValueChange={(v) => setCobertura((v as keyof typeof COBERTURAS) ?? "2")}>
            <SelectTrigger className="w-auto min-w-40" aria-label="Cobertura a reponer">
              <SelectValue>Reponer para {COBERTURAS[cobertura]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(COBERTURAS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  Reponer para {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FiltroMultiple etiqueta="Material" opciones={opciones.materiales} elegidas={materiales} alCambiar={setMateriales} />
          <FiltroMultiple etiqueta="Color" opciones={opciones.colores} elegidas={colores} alCambiar={setColores} />
          <FiltroMultiple etiqueta="Espesor" opciones={opciones.espesores} elegidas={espesores} alCambiar={setEspesores} />
          <FiltroMultiple etiqueta="Formato" opciones={opciones.formatos} elegidas={formatos} alCambiar={setFormatos} />
          <Button
            size="sm"
            variant={soloSinMovimiento ? "default" : "outline"}
            aria-pressed={soloSinMovimiento}
            onClick={() => setSoloSinMovimiento((s) => !s)}
          >
            Solo sin movimiento
          </Button>
          <Button
            size="sm"
            variant={soloConcentrados ? "default" : "outline"}
            aria-pressed={soloConcentrados}
            onClick={() => setSoloConcentrados((s) => !s)}
          >
            Solo concentrados en una venta
          </Button>
          {hayFiltros && (
            <Button size="sm" variant="ghost" onClick={quitarFiltros}>
              <X />
              Quitar filtros
            </Button>
          )}
        </div>

        {visibles.length === 0 ? (
          <Vacio>Ningún producto coincide.</Vacio>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {encabezado("producto", "Producto", false)}
                {encabezado("stock", "Stock")}
                {encabezado("salidas", "Salidas")}
                {encabezado("mediana", "Mediana/mes")}
                {encabezado("promedio", "Prom./mes")}
                {encabezado("rotacion", "Rotación anual")}
                {encabezado("dias", "Días de inventario")}
                {encabezado("valor", "Valor en stock")}
                {encabezado("abc", "ABC", false)}
                {encabezado("reponer", "Reponer")}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibles.map((p) => (
                <TableRow key={p.codigo}>
                  <TableCell className="max-w-72">
                    <p className="truncate font-medium" title={p.nombre}>
                      {p.nombre}
                    </p>
                    <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                      {p.codigo}
                      {p.sinMovimiento && (
                        <Badge
                          variant="outline"
                          className="text-st-observado"
                          title={`Hay stock y no sale hace ${MESES_SIN_MOVIMIENTO} meses o más. Las salidas de la tabla son del período elegido, de antes.`}
                        >
                          {p.mesesSinSalida === null ? "Nunca salió" : `Sin salidas hace ${p.mesesSinSalida} ${p.mesesSinSalida === 1 ? "mes" : "meses"}`}
                        </Badge>
                      )}
                      {(p.regularidad === "concentrada" || p.regularidad === "esporadica" || p.regularidad === "irregular") && (
                        <Badge variant="outline" title={TEXTO_REGULARIDAD[p.regularidad].ayuda(p)}>
                          {TEXTO_REGULARIDAD[p.regularidad].etiqueta}
                        </Badge>
                      )}
                      {p.material && <span className="truncate">· {[p.material, p.color, p.espesorMm === undefined ? null : espesorTexto(p.espesorMm)].filter(Boolean).join(" · ")}</span>}
                    </p>
                  </TableCell>
                  <TableCell className="tnum text-right">{numero(p.stockActual)}</TableCell>
                  <TableCell className="tnum text-right" title={`Ventas ${numero(p.ventas)} · producción ${numero(p.produccion)} · ajustes ${numero(p.ajustes)}`}>
                    {numero(p.salidas)}
                  </TableCell>
                  <TableCell
                    className="tnum text-right"
                    title={`Salió en ${p.mesesConSalida} de ${p.mesesDelPeriodo} meses${p.concentracion === null ? "" : `. ${p.salidasN} ${p.salidasN === 1 ? "salida" : "salidas"} a clientes; la mayor fue de ${numero(p.mayorSalida)} (${Math.round(p.concentracion * 100)} % de lo que salió)`}.`}
                  >
                    {p.salidas > 0 ? numero(p.medianaMensual) : "—"}
                  </TableCell>
                  <TableCell className="tnum text-muted-foreground text-right">{p.salidas > 0 ? numero(Math.round(p.ritmoMensual * 10) / 10) : "—"}</TableCell>
                  <TableCell className="tnum text-right">{veces(p.rotacionAnual)}</TableCell>
                  <TableCell className="tnum text-right">{p.diasDeInventario === null ? "—" : numero(Math.round(p.diasDeInventario))}</TableCell>
                  <TableCell className="tnum text-right">{p.valorStock === null ? "—" : moneyEntero(p.valorStock)}</TableCell>
                  <TableCell>
                    <EtiquetaAbc abc={p.abc} />
                  </TableCell>
                  <TableCell className="tnum text-right">{p.reponer > 0 ? numero(p.reponer) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Seccion>
    </div>
  );
}
