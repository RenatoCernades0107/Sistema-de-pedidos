/**
 * DATOS DE DEMOSTRACIÓN — materiales y planchas.
 *
 * Representativos del tipo de catálogo de Plexiacril, pero NO son el catálogo
 * real: ni los espesores, ni los colores, ni los precios, ni el stock. En la
 * Fase 1 se reemplazan por el catálogo `grupos_plancha` del sistema
 * administrativo (vía API), sin tocar la UI.
 *
 * Las compatibilidades con láser reflejan prácticas generales de la industria
 * (el PVC libera cloro, el policarbonato se carboniza); deben confirmarse con
 * las máquinas y procedimientos reales de Plexiacril.
 */

import type { Color, Material, VariantePlancha } from "@/lib/dominio/tipos";

const T = (id: string, nombre: string, hex: string, espesores?: number[]): Color => ({
  id,
  nombre,
  hex,
  acabado: "transparente",
  espesores,
});
const L = (id: string, nombre: string, hex: string, espesores?: number[]): Color => ({
  id,
  nombre,
  hex,
  acabado: "translucido",
  espesores,
});
const O = (id: string, nombre: string, hex: string, espesores?: number[]): Color => ({
  id,
  nombre,
  hex,
  acabado: "opaco",
  espesores,
});
const E = (id: string, nombre: string, hex: string, espesores?: number[]): Color => ({
  id,
  nombre,
  hex,
  acabado: "espejo",
  espesores,
});

export const MATERIALES: Material[] = [
  {
    id: "acrilico",
    nombre: "Acrílico",
    familia: "acrilico",
    descripcion: "PMMA cristalino de alta transparencia. Ideal para exhibición, señalética y corte láser.",
    usos: ["Displays y exhibidores", "Cajas y urnas", "Señalética", "Corte y grabado láser"],
    espesores: [2, 3, 4.5, 6, 8, 10],
    colores: [
      T("transparente", "Transparente", "#dff1f7"),
      L("opal", "Blanco opal", "#f3f3ee"),
      T("humo", "Humo", "#5e6266", [3, 4.5, 6]),
      T("bronce", "Bronce", "#8a6a3e", [3]),
      O("negro", "Negro", "#141414", [2, 3, 4.5, 6]),
      O("blanco", "Blanco", "#fbfbfb", [2, 3, 4.5]),
      L("rojo", "Rojo", "#d3302f", [3]),
      L("azul", "Azul", "#1f4fc4", [3]),
      L("amarillo", "Amarillo", "#f2c500", [3]),
      L("verde", "Verde", "#2e9e4f", [3]),
      E("espejo-plata", "Espejo plata", "#c4cad0", [3]),
      E("espejo-dorado", "Espejo dorado", "#d4af37", [3]),
    ],
    formatos: [
      { id: "122x183", anchoMm: 1220, largoMm: 1830 },
      { id: "122x244", anchoMm: 1220, largoMm: 2440 },
    ],
    laser: { compatible: true, espesores: [2, 3, 4.5, 6, 8, 10] },
    fabricable: true,
  },
  {
    id: "petg",
    nombre: "PETG",
    familia: "petg",
    descripcion: "Plástico tenaz y termoformable, resistente a impactos. Muy usado en protectores y exhibidores.",
    usos: ["Protectores y mamparas", "Exhibidores ligeros", "Termoformado"],
    espesores: [1, 2, 3],
    colores: [T("transparente", "Transparente", "#e4f3f2")],
    formatos: [{ id: "122x244", anchoMm: 1220, largoMm: 2440 }],
    laser: {
      compatible: false,
      espesores: [],
      nota: "El PETG se funde con el láser CO₂: no se ofrece corte láser en este material.",
    },
    fabricable: true,
  },
  {
    id: "policarbonato-compacto",
    nombre: "Policarbonato compacto",
    familia: "policarbonato",
    descripcion: "Lámina sólida prácticamente irrompible, con protección UV. Para techos, guardas y protección.",
    usos: ["Techos y domos", "Guardas de máquinas", "Protección antivandálica"],
    espesores: [2, 3, 4, 6],
    colores: [T("transparente", "Transparente", "#e2eff4"), T("bronce", "Bronce", "#7c6544")],
    formatos: [{ id: "205x305", anchoMm: 2050, largoMm: 3050 }],
    laser: {
      compatible: false,
      espesores: [],
      nota: "El policarbonato se carboniza y amarillea con el láser CO₂.",
    },
    fabricable: false,
  },
  {
    id: "policarbonato-alveolar",
    nombre: "Policarbonato alveolar",
    familia: "policarbonato",
    descripcion: "Plancha celular liviana con aislamiento térmico. Para techados, invernaderos y divisiones.",
    usos: ["Techados", "Tragaluces", "Invernaderos"],
    espesores: [4, 6, 8, 10],
    colores: [
      T("transparente", "Cristal", "#e8f2f6"),
      L("opal", "Opal", "#efefea"),
      T("bronce", "Bronce", "#7f6747"),
    ],
    formatos: [{ id: "210x580", anchoMm: 2100, largoMm: 5800 }],
    laser: { compatible: false, espesores: [], nota: "Material celular: no apto para corte láser." },
    fabricable: false,
  },
  {
    id: "pvc-espumado",
    nombre: "PVC espumado",
    familia: "pvc",
    descripcion: "Plancha rígida y liviana, fácil de imprimir. Para paneles publicitarios y maquetas.",
    usos: ["Paneles publicitarios", "Impresión directa", "Maquetas"],
    espesores: [3, 5, 10],
    colores: [O("blanco", "Blanco", "#f7f7f7"), O("negro", "Negro", "#1a1a1a", [3, 5])],
    formatos: [{ id: "122x244", anchoMm: 1220, largoMm: 2440 }],
    laser: {
      compatible: false,
      espesores: [],
      nota: "El PVC libera cloro al cortarse con láser: no se procesa por seguridad.",
    },
    fabricable: false,
  },
  {
    id: "mdf",
    nombre: "MDF",
    familia: "mdf",
    descripcion: "Tablero de fibra de densidad media. Base para maquetas, señalética y piezas cortadas a láser.",
    usos: ["Maquetas", "Bases y soportes", "Corte y grabado láser"],
    espesores: [3, 6],
    colores: [O("natural", "Natural", "#c9a878"), O("blanco", "Blanco melamínico", "#f2f2ef", [6])],
    formatos: [{ id: "183x244", anchoMm: 1830, largoMm: 2440 }],
    laser: { compatible: true, espesores: [3, 6] },
    fabricable: false,
  },
];

