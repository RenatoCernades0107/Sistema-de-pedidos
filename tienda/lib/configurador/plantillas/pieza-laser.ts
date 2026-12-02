/**
 * Plantilla: pieza geométrica a medida para corte láser (Modalidad A).
 *
 * Solo ofrece materiales y espesores marcados como compatibles con láser; los
 * demás se muestran deshabilitados con el motivo. El área útil de máquina y las
 * reglas mínimas son de demostración: en la Fase 2 salen de las máquinas reales.
 */

import type { Valores } from "@/lib/dominio/tipos";
import type { Opcion, Plantilla, Problema } from "../tipos";
import { paramCantidad, paramColor, paramEspesor, paramMaterial, resumenMaterial } from "./comunes";
import { distanciaABorde, dentro, geometriaPieza } from "./pieza-laser-geometria";

const n = (v: Valores, k: string) => Number(v[k]);

/** Área útil de la máquina (demo). */
export const AREA_UTIL = { ancho: 1300, alto: 900 };

export const FIGURAS: Opcion[] = [
  { valor: "rectangulo", etiqueta: "Rectángulo", icono: "rectangulo" },
  { valor: "cuadrado", etiqueta: "Cuadrado", icono: "cuadrado" },
  { valor: "circulo", etiqueta: "Círculo", icono: "circulo" },
  { valor: "ovalo", etiqueta: "Óvalo", icono: "ovalo" },
  { valor: "triangulo", etiqueta: "Triángulo", icono: "triangulo" },
  { valor: "poligono", etiqueta: "Polígono", icono: "poligono" },
  { valor: "anillo", etiqueta: "Anillo", icono: "anillo" },
];

const es = (...f: string[]) => (v: Valores) => f.includes(String(v.figura));

function patrones(v: Valores): Opcion[] {
  switch (v.figura) {
    case "rectangulo":
    case "cuadrado":
      return [
        { valor: "esquinas-4", etiqueta: "4 en esquinas" },
        { valor: "superior-2", etiqueta: "2 arriba (colgar)" },
        { valor: "laterales-2", etiqueta: "2 laterales" },
        { valor: "centro-1", etiqueta: "1 central" },
      ];
    case "triangulo":
      return [
        { valor: "vertices-3", etiqueta: "3 en vértices" },
        { valor: "centro-1", etiqueta: "1 central" },
      ];
    default:
      return [
        { valor: "circulo-4", etiqueta: "4 en círculo" },
        { valor: "circulo-6", etiqueta: "6 en círculo" },
        { valor: "centro-1", etiqueta: "1 central" },
      ];
  }
}

