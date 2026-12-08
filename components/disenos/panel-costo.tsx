"use client";

import Link from "next/link";
import { useMemo } from "react";
import { FilePlus2, TriangleAlert } from "lucide-react";
import { costoConAccesorios, costoDiseno } from "@/lib/cad/costo";
import { costoPorGrupos } from "@/lib/cad/materiales";
import { PLANTILLA_LIBRE } from "@/lib/cad/tipos";
import { Button } from "@/components/ui/button";
import { useDiseno } from "./diseno-contexto";
import { versionLibre } from "./diseno-libre";

const soles = (n: number) => `S/ ${n.toFixed(2)}`;
const num = (x: number, d = 1) =>
  x.toLocaleString("es-PE", { maximumFractionDigits: d });

/**
 * Lo que cuesta fabricar el lote del diseño vigente (`unidades` copias del
 * diseño acomodadas juntas): un costo por grupo de plancha (material ×
 * espesor), sumado. `porUnidad` es el total repartido entre las unidades.
 * `null` sin precios o sin diseño.
 */
export function useCostoDiseno() {
  const { resultado, gruposPlanchas, costos, unidades } = useDiseno();
  return useMemo(() => {
    if (!costos || !resultado) return null;
    const c = costoPorGrupos(gruposPlanchas, costoDiseno, {
      precios: costos.precios,
      config: costos.config,
    });
    if (!c) return null;
    const accesorios = costoConAccesorios(c.total, resultado.accesorios ?? [], costos.precios, unidades);
    const total = accesorios.total;
    return { ...c, accesorios, unidades, total, porUnidad: total === null ? null : Math.round((total / unidades) * 100) / 100 };
  }, [costos, resultado, gruposPlanchas, unidades]);
}

/**
 * Por qué el diseño vigente todavía no se puede cotizar ni agregar a un pedido.
 * `null`: se puede.
 */
export function useBloqueoDiseno(): string | null {
  const { resultado, grupo, gruposPlanchas, problemasMaterial, plantilla } =
    useDiseno();
  const esLibre = plantilla === PLANTILLA_LIBRE;
  const sinAprobar = esLibre && versionLibre(resultado)?.estado !== "aprobado";
  const errores =
    resultado?.validaciones.some((v) => v.nivel === "error") ?? false;
  return !resultado
    ? "Elige un modelo o descríbelo en el chat."
    : !grupo || gruposPlanchas.length === 0
      ? "Elige el material en Piezas."
      : sinAprobar
        ? "Un diseño personalizado necesita la aprobación de Administración."
        : errores
          ? "El diseño tiene errores: corrígelos en Piezas."
          : problemasMaterial.length > 0
            ? "El diseño no entra en el material elegido."
            : null;
}

/**
 * Lo que cuesta fabricar el diseño: material, corte láser y accesorios. No es el precio al
 * cliente —ese lo pone quien cotiza— y no incluye plegado ni armado.
 *
 * Los montos solo los ve Administración (`costos` llega `null` a los demás),
 * como en la ficha de un producto terminado. En un pedido (`sinAgregar`) no
 * lleva el botón "Agregar a cotización": ahí se agrega desde el pie.
 */
