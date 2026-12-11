"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { esquemaFormAbono, pideCuenta } from "@/lib/esquemas";
import { cuentaPorDefecto, tituloCuentaCobro, type CuentaCobro } from "@/lib/cuentas-bancarias";
import { SelectorCuentaCobro } from "@/components/selector-cuenta-cobro";
import { PagosAdicionales } from "@/components/pagos-adicionales";
import { pagosParaEnviar, problemaFilas, sumaFilas, type FilaPago } from "@/lib/pagos-varios";
import { METODOS, saldoDe, type MetodoPago, type Pedido } from "@/lib/dominio";
import { money } from "@/lib/formato";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Campo } from "@/components/ui/campo";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function RegistrarAbono({ pedido: p, cuentas = [] }: { pedido: Pedido; cuentas?: CuentaCobro[] }) {
  const { registrarAbono, pendiente } = useStore();
  const [abierto, setAbierto] = useState(false);
  const saldo = saldoDe(p);
  /* Lo pagado al abrir el diálogo: sobre eso decide quien registra. Los datos se
     refrescan solos, y si cambia hay que mirarlo antes de registrar. */
  const [pagadoVisto, setPagadoVisto] = useState(p.montoPagado);

  /* El tope es el saldo: pagar de más dejaría el saldo en negativo, y en Postgres
     `saldo` es una columna generada con un CHECK que no lo admite. */
  const esquema = esquemaFormAbono(saldo);
  type Campos = z.input<typeof esquema>;

  const form = useForm<Campos>({
    resolver: zodResolver(esquema),
    mode: "onTouched",
    defaultValues: { monto: "" as unknown as number, metodo: "efectivo", cuentaId: null, operacion: "", adicionales: [] },
  });

  const abrir = (v: boolean) => {
    if (v) {
      form.reset({ monto: "" as unknown as number, metodo: "efectivo", cuentaId: null, operacion: "", adicionales: [] });
      setErrorMetodos(null);
      setPagadoVisto(p.montoPagado);
    }
    setAbierto(v);
  };

  const [errorMetodos, setErrorMetodos] = useState<string | null>(null);
  const filas: FilaPago[] = form.watch("adicionales") ?? [];
  const sumaExtras = sumaFilas(filas);

  const guardar = form.handleSubmit(async (v) => {
    const extras = v.adicionales ?? [];
    const problema =
      problemaFilas(extras) ??
      (Number(v.monto) + sumaFilas(extras) > saldo + 0.001
        ? `Entre todos los métodos no pueden pasar el saldo (${money(saldo)}).`
        : null);
    setErrorMetodos(problema);
    if (problema) return;

    const tituloDe = (id: string | null) => {
      const c = id ? cuentas.find((x) => x.id === id) : undefined;
      return c ? { id: c.id, titulo: tituloCuentaCobro(c) } : null;
    };
    const resultado = await registrarAbono(
      p.codigo,
      Number(v.monto),
      v.metodo as MetodoPago,
      pagadoVisto,
      v.metodo === "efectivo" ? null : tituloDe(v.cuentaId),
      v.metodo === "transferencia" ? v.operacion : null,
      pagosParaEnviar(extras).map((a) => ({ ...a, cuenta: tituloDe(a.cuentaId) })),
    );
    if (resultado.ok) setAbierto(false);
  });

  const monto = Number(form.watch("monto")) || 0;
  const montoTotal = monto + sumaExtras;
  const restante = Math.max(0, saldo - montoTotal);
  // Durante el envío propio el pedido ya pinta el abono nuevo: eso no es un cambio ajeno.
  const enviando = form.formState.isSubmitting;
  const pagado = saldo <= 0 && !enviando;
  const cambio = p.montoPagado !== pagadoVisto && !enviando;

  // Sin saldo no se ofrece, pero un diálogo ya abierto se queda para explicar por qué.
  if (saldo <= 0 && !abierto) return null;

  return (
    <Dialog open={abierto} onOpenChange={abrir}>
      <DialogTrigger
        render={<Button variant="outline" size="sm" className="w-full gap-1.5" />}
        nativeButton
      >
        <Plus className="size-3.5" />
        Registrar abono
      </DialogTrigger>

      <DialogContent className={filas.length ? "sm:max-w-lg" : "sm:max-w-sm"}>
        <DialogHeader>
          <DialogTitle>Registrar abono</DialogTitle>
          <DialogDescription>
            {p.codigo} · {p.cliente}. Saldo pendiente:{" "}
            <span className="text-foreground tnum font-medium">{money(saldo)}</span>.
          </DialogDescription>
        </DialogHeader>

        {(cambio || pagado) && (
          <div role="alert" className="border-destructive/40 text-destructive flex flex-col items-start gap-2 rounded-lg border p-3 text-sm">
            <p>
              {pagado
                ? "El pedido ya está pagado: no queda saldo por cobrar."
                : `Los abonos cambiaron mientras tenías esto abierto. Ahora el saldo es ${money(saldo)}.`}
            </p>
            {!pagado && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPagadoVisto(p.montoPagado);
                  if (form.getValues("monto")) void form.trigger("monto");
                }}
              >
                Ya lo revisé
              </Button>
            )}
          </div>
        )}

        <form onSubmit={guardar} noValidate className="flex flex-col gap-4">
          <Campo
            label={filas.length ? "Monto del método 1" : "Monto"}
            requerido
            error={form.formState.errors.monto?.message}
            ayuda={
              monto > 0 && montoTotal <= saldo
                ? restante > 0
                  ? `Quedaría un saldo de ${money(restante)}.`
                  : "El pedido quedaría pagado."
                : `Entre ${money(0.01)} y ${money(saldo)}.`
            }
          >
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground text-sm">S/</span>
              <Input
                type="number"
                step="0.01"
                min={0.01}
                max={saldo}
                autoFocus
                inputMode="decimal"
                placeholder="0.00"
                className="tnum"
                aria-invalid={!!form.formState.errors.monto}
                {...form.register("monto")}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={() =>
                  form.setValue("monto", Math.max(0, Math.round((saldo - sumaExtras) * 100) / 100) as unknown as number, {
                    shouldValidate: true,
                  })
                }
              >
                Todo
              </Button>
            </div>
          </Campo>

          <Campo label={filas.length ? "Método 1" : "Método de pago"} requerido>
            <Select
              value={form.watch("metodo")}
              onValueChange={(v) => {
                if (!v) return;
                form.setValue("metodo", v as MetodoPago);
                // Yape / Plin trae su cuenta; al cambiar de método, la de antes no vale.
                form.setValue("cuentaId", cuentaPorDefecto(cuentas, v), { shouldValidate: form.formState.isSubmitted });
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue>{METODOS[form.watch("metodo") as MetodoPago]}</SelectValue>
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

          {form.watch("metodo") !== "efectivo" && (
            <SelectorCuentaCobro
              cuentas={cuentas}
              valor={form.watch("cuentaId") ?? null}
              onChange={(id) => form.setValue("cuentaId", id, { shouldValidate: true })}
              error={form.formState.errors.cuentaId?.message}
              opcional={!pideCuenta(form.watch("metodo") as MetodoPago)}
            />
          )}

          {form.watch("metodo") === "transferencia" && (
            <Campo
              label="N.º de operación o referencia"
              error={form.formState.errors.operacion?.message}
              ayuda="Opcional. Si el banco no da número (BBVA), escribe el banco. Va a las observaciones de la factura."
            >
              <Input
                type="text"
                maxLength={40}
                autoComplete="off"
                placeholder="Ej. 123456 o BBVA"
                aria-invalid={!!form.formState.errors.operacion}
                {...form.register("operacion")}
              />
            </Campo>
          )}

          <PagosAdicionales
            filas={filas}
            onChange={(nuevas) => {
              form.setValue("adicionales", nuevas);
              setErrorMetodos(null);
            }}
            cuentas={cuentas}
          />
          {filas.length > 0 && (
            <p className="text-muted-foreground text-xs">
              En total {money(montoTotal)}. Cada método queda como un abono propio y sale en las observaciones de la factura.
            </p>
          )}
          {errorMetodos && (
            <p role="alert" className="text-destructive text-sm">
              {errorMetodos}
            </p>
          )}

          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />} nativeButton>
              Cancelar
            </DialogClose>
            <Button type="submit" disabled={pendiente || cambio || pagado}>
              {pendiente ? "Registrando…" : "Registrar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
