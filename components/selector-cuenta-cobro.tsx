"use client";

/**
 * A qué cuenta de la empresa entró un abono que no es en efectivo. Es lo que
 * decide el diario del pago en Odoo, así que se pide al registrarlo. Para Yape
 * / Plin sale elegida la cuenta de Configuración.
 */

import { Campo } from "@/components/ui/campo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { tituloCuentaCobro, type CuentaCobro } from "@/lib/cuentas-bancarias";

interface Props {
  cuentas: CuentaCobro[];
  valor: string | null;
  onChange: (id: string | null) => void;
  error?: string;
  /** Yape / Plin: la cuenta ya viene elegida y se puede dejar así. */
  opcional?: boolean;
}

export function SelectorCuentaCobro({ cuentas, valor, onChange, error, opcional }: Props) {
  const elegida = cuentas.find((c) => c.id === valor);
  return (
    <Campo
      label="Cuenta donde entró"
      requerido={!opcional}
      error={error}
      ayuda={
        cuentas.length
          ? "El pago se registra en Odoo en el diario de esta cuenta."
          : "No hay cuentas vigentes. Agrégalas en Configuración → Cuentas bancarias."
      }
    >
      <Select value={valor ?? ""} onValueChange={(v) => onChange(v || null)}>
        <SelectTrigger className="w-full" aria-invalid={!!error}>
          <SelectValue placeholder="Elige la cuenta">{elegida ? tituloCuentaCobro(elegida) : null}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {cuentas.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {tituloCuentaCobro(c)}
              {c.recibeYapePlin && <span className="text-muted-foreground text-xs"> · Yape / Plin</span>}
              {c.recibeTarjeta && <span className="text-muted-foreground text-xs"> · Tarjeta</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Campo>
  );
}
