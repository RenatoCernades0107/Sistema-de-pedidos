/// <reference lib="webworker" />
/**
 * El optimizador del corte a medida fuera del hilo de la pantalla: así el
 * editor sigue respondiendo a cada tecla mientras se calcula.
 */

import { calcularOpcionesCorte, type OpcionesCorte, type PedidoOpcionesCorte } from "./opciones-corte";

export type MensajeCalculo = { id: number; pedido: PedidoOpcionesCorte };
export type RespuestaCalculo = { id: number; opciones: OpcionesCorte } | { id: number; error: string };

self.onmessage = (e: MessageEvent<MensajeCalculo>) => {
  const { id, pedido } = e.data;
  let respuesta: RespuestaCalculo;
  try {
    respuesta = { id, opciones: calcularOpcionesCorte(pedido) };
  } catch (err) {
    respuesta = { id, error: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(respuesta);
};
