/**
 * Plantilla: caja de acrílico a medida (prueba de concepto del configurador).
 *
 * Modelos: abierta, con tapa, urna exhibidora (sin base, boca abajo) y
 * organizadora (con divisiones). Las medidas son EXTERIORES, en mm.
 *
 * Las reglas de fabricación de aquí (espesor mínimo por tamaño, separación de
 * divisiones, etc.) son de demostración. En la Fase 2 se reemplazan por las
 * reglas reales del taller.
 */

import type { Valores } from "@/lib/dominio/tipos";
import type { Geometria, Pieza, Plantilla, Problema } from "../tipos";
import {
  colorDe,
  materialDe,
  paramCantidad,
  paramColor,
  paramEspesor,
  paramMaterial,
  resumenMaterial,
} from "./comunes";

const n = (v: Valores, k: string) => Number(v[k]);

export const MODELOS_CAJA = [
  { valor: "abierta", etiqueta: "Abierta", descripcion: "Base y cuatro paredes", icono: "caja" },
  { valor: "con-tapa", etiqueta: "Con tapa", descripcion: "Cerrada, con tapa a elegir", icono: "caja-tapa" },
  { valor: "urna", etiqueta: "Urna exhibidora", descripcion: "Cubo protector sin base", icono: "urna" },
  { valor: "organizadora", etiqueta: "Organizadora", descripcion: "Con divisiones internas", icono: "organizador" },
];

function espesorMinimo(v: Valores) {
  const mayor = Math.max(n(v, "ancho"), n(v, "alto"), n(v, "profundidad"));
  if (mayor > 600) return { mm: 6, motivo: "Para lados de más de 60 cm se requiere 6 mm o más" };
  if (mayor > 350) return { mm: 4.5, motivo: "Para lados de más de 35 cm se requiere 4,5 mm o más" };
  if (mayor > 200) return { mm: 3, motivo: "2 mm solo para cajas de hasta 20 cm" };
  return null;
}