export const piezaLaser: Plantilla = {
  id: "pieza-laser",
  version: "1.0.0-demo",
  nombre: "Pieza a medida — corte láser",
  descripcion: "Elige una figura, define sus medidas y perforaciones, y obtén un precio estimado al instante.",
  ilustracion: "laser",
  proceso: "corte-laser",
  plazoDias: 2,
  grupos: [
    { id: "figura", etiqueta: "Figura" },
    { id: "medidas", etiqueta: "Medidas" },
    { id: "extras", etiqueta: "Esquinas y perforaciones" },
    { id: "material", etiqueta: "Material" },
    { id: "pedido", etiqueta: "Cantidad" },
  ],
  parametros: [
    { id: "figura", tipo: "opcion", etiqueta: "Figura", grupo: "figura", presentacion: "tarjetas", porDefecto: "rectangulo", opciones: FIGURAS },
    {
      id: "tipoTriangulo", tipo: "opcion", etiqueta: "Tipo de triángulo", grupo: "figura", presentacion: "chips", porDefecto: "isosceles", visibleSi: es("triangulo"),
      opciones: [{ valor: "isosceles", etiqueta: "Isósceles" }, { valor: "rectangulo", etiqueta: "Rectángulo" }],
    },
    { id: "ancho", tipo: "numero", etiqueta: "Ancho", grupo: "medidas", unidad: "mm", min: 10, max: AREA_UTIL.ancho, paso: 1, porDefecto: 300, deslizador: true, visibleSi: es("rectangulo", "ovalo", "triangulo") },
    { id: "alto", tipo: "numero", etiqueta: "Alto", grupo: "medidas", unidad: "mm", min: 10, max: AREA_UTIL.ancho, paso: 1, porDefecto: 200, deslizador: true, visibleSi: es("rectangulo", "ovalo", "triangulo") },
    { id: "lado", tipo: "numero", etiqueta: "Lado", grupo: "medidas", unidad: "mm", min: 10, max: AREA_UTIL.alto, paso: 1, porDefecto: 150, deslizador: true, visibleSi: es("cuadrado") },
    { id: "diametro", tipo: "numero", etiqueta: "Diámetro", grupo: "medidas", unidad: "mm", min: 10, max: AREA_UTIL.alto, paso: 1, porDefecto: 200, deslizador: true, visibleSi: es("circulo") },
    { id: "lados", tipo: "numero", etiqueta: "Número de lados", grupo: "medidas", unidad: "u", min: 5, max: 12, paso: 1, porDefecto: 6, visibleSi: es("poligono") },
    { id: "diametroPoligono", tipo: "numero", etiqueta: "Diámetro circunscrito", grupo: "medidas", unidad: "mm", min: 20, max: AREA_UTIL.alto, paso: 1, porDefecto: 200, deslizador: true, visibleSi: es("poligono") },
    { id: "diametroExterior", tipo: "numero", etiqueta: "Diámetro exterior", grupo: "medidas", unidad: "mm", min: 20, max: AREA_UTIL.alto, paso: 1, porDefecto: 200, deslizador: true, visibleSi: es("anillo") },
    {
      id: "diametroInterior", tipo: "numero", etiqueta: "Diámetro interior", grupo: "medidas", unidad: "mm", min: 5, paso: 1, porDefecto: 120, deslizador: true, visibleSi: es("anillo"),
      max: (v) => Math.max(5, n(v, "diametroExterior") - 12),
      ayuda: "La pared del anillo debe medir al menos 6 mm.",
    },
    {
      id: "radioEsquinas", tipo: "numero", etiqueta: "Radio de esquinas", grupo: "extras", unidad: "mm", min: 0, paso: 1, porDefecto: 10, deslizador: true, visibleSi: es("rectangulo", "cuadrado"),
      max: (v) => Math.floor((v.figura === "cuadrado" ? n(v, "lado") : Math.min(n(v, "ancho"), n(v, "alto"))) / 2),
    },
    { id: "perforaciones", tipo: "booleano", etiqueta: "Perforaciones / orificios para tornillo", grupo: "extras", porDefecto: false, visibleSi: (v) => v.figura !== "anillo" },
    { id: "patron", tipo: "opcion", etiqueta: "Distribución", grupo: "extras", presentacion: "chips", porDefecto: "esquinas-4", opciones: patrones, visibleSi: (v) => v.perforaciones === true && v.figura !== "anillo" },
    { id: "diametroPerforacion", tipo: "numero", etiqueta: "Diámetro del orificio", grupo: "extras", unidad: "mm", min: 2, max: 40, paso: 0.5, porDefecto: 5, visibleSi: (v) => v.perforaciones === true && v.figura !== "anillo" },
    { id: "margenPerforacion", tipo: "numero", etiqueta: "Distancia al borde (al centro)", grupo: "extras", unidad: "mm", min: 4, max: 150, paso: 1, porDefecto: 12, visibleSi: (v) => v.perforaciones === true && v.figura !== "anillo" && v.patron !== "centro-1" },
    paramMaterial((m) => (m.laser.compatible ? true : m.laser.nota ?? "No compatible con corte láser")),
    paramEspesor({ porDefecto: 3, permitidos: (m) => m.laser.espesores }),
    paramColor(),
    paramCantidad(2000),
  ],
  restricciones: [
    (v) => {
      const g = geometriaPieza(v);
      const cabe = (g.ancho <= AREA_UTIL.ancho && g.alto <= AREA_UTIL.alto) || (g.alto <= AREA_UTIL.ancho && g.ancho <= AREA_UTIL.alto);
      return cabe ? null : { nivel: "error", mensaje: `La pieza supera el área útil de corte (${AREA_UTIL.ancho} × ${AREA_UTIL.alto} mm, demo). Solicita una cotización especial.` };
    },
    (v) => {
      const g = geometriaPieza(v);
      const out: Problema[] = [];
      const t = n(v, "espesor");
      for (const [i, p] of g.perforaciones.entries()) {
        if (!dentro(p.centro, g.contorno) || distanciaABorde(p.centro, g.contorno) < p.r + Math.max(2, t * 0.6)) {
          out.push({ nivel: "error", parametroId: "margenPerforacion", mensaje: "Los orificios quedan demasiado cerca del borde o fuera de la pieza. Aumenta la distancia al borde o reduce el diámetro." });
          break;
        }
        for (const q of g.perforaciones.slice(i + 1)) {
          if (Math.hypot(p.centro[0] - q.centro[0], p.centro[1] - q.centro[1]) < p.r + q.r + 3) {
            out.push({ nivel: "error", parametroId: "diametroPerforacion", mensaje: "Los orificios se superponen. Reduce el diámetro o cambia la distribución." });
            return out;
          }
        }
      }
      if (g.perforaciones.length && n(v, "diametroPerforacion") < t)
        out.push({ nivel: "aviso", parametroId: "diametroPerforacion", mensaje: "Recomendamos orificios de diámetro igual o mayor al espesor del material." });
      return out;
    },
    (v) => {
      const g = geometriaPieza(v);
      return Math.min(g.ancho, g.alto) < 15 && n(v, "espesor") >= 6
        ? { nivel: "aviso", mensaje: "Piezas muy pequeñas en espesores gruesos pueden presentar bordes cónicos." }
        : null;
    },
    (v) => (n(v, "cantidad") > 500 ? { nivel: "revision", mensaje: "Para más de 500 piezas optimizamos el acomodo y te enviamos una cotización." } : null),
  ],
  resumen: (v, ctx) => {
    const g = geometriaPieza(v);
    const fig = FIGURAS.find((f) => f.valor === v.figura)?.etiqueta ?? "";
    const r = Math.round;
    return [
      `${fig} · ${r(g.ancho)} × ${r(g.alto)} mm${g.notas.length ? ` · ${g.notas.join(" · ")}` : ""}`,
      resumenMaterial(v, ctx),
      `Corte: ${(g.perimetroMm / 1000).toFixed(2).replace(".", ",")} m · ${g.inicios} contorno${g.inicios > 1 ? "s" : ""}`,
    ];
  },
  presets: [
    { id: "placa", etiqueta: "Placa con 4 tornillos", valores: { figura: "rectangulo", ancho: 300, alto: 200, radioEsquinas: 10, perforaciones: true, patron: "esquinas-4", diametroPerforacion: 5, margenPerforacion: 12 } },
    { id: "posavaso", etiqueta: "Posavasos", valores: { figura: "circulo", diametro: 100, espesor: "3", color: "negro" } },
    { id: "colgante", etiqueta: "Letrero colgante", valores: { figura: "ovalo", ancho: 400, alto: 220, perforaciones: true, patron: "circulo-4", diametroPerforacion: 6, margenPerforacion: 15, color: "opal" } },
    { id: "arandela", etiqueta: "Arandela / anillo", valores: { figura: "anillo", diametroExterior: 160, diametroInterior: 110, espesor: "6" } },
  ],
};
