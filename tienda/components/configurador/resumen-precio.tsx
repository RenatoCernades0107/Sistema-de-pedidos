import { CalendarClock, Check, TrendingDown } from "lucide-react";
import type { ResultadoPrecio } from "@/lib/precios";
import { fechaEntrega, soles } from "@/lib/formato";
import { SelloDemo } from "@/components/marca/demo";

export function ResumenPrecio({ precio, bloqueado }: { precio: ResultadoPrecio; bloqueado?: boolean }) {
  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Total {precio.cantidad > 1 ? `· ${precio.cantidad} unidades` : ""} · IGV incluido
          </p>
          <p className={bloqueado ? "text-3xl font-semibold tracking-tight text-muted-foreground line-through decoration-1" : "text-3xl font-semibold tracking-tight tabular-nums"}>
            {soles(precio.total)}
          </p>
        </div>
        <SelloDemo className="mb-1.5" />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">Precio unitario</dt>
        <dd className="text-right tabular-nums">
          {precio.descuentoPct > 0 && <span className="mr-1.5 text-xs text-muted-foreground line-through">{soles(precio.unitarioLista)}</span>}
          {soles(precio.unitario)}
        </dd>
        {precio.descuentoPct > 0 && (
          <>
            <dt className="flex items-center gap-1 text-success">
              <TrendingDown className="size-3.5" /> Descuento por volumen
            </dt>
            <dd className="text-right text-success tabular-nums">−{Math.round(precio.descuentoPct * 100)} %</dd>
          </>
        )}
        <dt className="text-muted-foreground">Valor de venta</dt>
        <dd className="text-right tabular-nums">{soles(precio.baseImponible)}</dd>
        <dt className="text-muted-foreground">IGV (18 %)</dt>
        <dd className="text-right tabular-nums">{soles(precio.igv)}</dd>
      </dl>
      <div className="flex items-start gap-2 rounded-lg bg-muted/70 px-3 py-2 text-xs text-muted-foreground">
        <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <span>
          Fabricación en {precio.plazoDias} días hábiles · listo aprox. el <b className="font-medium text-foreground" suppressHydrationWarning>{fechaEntrega(precio.plazoDias)}</b>
        </span>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {precio.incluye.map((i) => (
          <li key={i} className="flex items-center gap-1">
            <Check className="size-3 text-success" /> {i}
          </li>
        ))}
      </ul>
      {precio.cantidad < 50 && (
        <p className="text-xs text-muted-foreground">Descuentos por volumen: 5 u. −5 % · 10 u. −8 % · 25 u. −12 % · 50 u. −15 %</p>
      )}
    </div>
  );
}
