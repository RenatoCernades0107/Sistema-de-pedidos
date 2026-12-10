/**
 * Convierte el catálogo del sistema (un registro por material + color +
 * espesor) en el modelo de la tienda (un `Material` con sus espesores, colores
 * y formatos, y una `VariantePlancha` por combinación). Puro.
 *
 * El índice `grupos` recuerda qué grupo del sistema corresponde a cada
 * material/espesor/color de la tienda: con él se pide la cotización de corte.
 */

import type { Acabado, Color, IlustracionId, Material, MaterialFamilia, Producto, VariantePlancha } from "@/lib/dominio/tipos";
import type { AccesorioApi, DisponibilidadApi, MaterialApi } from "./contrato";

export interface CatalogoAdaptado {
  materiales: Material[];
  variantes: VariantePlancha[];
  /** `${materialId}|${espesor}|${colorId}` → grupo del sistema. */
  grupos: Map<string, { id: string; laser: boolean }>;
}

export const claveGrupo = (materialId: string, espesor: number | string, colorId: string) =>
  `${materialId}|${Number(espesor)}|${colorId}`;

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "x"
  );
}

function familiaDe(nombre: string): MaterialFamilia {
  const n = slug(nombre);
  if (n.includes("policarbonato")) return "policarbonato";
  if (n.includes("petg")) return "petg";
  if (n.includes("pvc")) return "pvc";
  if (n.includes("mdf")) return "mdf";
  return "acrilico";
}

/** Muestra de color aproximada a partir del nombre (no hay color en el sistema). */
const TONOS: [RegExp, string, Acabado][] = [
  [/espejo.*(dorado)|dorado/, "#c9a227", "espejo"],
  [/espejo.*(plateado)|plateado/, "#c0c4c8", "espejo"],
  [/espejo/, "#b8c2cc", "espejo"],
  [/mate.*cristal|cristal.*mate|esmerilad/, "#e8eef0", "translucido"],
  [/cristal|transparente|incoloro/, "#dff1f7", "transparente"],
  [/opal|lechoso|semi-?tras/, "#f3f3ee", "translucido"],
  [/humo|gris/, "#6b7075", "transparente"],
  [/bronce/, "#8a6a3e", "transparente"],
  [/negro|black/, "#141414", "opaco"],
  [/blanco|white/, "#fbfbfb", "opaco"],
  [/rojo|red/, "#d3302f", "opaco"],
  [/azul|blue/, "#2459c9", "opaco"],
  [/verde|green/, "#2f9e5b", "opaco"],
  [/amarillo|mostaza/, "#e2b80f", "opaco"],
  [/naranja|orange/, "#e5731f", "opaco"],
  [/fucsia|rosado|rosa/, "#d9468f", "opaco"],
];

export function tonoDe(color: string): { hex: string; acabado: Acabado } {
  const n = color.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const t = TONOS.find(([re]) => re.test(n));
  // El espejo se reconoce aunque el color diga "Azul" o "Rojo".
  if (t && /espejo/.test(n) && t[2] !== "espejo") return { hex: t[1], acabado: "espejo" };
  return t ? { hex: t[1], acabado: t[2] } : { hex: "#d4d4d8", acabado: "opaco" };
}

/** El sistema no dice cuántas planchas hay: solo si hay. */
export function stockDe(d: DisponibilidadApi): number {
  return d === "stock" ? 99 : d === "pocas" ? 2 : 0;
}

const formatoId = (anchoCm: number, largoCm: number) => `${anchoCm}x${largoCm}`;

