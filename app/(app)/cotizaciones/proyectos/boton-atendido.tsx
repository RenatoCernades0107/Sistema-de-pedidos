"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { marcarProyectoAtendido } from "./acciones";

export function BotonAtendido({ id, atendido }: { id: string; atendido: boolean }) {
  const [pendiente, iniciar] = useTransition();
  return (
    <Button
      size="sm"
      variant={atendido ? "outline" : "default"}
      disabled={pendiente}
      onClick={() =>
        iniciar(async () => {
          const r = await marcarProyectoAtendido(id, !atendido);
          if (!r.ok) toast.error(r.error);
        })
      }
    >
      {atendido ? "Reabrir" : "Marcar atendido"}
    </Button>
  );
}
