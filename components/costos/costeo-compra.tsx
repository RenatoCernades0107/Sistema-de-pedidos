"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Copy, Lock, Plus, Trash2, Unlock } from "lucide-react";
import * as acciones from "@/app/(app)/costos-precios/acciones";
import {
  gastoParaCosteo,
  sePuedenCargarGastos,
  sePuedeLiquidar,
  type CompraDetalle,
  type GastoCompra,
  type GastosAnteriores,
} from "@/lib/compras";
import {
  CONCEPTOS_GASTO,
  GRUPOS_GASTO,
  REPARTOS,
  TIPOS_MANO_OBRA,
  conceptosDe,
  liquidar,
  montoManoObra,
  type ConceptoGasto,
  type GrupoGasto,
  type Moneda,
  type Reparto,
  type TipoManoObra,
} from "@/lib/costeo";
import { money, montoEn } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Campo, Opciones } from "@/components/ui/campo";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Seccion } from "@/components/ui/seccion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { leerNumero } from "@/components/compras/editor-compra";

interface FilaGasto {
  clave: number;
  /** Marcado: entra en la compra. Sin marcar: la fila está, pero no se guarda. */
  activo: boolean;
  concepto: ConceptoGasto;
  descripcion: string;
  moneda: Moneda;
  monto: string;
  reparto: Reparto;
  tipoManoObra: TipoManoObra;
  personas: string;
  horas: string;
  tarifa: string;
  documento: string;
  fechaPago: string;
}

const txt = (n: number | null) => (n === null ? "" : String(n));
let siguiente = 1;

const deGasto = (g: GastoCompra): FilaGasto => ({
  clave: siguiente++,
  activo: true,
  concepto: g.concepto,
  descripcion: g.descripcion ?? "",
  moneda: g.moneda,
  monto: txt(g.monto),
  reparto: g.reparto,
  tipoManoObra: g.tipoManoObra ?? "descarga",
  personas: txt(g.personas),
  horas: txt(g.horas),
  tarifa: txt(g.tarifa),
  documento: g.documento ?? "",
  fechaPago: g.fechaPago ?? "",
});

const nuevo = (concepto: ConceptoGasto, tarifas: Record<TipoManoObra, number>, activo = false): FilaGasto => ({
  clave: siguiente++,
  activo,
  concepto,
  descripcion: "",
  moneda: CONCEPTOS_GASTO[concepto].moneda,
  monto: "",
  reparto: CONCEPTOS_GASTO[concepto].reparto,
  tipoManoObra: "descarga",
  personas: concepto === "mano_obra" ? "1" : "",
  horas: "",
  tarifa: concepto === "mano_obra" ? txt(tarifas.descarga || null) : "",
  documento: "",
  fechaPago: "",
});

/** Lo que se copia del gasto anterior a la fila (el documento y la fecha no: son de esa compra). */
const copiaDe = (g: GastoCompra): Partial<FilaGasto> =>
  g.concepto === "mano_obra"
    ? { tipoManoObra: g.tipoManoObra ?? "descarga", personas: txt(g.personas), horas: txt(g.horas), tarifa: txt(g.tarifa), reparto: g.reparto }
    : { moneda: g.moneda, monto: txt(g.monto), reparto: g.reparto, descripcion: g.descripcion ?? "" };

/** Los conceptos que se repiten en varias líneas (varias cuadrillas, varios gastos sueltos). */
const REPETIBLES: ConceptoGasto[] = ["mano_obra", "otro", "transporte"];

/**
 * Todas las filas del formulario: los gastos ya guardados (marcados) y una fila
 * sin marcar por cada concepto que la compra ofrece y todavía no tiene.
 */
