"use client";

/**
 * Los demás métodos con los que se paga en el mismo cobro: una parte en
 * efectivo y otra por transferencia, por ejemplo. El primer método es el de
 * siempre del formulario; aquí van las filas de los demás, cada una con su
 * monto, su cuenta y su operación. Cada fila termina siendo un abono propio.
 */

import { Plus, X } from "lucide-react";
import { cuentaPorDefecto, type CuentaCobro } from "@/lib/cuentas-bancarias";
import { METODOS, type MetodoPago } from "@/lib/dominio";
import { MAX_METODOS_PAGO, pideCuenta } from "@/lib/esquemas";
import { filaVacia, type FilaPago } from "@/lib/pagos-varios";
import { SelectorCuentaCobro } from "@/components/selector-cuenta-cobro";
import { Button } from "@/components/ui/button";
import { Campo } from "@/components/ui/campo";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface Props {
  filas: FilaPago[];
  onChange: (filas: FilaPago[]) => void;
  cuentas: CuentaCobro[];
  /** Lo que se muestra cuando aún no hay filas. */
  textoAgregar?: string;
}

export function PagosAdicionales({ filas, onChange, cuentas, textoAgregar = "Agregar otro método de pago" }: Props) {
  const cambiar = (i: number, cambios: Partial<FilaPago>) =>
    onChange(filas.map((f, j) => (j === i ? { ...f, ...cambios } : f)));

  return (
    <div className="flex flex-col gap-3">
      {filas.map((f, i) => (
        <div key={i} className="bg-muted/40 relative grid gap-3 rounded-lg border p-3 sm:grid-cols-2" data-testid="fila-pago">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground absolute top-1.5 right-1.5"
            aria-label="Quitar este método de pago"
            onClick={() => onChange(filas.filter((_, j) => j !== i))}
          >
            <X />
          </Button>

          <Campo label={`Método ${i + 2}`} requerido>
            <Select
              value={f.metodo}
              onValueChange={(v) => {
                if (!v) return;
                // Yape / Plin y tarjeta traen su cuenta; al cambiar de método, la de antes no vale.
                cambiar(i, { metodo: v as MetodoPago, cuentaId: cuentaPorDefecto(cuentas, v) });
              }}
            >
              <SelectTrigger className="bg-card w-full">
                <SelectValue>{METODOS[f.metodo]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(METODOS) as MetodoPago[]).map((m) => (
                  <SelectItem key={m} value={m}>
                    {METODOS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>

          <Campo label="Monto" requerido>
            <div className="flex items-center gap-2 pr-6">
              <span className="text-muted-foreground text-sm">S/</span>
              <Input
                type="number"
                min={0.01}
                step="0.01"
                inputMode="decimal"
                placeholder="0.00"
                className="tnum bg-card"
                aria-label={`Monto del método ${i + 2}`}
                value={f.monto}
                onChange={(e) => cambiar(i, { monto: e.target.value })}
              />
            </div>
          </Campo>

          {f.metodo !== "efectivo" && (
            <SelectorCuentaCobro
              cuentas={cuentas}
              valor={f.cuentaId}
              onChange={(id) => cambiar(i, { cuentaId: id })}
              opcional={!pideCuenta(f.metodo)}
            />
          )}

          {f.metodo === "transferencia" && (
            <Campo label="N.º de operación o referencia" ayuda="Opcional. Si el banco no da número (BBVA), escribe el banco.">
              <Input
                type="text"
                maxLength={40}
                autoComplete="off"
                placeholder="Ej. 123456 o BBVA"
                className="bg-card"
                value={f.operacion}
                onChange={(e) => cambiar(i, { operacion: e.target.value })}
              />
            </Campo>
          )}
        </div>
      ))}

      {filas.length < MAX_METODOS_PAGO - 1 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5 self-start border-dashed"
          onClick={() => onChange([...filas, filaVacia()])}
        >
          <Plus className="size-3.5" />
          {textoAgregar}
        </Button>
      )}
    </div>
  );
}