export const cajaAcrilico: Plantilla = {
  id: "caja-acrilico",
  version: "1.0.0-demo",
  nombre: "Caja de acrílico a medida",
  descripcion:
    "Diseña tu caja con las medidas exactas que necesitas. Elige el modelo, el material, el espesor, el color y los accesorios: el precio y la vista 3D se actualizan al instante.",
  ilustracion: "caja-tapa",
  proceso: "fabricacion",
  plazoDias: 4,
  grupos: [
    { id: "modelo", etiqueta: "Modelo" },
    { id: "medidas", etiqueta: "Medidas exteriores" },
    { id: "material", etiqueta: "Material" },
    { id: "opciones", etiqueta: "Opciones y accesorios" },
    { id: "pedido", etiqueta: "Cantidad" },
  ],
  parametros: [
    {
      id: "modelo",
      tipo: "opcion",
      etiqueta: "Modelo",
      grupo: "modelo",
      presentacion: "tarjetas",
      porDefecto: "con-tapa",
      opciones: MODELOS_CAJA,
    },
    {
      id: "ancho",
      tipo: "numero",
      etiqueta: "Ancho",
      grupo: "medidas",
      unidad: "mm",
      min: 60,
      max: 1000,
      paso: 1,
      porDefecto: 300,
      deslizador: true,
    },
    {
      id: "alto",
      tipo: "numero",
      etiqueta: "Alto",
      grupo: "medidas",
      unidad: "mm",
      min: 40,
      max: 800,
      paso: 1,
      porDefecto: 150,
      deslizador: true,
    },
    {
      id: "profundidad",
      tipo: "numero",
      etiqueta: "Profundidad",
      grupo: "medidas",
      unidad: "mm",
      min: 60,
      max: 1000,
      paso: 1,
      porDefecto: 200,
      deslizador: true,
    },
    paramMaterial((m) => {
      if (m.fabricable) return true;
      if (m.familia === "policarbonato") return "No se fabrica en cajas pegadas";
      return false;
    }),
    paramEspesor({ porDefecto: 3, minimo: espesorMinimo }),
    paramColor(),
    {
      id: "tapa",
      tipo: "opcion",
      etiqueta: "Tipo de tapa",
      grupo: "opciones",
      presentacion: "chips",
      porDefecto: "sobrepuesta",
      visibleSi: (v) => v.modelo === "con-tapa",
      opciones: [
        { valor: "sobrepuesta", etiqueta: "Sobrepuesta", descripcion: "Se levanta, con pestaña interior" },
        { valor: "bisagra", etiqueta: "Con bisagras", descripcion: "Bisagras metálicas posteriores" },
        { valor: "corrediza", etiqueta: "Corrediza", descripcion: "Se desliza por ranuras" },
      ],
    },
    {
      id: "base",
      tipo: "opcion",
      etiqueta: "Base de la urna",
      grupo: "opciones",
      presentacion: "chips",
      porDefecto: "negra",
      visibleSi: (v) => v.modelo === "urna",
      opciones: [
        { valor: "ninguna", etiqueta: "Sin base" },
        { valor: "negra", etiqueta: "Base negra 10 mm" },
        { valor: "blanca", etiqueta: "Base blanca 10 mm" },
        { valor: "espejo", etiqueta: "Base espejo" },
      ],
    },
    {
      id: "divisionesX",
      tipo: "numero",
      etiqueta: "Divisiones a lo ancho",
      grupo: "opciones",
      unidad: "u",
      min: 0,
      max: 6,
      paso: 1,
      porDefecto: 2,
      visibleSi: (v) => v.modelo === "organizadora",
    },
    {
      id: "divisionesZ",
      tipo: "numero",
      etiqueta: "Divisiones a lo profundo",
      grupo: "opciones",
      unidad: "u",
      min: 0,
      max: 6,
      paso: 1,
      porDefecto: 1,
      visibleSi: (v) => v.modelo === "organizadora",
    },
    {
      id: "pulido",
      tipo: "booleano",
      etiqueta: "Cantos pulidos a brillo",
      grupo: "opciones",
      porDefecto: true,
      detalle: "Acabado transparente en los bordes",
      visibleSi: (v, ctx) => materialDe(v, ctx)?.familia === "acrilico",
    },
    {
      id: "tirador",
      tipo: "booleano",
      etiqueta: "Tirador metálico en la tapa",
      grupo: "opciones",
      porDefecto: false,
      visibleSi: (v) => v.modelo === "con-tapa",
    },
    {
      id: "patas",
      tipo: "booleano",
      etiqueta: "Patas antideslizantes",
      grupo: "opciones",
      porDefecto: false,
      visibleSi: (v) => v.modelo !== "urna",
    },
    {
      id: "grabado",
      tipo: "booleano",
      etiqueta: "Grabado láser en el frente",
      grupo: "opciones",
      porDefecto: false,
      detalle: "Texto o nombre",
      visibleSi: (v, ctx) => materialDe(v, ctx)?.laser.compatible === true,
    },
    {
      id: "grabadoTexto",
      tipo: "texto",
      etiqueta: "Texto a grabar",
      grupo: "opciones",
      porDefecto: "PLEXIACRIL",
      maxLength: 30,
      placeholder: "Tu marca o nombre",
      visibleSi: (v, ctx) => v.grabado === true && materialDe(v, ctx)?.laser.compatible === true,
    },
    paramCantidad(500),
  ],
  restricciones: [
    (v) => {
      if (v.modelo !== "organizadora") return null;
      const t = n(v, "espesor");
      const out: Problema[] = [];
      const celdaX = (n(v, "ancho") - 2 * t) / (n(v, "divisionesX") + 1);
      const celdaZ = (n(v, "profundidad") - 2 * t) / (n(v, "divisionesZ") + 1);
      if (celdaX < 40)
        out.push({ nivel: "error", parametroId: "divisionesX", mensaje: "Con tantas divisiones los compartimentos quedarían de menos de 4 cm de ancho." });
      if (celdaZ < 40)
        out.push({ nivel: "error", parametroId: "divisionesZ", mensaje: "Con tantas divisiones los compartimentos quedarían de menos de 4 cm de fondo." });
      return out;
    },
    (v, ctx) => {
      if (v.grabado !== true || materialDe(v, ctx)?.laser.compatible !== true) return null;
      if (!String(v.grabadoTexto ?? "").trim())
        return { nivel: "error", parametroId: "grabadoTexto", mensaje: "Escribe el texto que quieres grabar." };
      if (colorDe(v, ctx)?.acabado === "espejo")
        return { nivel: "aviso", parametroId: "grabado", mensaje: "En acrílico espejo el grabado se hace por el reverso: el texto se verá en espejo desde atrás." };
      return null;
    },
    (v) => {
      const menor = Math.min(n(v, "ancho"), n(v, "profundidad"));
      if (n(v, "alto") > 3 * menor && n(v, "espesor") < 6)
        return { nivel: "aviso", parametroId: "espesor", mensaje: "Caja alta y angosta: recomendamos 6 mm para mayor rigidez." };
      return null;
    },
    (v, ctx) => {
      if (materialDe(v, ctx)?.familia === "petg" && Math.max(n(v, "ancho"), n(v, "profundidad")) > 400)
        return { nivel: "aviso", mensaje: "El PETG es flexible: en cajas de más de 40 cm las paredes pueden ceder." };
      return null;
    },
    (v) => {
      if (Math.max(n(v, "ancho"), n(v, "alto"), n(v, "profundidad")) > 800)
        return { nivel: "revision", mensaje: "Medidas grandes: revisamos embalaje y transporte antes de confirmar el precio." };
      return null;
    },
    (v) => {
      if (n(v, "cantidad") > 100)
        return { nivel: "revision", mensaje: "Para más de 100 unidades preparamos una cotización con precio por volumen." };
      return null;
    },
  ],
  resumen: (v, ctx) => {
    const modelo = MODELOS_CAJA.find((m) => m.valor === v.modelo)?.etiqueta ?? "";
    const out = [
      `${modelo} · ${n(v, "ancho")} × ${n(v, "alto")} × ${n(v, "profundidad")} mm (an × al × pr)`,
      resumenMaterial(v, ctx),
    ];
    const extras: string[] = [];
    if (v.modelo === "con-tapa") extras.push(`tapa ${v.tapa}`);
    if (v.modelo === "urna" && v.base !== "ninguna") extras.push(`base ${v.base}`);
    if (v.modelo === "organizadora") extras.push(`${n(v, "divisionesX")}+${n(v, "divisionesZ")} divisiones`);
    if (v.pulido === true && materialDe(v, ctx)?.familia === "acrilico") extras.push("cantos pulidos");
    if (v.tirador === true && v.modelo === "con-tapa") extras.push("tirador");
    if (v.patas === true && v.modelo !== "urna") extras.push("patas");
    if (v.grabado === true && materialDe(v, ctx)?.laser.compatible) extras.push(`grabado “${v.grabadoTexto}”`);
    if (extras.length) out.push(extras.join(" · "));
    return out;
  },
  geometria: (v) => geometriaCaja(v),
  presets: [
    { id: "joyero", etiqueta: "Joyero", valores: { modelo: "con-tapa", ancho: 180, alto: 70, profundidad: 120, espesor: "3", color: "negro", tapa: "bisagra" } },
    { id: "urna-trofeo", etiqueta: "Urna para trofeo", valores: { modelo: "urna", ancho: 250, alto: 350, profundidad: 250, espesor: "4.5", color: "transparente", base: "negra" } },
    { id: "organizador", etiqueta: "Organizador de escritorio", valores: { modelo: "organizadora", ancho: 320, alto: 90, profundidad: 220, espesor: "3", color: "humo", divisionesX: 2, divisionesZ: 1 } },
    { id: "caja-regalo", etiqueta: "Caja de regalo", valores: { modelo: "con-tapa", ancho: 200, alto: 200, profundidad: 200, espesor: "3", color: "transparente", tapa: "sobrepuesta", grabado: true, grabadoTexto: "Feliz día" } },
  ],
};

