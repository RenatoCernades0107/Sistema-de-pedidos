/**
 * Fotos referenciales generadas con IA (en `public/imagenes/`): materiales,
 * proceso de corte y accesorios. Los productos terminados siguen con sus
 * ilustraciones isométricas hasta tener fotos propias.
 */

import type { IlustracionId, Material } from "@/lib/dominio/tipos";

export const FOTOS = {
  heroLaser: "/imagenes/hero-laser.webp",
  corteLaser: "/imagenes/corte-laser.webp",
  compartir: "/imagenes/og-plexiacril.jpg",
  /** Las piezas de la lista de ejemplo del inicio (5 círculos, 5 rectángulos, 2 placas perforadas). */
  piezasEjemplo: "/imagenes/hero-piezas.webp",
  lineaLaser: "/imagenes/corte-laser.webp",
  lineaPlanchas: "/imagenes/linea-planchas.webp",
  lineaAccesorios: "/imagenes/acc-generico.webp",
} as const;

/** La foto de un material según su familia (y, en policarbonato, si es alveolar). */
export function fotoDeMaterial(m: Pick<Material, "familia" | "nombre">): string {
  switch (m.familia) {
    case "policarbonato":
      return /alveolar/i.test(m.nombre) ? "/imagenes/material-policarbonato-alveolar.webp" : "/imagenes/material-policarbonato-compacto.webp";
    case "petg":
      return "/imagenes/material-petg.webp";
    case "pvc":
      return "/imagenes/material-pvc-espumado.webp";
    case "mdf":
      return "/imagenes/material-mdf.webp";
    default:
      return "/imagenes/material-acrilico.webp";
  }
}

/** Las ilustraciones que marcan un accesorio (mock y `adaptarAccesorios`). */
const ILUSTRACIONES_ACCESORIO = new Set<IlustracionId>(["separador", "adhesivo", "bisagra", "cinta", "tornillo", "accesorios"]);

/** Por nombre, en el mismo orden que `PRESENTACION` de `lib/servicios/api/adaptar.ts`. */
const FOTOS_ACCESORIO: [RegExp, string][] = [
  [/limpiador/, "limpiador"],
  [/bisagra/, "bisagra"],
  [/separador/, "separador"],
  [/tornillo/, "tornillo"],
  [/barra|tubo|perfil/, "barras"],
  [/soporte|sujetador/, "soporte"],
  [/manija|jalador|cerradura|chapa|cerrojo/, "manija"],
  [/herramienta/, "herramienta"],
  [/adhesivo|pegamento/, "adhesivo"],
  [/cinta/, "cinta"],
];

/**
 * La foto de un accesorio según su nombre (o el de su categoría del Almacén), o
 * una general de accesorios. `null` si no es un accesorio.
 */
export function fotoDeAccesorio(p: { nombre: string; ilustracion: IlustracionId }): string | null {
  if (!ILUSTRACIONES_ACCESORIO.has(p.ilustracion)) return null;
  const n = p.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const tipo = FOTOS_ACCESORIO.find(([re]) => re.test(n))?.[1] ?? "generico";
  return `/imagenes/acc-${tipo}.webp`;
}