function filasIniciales(compra: CompraDetalle, tarifas: Record<TipoManoObra, number>): FilaGasto[] {
  const guardadas = compra.gastos.map(deGasto);
  const conceptos = [...new Set([...conceptosDe(compra.tipo, compra.incoterm), ...guardadas.map((f) => f.concepto)])];
  return conceptos.flatMap((c) => {
    const deEste = guardadas.filter((f) => f.concepto === c);
    return deEste.length ? deEste : [nuevo(c, tarifas)];
  });
}

/** La fila como la entiende el cálculo (lo que no se entiende, en cero). */
function aGasto(f: FilaGasto): GastoCompra {
  const mo = f.concepto === "mano_obra";
  const personas = leerNumero(f.personas);
  const horas = leerNumero(f.horas);
  const tarifa = leerNumero(f.tarifa);
  return {
    concepto: f.concepto,
    descripcion: f.descripcion.trim() || null,
    moneda: mo ? "PEN" : f.moneda,
    monto: mo ? montoManoObra(personas ?? 0, horas ?? 0, tarifa ?? 0) : (leerNumero(f.monto) ?? 0),
    reparto: f.reparto,
    tipoManoObra: mo ? f.tipoManoObra : null,
    personas: mo ? personas : null,
    horas: mo ? horas : null,
    tarifa: mo ? tarifa : null,
    fechaPago: f.fechaPago || null,
    documento: f.documento.trim() || null,
  };
}

const textoAnterior = (g: GastoCompra) =>
  g.concepto === "mano_obra"
    ? `${g.personas ?? 0} × ${g.horas ?? 0} h × ${money(g.tarifa ?? 0)} = ${money(g.monto)}`
    : montoEn(g.monto, g.moneda);

/**
 * Los gastos de la compra y, debajo, la liquidación en vivo: cuánto cuesta cada
 * plancha puesta en nuestro almacén. Todos los gastos que la compra puede tener
 * (según sea importación o nacional) ya están en la lista: se marcan los que hubo.
 * Cada gasto se reparte según lo que lo genera (por valor o por kilos) y el IGV,
 * el IPM y la percepción no suben el costo.
 */