export function adaptarCatalogo(grupos: MaterialApi[]): CatalogoAdaptado {
  const porMaterial = new Map<string, MaterialApi[]>();
  for (const g of grupos) {
    const id = slug(g.material);
    porMaterial.set(id, [...(porMaterial.get(id) ?? []), g]);
  }
  const materiales: Material[] = [];
  const variantes: VariantePlancha[] = [];
  const indice: CatalogoAdaptado["grupos"] = new Map();

  for (const [materialId, gs] of porMaterial) {
    const espesores = [...new Set(gs.map((g) => g.espesorMm))].sort((a, b) => a - b);
    const colores = new Map<string, Color & { espesores: number[] }>();
    const formatos = new Map<string, { id: string; anchoMm: number; largoMm: number }>();
    for (const g of gs) {
      const colorId = slug(g.color);
      const c = colores.get(colorId) ?? { id: colorId, nombre: g.color, ...tonoDe(g.color), espesores: [] };
      if (!c.espesores.includes(g.espesorMm)) c.espesores.push(g.espesorMm);
      colores.set(colorId, c);
      indice.set(claveGrupo(materialId, g.espesorMm, colorId), { id: g.id, laser: g.laser });
      for (const f of g.formatos) {
        const fid = formatoId(f.anchoCm, f.largoCm);
        formatos.set(fid, { id: fid, anchoMm: Math.round(f.anchoCm * 10), largoMm: Math.round(f.largoCm * 10) });
        variantes.push({
          sku: `${g.id}|${f.id}`,
          materialId,
          colorId,
          espesorMm: g.espesorMm,
          formatoId: fid,
          precio: f.precio,
          stock: stockDe(f.disponibilidad),
          disponibilidad: f.disponibilidad,
        });
      }
    }
    const laserEsp = [...new Set(gs.filter((g) => g.laser).map((g) => g.espesorMm))].sort((a, b) => a - b);
    const nombre = gs[0].material;
    materiales.push({
      id: materialId,
      nombre,
      familia: familiaDe(nombre),
      descripcion: "",
      usos: [],
      espesores,
      colores: [...colores.values()].map((c) => ({
        ...c,
        // Si el color está en todos los espesores, no hace falta restringirlo.
        espesores: c.espesores.length === espesores.length ? undefined : c.espesores.sort((a, b) => a - b),
      })),
      formatos: [...formatos.values()].sort((a, b) => a.anchoMm * a.largoMm - b.anchoMm * b.largoMm),
      laser: { compatible: laserEsp.length > 0, espesores: laserEsp },
      fabricable: false,
    });
  }
  return { materiales, variantes, grupos: indice };
}

/* ── Productos del catálogo ──────────────────────────────────────────────── */

/** Prefijo de los productos de accesorios: así se reconocen sus líneas del carrito. */
export const PREFIJO_ACCESORIOS = "accesorios-";

const CRISTAL = "#cfe8f2";

/** Cómo se presenta cada categoría del Almacén (por su nombre); la primera que calce. */
const PRESENTACION: [RegExp, { ilustracion: IlustracionId; tono: string; resumen: string }][] = [
  [/bisagra/, { ilustracion: "bisagra", tono: CRISTAL, resumen: "Bisagras para tapas, puertas y vitrinas de acrílico." }],
  [/tornillo/, { ilustracion: "tornillo", tono: "#b9bec4", resumen: "Tornillos para fijar y armar piezas de acrílico." }],
  [/barra|tubo|perfil/, { ilustracion: "separador", tono: CRISTAL, resumen: "Barras, tubos y perfiles de acrílico cristal para armar y reforzar." }],
  [/soporte|sujetador/, { ilustracion: "separador", tono: CRISTAL, resumen: "Soportes, sujetadores y bases para instalar y exhibir acrílico." }],
  [/manija|cerradura|chapa|cerrojo/, { ilustracion: "accesorios", tono: CRISTAL, resumen: "Jaladores, chapas y cerrojos para cajas, ánforas y vitrinas." }],
  [/herramienta/, { ilustracion: "accesorios", tono: "#1f15c4", resumen: "Herramientas para doblar, pegar y trabajar el acrílico." }],
  [/adhesivo|pegamento/, { ilustracion: "adhesivo", tono: "#1f15c4", resumen: "Adhesivos para unir acrílico y superficie sólida." }],
  [/cinta/, { ilustracion: "cinta", tono: CRISTAL, resumen: "Cintas para instalar sin perforar." }],
];

