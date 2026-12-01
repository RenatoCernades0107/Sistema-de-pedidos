import { readFile } from "node:fs/promises";
import path from "node:path";

const CARPETA = path.join(process.cwd(), "contenido", "procesos");

/**
 * Un texto libre de la biblioteca en Markdown, de `contenido/procesos/`: las
 * políticas de un proceso o la guía. El nombre del archivo viene de los datos,
 * no del usuario; aun así se rechaza cualquier cosa que no sea un nombre simple.
 * Si el archivo falta, la pantalla sigue sin esa sección.
 */
export async function leerContenido(archivo: string | undefined): Promise<string | null> {
  if (!archivo || !/^[a-z0-9-]+\.md$/.test(archivo)) return null;
  try {
    return await readFile(path.join(CARPETA, archivo), "utf8");
  } catch (e) {
    console.error("[procesos] no se pudo leer", archivo, e);
    return null;
  }
}
