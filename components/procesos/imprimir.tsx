"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Imprime (o guarda en PDF) la ficha. El cromo de la app ya se esconde al imprimir. */
export function BotonImprimir() {
  return (
    <Button variant="outline" size="sm" className="gap-1.5 print:hidden" onClick={() => window.print()}>
      <Printer />
      Imprimir / PDF
    </Button>
  );
}