/** Precio demo de la plancha de referencia (primer formato, color base) por espesor. */
const PRECIO_BASE: Record<string, Record<number, number>> = {
  acrilico: { 2: 115, 3: 160, 4.5: 235, 6: 310, 8: 420, 10: 520 },
  petg: { 1: 95, 2: 165, 3: 235 },
  "policarbonato-compacto": { 2: 390, 3: 540, 4: 710, 6: 1040 },
  "policarbonato-alveolar": { 4: 280, 6: 360, 8: 430, 10: 510 },
  "pvc-espumado": { 3: 85, 5: 125, 10: 230 },
  mdf: { 3: 38, 6: 58 },
};

function factorColor(c: Color) {
  if (c.acabado === "espejo") return 1.6;
  if (c.id === "transparente" || c.id === "natural") return 1;
  return 1.1;
}

/** Pseudoaleatorio determinista: el stock demo no cambia entre renders ni entre servidor y cliente. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

export function coloresDisponibles(m: Material, espesor: number) {
  return m.colores.filter((c) => !c.espesores || c.espesores.includes(espesor));
}

export const VARIANTES_PLANCHA: VariantePlancha[] = MATERIALES.flatMap((m) => {
  const ref = m.formatos[0];
  const areaRef = (ref.anchoMm * ref.largoMm) / 1e6;
  return m.espesores.flatMap((e) =>
    coloresDisponibles(m, e).flatMap((c) =>
      m.formatos.map((f) => {
        const area = (f.anchoMm * f.largoMm) / 1e6;
        const precio = Math.round(PRECIO_BASE[m.id][e] * factorColor(c) * (area / areaRef));
        const sku = `${m.id}-${e}-${c.id}-${f.id}`;
        const h = hash(sku);
        const stock = h % 7 === 0 ? 0 : (h % 40) + 2;
        return { sku, materialId: m.id, colorId: c.id, espesorMm: e, formatoId: f.id, precio, stock };
      }),
    ),
  );
});

/**
 * Precio demo por m² de material (con IGV), derivado de la plancha de referencia.
 * Lo usa el cálculo simulado de productos y piezas.
 */
export function precioM2(materialId: string, espesor: number, colorId: string): number {
  const m = MATERIALES.find((x) => x.id === materialId);
  if (!m) return 0;
  const ref = m.formatos[0];
  const c = m.colores.find((x) => x.id === colorId) ?? m.colores[0];
  const base = PRECIO_BASE[m.id][espesor];
  if (!base) return 0;
  return (base * factorColor(c)) / ((ref.anchoMm * ref.largoMm) / 1e6);
}
