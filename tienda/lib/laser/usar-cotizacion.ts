"use client";

/**
 * Pide al servidor de la tienda (y este al sistema) el precio y el acomodo de
 * una lista de corte, con un retardo corto mientras se escribe. Solo el último
 * pedido cuenta: si cambian las medidas, el anterior se cancela.
 */

import { useEffect, useMemo, useState } from "react";
import type { CotizacionCorteApi, PiezaCorteApi, RespuestaCotizarApi } from "@/lib/servicios/api/contrato";
import { aOptimizacion } from "./cotizar";
import type { Optimizacion } from "./optimizacion";

const RETARDO_MS = 450;

interface Estado {
  clave: string;
  ids: string[];
  cotizacion?: CotizacionCorteApi;
  problema?: string;
}

export interface CotizacionServidor {
  /** Hay un precio del servidor para exactamente lo que está en pantalla. */
  listo: boolean;
  cargando: boolean;
  /** La última recibida (puede ser de medidas anteriores si `cargando`). */
  cotizacion?: CotizacionCorteApi;
  optimizacion?: Optimizacion;
  problema?: string;
}

export interface PedidoCorte {
  material: string;
  espesor: number;
  color: string;
  /** En cm, como el sistema (ver `piezasParaCotizar`). */
  piezas: PiezaCorteApi[];
}

/** `ids[i]`: a qué fila de la pantalla corresponde la pieza `i` (para dibujar el acomodo). */
export function useCotizacionServidor(activo: boolean, cuerpo: PedidoCorte, ids: string[] = []): CotizacionServidor {
  const clave = JSON.stringify(cuerpo);
  const claveIds = ids.join("|");
  // Por valor: un objeto nuevo con las mismas medidas no vuelve a pedir el precio.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pedido = useMemo(() => ({ cuerpo, ids, clave }), [clave, claveIds]);
  const [estado, setEstado] = useState<Estado>({ clave: "", ids: [] });

  useEffect(() => {
    if (!activo || !pedido.cuerpo.piezas.length) return;
    const control = new AbortController();
    const t = setTimeout(async () => {
      let r: Estado;
      try {
        const res = await fetch("/api/laser/cotizar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: pedido.clave,
          signal: control.signal,
        });
        const datos = (await res.json().catch(() => null)) as (RespuestaCotizarApi & { error?: string }) | null;
        if (datos?.ok) r = { clave: pedido.clave, ids: pedido.ids, cotizacion: datos.cotizacion };
        else r = { clave: pedido.clave, ids: pedido.ids, problema: (datos && "problema" in datos && datos.problema) || datos?.error || "No pudimos calcular el precio ahora." };
      } catch {
        if (control.signal.aborted) return;
        r = { clave: pedido.clave, ids: pedido.ids, problema: "Sin conexión con el servidor. Revisa tu internet." };
      }
      setEstado(r);
    }, RETARDO_MS);
    return () => {
      clearTimeout(t);
      control.abort();
    };
  }, [activo, pedido]);

  const vigente = estado.clave === pedido.clave;
  // Mientras llega el nuevo, se sigue mostrando el último (atenuado en pantalla).
  const optimizacion = useMemo(() => (estado.cotizacion ? aOptimizacion(estado.cotizacion, estado.ids) : undefined), [estado]);
  return {
    listo: activo && vigente && !!estado.cotizacion,
    cargando: activo && !vigente && pedido.cuerpo.piezas.length > 0,
    cotizacion: estado.cotizacion,
    optimizacion,
    problema: vigente ? estado.problema : undefined,
  };
}
