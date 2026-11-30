"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Plus, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { actualizarRotacion } from "@/app/(app)/metricas/acciones";
import { espesorTexto } from "@/lib/cortes/catalogo";
import { moneyEntero, numero } from "@/lib/formato";
import {
  calcularIndicadores,
  diasDelPeriodo,
  ordenarFilas,
  resumir,
  type ClaseAbc,
  type IndicadoresProducto,
} from "@/lib/rotacion";
import type { DatosRotacion } from "@/lib/rotacion-servidor";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AYUDAS, AyudaDato, FichaMarca, marcasDe } from "./ayuda";
import { FilaKpis, Kpi, Seccion, Vacio } from "./piezas";

/** Una medida de plancha, de menor a mayor: "122×183" antes que "122×244". */
const porMedida = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

const PERIODOS_MESES = { "1": "Este mes", "3": "Últimos 3 meses", "6": "Últimos 6 meses", "12": "Últimos 12 meses" } as const;
const COBERTURAS = { "1": "1 mes", "2": "2 meses", "3": "3 meses" } as const;

type Orden = "producto" | "stock" | "salidas" | "mediana" | "promedio" | "rotacion" | "dias" | "valor" | "abc" | "reponer";

const DEC = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const veces = (n: number | null) => (n === null ? "—" : `${DEC.format(n)}×`);

const ETIQUETA_ORDEN: Record<Orden, string> = {
  producto: "Producto",
  stock: "Stock",
  salidas: "Salidas",
  mediana: "Mediana/mes",
  promedio: "Prom./mes",
  rotacion: "Rotación anual",
  dias: "Días de inventario",
  valor: "Valor en stock",
  abc: "ABC",
  reponer: "Reponer",
};

/** Al sumar una columna al orden: el nombre y el ABC de menor a mayor; los números, del más alto al más bajo. */
const ascInicial = (por: Orden) => por === "producto" || por === "abc";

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

