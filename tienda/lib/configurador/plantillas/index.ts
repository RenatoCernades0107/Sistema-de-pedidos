/**
 * Registro de plantillas paramétricas. Para agregar una familia nueva: crear su
 * archivo (parámetros + restricciones + geometría) y registrarla aquí. En la
 * Fase 1 la lista de plantillas publicadas vendrá del sistema administrativo.
 */

import type { Plantilla } from "../tipos";
import { alzador } from "./alzador";
import { anfora } from "./anfora";
import { cajaAcrilico } from "./caja-acrilico";
import { piezaLaser } from "./pieza-laser";
import { portaAfiche } from "./porta-afiche";

export const PLANTILLAS: Record<string, Plantilla> = {
  [cajaAcrilico.id]: cajaAcrilico,
  [anfora.id]: anfora,
  [portaAfiche.id]: portaAfiche,
  [alzador.id]: alzador,
  [piezaLaser.id]: piezaLaser,
};

export function plantillaPorId(id: string): Plantilla | undefined {
  return PLANTILLAS[id];
}

/** Plantillas de productos terminados (las que se arman por paneles y tienen visor 3D). */
export const PLANTILLAS_TERMINADOS = [cajaAcrilico, anfora, portaAfiche, alzador];
