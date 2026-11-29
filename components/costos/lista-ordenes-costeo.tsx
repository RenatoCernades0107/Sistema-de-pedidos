"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Calculator, Eye, Search } from "lucide-react";
import { coincide } from "@/lib/busqueda";
import { TIPOS_COMPRA, codigoVisible, type CompraResumen } from "@/lib/compras";
import { momentoEnLima } from "@/lib/fecha";
import { diaMesTexto, montoEn } from "@/lib/formato";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Opciones } from "@/components/ui/campo";
import { EstadoCompraBadge } from "@/components/compras/estado-compra";

type Filtro = "por_costear" | "costeadas" | "todas";

/**
 * Las órdenes de compra que se pueden costear (las que ya llegan o llegaron) y
 * las ya costeadas, para revisarlas. Cada una abre su costeo.
 */
export function ListaOrdenesCosteo({ compras }: { compras: CompraResumen[] }) {
  const [consulta, setConsulta] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("por_costear");
  const porCostear = compras.filter((c) => c.estado !== "liquidada").length;
  const visibles = useMemo(
    () =>
      compras.filter(
        (c) =>
          (filtro === "todas" || (filtro === "costeadas") === (c.estado === "liquidada")) &&
          coincide(`${c.codigo} ${c.odooOrden ?? ""} ${c.proveedor} ${c.documentoProveedor ?? ""} ${c.almacen}`, consulta),
      ),
    [compras, filtro, consulta],
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            placeholder="Orden, proveedor o proforma…"
            aria-label="Buscar orden de compra"
            className="pl-8"
          />
        </div>
        <div role="group" aria-label="Mostrar">
          <Opciones
            valores={[filtro]}
            onToggle={(v) => setFiltro(v as Filtro)}
            opciones={[
              { valor: "por_costear", label: `Por costear${porCostear ? ` (${porCostear})` : ""}` },
              { valor: "costeadas", label: "Costeadas" },
              { valor: "todas", label: "Todas" },
            ]}
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[44rem] text-sm" aria-label="Órdenes de compra">
          <thead className="bg-muted/40 text-muted-foreground text-left text-xs">
            <tr>
              <th className="px-3 py-2 font-medium">Orden</th>
              <th className="px-3 py-2 font-medium">Proveedor</th>
              <th className="px-3 py-2 font-medium">Tipo</th>
              <th className="px-3 py-2 font-medium">Estado</th>
              <th className="px-3 py-2 text-right font-medium">Mercadería</th>
              <th className="px-3 py-2 font-medium">Fecha</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-muted-foreground px-3 py-10 text-center">
                  {compras.length === 0 ? "No hay compras recibidas todavía." : "Ninguna orden coincide."}
                </td>
              </tr>
            ) : (
              visibles.map((c) => {
                const costeada = c.estado === "liquidada";
                return (
                  <tr key={c.id} className="hover:bg-muted/30 border-t">
                    <td className="px-3 py-2">
                      <span className="text-primary font-medium">{codigoVisible(c)}</span>
                      {c.odooOrden && <span className="text-muted-foreground block text-xs">{c.codigo}</span>}
                    </td>
                    <td className="max-w-[16rem] px-3 py-2">
                      <span className="block truncate">{c.proveedor}</span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {c.items} {c.items === 1 ? "ítem" : "ítems"} · {c.almacen}
                        {c.documentoProveedor && ` · ${c.documentoProveedor}`}
                      </span>
                    </td>
                    <td className="text-muted-foreground px-3 py-2">{TIPOS_COMPRA[c.tipo]}</td>
                    <td className="px-3 py-2">
                      <EstadoCompraBadge estado={c.estado} />
                    </td>
                    <td className="tnum px-3 py-2 text-right font-medium">{montoEn(c.totalMercaderia, c.monedaMercaderia)}</td>
                    <td className="text-muted-foreground px-3 py-2 whitespace-nowrap">{diaMesTexto(momentoEnLima(c.creadoEn), true)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        size="sm"
                        variant={costeada ? "outline" : "default"}
                        className="gap-1.5"
                        nativeButton={false}
                        render={<Link href={`/costos-precios/costear/${c.codigo}`} />}
                      >
                        {costeada ? <Eye className="size-4" /> : <Calculator className="size-4" />}
                        {costeada ? "Ver costeo" : "Calcular costo"}
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
