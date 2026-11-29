"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { actualizarRotacion } from "@/app/(app)/metricas/acciones";
import { moneyEntero, numero } from "@/lib/formato";
import {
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
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilaKpis, Kpi, Seccion, Vacio } from "./piezas";

const PERIODOS_MESES = { "1": "Este mes", "3": "Últimos 3 meses", "6": "Últimos 6 meses", "12": "Últimos 12 meses" } as const;
const COBERTURAS = { "1": "1 mes", "2": "2 meses", "3": "3 meses" } as const;

type Orden = "producto" | "stock" | "salidas" | "rotacion" | "dias" | "valor" | "abc" | "reponer";

const DEC = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const veces = (n: number | null) => (n === null ? "—" : `${DEC.format(n)}×`);

/** Para ordenar: lo que no tiene valor (sin salidas, sin costo) va siempre al final. */
const clave: Record<Orden, (p: IndicadoresProducto) => number | string | null> = {
  producto: (p) => p.nombre,
  stock: (p) => p.stockActual,
  salidas: (p) => p.salidas,
  rotacion: (p) => p.rotacionAnual,
  dias: (p) => p.diasDeInventario,
  valor: (p) => p.valorStock,
  abc: (p) => p.abc,
  reponer: (p) => p.reponer,
};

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
 * Rotación de inventario de las planchas y los accesorios: cuánto se mueve cada
 * uno, cuántos días alcanza lo que hay, cuánta plata está parada y qué conviene
 * reponer. Sale del histórico guardado (`rotacion_mensual`), no de Odoo en vivo;
 * "Actualizar" lo rehace desde Odoo.
 */
export function PestanaProductos({ datos, hoy }: { datos: DatosRotacion | null; hoy: string }) {
  const [meses, setMeses] = useState<keyof typeof PERIODOS_MESES>("3");
  const [cobertura, setCobertura] = useState<keyof typeof COBERTURAS>("2");
  const [tipo, setTipo] = useState<"todos" | "plancha" | "accesorio">("todos");
  const [soloSinMovimiento, setSoloSinMovimiento] = useState(false);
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

  const visibles = useMemo(() => {
    if (!calculo) return [];
    const q = busqueda.trim().toLowerCase();
    const filas = calculo.filas.filter(
      (p) =>
        (tipo === "todos" || p.tipo === tipo) &&
        (!soloSinMovimiento || p.sinMovimiento) &&
        (!q || p.nombre.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)),
    );
    const k = clave[orden.por];
    return filas.sort((a, b) => {
      const x = k(a);
      const y = k(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = typeof x === "string" ? x.localeCompare(String(y), "es") : x - (y as number);
      return orden.asc ? c : -c;
    });
  }, [calculo, tipo, soloSinMovimiento, busqueda, orden]);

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
      <Button size="sm" variant="ghost" disabled={pendiente} onClick={() => actualizar(true)}>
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

  const { filas, resumen } = calculo!;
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
        <Kpi etiqueta="Valor en stock" valor={moneyEntero(resumen.valorStock)} detalle={`${filas.length} productos`} />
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
          detalle="no entran en los valores"
          alerta={resumen.productosSinCosto > 0}
        />
      </FilaKpis>

      <Seccion
        titulo="Productos"
        descripcion={
          <>
            Salida = ventas + producción + bajas y ajustes, menos devoluciones. Rotación = salidas ÷ stock promedio, llevada a un año.
            ABC por valor de lo que salió: A el {Math.round(CORTE_A * 100)} %, B hasta el {Math.round(CORTE_B * 100)} %, C el resto.
            «Sin movimiento»: hay stock y no sale hace {MESES_SIN_MOVIMIENTO} meses o más.
          </>
        }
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
          <Button
            size="sm"
            variant={soloSinMovimiento ? "default" : "outline"}
            aria-pressed={soloSinMovimiento}
            onClick={() => setSoloSinMovimiento((s) => !s)}
          >
            Solo sin movimiento
          </Button>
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
                        <Badge variant="outline" className="text-st-observado">
                          Sin movimiento
                        </Badge>
                      )}
                    </p>
                  </TableCell>
                  <TableCell className="tnum text-right">{numero(p.stockActual)}</TableCell>
                  <TableCell className="tnum text-right" title={`Ventas ${numero(p.ventas)} · producción ${numero(p.produccion)} · ajustes ${numero(p.ajustes)}`}>
                    {numero(p.salidas)}
                  </TableCell>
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
