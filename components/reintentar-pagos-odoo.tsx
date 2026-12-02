"use client";

/** Reintenta registrar en Odoo los abonos del pedido que no llegaron (ver `lib/pagos-odoo-servidor.ts`). */

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import * as acciones from "@/app/(app)/acciones";
import { Button } from "@/components/ui/button";

export function ReintentarPagosOdoo({ codigo }: { codigo: string }) {
  const [pendiente, iniciar] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-1.5"
      disabled={pendiente}
      onClick={() =>
        iniciar(async () => {
          const r = await acciones.reintentarPagosEnOdoo(codigo);
          if (r.ok) toast.success("Abonos registrados en Odoo");
          else toast.error("Odoo no registró todos los abonos", { description: r.error, duration: 12_000 });
        })
      }
    >
      <RefreshCw className={pendiente ? "size-3.5 animate-spin" : "size-3.5"} />
      {pendiente ? "Registrando en Odoo…" : "Registrar abonos en Odoo"}
    </Button>
  );
}
