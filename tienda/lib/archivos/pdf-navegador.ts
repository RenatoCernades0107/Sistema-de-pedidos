/**
 * Carga pdf.js en el navegador, una sola vez y bajo demanda (solo cuando el
 * cliente sube un PDF: no pesa en el resto de la tienda). El análisis corre en
 * un Web Worker propio de pdf.js, así un PDF grande no congela la página. El
 * archivo no sale del navegador.
 */

import type { ModuloPdfjs } from "./pdf";

let carga: Promise<ModuloPdfjs> | null = null;

export function cargarPdfjs(): Promise<ModuloPdfjs> {
  carga ??= (async () => {
    // Build `legacy`: funciona también en Safari/Chrome algo antiguos.
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!pdfjs.GlobalWorkerOptions.workerPort) {
      pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    }
    return pdfjs as unknown as ModuloPdfjs;
  })().catch((e) => {
    carga = null;
    throw e;
  });
  return carga;
}
