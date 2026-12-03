/**
 * Los archivos de diseño (PDF o DXF) que se cargan como pieza de corte a medida.
 * Viven en el bucket privado `cortes_archivos`, en `<uuid>/<nombre>`.
 */

export const BUCKET_CORTES_ARCHIVOS = "cortes_archivos";

/** 20 MB, como el bucket. */
export const MAX_BYTES_ARCHIVO_CORTE = 20 * 1024 * 1024;

export const ACEPTA_ARCHIVO_CORTE = ".pdf,.dxf,application/pdf,application/dxf,image/vnd.dxf";

export type FormatoArchivoCorte = "pdf" | "dxf";

export function formatoArchivoCorte(nombre: string): FormatoArchivoCorte | null {
  const ext = nombre.toLowerCase().split(".").pop();
  return ext === "pdf" ? "pdf" : ext === "dxf" ? "dxf" : null;
}

/** Lo que impide cargar el archivo, en palabras; `null` si se puede. */
export function problemaArchivoCorte(a: { name: string; size: number }): string | null {
  if (!formatoArchivoCorte(a.name)) return "Solo se pueden cargar archivos PDF o DXF.";
  if (a.size > MAX_BYTES_ARCHIVO_CORTE) return "El archivo pesa más de 20 MB.";
  if (a.size === 0) return "El archivo está vacío.";
  return null;
}

/** Una ruta nueva en el bucket, con el nombre limpio (sin carpetas ni caracteres raros). */
export function rutaArchivoCorte(id: string, nombre: string): string {
  const limpio =
    nombre
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w.-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(-120) || "archivo";
  return `${id}/${limpio}`;
}

/** ¿Es una ruta de este bucket con la forma de `rutaArchivoCorte`? */
export const rutaArchivoCorteValida = (ruta: string) => /^[0-9a-f-]{36}\/[\w.-]{1,120}$/i.test(ruta);
