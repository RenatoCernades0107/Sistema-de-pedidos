/**
 * Fotos de ambientación generadas con IA (en `public/imagenes/`). Muestran el
 * material o el proceso en general, no un producto concreto que se venda: para
 * eso siguen las ilustraciones isométricas y, más adelante, las fotos reales.
 */

import type { Material } from "@/lib/dominio/tipos";

export const FOTOS = {
  heroLaser: "/imagenes/hero-laser.webp",
  corteLaser: "/imagenes/corte-laser.webp",
  compartir: "/imagenes/og-plexiacril.jpg",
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
