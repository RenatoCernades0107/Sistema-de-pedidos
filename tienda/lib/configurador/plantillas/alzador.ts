/** Plantilla: alzador escalonado (exhibidor de gradas para vitrinas). */

import type { Valores } from "@/lib/dominio/tipos";
import type { Geometria, Pieza, Plantilla } from "../tipos";
import { paramCantidad, paramColor, paramEspesor, paramMaterial, resumenMaterial } from "./comunes";

const n = (v: Valores, k: string) => Number(v[k]);

export const alzador: Plantilla = {
  id: "alzador",
  version: "1.0.0-demo",
  nombre: "Alzador escalonado a medida",
  descripcion: "Gradas de exhibición para vitrinas, joyerías y perfumerías. Define escalones, alturas y fondo.",
  ilustracion: "alzador",
  proceso: "fabricacion",
  plazoDias: 3,
  grupos: [
    { id: "medidas", etiqueta: "Medidas" },
    { id: "material", etiqueta: "Material" },
    { id: "pedido", etiqueta: "Cantidad" },
  ],
  parametros: [
    { id: "escalones", tipo: "numero", etiqueta: "Escalones", grupo: "medidas", unidad: "u", min: 1, max: 5, paso: 1, porDefecto: 3 },
    { id: "ancho", tipo: "numero", etiqueta: "Ancho", grupo: "medidas", unidad: "mm", min: 100, max: 900, paso: 1, porDefecto: 300, deslizador: true },
    { id: "fondoEscalon", tipo: "numero", etiqueta: "Fondo de cada escalón", grupo: "medidas", unidad: "mm", min: 40, max: 200, paso: 1, porDefecto: 80, deslizador: true },
    { id: "altoEscalon", tipo: "numero", etiqueta: "Alto de cada escalón", grupo: "medidas", unidad: "mm", min: 30, max: 150, paso: 1, porDefecto: 60, deslizador: true },
    paramMaterial((m) => m.familia === "acrilico"),
    paramEspesor({ porDefecto: 3, permitidos: (m) => m.espesores.filter((e) => e >= 3 && e <= 6), minimo: (v) => (n(v, "ancho") > 500 ? { mm: 4.5, motivo: "Para más de 50 cm de ancho se requiere 4,5 mm o más" } : null) }),
    paramColor(),
    paramCantidad(300),
  ],
  restricciones: [(v) => (n(v, "cantidad") > 100 ? { nivel: "revision", mensaje: "Para más de 100 unidades preparamos una cotización." } : null)],
  resumen: (v, ctx) => [
    `${n(v, "escalones")} escalones · ${n(v, "ancho")} mm de ancho · ${n(v, "fondoEscalon")} × ${n(v, "altoEscalon")} mm por escalón`,
    resumenMaterial(v, ctx),
  ],
  geometria: (v): Geometria => {
    const k = n(v, "escalones"), W = n(v, "ancho"), d = n(v, "fondoEscalon"), h = n(v, "altoEscalon"), t = n(v, "espesor");
    const D = k * d;
    const piezas: Pieza[] = [];
    for (let i = 0; i < k; i++) {
      const top = (i + 1) * h;
      const zc = D / 2 - (i + 0.5) * d;
      piezas.push({ id: `huella-${i}`, nombre: `Escalón ${i + 1}`, dims: [W, t, d], posicion: [0, top - t / 2, zc], explosion: [0, 1 + i * 0.3, 0], rol: "estructura", dePlancha: true });
      piezas.push({ id: `contra-${i}`, nombre: "Contrahuella", dims: [W, top - t, t], posicion: [0, (top - t) / 2, D / 2 - i * d - t / 2], explosion: [0, 0, 1], rol: "estructura", dePlancha: true });
      for (const s of [-1, 1])
        piezas.push({ id: `lado-${i}-${s}`, nombre: "Lateral", dims: [t, top - t, d - t], posicion: [s * (W / 2 - t / 2), (top - t) / 2, zc - t / 2], explosion: [s, 0, 0], rol: "estructura", dePlancha: true });
    }
    piezas.push({ id: "respaldo", nombre: "Respaldo", dims: [W, k * h - t, t], posicion: [0, (k * h - t) / 2, -D / 2 + t / 2], explosion: [0, 0, -1], rol: "estructura", dePlancha: true });
    return {
      piezas,
      cotas: [
        { desde: [-W / 2, 0, D / 2], hasta: [W / 2, 0, D / 2], desplazamiento: [0, 0, 40], etiqueta: `${W} mm` },
        { desde: [W / 2, 0, -D / 2], hasta: [W / 2, k * h, -D / 2], desplazamiento: [40, 0, 0], etiqueta: `${k * h} mm` },
        { desde: [W / 2, 0, -D / 2], hasta: [W / 2, 0, D / 2], desplazamiento: [40, 0, 0], etiqueta: `${D} mm` },
      ],
    };
  },
};