function presentacionDe(categoria: string): { ilustracion: IlustracionId; tono: string; resumen: string } {
  const n = slug(categoria).replace(/-/g, " ");
  return (
    PRESENTACION.find(([re]) => re.test(n))?.[1] ?? {
      ilustracion: "accesorios",
      tono: CRISTAL,
      resumen: `${categoria} para trabajar e instalar acrílico.`,
    }
  );
}

/**
 * Los accesorios del sistema como productos estándar de la tienda: uno por
 * categoría del Almacén, con cada accesorio como presentación (su nombre y su
 * precio de Odoo). Puro.
 */
export function adaptarAccesorios(accesorios: AccesorioApi[]): Producto[] {
  const porCategoria = new Map<string, AccesorioApi[]>();
  for (const a of accesorios) {
    if (!(a.precio > 0)) continue;
    porCategoria.set(a.categoria, [...(porCategoria.get(a.categoria) ?? []), a]);
  }
  return [...porCategoria].map(([categoria, lista]): Producto => {
    const id = `${PREFIJO_ACCESORIOS}${slug(categoria)}`;
    const pres = presentacionDe(categoria);
    const variantes = lista.map((a) => ({ id: a.id, etiqueta: a.nombre, precio: a.precio, stock: stockDe(a.disponibilidad) }));
    const hayStock = variantes.some((v) => v.stock > 0);
    return {
      id,
      slug: id,
      nombre: categoria,
      tipo: "estandar",
      categoriaId: "accesorios",
      resumen: pres.resumen,
      descripcion: `${pres.resumen} Elige la presentación: el precio es por unidad e incluye IGV.`,
      caracteristicas: [
        `${variantes.length} ${variantes.length === 1 ? "presentación" : "presentaciones"}`,
        "Precio por unidad, con IGV",
        hayStock ? "Entrega desde stock" : "Consulta disponibilidad",
      ],
      ilustracion: pres.ilustracion,
      tono: pres.tono,
      precioDesde: Math.min(...variantes.map((v) => v.precio)),
      variantes,
      disponibilidad: hayStock ? "stock" : "bajo-pedido",
      plazoDias: 1,
      // Para el buscador: "bisagra 25mm" encuentra la categoría por sus presentaciones.
      etiquetas: lista.map((a) => a.nombre),
    };
  });
}

/** Las planchas del sistema como productos del catálogo (una por material). Puro. */
export function productosDePlanchas(c: CatalogoAdaptado): Producto[] {
  return c.materiales.flatMap((m): Producto[] => {
    const vs = c.variantes.filter((v) => v.materialId === m.id);
    if (!vs.length) return [];
    const resumen = m.descripcion || `Planchas enteras de ${m.nombre}.`;
    return [
      {
        id: `plancha-${m.id}`,
        slug: `plancha-${m.id}`,
        nombre: `Plancha de ${m.nombre}`,
        tipo: "plancha",
        categoriaId: "planchas",
        resumen,
        descripcion: resumen,
        caracteristicas: [
          `Espesores: ${m.espesores.map((e) => String(e).replace(".", ",")).join(" · ")} mm`,
          `${m.colores.length} color${m.colores.length > 1 ? "es" : ""}`,
          m.laser.compatible ? "Apto para corte láser" : "No apto para corte láser",
        ],
        ilustracion: "planchas",
        tono: m.colores[0]?.hex,
        precioDesde: Math.min(...vs.map((v) => v.precio)),
        materialId: m.id,
        disponibilidad: vs.some((v) => v.stock > 0) ? "stock" : "bajo-pedido",
        plazoDias: 1,
        etiquetas: [],
      },
    ];
  });
}
