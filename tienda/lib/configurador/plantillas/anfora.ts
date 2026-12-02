/**
 * Plantilla: ánfora (urna de votación o de donaciones). Demuestra que una
 * familia nueva es solo un archivo de definición: reutiliza el motor, el panel
 * de parámetros, el visor 3D y el cálculo de precio.
 */

import type { Valores } from "@/lib/dominio/tipos";
import type { Geometria, Pieza, Plantilla } from "../tipos";
import { paramCantidad, paramColor, paramEspesor, paramMaterial, resumenMaterial } from "./comunes";

const n = (v: Valores, k: string) => Number(v[k]);

export const anfora: Plantilla = {
  id: "anfora",
  version: "1.0.0-demo",
  nombre: "Ánfora a medida",
  descripcion: "Ánfora para votaciones, sorteos o donaciones. Elige medidas, ranura, cerradura y grabado.",
  ilustracion: "anfora",
  proceso: "fabricacion",
  plazoDias: 3,
  grupos: [
    { id: "medidas", etiqueta: "Medidas exteriores" },
    { id: "material", etiqueta: "Material" },
    { id: "opciones", etiqueta: "Opciones" },
    { id: "pedido", etiqueta: "Cantidad" },
  ],
  parametros: [
    { id: "ancho", tipo: "numero", etiqueta: "Ancho", grupo: "medidas", unidad: "mm", min: 150, max: 500, paso: 1, porDefecto: 250, deslizador: true },
    { id: "alto", tipo: "numero", etiqueta: "Alto", grupo: "medidas", unidad: "mm", min: 150, max: 600, paso: 1, porDefecto: 300, deslizador: true },
    { id: "profundidad", tipo: "numero", etiqueta: "Profundidad", grupo: "medidas", unidad: "mm", min: 150, max: 500, paso: 1, porDefecto: 250, deslizador: true },
    paramMaterial((m) => m.familia === "acrilico"),
    paramEspesor({
      porDefecto: 4.5,
      permitidos: (m) => m.espesores.filter((e) => e >= 3 && e <= 6),
      minimo: (v) => (Math.max(n(v, "ancho"), n(v, "alto"), n(v, "profundidad")) > 350 ? { mm: 4.5, motivo: "Para más de 35 cm se requiere 4,5 mm o más" } : null),
    }),
    paramColor(),
    {
      id: "ranura",
      tipo: "opcion",
      etiqueta: "Ranura",
      grupo: "opciones",
      presentacion: "chips",
      porDefecto: "votos",
      opciones: [
        { valor: "votos", etiqueta: "Votos (150 × 6 mm)" },
        { valor: "donaciones", etiqueta: "Donaciones (90 × 12 mm)" },
      ],
    },
    { id: "cerradura", tipo: "booleano", etiqueta: "Puerta posterior con cerradura", grupo: "opciones", porDefecto: true },
    { id: "grabado", tipo: "booleano", etiqueta: "Grabado láser en el frente", grupo: "opciones", porDefecto: true },
    { id: "grabadoTexto", tipo: "texto", etiqueta: "Texto a grabar", grupo: "opciones", porDefecto: "ELECCIONES 2027", maxLength: 30, visibleSi: (v) => v.grabado === true },
    paramCantidad(300),
  ],
  restricciones: [
    (v) => (v.ranura === "votos" && n(v, "ancho") < 190 ? { nivel: "error", parametroId: "ranura", mensaje: "La ranura de votos necesita un ancho de al menos 19 cm." } : null),
    (v) => (v.grabado === true && !String(v.grabadoTexto ?? "").trim() ? { nivel: "error", parametroId: "grabadoTexto", mensaje: "Escribe el texto que quieres grabar." } : null),
    (v) => (n(v, "cantidad") > 100 ? { nivel: "revision", mensaje: "Para más de 100 ánforas preparamos una cotización con precio por volumen." } : null),
  ],
  resumen: (v, ctx) => [
    `${n(v, "ancho")} × ${n(v, "alto")} × ${n(v, "profundidad")} mm · ranura de ${v.ranura}`,
    resumenMaterial(v, ctx),
    [v.cerradura ? "cerradura" : "", v.grabado ? `grabado “${v.grabadoTexto}”` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean),
  geometria: (v): Geometria => {
    const W = n(v, "ancho"), H = n(v, "alto"), D = n(v, "profundidad"), t = n(v, "espesor");
    const hP = H - 2 * t;
    const yc = t + hP / 2;
    const piezas: Pieza[] = [
      { id: "base", nombre: "Base", dims: [W, t, D], posicion: [0, t / 2, 0], explosion: [0, -1, 0], rol: "estructura", dePlancha: true },
      { id: "techo", nombre: "Techo con ranura", dims: [W, t, D], posicion: [0, H - t / 2, 0], explosion: [0, 1, 0], rol: "estructura", dePlancha: true },
      { id: "frente", nombre: "Frente", dims: [W, hP, t], posicion: [0, yc, D / 2 - t / 2], explosion: [0, 0, 1], rol: "estructura", dePlancha: true },
      { id: "fondo", nombre: v.cerradura ? "Puerta posterior" : "Fondo", dims: [W, hP, t], posicion: [0, yc, -D / 2 + t / 2], explosion: [0, 0, -1], rol: v.cerradura ? "tapa" : "estructura", dePlancha: true },
      { id: "izq", nombre: "Lateral", dims: [t, hP, D - 2 * t], posicion: [-W / 2 + t / 2, yc, 0], explosion: [-1, 0, 0], rol: "estructura", dePlancha: true },
      { id: "der", nombre: "Lateral", dims: [t, hP, D - 2 * t], posicion: [W / 2 - t / 2, yc, 0], explosion: [1, 0, 0], rol: "estructura", dePlancha: true },
    ];
    const [rl, ra] = v.ranura === "votos" ? [150, 6] : [90, 12];
    piezas.push({ id: "ranura", nombre: "Ranura", dims: [rl, 1, ra], posicion: [0, H + 0.6, 0], explosion: [0, 1, 0], color: "#111111", acabado: "opaco", rol: "accesorio", dePlancha: false });
    if (v.cerradura)
      piezas.push({ id: "cerradura", nombre: "Cerradura", dims: [22, 22, 6], posicion: [W / 2 - 40, H / 2, -D / 2 - 3], explosion: [0, 0, -1.4], color: "#b9bec4", acabado: "metal", rol: "accesorio", dePlancha: false });
    return {
      piezas,
      cotas: [
        { desde: [-W / 2, 0, D / 2], hasta: [W / 2, 0, D / 2], desplazamiento: [0, 0, 45], etiqueta: `${W} mm` },
        { desde: [W / 2, 0, D / 2], hasta: [W / 2, H, D / 2], desplazamiento: [45, 0, 0], etiqueta: `${H} mm` },
        { desde: [W / 2, 0, -D / 2], hasta: [W / 2, 0, D / 2], desplazamiento: [45, 0, 0], etiqueta: `${D} mm` },
      ],
      grabado: v.grabado && String(v.grabadoTexto ?? "").trim() ? { texto: String(v.grabadoTexto), centro: [0, yc, D / 2 + 0.3], ancho: W * 0.8 } : undefined,
    };
  },
};