export function CosteoCompra({
  compra,
  tarifas,
  anteriores,
}: {
  compra: CompraDetalle;
  tarifas: Record<TipoManoObra, number>;
  /** Los gastos de la compra anterior, para mostrarlos al lado y copiarlos. */
  anteriores?: GastosAnteriores | null;
}) {
  const editable = sePuedenCargarGastos(compra.estado);
  const [filas, setFilas] = useState<FilaGasto[]>(() => filasIniciales(compra, tarifas));
  const [tcGastos, setTcGastos] = useState(txt(compra.tcGastos));
  const [error, setError] = useState<string | null>(null);
  const [sucio, setSucio] = useState(false);
  const [pendiente, iniciar] = useTransition();

  const cambiar = (clave: number, c: Partial<FilaGasto>) => {
    setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...c } : f)));
    setSucio(true);
    setError(null);
  };
  const otraLinea = (despuesDe: FilaGasto) => {
    setFilas((fs) => {
      const i = fs.findIndex((f) => f.clave === despuesDe.clave);
      return [...fs.slice(0, i + 1), nuevo(despuesDe.concepto, tarifas, true), ...fs.slice(i + 1)];
    });
    setSucio(true);
  };
  const quitar = (clave: number) => {
    setFilas((fs) => fs.filter((x) => x.clave !== clave));
    setSucio(true);
  };

  const marcadas = filas.filter((f) => f.activo);
  const gastos = marcadas.map(aGasto);
  const tc = leerNumero(tcGastos);
  const liq = useMemo(
    () =>
      liquidar(
        { tipo: compra.tipo, monedaMercaderia: compra.monedaMercaderia, tcMercaderia: compra.tcMercaderia, tcGastos: tc, incoterm: compra.incoterm },
        compra.lineas.map((l) => ({ cantidad: l.cantidad, kilos: l.kilos, precioUnitario: l.precioUnitario })),
        gastos.map(gastoParaCosteo),
      ),
    [compra, gastos, tc],
  );
  const conceptosConCosto = [...new Set(gastos.filter((g) => g.reparto !== "no_costo" && g.monto > 0).map((g) => g.concepto))];
  // Lo de antes, para comparar: todo (mercadería incluida) entre los kilos.
  const porKiloAntes = liq.kilos > 0 && compra.lineas.every((l) => l.kilos) ? liq.costoTotalPen / liq.kilos : null;

  const guardar = (yLiquidar: boolean) => {
    for (const f of marcadas) {
      const g = aGasto(f);
      if (f.concepto === "mano_obra" && (g.horas === null || g.personas === null || g.tarifa === null)) {
        return setError("La mano de obra lleva personas, horas y tarifa.");
      }
      if (f.concepto !== "mano_obra" && leerNumero(f.monto) === null) {
        return setError(`Escribe el monto de ${CONCEPTOS_GASTO[f.concepto].etiqueta}, o desmárcalo.`);
      }
    }
    iniciar(async () => {
      const r = await acciones.guardarGastos({ compraId: compra.id, tcGastos: tc && tc > 0 ? tc : null, gastos });
      if (!r.ok) return setError(r.error);
      setSucio(false);
      if (!yLiquidar) return void toast.success("Gastos guardados");
      const l = await acciones.liquidarCompra(compra.id);
      if (!l.ok) return setError(l.error);
      toast.success(`${compra.codigo} costeada`, { description: "El costo de cada plancha ya está en Costos y precios." });
    });
  };

  const reabrir = () =>
    iniciar(async () => {
      const r = await acciones.reabrirLiquidacion(compra.id);
      if (!r.ok) return setError(r.error);
      toast.success("Costeo reabierto", { description: "Corrige los gastos y vuelve a cerrarlo." });
    });

  const grupos = (Object.keys(GRUPOS_GASTO) as GrupoGasto[])
    .map((g) => ({ grupo: g, filas: filas.filter((f) => CONCEPTOS_GASTO[f.concepto].grupo === g) }))
    .filter((g) => g.filas.length > 0);

  return (
    <>
      <Seccion
        n={1}
        titulo="Gastos de la compra"
        nota={editable ? `Marca los que hubo · ${marcadas.length} marcado${marcadas.length === 1 ? "" : "s"}` : "Costeo cerrado"}
      >
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="TC gastos (S/ por US$)" className="w-44" ayuda="Para los gastos en dólares">
            <Input
              inputMode="decimal"
              value={tcGastos}
              onChange={(e) => {
                setTcGastos(e.target.value);
                setSucio(true);
              }}
              disabled={!editable}
              className="tnum"
            />
          </Campo>
          {anteriores && (
            <p className="text-muted-foreground ml-auto max-w-sm text-xs">
              En pequeño, lo que se gastó en <span className="font-medium">{anteriores.compra}</span>
              {anteriores.mismoProveedor ? ", la compra anterior del mismo proveedor" : ", la última compra del mismo tipo"}. Con{" "}
              <Copy className="inline size-3" aria-hidden /> se copia.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3">
          {grupos.map(({ grupo, filas: deGrupo }) => (
            <div key={grupo} className="rounded-xl border">
              <p className="bg-muted/40 text-muted-foreground rounded-t-xl border-b px-3 py-1.5 text-xs font-medium">{GRUPOS_GASTO[grupo]}</p>
              <ul className="divide-y" aria-label={GRUPOS_GASTO[grupo]}>
                {deGrupo.map((f) => {
                  const def = CONCEPTOS_GASTO[f.concepto];
                  const mo = f.concepto === "mano_obra";
                  const g = aGasto(f);
                  const delConcepto = filas.filter((x) => x.concepto === f.concepto);
                  const indice = delConcepto.findIndex((x) => x.clave === f.clave);
                  const lineasAnteriores = anteriores?.porConcepto[f.concepto] ?? [];
                  // La línea anterior que corresponde a esta (la 2da con la 2da), o la primera.
                  const anterior = lineasAnteriores[indice] ?? (indice === 0 ? lineasAnteriores[0] : undefined);
                  const deshabilitado = !editable || !f.activo;
                  return (
                    <li key={f.clave} className={cn("flex flex-col gap-2 px-3 py-2.5", !f.activo && "bg-muted/10")}>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex cursor-pointer items-center gap-2">
                          <Checkbox
                            checked={f.activo}
                            onCheckedChange={(v) => cambiar(f.clave, { activo: v === true })}
                            disabled={!editable}
                            aria-label={`Incluir ${def.etiqueta}`}
                          />
                          <span className={cn("text-sm font-medium", !f.activo && "text-muted-foreground")}>
                            {def.etiqueta}
                            {delConcepto.length > 1 && <span className="text-muted-foreground font-normal"> · {indice + 1}</span>}
                          </span>
                        </label>
                        {def.ayuda && <p className="text-muted-foreground text-xs">{def.ayuda}</p>}
                        {f.reparto === "no_costo" && (
                          <span className="text-2xs bg-muted text-muted-foreground rounded-full px-2 py-0.5">Crédito fiscal</span>
                        )}
                        <span className="ml-auto flex items-center gap-1">
                          {anterior && (
                            <span className="text-muted-foreground flex items-center gap-1 text-xs">
                              <span className="tnum">Anterior: {textoAnterior(anterior)}</span>
                              {lineasAnteriores.length > 1 && <span>({lineasAnteriores.length} líneas)</span>}
                              {editable && (
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`Copiar el monto anterior de ${def.etiqueta}`}
                                  title="Copiar el monto anterior"
                                  onClick={() => cambiar(f.clave, { ...copiaDe(anterior), activo: true })}
                                >
                                  <Copy className="size-3.5" />
                                </Button>
                              )}
                            </span>
                          )}
                          {editable && REPETIBLES.includes(f.concepto) && indice === delConcepto.length - 1 && (
                            <Button variant="ghost" size="sm" className="text-muted-foreground h-7 gap-1 px-2 text-xs" onClick={() => otraLinea(f)}>
                              <Plus className="size-3.5" />
                              Otra línea
                            </Button>
                          )}
                          {editable && delConcepto.length > 1 && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="text-muted-foreground"
                              aria-label={`Quitar esta línea de ${def.etiqueta}`}
                              onClick={() => quitar(f.clave)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </span>
                      </div>
                      {f.activo && (
                        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
                          {mo ? (
                            <>
                              <Campo grupo label="Tipo" className="col-span-2">
                                <Select
                                  value={f.tipoManoObra}
                                  onValueChange={(v) => {
                                    const t = v as TipoManoObra;
                                    cambiar(f.clave, { tipoManoObra: t, tarifa: f.tarifa || txt(tarifas[t] || null) });
                                  }}
                                  disabled={deshabilitado}
                                >
                                  <SelectTrigger aria-label="Tipo de mano de obra" className="w-full">
                                    <SelectValue>{TIPOS_MANO_OBRA[f.tipoManoObra]}</SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {Object.entries(TIPOS_MANO_OBRA).map(([v, l]) => (
                                      <SelectItem key={v} value={v}>
                                        {l}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </Campo>
                              <Campo label="Personas">
                                <Input inputMode="numeric" value={f.personas} onChange={(e) => cambiar(f.clave, { personas: e.target.value })} disabled={deshabilitado} className="tnum" />
                              </Campo>
                              <Campo label="Horas c/u">
                                <Input inputMode="decimal" value={f.horas} onChange={(e) => cambiar(f.clave, { horas: e.target.value })} disabled={deshabilitado} className="tnum" />
                              </Campo>
                              <Campo label="Tarifa S/ por hora">
                                <Input inputMode="decimal" value={f.tarifa} onChange={(e) => cambiar(f.clave, { tarifa: e.target.value })} disabled={deshabilitado} className="tnum" />
                              </Campo>
                              <div className="flex flex-col justify-end pb-2 text-sm">
                                <span className="text-muted-foreground text-xs">Total</span>
                                <span className="tnum font-medium">{money(g.monto)}</span>
                              </div>
                            </>
                          ) : (
                            <>
                              <Campo grupo label="Moneda">
                                <Opciones
                                  valores={[f.moneda]}
                                  onToggle={(v) => !deshabilitado && cambiar(f.clave, { moneda: v as Moneda })}
                                  opciones={[{ valor: "PEN", label: "S/" }, { valor: "USD", label: "US$" }]}
                                />
                              </Campo>
                              <Campo label="Monto">
                                <Input
                                  inputMode="decimal"
                                  value={f.monto}
                                  onChange={(e) => cambiar(f.clave, { monto: e.target.value })}
                                  disabled={deshabilitado}
                                  className="tnum"
                                  aria-label={`Monto de ${def.etiqueta}`}
                                />
                              </Campo>
                              <Campo label="Descripción" className="col-span-2">
                                <Input value={f.descripcion} onChange={(e) => cambiar(f.clave, { descripcion: e.target.value })} disabled={deshabilitado} maxLength={120} />
                              </Campo>
                            </>
                          )}
                          {!mo && (
                            <Campo label="Documento">
                              <Input value={f.documento} onChange={(e) => cambiar(f.clave, { documento: e.target.value })} disabled={deshabilitado} maxLength={60} placeholder="Factura" />
                            </Campo>
                          )}
                          <Campo grupo label="Se reparte" className={mo ? "col-span-2 md:col-span-6" : undefined}>
                            <Select value={f.reparto} onValueChange={(v) => cambiar(f.clave, { reparto: v as Reparto })} disabled={deshabilitado}>
                              <SelectTrigger aria-label="Cómo se reparte" className="w-full">
                                <SelectValue>{REPARTOS[f.reparto]}</SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {Object.entries(REPARTOS).map(([v, l]) => (
                                  <SelectItem key={v} value={v}>
                                    {l}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Campo>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
        {editable && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => guardar(false)} disabled={pendiente || !sucio}>
              {pendiente ? "Guardando…" : "Guardar gastos"}
            </Button>
          </div>
        )}
      </Seccion>

      <Seccion
        n={2}
        titulo="Primer costeo: costo de adquisición"
        nota={compra.estado === "liquidada" ? "Cerrada" : "Vista previa con los gastos de arriba"}
      >
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Dato titulo="Mercadería" valor={money(liq.mercaderiaPen)} />
          <Dato
            titulo="Gastos que son costo"
            valor={money(liq.gastosPen)}
            nota={liq.mercaderiaPen > 0 ? `${((liq.gastosPen / liq.mercaderiaPen) * 100).toFixed(1)}% de la mercadería` : undefined}
          />
          <Dato titulo="Costo total" valor={money(liq.costoTotalPen)} fuerte />
          <Dato titulo="Crédito fiscal (no es costo)" valor={money(liq.creditoFiscalPen)} nota="IGV, IPM y percepción" />
        </div>

        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-muted/40 text-muted-foreground text-left text-xs">
              <tr>
                <th className="px-3 py-2 font-medium">Ítem</th>
                <th className="px-3 py-2 text-right font-medium">Cant.</th>
                <th className="px-3 py-2 text-right font-medium">Kilos</th>
                <th className="px-3 py-2 text-right font-medium">Mercadería</th>
                <th className="px-3 py-2 text-right font-medium">Gastos</th>
                <th className="px-3 py-2 text-right font-medium">Costo c/u</th>
                {compra.monedaMercaderia === "USD" && <th className="px-3 py-2 text-right font-medium">US$ c/u</th>}
                <th className="px-3 py-2 text-right font-medium">S/ por kg</th>
                {porKiloAntes !== null && <th className="text-muted-foreground px-3 py-2 text-right font-medium">Antes (todo por kg)</th>}
              </tr>
            </thead>
            <tbody>
              {compra.lineas.map((l, i) => {
                const x = liq.lineas[i];
                const antes = porKiloAntes !== null && l.kilos ? (porKiloAntes * l.kilos) / l.cantidad : null;
                return (
                  <Fragment key={l.posicion}>
                    <tr className="border-t">
                      <td className="px-3 py-2">
                        <span className="text-muted-foreground mr-2 font-mono text-xs">{l.codigo}</span>
                        {l.nombre}
                      </td>
                      <td className="tnum px-3 py-2 text-right">{l.cantidad}</td>
                      <td className="tnum px-3 py-2 text-right">{l.kilos ?? "—"}</td>
                      <td className="tnum px-3 py-2 text-right">{money(x.mercaderiaPen)}</td>
                      <td className="tnum px-3 py-2 text-right">{money(x.gastosPen)}</td>
                      <td className="tnum px-3 py-2 text-right font-semibold">{money(x.costoUnitarioPen)}</td>
                      {compra.monedaMercaderia === "USD" && (
                        <td className="tnum px-3 py-2 text-right">{x.costoUnitarioUsd === null ? "—" : montoEn(x.costoUnitarioUsd, "USD")}</td>
                      )}
                      <td className="tnum px-3 py-2 text-right">{x.costoKgPen === null ? "—" : money(x.costoKgPen)}</td>
                      {porKiloAntes !== null && (
                        <td className="tnum text-muted-foreground px-3 py-2 text-right">{antes === null ? "—" : money(antes)}</td>
                      )}
                    </tr>
                    {conceptosConCosto.length > 0 && (
                      <tr>
                        <td colSpan={9} className="text-muted-foreground px-3 pb-2 text-xs">
                          {conceptosConCosto
                            .map((c) => `${CONCEPTOS_GASTO[c].etiqueta} ${money((x.gastos[c] ?? 0) / l.cantidad)}`)
                            .join(" · ")}{" "}
                          por plancha
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {porKiloAntes !== null && (
          <p className="text-muted-foreground text-xs">
            “Antes” es el cálculo anterior: todo (mercadería incluida) entre los kilos, {money(porKiloAntes)} por kg para todo.
          </p>
        )}

        {liq.errores.length > 0 && (
          <ul className="text-st-en_proceso list-disc pl-5 text-sm">
            {liq.errores.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {compra.estado === "liquidada" ? (
            <>
              <p className="text-muted-foreground mr-auto text-xs">
                Costeada{compra.liquidadaPor ? ` por ${compra.liquidadaPor}` : ""}. El costo ya está en la tabla de Costos y precios.
              </p>
              <Button variant="outline" className="gap-1.5" onClick={reabrir} disabled={pendiente}>
                <Unlock className="size-4" />
                Reabrir costeo
              </Button>
            </>
          ) : (
            <>
              {!sePuedeLiquidar(compra.estado) && (
                <p className="text-muted-foreground mr-auto text-xs">Se cierra cuando Almacén reciba toda la mercadería.</p>
              )}
              <Button
                className="gap-1.5"
                onClick={() => guardar(true)}
                disabled={pendiente || !sePuedeLiquidar(compra.estado) || liq.errores.length > 0}
              >
                <Lock className="size-4" />
                Cerrar costeo
              </Button>
            </>
          )}
        </div>
      </Seccion>
    </>
  );
}

function Dato({ titulo, valor, nota, fuerte }: { titulo: string; valor: string; nota?: string; fuerte?: boolean }) {
  return (
    <div className="bg-muted/30 rounded-lg border px-3 py-2">
      <p className="text-muted-foreground text-xs">{titulo}</p>
      <p className={`tnum ${fuerte ? "text-base font-semibold" : "font-medium"}`}>{valor}</p>
      {nota && <p className="text-muted-foreground text-2xs">{nota}</p>}
    </div>
  );
}
