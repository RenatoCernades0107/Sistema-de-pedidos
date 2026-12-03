"use client";

import { useEffect, useRef, useState } from "react";
import { calcularOpcionesCorte, SIN_OPCIONES, type OpcionesCorte, type PedidoOpcionesCorte } from "@/lib/cortes/opciones-corte";
import type { MensajeCalculo, RespuestaCalculo } from "@/lib/cortes/calculo.worker";

/** La pausa al escribir antes de calcular: una ráfaga de teclas es un solo cálculo. */
const PAUSA_MS = 180;

type Resultado = { clave: string; pedido: PedidoOpcionesCorte | null; opciones: OpcionesCorte };
const VACIO: Resultado = { clave: "null", pedido: null, opciones: SIN_OPCIONES };

function crearWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("../../lib/cortes/calculo.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
}

/**
 * Las opciones del corte para un pedido, calculadas en un Web Worker tras una
 * pausa corta al escribir. Mientras calcula se queda a la vista el resultado
 * anterior (`calculando` lo avisa), con el pedido del que salió: así el plano
 * dibuja las figuras que corresponden a ese cálculo.
 *
 * Gana siempre el último pedido: si llega uno nuevo con el worker ocupado, el
 * worker se descarta y se crea otro, para no hacer cola con cálculos viejos.
 * Sin workers (pruebas, navegadores raros), calcula en el hilo principal.
 */
export function useOpcionesCorte(pedido: PedidoOpcionesCorte | null) {
  const clave = JSON.stringify(pedido);
  const [resultado, setResultado] = useState<Resultado>(VACIO);

  const worker = useRef<Worker | null>(null);
  /** El id del pedido que el worker tiene entre manos; `null` si está libre. */
  const ocupado = useRef<number | null>(null);
  const ultimo = useRef(0);
  /** El worker no cargó una vez: ya no se insiste. */
  const sinWorker = useRef(false);
  /** El pedido vigente, para el respaldo en el hilo principal si el worker falla. */
  const vigente = useRef<{ clave: string; pedido: PedidoOpcionesCorte | null }>({ clave: "null", pedido: null });

  useEffect(() => () => worker.current?.terminate(), []);

  useEffect(() => {
    const id = ++ultimo.current;
    vigente.current = { clave, pedido };
    const enHilo = () => {
      const p = vigente.current;
      setResultado({ clave: p.clave, pedido: p.pedido, opciones: p.pedido ? calcularOpcionesCorte(p.pedido) : SIN_OPCIONES });
    };

    // Sin pedido o sin piezas no hay nada pesado: al instante.
    if (!pedido || pedido.entrada.piezas.length === 0) {
      enHilo();
      return;
    }

    const timer = setTimeout(() => {
      if (worker.current && ocupado.current !== null) {
        worker.current.terminate();
        worker.current = null;
      }
      if (!worker.current) {
        worker.current = crearWorker();
        if (worker.current) {
          const w = worker.current;
          w.onmessage = (e: MessageEvent<RespuestaCalculo>) => {
            if (worker.current !== w) return;
            ocupado.current = null;
            const r = e.data;
            if (r.id !== ultimo.current) return;
            if ("error" in r) {
              console.error("Cálculo del corte:", r.error);
              enHilo();
              return;
            }
            setResultado({ clave: vigente.current.clave, pedido: vigente.current.pedido, opciones: r.opciones });
          };
          w.onerror = (e) => {
            if (worker.current !== w) return;
            // El worker no cargó: de aquí en adelante, en el hilo principal.
            e.preventDefault();
            console.error("No se pudo usar el worker del cálculo:", e.message);
            w.terminate();
            worker.current = null;
            ocupado.current = null;
            sinWorker.current = true;
            enHilo();
          };
        }
      }
      if (!worker.current || sinWorker.current) {
        enHilo();
        return;
      }
      ocupado.current = id;
      worker.current.postMessage({ id, pedido } satisfies MensajeCalculo);
    }, PAUSA_MS);
    return () => clearTimeout(timer);
    // `clave` resume `pedido`: el efecto corre solo cuando el pedido cambia de verdad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);

  return {
    ...resultado.opciones,
    /** El pedido del que salieron las opciones a la vista. */
    pedido: resultado.pedido,
    calculando: resultado.clave !== clave,
  };
}