export function PanelCosto({
  sinAgregar = false,
}: { sinAgregar?: boolean } = {}) {
  const { disenoId, grupo, gruposPlanchas, costos, cargando } = useDiseno();
  const costo = useCostoDiseno();
  const bloqueo = useBloqueoDiseno();
  const sinMaterial = gruposPlanchas.length === 0;

  return (
    <div className="flex flex-col gap-4">
      {!costos ? (
        <p className="text-muted-foreground text-sm">
          El costo solo lo ve Administración.
        </p>
      ) : !grupo || sinMaterial ? (
        <p className="text-muted-foreground text-sm">
          Elige el material en Piezas para ver el costo.
        </p>
      ) : !costo ? (
        <p className="text-muted-foreground text-sm">
          El costo aparece cuando las piezas se acomodan en la plancha.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div className="bg-card rounded-lg border px-3 py-2">
              <dt className="text-muted-foreground text-xs">Material</dt>
              <dd className="font-medium tabular-nums">
                {soles(costo.material)}
              </dd>
              <dd className="text-muted-foreground text-xs tabular-nums">
                {num(costo.planchas, 2)}{" "}
                {costo.planchas === 1 ? "plancha" : "planchas"}
                {costo.grupos.length === 1 && costo.grupos[0].costo
                  ? ` ${costo.grupos[0].costo.formato.codigo}`
                  : ""}
              </dd>
            </div>
            <div className="bg-card rounded-lg border px-3 py-2">
              <dt className="text-muted-foreground text-xs">Láser</dt>
              <dd className="font-medium tabular-nums">
                {num(costo.minutosLaser)} min
              </dd>
            </div>
            <div className="bg-card rounded-lg border px-3 py-2">
              <dt className="text-muted-foreground text-xs">
                Servicio de corte
              </dt>
              <dd className="font-medium tabular-nums">
                {soles(costo.servicio)}
              </dd>
            </div>
            <div className="bg-card rounded-lg border px-3 py-2">
              <dt className="text-muted-foreground text-xs">
                {costo.unidades > 1 ? `Total (${costo.unidades} u)` : "Total"}
              </dt>
              <dd className="font-semibold tabular-nums">
                {costo.total === null ? "Pendiente" : soles(costo.total)}
              </dd>
              {costo.unidades > 1 && costo.porUnidad !== null && (
                <dd className="text-muted-foreground text-xs tabular-nums">
                  {soles(costo.porUnidad)} por unidad
                </dd>
              )}
            </div>
          </dl>
          {costo.accesorios.detalle.length > 0 && (
            <table className="w-full text-sm">
              <caption className="mb-1 text-left font-medium">Accesorios</caption>
              <thead className="text-muted-foreground text-xs">
                <tr>
                  <th scope="col" className="text-left">Accesorio</th>
                  <th scope="col">Cantidad</th>
                  <th scope="col">Precio/u</th>
                  <th scope="col" className="text-right">Importe</th>
                </tr>
              </thead>
              <tbody>
                {costo.accesorios.detalle.map((a) => (
                  <tr key={a.codigo} className="border-t">
                    <th scope="row" className="py-1 text-left font-normal">{a.nombre} · {a.codigo}</th>
                    <td className="text-center">{a.cantidad}</td>
                    <td className="text-center">{a.precio === null ? "Sin precio" : soles(a.precio)}</td>
                    <td className="text-right">{a.subtotal === null ? "Pendiente" : soles(a.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t font-medium">
                  <th scope="row" colSpan={3} className="text-left">Subtotal de accesorios</th>
                  <td className="text-right">{costo.accesorios.subtotal === null ? "Pendiente" : soles(costo.accesorios.subtotal)}</td>
                </tr>
              </tfoot>
            </table>
          )}
          {costo.grupos.length > 1 && (
            <table className="w-full text-sm">
              <caption className="text-muted-foreground mb-1 text-left text-xs">
                Por plancha
              </caption>
              <tbody>
                {costo.grupos.map((g) => (
                  <tr key={g.etiqueta} className="border-t">
                    <th
                      scope="row"
                      className="py-1.5 pr-2 text-left font-normal"
                    >
                      {g.etiqueta}
                    </th>
                    <td className="text-muted-foreground py-1.5 pr-2 text-right text-xs tabular-nums">
                      {g.costo
                        ? `${num(g.costo.planchas, 2)} ${g.costo.formato.codigo}`
                        : "—"}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {g.costo ? soles(g.costo.total) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {costo.problema && (
            <p
              role="alert"
              className="text-destructive flex items-start gap-2 text-sm"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {costo.problema}
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            El total incluye planchas, corte láser y los accesorios del diseño. El plegado, el pegado y el armado se cotizan aparte.
          </p>
        </>
      )}

      {!sinAgregar && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {bloqueo || cargando ? (
            <Button size="sm" className="gap-1.5" disabled>
              <FilePlus2 />
              Agregar a cotización
            </Button>
          ) : (
            <Button
              size="sm"
              className="gap-1.5"
              render={
                <Link
                  href={`/cotizaciones/nueva?diseno=${encodeURIComponent(disenoId)}`}
                />
              }
              nativeButton={false}
            >
              <FilePlus2 />
              Agregar a cotización
            </Button>
          )}
          {bloqueo && (
            <p className="text-muted-foreground text-xs">{bloqueo}</p>
          )}
        </div>
      )}
    </div>
  );
}
