"use client";

/**
 * Para un abono anotado sin cuenta (antes de que se pidiera) que todavía no
 * está en Odoo: se dice a qué cuenta entró y se registra en Odoo en el mismo paso.
 */

import { useState, useTransition } from "react";
import { toast } from "sonner";
import * as acciones from "@/app/(app)/acciones";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { tituloCuentaCobro, type CuentaCobro } from "@/lib/cuentas-bancarias";

export function CuentaDeAbono({ codigo, pagoId, cuentas }: { codigo: string; pagoId: string; cuentas: CuentaCobro[] }) {
  const [cuentaId, setCuentaId] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const elegida = cuentas.find((c) => c.id === cuentaId);

  const guardar = () =>
    iniciar(async () => {
      if (!cuentaId) return;
      const r = await acciones.asignarCuentaAAbono({ codigo, pagoId, cuentaId });
      if (r.ok) toast.success("Abono registrado en Odoo");
      else toast.error("Odoo no registró el abono", { description: r.error, duration: 12_000 });
    });

  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <Select value={cuentaId ?? ""} onValueChange={(v) => setCuentaId(v || null)}>
        <SelectTrigger size="sm" className="min-w-0 flex-1 text-xs">
          <SelectValue placeholder="¿A qué cuenta entró?">{elegida ? tituloCuentaCobro(elegida) : null}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {cuentas.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {tituloCuentaCobro(c)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size="sm" variant="outline" disabled={!cuentaId || pendiente} onClick={guardar}>
        {pendiente ? "Registrando…" : "Guardar y registrar en Odoo"}
      </Button>
    </span>
  );
}