const METAL = "#b9bec4";

export function geometriaCaja(v: Valores): Geometria {
  const W = n(v, "ancho");
  const H = n(v, "alto");
  const D = n(v, "profundidad");
  const t = n(v, "espesor");
  const modelo = String(v.modelo);
  const piezas: Pieza[] = [];
  const P = (p: Pieza) => piezas.push(p);

  const conBase = modelo !== "urna";
  const conTapa = modelo === "con-tapa" || modelo === "urna";
  const y0 = conBase ? t : 0;
  const y1 = conTapa ? H - t : H;
  const hPared = y1 - y0;
  const yc = y0 + hPared / 2;

  if (conBase)
    P({ id: "base", nombre: "Base", dims: [W, t, D], posicion: [0, t / 2, 0], explosion: [0, -1, 0], rol: "estructura", dePlancha: true });
  P({ id: "frente", nombre: "Frente", dims: [W, hPared, t], posicion: [0, yc, D / 2 - t / 2], explosion: [0, 0, 1], rol: "estructura", dePlancha: true });
  P({ id: "fondo", nombre: "Fondo", dims: [W, hPared, t], posicion: [0, yc, -D / 2 + t / 2], explosion: [0, 0, -1], rol: "estructura", dePlancha: true });
  P({ id: "izquierda", nombre: "Lateral izquierdo", dims: [t, hPared, D - 2 * t], posicion: [-W / 2 + t / 2, yc, 0], explosion: [-1, 0, 0], rol: "estructura", dePlancha: true });
  P({ id: "derecha", nombre: "Lateral derecho", dims: [t, hPared, D - 2 * t], posicion: [W / 2 - t / 2, yc, 0], explosion: [1, 0, 0], rol: "estructura", dePlancha: true });

  if (conTapa)
    P({ id: "tapa", nombre: modelo === "urna" ? "Techo" : "Tapa", dims: [W, t, D], posicion: [0, H - t / 2, 0], explosion: [0, 1.4, 0], rol: modelo === "urna" ? "estructura" : "tapa", dePlancha: true });

  if (modelo === "con-tapa" && v.tapa === "sobrepuesta") {
    // Pestaña interior que centra la tapa.
    P({ id: "pestana", nombre: "Pestaña de la tapa", dims: [W - 2 * t - 2, Math.min(12, hPared / 4), D - 2 * t - 2], posicion: [0, H - t - Math.min(12, hPared / 4) / 2, 0], explosion: [0, 1.1, 0], rol: "tapa", dePlancha: true });
  }
  if (modelo === "con-tapa" && v.tapa === "bisagra") {
    for (const s of [-1, 1])
      P({ id: `bisagra-${s}`, nombre: "Bisagra", dims: [Math.min(30, W / 5), 14, 3], posicion: [(s * W) / 4, H - t, -D / 2 - 1.5], explosion: [0, 1, -0.5], color: METAL, acabado: "metal", rol: "accesorio", dePlancha: false });
  }
  if (modelo === "con-tapa" && v.tirador === true)
    P({ id: "tirador", nombre: "Tirador", dims: [Math.min(40, W / 3), 8, 10], posicion: [0, H + 4, D / 2 - 20], explosion: [0, 1.6, 0], color: METAL, acabado: "metal", rol: "accesorio", dePlancha: false });

  if (modelo === "organizadora") {
    const hDiv = Math.max(hPared - 10, 10);
    const yDiv = y0 + hDiv / 2;
    const nx = n(v, "divisionesX");
    const nz = n(v, "divisionesZ");
    for (let i = 1; i <= nx; i++) {
      const x = -W / 2 + t + (i * (W - 2 * t)) / (nx + 1);
      P({ id: `div-x-${i}`, nombre: "División", dims: [t, hDiv, D - 2 * t], posicion: [x, yDiv, 0], explosion: [0, 0.8, 0], rol: "division", dePlancha: true });
    }
    for (let i = 1; i <= nz; i++) {
      const z = -D / 2 + t + (i * (D - 2 * t)) / (nz + 1);
      P({ id: `div-z-${i}`, nombre: "División", dims: [W - 2 * t, hDiv, t], posicion: [0, yDiv, z], explosion: [0, 0.8, 0], rol: "division", dePlancha: true });
    }
  }

  if (modelo === "urna" && v.base && v.base !== "ninguna") {
    const color = v.base === "negra" ? "#151515" : v.base === "blanca" ? "#f7f7f7" : "#c4cad0";
    P({ id: "base-urna", nombre: "Base", dims: [W + 30, 10, D + 30], posicion: [0, -5, 0], explosion: [0, -1, 0], color, acabado: v.base === "espejo" ? "espejo" : "opaco", rol: "base", dePlancha: false });
  }

  if (modelo !== "urna" && v.patas === true) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
      P({ id: `pata-${sx}-${sz}`, nombre: "Pata", dims: [14, 4, 14], posicion: [sx * (W / 2 - 18), -2, sz * (D / 2 - 18)], explosion: [0, -1.5, 0], color: "#2a2a2a", acabado: "opaco", rol: "accesorio", dePlancha: false });
  }

  const yb = modelo === "urna" && v.base !== "ninguna" ? -10 : 0;
  const cotas = [
    { desde: [-W / 2, yb, D / 2] as [number, number, number], hasta: [W / 2, yb, D / 2] as [number, number, number], desplazamiento: [0, 0, 45] as [number, number, number], etiqueta: `${W} mm` },
    { desde: [W / 2, 0, D / 2] as [number, number, number], hasta: [W / 2, H, D / 2] as [number, number, number], desplazamiento: [45, 0, 0] as [number, number, number], etiqueta: `${H} mm` },
    { desde: [W / 2, yb, -D / 2] as [number, number, number], hasta: [W / 2, yb, D / 2] as [number, number, number], desplazamiento: [45, 0, 0] as [number, number, number], etiqueta: `${D} mm` },
  ];

  const grabado =
    v.grabado === true && String(v.grabadoTexto ?? "").trim()
      ? { texto: String(v.grabadoTexto), centro: [0, yc, D / 2 + 0.3] as [number, number, number], ancho: W * 0.7 }
      : undefined;

  return { piezas, cotas, grabado };
}
