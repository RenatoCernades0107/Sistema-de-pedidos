"use client";

/**
 * Imprimir el ticket de 80 mm del pedido: la boleta o factura (si ya se emitió
 * en Odoo) o la nota de venta, que va a nombre de "CLIENTES VARIOS" cuando no
 * hay cliente. La nota va en HTML, como la imprime Odoo; la boleta o factura, en
 * PDF. Se carga en un marco oculto y se manda a imprimir: sale
 * el diálogo con la impresora térmica ya a la medida del papel. Si el navegador
 * no deja, se abre el PDF en otra pestaña.
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, Printer, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function ImprimirTicket({ codigo, comprobante, mostrarNota }: {
  codigo: string;
  comprobante: string | null;
  mostrarNota: boolean;
}) {
  const [imprimiendo, setImprimiendo] = useState<"comprobante" | "nota" | null>(null);
  const ruta = `/pedidos/${encodeURIComponent(codigo)}/ticket`;

  const imprimir = async (cual: "comprobante" | "nota", entregado?: string | null) => {
    // La nota la arma la app: va en HTML para que la térmica la imprima como Odoo.
    // La boleta o factura sigue siendo el PDF que da Odoo.
    const extra = entregado ? `&entregado=${encodeURIComponent(entregado)}` : "";
    const url = cual === "nota" ? `${ruta}?tipo=nota_venta&formato=html${extra}` : ruta;
    setImprimiendo(cual);
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error((await r.text()) || "No se pudo armar el ticket.");
      const esHtml = (r.headers.get("Content-Type") ?? "").startsWith("text/html");
      const archivo = await r.blob();
      const pdf = URL.createObjectURL(archivo);
      const marco = document.createElement("iframe");
      marco.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
      if (esHtml) marco.srcdoc = await archivo.text();
      else marco.src = pdf;
      marco.onload = () => {
        try {
          marco.contentWindow?.focus();
          marco.contentWindow?.print();
        } catch {
          window.open(pdf, "_blank", "noopener");
        }
        setTimeout(() => {
          marco.remove();
          URL.revokeObjectURL(pdf);
        }, 60_000);
      };
      document.body.appendChild(marco);
    } catch (e) {
      toast.error("No se pudo imprimir", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setImprimiendo(null);
    }
  };

  // Recién registrada (`?imprimir=nota`): se manda a imprimir sola, una vez.
  const auto = useRef(false);
  useEffect(() => {
    if (auto.current || !mostrarNota) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get("imprimir") !== "nota") return;
    const t = setTimeout(() => {
      auto.current = true;
      const entregado = q.get("entregado");
      q.delete("imprimir");
      q.delete("entregado");
      const resto = q.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${resto ? `?${resto}` : ""}`);
      void imprimir("nota", entregado);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mostrarNota]);

  const Icono = (cual: "comprobante" | "nota", base: typeof Printer) =>
    imprimiendo === cual ? <Loader2 className="size-3.5 animate-spin" /> : base === Printer ? <Printer className="size-3.5" /> : <ReceiptText className="size-3.5" />;

  if (!comprobante && !mostrarNota) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {comprobante && (
        <Button variant="outline" size="sm" className="flex-1 gap-1.5" disabled={!!imprimiendo} onClick={() => void imprimir("comprobante")}>
          {Icono("comprobante", Printer)}
          Imprimir {comprobante.startsWith("B") ? "boleta" : "factura"}
        </Button>
      )}
      {mostrarNota && (
        <Button variant="outline" size="sm" className="flex-1 gap-1.5" disabled={!!imprimiendo} onClick={() => void imprimir("nota")}>
          {Icono("nota", ReceiptText)}
          Imprimir nota de venta
        </Button>
      )}
    </div>
  );
}
