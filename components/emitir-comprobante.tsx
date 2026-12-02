"use client";

import { useState, useTransition } from "react";
import { FileText } from "lucide-react";
import { toast } from "sonner";
import * as acciones from "@/app/(app)/acciones";
import { esquemaComprobanteOdoo } from "@/lib/esquemas";
import { PLAZOS, type Pedido } from "@/lib/dominio";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Tipo = "factura" | "boleta";

/** Los bancos de siempre; se puede escribir otro. */
const BANCOS = ["BCP", "BBVA", "Interbank", "Scotiabank", "BanBif", "Banco de la Nación", "Yape", "Plin", "Efectivo"];

const PLAZOS_FACTURA = [0, ...PLAZOS];
const etiquetaPlazo = (d: number) => (d === 0 ? "Pago inmediato" : `${d} días`);

/**
 * Emitir en Odoo la factura o boleta del pedido. Es lo que antes se hacía en
 * Odoo → Ventas: el plazo de crédito, el banco y el número de operación, y
 * publicar. El número que da Odoo queda como comprobante del pedido.
 */
export function EmitirComprobante({
  pedido: p,
  documentoCliente,
  reintento = false,
}: {
  pedido: Pedido;
  documentoCliente: string | null;
  /** Si el intento anterior falló: el botón dice "Reintentar". */
  reintento?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [pendiente, iniciar] = useTransition();
  const sugerido: Tipo = /^\d{11}$/.test(documentoCliente ?? "") ? "factura" : "boleta";
  const plazoInicial = p.tipoPago === "credito" ? (p.plazoCredito ?? 0) : 0;

  const [tipo, setTipo] = useState<Tipo>(sugerido);
  const [plazo, setPlazo] = useState<number>(plazoInicial);
  const [banco, setBanco] = useState("");
  const [operacion, setOperacion] = useState("");
  const [errores, setErrores] = useState<Record<string, string>>({});

  const abrir = (v: boolean) => {
    if (v) {
      setTipo(sugerido);
      setPlazo(plazoInicial);
      setBanco("");
      setOperacion("");
      setErrores({});
    }
    setAbierto(v);
  };

  const emitir = (e: React.FormEvent) => {
    e.preventDefault();
    const entrada = { codigo: p.codigo, tipo, plazoDias: plazo, banco, operacion };
    const v = esquemaComprobanteOdoo.safeParse(entrada);
    if (!v.success) {
      setErrores(Object.fromEntries(v.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrores({});
    iniciar(async () => {
      const r = await acciones.emitirComprobante(entrada);
      if (r.ok) {
        toast.success(`${tipo === "factura" ? "Factura" : "Boleta"} emitida en Odoo`, {
          description: r.direccionRellenada
            ? `${r.nombre}. El cliente no tenía dirección en Odoo: se le puso "-".`
            : r.nombre,
        });
        setAbierto(false);
        if (r.aviso) toast.warning("Pagos en Odoo", { description: r.aviso, duration: 12_000 });
      } else toast.error("Odoo no la emitió", { description: r.error });
    });
  };

  const sinRuc = tipo === "factura" && sugerido === "boleta";

  return (
    <Dialog open={abierto} onOpenChange={abrir}>
      <DialogTrigger render={<Button variant="outline" size="sm" className="w-full gap-1.5" />} nativeButton>
        <FileText className="size-3.5" />
        {reintento ? "Reintentar comprobante" : "Emitir comprobante"}
      </DialogTrigger>

      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Emitir comprobante en Odoo</DialogTitle>
          <DialogDescription>
            {p.codigo} · {p.cliente}. Total{" "}
            <span className="text-foreground tnum font-medium">{money(p.montoTotal)}</span>. Al emitirla, Odoo la
            publica y la manda a SUNAT.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={emitir} noValidate className="flex flex-col gap-4">
          <Campo
            label="Tipo"
            requerido
            ayuda={sinRuc ? "El cliente no tiene RUC: una factura lo necesita." : undefined}
          >
            <Select value={tipo} onValueChange={(v) => v && setTipo(v as Tipo)}>
              <SelectTrigger className="w-full">
                <SelectValue>{tipo === "factura" ? "Factura" : "Boleta"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="factura">Factura</SelectItem>
                <SelectItem value="boleta">Boleta</SelectItem>
              </SelectContent>
            </Select>
          </Campo>

          <Campo label="Plazo de pago" requerido error={errores.plazoDias}>
            <Select value={String(plazo)} onValueChange={(v) => v !== null && setPlazo(Number(v))}>
              <SelectTrigger className="w-full">
                <SelectValue>{etiquetaPlazo(plazo)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PLAZOS_FACTURA.map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {etiquetaPlazo(d)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>

          <Campo label="Banco" error={errores.banco}>
            <Input
              list="bancos-comprobante"
              value={banco}
              onChange={(e) => setBanco(e.target.value)}
              placeholder="BCP, BBVA, Interbank…"
              maxLength={60}
              aria-invalid={!!errores.banco}
            />
            <datalist id="bancos-comprobante">
              {BANCOS.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Campo>

          <Campo
            label="Número de operación"
            error={errores.operacion}
            ayuda="Va en la Referencia de la factura, junto con el banco."
          >
            <Input
              value={operacion}
              onChange={(e) => setOperacion(e.target.value)}
              inputMode="numeric"
              placeholder="123456"
              className="tnum"
              maxLength={40}
              aria-invalid={!!errores.operacion}
            />
          </Campo>

          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />} nativeButton>
              Cancelar
            </DialogClose>
            <Button type="submit" disabled={pendiente}>
              {pendiente ? "Emitiendo…" : "Emitir en Odoo"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