/** El valor del filtro ABC para los productos que no se clasifican. */
const SIN_ABC = "-";
const OPCIONES_ABC = [
  { valor: "A", texto: "A" },
  { valor: "B", texto: "B" },
  { valor: "C", texto: "C" },
  { valor: SIN_ABC, texto: "Sin ABC" },
];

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
  const [abcs, setAbcs] = useState<string[]>([]);
  const [soloSinMovimiento, setSoloSinMovimiento] = useState(false);
  const [soloConcentrados, setSoloConcentrados] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [ordenes, setOrdenes] = useState<{ por: Orden; asc: boolean }[]>([{ por: "valor", asc: false }]);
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
  const hayFiltroAbc = abcs.length > 0;
  const hayFiltros = hayFiltroDePlancha || hayFiltroAbc || tipo !== "todos" || soloSinMovimiento || soloConcentrados || busqueda.trim() !== "";

  function quitarFiltros() {
    setMateriales([]);
    setColores([]);
    setEspesores([]);
    setFormatos([]);
    setAbcs([]);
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
        cumple(abcs, p.abc ?? SIN_ABC) &&
        (!q || p.nombre.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)),
    );
  }, [calculo, tipo, materiales, colores, espesores, formatos, abcs, busqueda]);

  // Los totales de arriba siguen a los filtros: "¿cuánto tengo parado en acrílico de 3 mm?".
  const resumenFiltrado = useMemo(() => resumir(filtrados, diasDelPeriodo(hoy, Number(meses))), [filtrados, hoy, meses]);

  const visibles = useMemo(() => {
    const filas = filtrados.filter((p) => (!soloSinMovimiento || p.sinMovimiento) && (!soloConcentrados || p.regularidad === "concentrada"));
    return ordenarFilas(filas, ordenes.map((o) => ({ clave: clave[o.por], asc: o.asc })));
  }, [filtrados, soloSinMovimiento, soloConcentrados, ordenes]);

  // Meses guardados antes de existir el detalle de ventas: la concentración no se puede calcular.
  const faltaDetalle = filtrados.some((p) => p.ventas > 0 && p.concentracion === null);

  /** Clic en un encabezado: ordena solo por esa columna (o invierte, si ya lo era). Con Mayús, la suma a las demás. */
  function ordenarPor(por: Orden, sumar: boolean) {
    setOrdenes((os) => {
      const i = os.findIndex((o) => o.por === por);
      if (sumar) return i >= 0 ? os.map((o, j) => (j === i ? { ...o, asc: !o.asc } : o)) : [...os, { por, asc: ascInicial(por) }];
      if (os.length === 1 && i === 0) return [{ por, asc: !os[0].asc }];
      return [{ por, asc: ascInicial(por) }];
    });
  }
  const invertirOrden = (por: Orden) => setOrdenes((os) => os.map((o) => (o.por === por ? { ...o, asc: !o.asc } : o)));
  const quitarOrden = (por: Orden) => setOrdenes((os) => os.filter((o) => o.por !== por));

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
      <span className="inline-flex items-center gap-1">
        <Button size="sm" variant="outline" disabled={pendiente} onClick={() => actualizar(false)}>
          <RefreshCw className={cn(pendiente && "animate-spin")} />
          {pendiente ? "Actualizando…" : "Actualizar desde Odoo"}
        </Button>
        <AyudaDato texto={AYUDAS.actualizar} />
      </span>
      <span className="inline-flex items-center gap-1">
        <Button size="sm" variant="ghost" disabled={pendiente} onClick={() => actualizar(true)}>
          Recargar 12 meses
        </Button>
        <AyudaDato texto={AYUDAS.recargar} />
      </span>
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
  const encabezado = (por: Orden, ayuda?: string, derecha = true) => {
    const i = ordenes.findIndex((o) => o.por === por);
    const o = ordenes[i];
    return (
      <TableHead className={cn(derecha && "text-right")} aria-sort={i === 0 ? (o.asc ? "ascending" : "descending") : "none"}>
        <div className={cn("inline-flex items-center gap-1", derecha && "flex-row-reverse")}>
          <button
            type="button"
            className={cn("inline-flex items-center gap-1 whitespace-nowrap", derecha && "flex-row-reverse")}
            onClick={(e) => ordenarPor(por, e.shiftKey)}
          >
            {ETIQUETA_ORDEN[por]}
            {o && (
              <>
                {o.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
                {ordenes.length > 1 && <span className="tnum text-muted-foreground text-[10px]">{i + 1}</span>}
              </>
            )}
          </button>
          {ayuda && <AyudaDato texto={ayuda} />}
        </div>
      </TableHead>
    );
  };
  const columnasSinOrden = (Object.keys(ETIQUETA_ORDEN) as Orden[]).filter((c) => !ordenes.some((o) => o.por === c));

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
        <p className="text-muted-foreground flex items-center gap-1 text-xs">
          Actualizado {datos.actualizadoEn ? hace(datos.actualizadoEn) : "nunca"}
          <AyudaDato texto={AYUDAS.datos} />
        </p>
        {boton}
      </div>

      <FilaKpis className="lg:grid-cols-4 xl:grid-cols-4">
        <Kpi etiqueta="Valor en stock" ayuda={AYUDAS.kpiValor} valor={moneyEntero(resumen.valorStock)} detalle={`${filtrados.length} ${filtrados.length === 1 ? "producto" : "productos"}${hayFiltros ? ` de ${filas.length}` : ""}`} />
        <Kpi
          etiqueta="Rotación anual"
          ayuda={AYUDAS.kpiRotacion}
          valor={veces(resumen.rotacionAnual)}
          detalle={`salió ${moneyEntero(resumen.costoSalidas)} a costo`}
        />
        <Kpi
          etiqueta="Sin movimiento"
          ayuda={AYUDAS.kpiSinMovimiento}
          valor={String(resumen.sinMovimiento)}
          detalle={`${moneyEntero(resumen.valorSinMovimiento)} parados`}
          alerta={resumen.sinMovimiento > 0}
        />
        <Kpi
          etiqueta="Sin costo en Odoo"
          ayuda={AYUDAS.kpiSinCosto}
          valor={String(resumen.productosSinCosto)}
          detalle="no suman al valor"
          alerta={resumen.productosSinCosto > 0}
        />
      </FilaKpis>

      {faltaDetalle && (
        <p className="bg-st-observado-soft text-st-observado rounded-lg px-3 py-2 text-xs">
          Algunos productos todavía no tienen el detalle de sus ventas (cuántas salidas y la mayor). Pulsa «Recargar 12 meses» una vez para calcular su concentración.
        </p>
      )}

      <Seccion
        titulo="Productos"
        descripcion="Clic en un encabezado ordena; Mayús + clic suma otro criterio. Pasa el cursor por los «?» para ver qué es cada dato."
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
          <FiltroMultiple etiqueta="ABC" opciones={OPCIONES_ABC} elegidas={abcs} alCambiar={setAbcs} />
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

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-xs">Ordenar por:</span>
          {ordenes.length === 0 && <span className="text-muted-foreground text-xs">sin orden</span>}
          {ordenes.map((o, i) => (
            <span key={o.por} className="bg-muted inline-flex items-center rounded-md text-xs">
              <button
                type="button"
                className="hover:bg-accent inline-flex items-center gap-1 rounded-l-md px-2 py-1"
                aria-label={`${ETIQUETA_ORDEN[o.por]}, ${o.asc ? "de menor a mayor" : "de mayor a menor"}. Invertir`}
                onClick={() => invertirOrden(o.por)}
              >
                <span className="tnum text-muted-foreground">{i + 1}</span>
                {ETIQUETA_ORDEN[o.por]}
                {o.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
              </button>
              <button
                type="button"
                className="hover:bg-accent rounded-r-md px-1.5 py-1"
                aria-label={`Quitar el orden por ${ETIQUETA_ORDEN[o.por]}`}
                onClick={() => quitarOrden(o.por)}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {columnasSinOrden.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button size="xs" variant="ghost">
                    <Plus />
                    Agregar criterio
                  </Button>
                }
              />
              <DropdownMenuContent align="start">
                {columnasSinOrden.map((c) => (
                  <DropdownMenuItem key={c} onClick={() => ordenarPor(c, true)}>
                    {ETIQUETA_ORDEN[c]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {visibles.length === 0 ? (
          <Vacio>Ningún producto coincide.</Vacio>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14">
                  <span className="sr-only">Marcas</span>
                  <AyudaDato texto={AYUDAS.marcas} />
                </TableHead>
                {encabezado("producto", undefined, false)}
                {encabezado("stock", AYUDAS.stock)}
                {encabezado("salidas", AYUDAS.salidas)}
                {encabezado("mediana", AYUDAS.mediana)}
                {encabezado("promedio", AYUDAS.promedio)}
                {encabezado("rotacion", AYUDAS.rotacion)}
                {encabezado("dias", AYUDAS.dias)}
                {encabezado("valor", AYUDAS.valor)}
                {encabezado("abc", AYUDAS.abc, false)}
                {encabezado("reponer", AYUDAS.reponer)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibles.map((p) => {
                const marcas = marcasDe(p);
                return (
                  <TableRow key={p.codigo}>
                    {/* La franja de color es la marca más importante; las fichas, todas, apiladas. */}
                    <TableCell className={cn("w-14 border-l-4 py-1.5", marcas[0]?.borde ?? "border-transparent")}>
                      <div className="flex flex-col items-start gap-0.5">
                        {marcas.map((m) => (
                          <FichaMarca key={m.clave} marca={m} />
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-96 min-w-64 whitespace-normal">
                      <p className="line-clamp-2 font-medium break-words" title={p.nombre}>
                        {p.nombre}
                      </p>
                      <p className="text-muted-foreground text-xs">{p.codigo}</p>
                    </TableCell>
                    <TableCell className="tnum text-right">{numero(p.stockActual)}</TableCell>
                    <TableCell className="tnum text-right" title={`Ventas ${numero(p.ventas)} · producción ${numero(p.produccion)} · ajustes ${numero(p.ajustes)}`}>
                      {numero(p.salidas)}
                    </TableCell>
                    <TableCell
                      className="tnum text-right"
                      title={`Salió en ${p.mesesConSalida} de ${p.mesesDelPeriodo} meses${p.concentracion === null ? "" : `; la mayor salida fue de ${numero(p.mayorSalida)}`}`}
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
                );
              })}
            </TableBody>
          </Table>
        )}
      </Seccion>
    </div>
  );
}
