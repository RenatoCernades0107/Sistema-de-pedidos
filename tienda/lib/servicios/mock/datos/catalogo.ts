/**
 * DATOS DE DEMOSTRACIÓN — categorías y productos.
 *
 * Nombres, precios, plazos y stock ficticios, solo para validar la experiencia.
 * En la Fase 1 el catálogo publicado vendrá del sistema administrativo (campos
 * "publicar en e-commerce", fotos, descripciones), sin duplicarlo aquí.
 */

import type { Categoria, Producto } from "@/lib/dominio/tipos";
import { MATERIALES, VARIANTES_PLANCHA } from "./materiales";

export const CATEGORIAS: Categoria[] = [
  { id: "planchas", slug: "planchas", nombre: "Planchas y materiales", descripcion: "Acrílico, policarbonato, PETG y más, en plancha completa.", tipo: "materiales", ilustracion: "planchas" },
  { id: "accesorios", slug: "accesorios", nombre: "Accesorios", descripcion: "Separadores, adhesivos, bisagras, cintas y todo para instalar y armar acrílico.", tipo: "materiales", ilustracion: "accesorios" },
  { id: "cajas", slug: "cajas", nombre: "Cajas", descripcion: "Cajas abiertas, con tapa, urnas y organizadores.", tipo: "terminados", ilustracion: "caja-tapa" },
  { id: "anforas", slug: "anforas", nombre: "Ánforas", descripcion: "Para votaciones, sorteos y donaciones.", tipo: "terminados", ilustracion: "anfora" },
  { id: "displays", slug: "displays", nombre: "Displays", descripcion: "Exhibidores de mostrador y punto de venta.", tipo: "terminados", ilustracion: "display" },
  { id: "porta-afiches", slug: "porta-afiches", nombre: "Porta afiches", descripcion: "De sobremesa y de pared, en todos los formatos.", tipo: "terminados", ilustracion: "porta-afiche" },
  { id: "letras", slug: "letras", nombre: "Letras", descripcion: "Letras corpóreas y recortadas en acrílico.", tipo: "terminados", ilustracion: "letras" },
  { id: "alzadores", slug: "alzadores", nombre: "Alzadores", descripcion: "Gradas y elevadores para vitrinas.", tipo: "terminados", ilustracion: "alzador" },
  { id: "tarecos", slug: "tarecos", nombre: "Tarecos", descripcion: "Llaveros, posavasos y pequeños accesorios.", tipo: "terminados", ilustracion: "tareco" },
  { id: "letreros", slug: "letreros", nombre: "Letreros", descripcion: "Señalética para oficinas, locales y eventos.", tipo: "terminados", ilustracion: "letrero" },
  { id: "atriles", slug: "atriles", nombre: "Atriles", descripcion: "Atriles de conferencia y de sobremesa.", tipo: "terminados", ilustracion: "atril" },
  { id: "corte-laser", slug: "corte-laser", nombre: "Corte láser", descripcion: "Piezas a medida, tu diseño o un proyecto especial.", tipo: "servicios", ilustracion: "laser" },
];

const AZUL = "#1f15c4";
const NEGRO = "#1a1a1a";
const CRISTAL = "#cfe8f2";
const AMARILLO = "#e2cb01";

type P = Omit<Producto, "etiquetas"> & { etiquetas?: string[] };

const BASE: P[] = [
  // ── Personalizables ──
  {
    id: "caja-a-medida", slug: "caja-acrilico-a-medida", nombre: "Caja de acrílico a medida", tipo: "personalizable", categoriaId: "cajas",
    resumen: "Tus medidas exactas, con vista 3D y precio al instante.",
    descripcion: "Diseña una caja abierta, con tapa, urna exhibidora u organizadora. Define ancho, alto y profundidad al milímetro, elige el espesor y el color, y agrega accesorios como bisagras, tirador o grabado láser.",
    caracteristicas: ["Medidas exteriores de 6 a 100 cm", "Acrílico de 2 a 10 mm o PETG", "Cantos pulidos a brillo", "Grabado láser opcional"],
    ilustracion: "caja-tapa", tono: CRISTAL, precioDesde: 35, plantillaId: "caja-acrilico", disponibilidad: "bajo-pedido", plazoDias: 4, destacado: true,
  },
  {
    id: "anfora-a-medida", slug: "anfora-a-medida", nombre: "Ánfora a medida", tipo: "personalizable", categoriaId: "anforas",
    resumen: "Para votos o donaciones, con cerradura y grabado.",
    descripcion: "Ánfora de acrílico con ranura para votos o donaciones, puerta posterior con cerradura y grabado láser del nombre de tu institución.",
    caracteristicas: ["Ranura de votos o donaciones", "Puerta con cerradura", "Grabado láser"],
    ilustracion: "anfora", tono: CRISTAL, precioDesde: 95, plantillaId: "anfora", disponibilidad: "bajo-pedido", plazoDias: 3, destacado: true,
  },
  {
    id: "porta-afiche-a-medida", slug: "porta-afiche-a-medida", nombre: "Porta afiche a medida", tipo: "personalizable", categoriaId: "porta-afiches",
    resumen: "Sobremesa en L o T, o de pared con separadores.",
    descripcion: "Elige el formato (A6 a A2 o medida especial), la orientación y el modelo. Ideal para menús, precios, certificados y comunicados.",
    caracteristicas: ["Formatos A6 a A2 o personalizados", "Sobremesa o pared", "Separadores metálicos"],
    ilustracion: "porta-afiche", tono: CRISTAL, precioDesde: 25, plantillaId: "porta-afiche", disponibilidad: "bajo-pedido", plazoDias: 2,
  },
  {
    id: "alzador-a-medida", slug: "alzador-a-medida", nombre: "Alzador escalonado a medida", tipo: "personalizable", categoriaId: "alzadores",
    resumen: "Gradas para vitrina con las medidas de tu exhibición.",
    descripcion: "Define número de escalones, ancho, fondo y alto de cada grada. Perfecto para joyerías, perfumerías y tiendas de accesorios.",
    caracteristicas: ["1 a 5 escalones", "Acrílico de 3 a 6 mm", "Colores a elección"],
    ilustracion: "alzador", tono: CRISTAL, precioDesde: 45, plantillaId: "alzador", disponibilidad: "bajo-pedido", plazoDias: 3, destacado: true,
  },
  // ── Estándar ──
  {
    id: "joyero-negro", slug: "joyero-acrilico-negro", nombre: "Joyero de acrílico negro", tipo: "estandar", categoriaId: "cajas",
    resumen: "Con tapa con bisagras y fondo de terciopelo.", descripcion: "Joyero clásico de acrílico negro brillante con tapa abatible y fondo de terciopelo.",
    caracteristicas: ["Acrílico 3 mm", "Tapa con bisagras", "Fondo de terciopelo"], ilustracion: "caja-tapa", tono: NEGRO, precioDesde: 59,
    variantes: [{ id: "s", etiqueta: "Pequeño 15 × 6 × 10 cm", precio: 59, stock: 12 }, { id: "m", etiqueta: "Mediano 20 × 8 × 15 cm", precio: 79, stock: 6 }, { id: "l", etiqueta: "Grande 28 × 9 × 20 cm", precio: 109, stock: 0 }],
    disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "urna-trofeo", slug: "urna-para-trofeo", nombre: "Urna para trofeo o colección", tipo: "estandar", categoriaId: "cajas",
    resumen: "Cubo cristal con base negra de 10 mm.", descripcion: "Protege y exhibe trofeos, maquetas y piezas de colección con una urna de acrílico cristal sobre base negra.",
    caracteristicas: ["Acrílico cristal 3 mm", "Base negra 10 mm", "Cantos pulidos"], ilustracion: "urna", tono: CRISTAL, precioDesde: 149,
    variantes: [{ id: "20", etiqueta: "20 × 30 × 20 cm", precio: 149, stock: 4 }, { id: "30", etiqueta: "30 × 40 × 30 cm", precio: 229, stock: 2 }],
    disponibilidad: "stock", plazoDias: 1, destacado: true,
  },
  {
    id: "organizador-escritorio", slug: "organizador-de-escritorio", nombre: "Organizador de escritorio", tipo: "estandar", categoriaId: "cajas",
    resumen: "Cinco compartimentos en acrílico humo.", descripcion: "Organizador con compartimentos para lapiceros, notas y accesorios.",
    caracteristicas: ["Acrílico humo 3 mm", "5 compartimentos"], ilustracion: "organizador", tono: "#5e6266", precioDesde: 69,
    variantes: [{ id: "u", etiqueta: "32 × 9 × 22 cm", precio: 69, stock: 15 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "anfora-electoral", slug: "anfora-electoral", nombre: "Ánfora electoral estándar", tipo: "estandar", categoriaId: "anforas",
    resumen: "30 × 30 × 30 cm con ranura y candado.", descripcion: "Ánfora transparente con ranura para votos y puerta posterior con candado.",
    caracteristicas: ["Acrílico 4,5 mm", "Ranura para votos", "Puerta con candado"], ilustracion: "anfora", tono: CRISTAL, precioDesde: 165,
    variantes: [{ id: "30", etiqueta: "30 × 30 × 30 cm", precio: 165, stock: 8 }, { id: "40", etiqueta: "40 × 40 × 40 cm", precio: 235, stock: 3 }],
    disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "display-celulares", slug: "display-para-celulares", nombre: "Display para celulares", tipo: "estandar", categoriaId: "displays",
    resumen: "Soporte inclinado para exhibir smartphones.", descripcion: "Soporte de mostrador para exhibir celulares y tablets.",
    caracteristicas: ["Acrílico 3 mm", "Inclinación 70°"], ilustracion: "display", tono: CRISTAL, precioDesde: 12,
    variantes: [{ id: "cel", etiqueta: "Celular", precio: 12, stock: 80 }, { id: "tab", etiqueta: "Tablet", precio: 19, stock: 35 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "display-folletos", slug: "display-de-folletos", nombre: "Display de folletos", tipo: "estandar", categoriaId: "displays",
    resumen: "Porta folletos de mostrador A4, A5 o tríptico.", descripcion: "Porta folletos con bolsillo frontal, ideal para recepción y punto de venta.",
    caracteristicas: ["Acrílico 2 mm", "Bolsillo frontal"], ilustracion: "display", tono: CRISTAL, precioDesde: 16,
    variantes: [{ id: "trip", etiqueta: "Tríptico", precio: 16, stock: 40 }, { id: "a5", etiqueta: "A5", precio: 19, stock: 30 }, { id: "a4", etiqueta: "A4", precio: 25, stock: 22 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "porta-afiche-l", slug: "porta-afiche-sobremesa-l", nombre: "Porta afiche sobremesa en L", tipo: "estandar", categoriaId: "porta-afiches",
    resumen: "El clásico para mesas y mostradores.", descripcion: "Porta afiche en L con bolsillo frontal para cambiar el contenido fácilmente.",
    caracteristicas: ["Acrílico cristal 2 mm", "Vertical u horizontal"], ilustracion: "porta-afiche", tono: CRISTAL, precioDesde: 18,
    variantes: [{ id: "a5", etiqueta: "A5", precio: 18, stock: 60 }, { id: "a4", etiqueta: "A4", precio: 26, stock: 45 }, { id: "a3", etiqueta: "A3", precio: 42, stock: 12 }], disponibilidad: "stock", plazoDias: 1, destacado: true,
  },
  {
    id: "letras-corporeas", slug: "letras-corporeas", nombre: "Letras corpóreas de acrílico", tipo: "estandar", categoriaId: "letras",
    resumen: "Letras recortadas en 6 mm, precio por letra.", descripcion: "Letras recortadas a láser en acrílico de 6 mm, ideales para fachadas interiores y recepciones. Indica tu texto en las observaciones del pedido.",
    caracteristicas: ["Acrílico 6 mm", "Varios colores", "Separadores opcionales"], ilustracion: "letras", tono: AZUL, precioDesde: 18,
    variantes: [{ id: "10", etiqueta: "Alto 10 cm (por letra)", precio: 18, stock: 999 }, { id: "15", etiqueta: "Alto 15 cm (por letra)", precio: 26, stock: 999 }, { id: "20", etiqueta: "Alto 20 cm (por letra)", precio: 35, stock: 999 }],
    disponibilidad: "bajo-pedido", plazoDias: 3,
  },
  {
    id: "alzador-3", slug: "alzador-3-gradas", nombre: "Alzador de 3 gradas", tipo: "estandar", categoriaId: "alzadores",
    resumen: "30 cm de ancho, cristal.", descripcion: "Alzador escalonado de 3 gradas para vitrinas.",
    caracteristicas: ["Acrílico 3 mm", "3 gradas de 8 cm"], ilustracion: "alzador", tono: CRISTAL, precioDesde: 55,
    variantes: [{ id: "30", etiqueta: "30 cm", precio: 55, stock: 10 }, { id: "45", etiqueta: "45 cm", precio: 72, stock: 5 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "llaveros", slug: "llaveros-de-acrilico", nombre: "Llaveros de acrílico (pack x 25)", tipo: "estandar", categoriaId: "tarecos",
    resumen: "Formas surtidas para impresión o grabado.", descripcion: "Pack de llaveros de acrílico de 3 mm con argolla metálica.",
    caracteristicas: ["Acrílico 3 mm", "Argolla incluida"], ilustracion: "tareco", tono: AMARILLO, precioDesde: 45,
    variantes: [{ id: "25", etiqueta: "Pack x 25", precio: 45, stock: 20 }, { id: "100", etiqueta: "Pack x 100", precio: 150, stock: 6 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "posavasos", slug: "posavasos-set", nombre: "Set de posavasos", tipo: "estandar", categoriaId: "tarecos",
    resumen: "6 posavasos con base organizadora.", descripcion: "Posavasos de acrílico con base, en colores sólidos o espejo.",
    caracteristicas: ["Acrílico 3 mm", "Base incluida"], ilustracion: "tareco", tono: NEGRO, precioDesde: 35,
    variantes: [{ id: "negro", etiqueta: "Negro", precio: 35, stock: 14 }, { id: "espejo", etiqueta: "Espejo dorado", precio: 49, stock: 0 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "letrero-oficina", slug: "letrero-de-oficina", nombre: "Letrero de oficina con separadores", tipo: "estandar", categoriaId: "letreros",
    resumen: "Placa con impresión UV y separadores metálicos.", descripcion: "Letrero de acrílico de 6 mm con impresión UV y separadores de acero.",
    caracteristicas: ["Acrílico 6 mm", "Impresión UV", "4 separadores"], ilustracion: "letrero", tono: CRISTAL, precioDesde: 89,
    variantes: [{ id: "30x20", etiqueta: "30 × 20 cm", precio: 89, stock: 999 }, { id: "60x40", etiqueta: "60 × 40 cm", precio: 189, stock: 999 }], disponibilidad: "bajo-pedido", plazoDias: 3,
  },
  {
    id: "senal-servicios", slug: "senaletica-ss-hh", nombre: "Señalética SS.HH.", tipo: "estandar", categoriaId: "letreros",
    resumen: "Hombres / mujeres / accesible.", descripcion: "Señales de 15 × 15 cm en acrílico de 3 mm con vinil.",
    caracteristicas: ["15 × 15 cm", "Cinta doble faz"], ilustracion: "letrero", tono: AZUL, precioDesde: 15,
    variantes: [{ id: "u", etiqueta: "Unidad", precio: 15, stock: 120 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "atril-conferencia", slug: "atril-de-conferencia", nombre: "Atril de conferencia", tipo: "estandar", categoriaId: "atriles",
    resumen: "Atril de piso en acrílico cristal de 10 mm.", descripcion: "Atril de conferencia de 115 cm de alto con frente para logotipo.",
    caracteristicas: ["Acrílico 10 mm", "Alto 115 cm", "Frente para logo"], ilustracion: "atril", tono: CRISTAL, precioDesde: 690,
    variantes: [{ id: "u", etiqueta: "Cristal", precio: 690, stock: 1 }, { id: "humo", etiqueta: "Humo", precio: 760, stock: 0 }], disponibilidad: "bajo-pedido", plazoDias: 6, destacado: true,
  },
  {
    id: "atril-sobremesa", slug: "atril-de-sobremesa", nombre: "Atril de sobremesa", tipo: "estandar", categoriaId: "atriles",
    resumen: "Para mesas de honor y podios.", descripcion: "Atril de sobremesa con tope para documentos.",
    caracteristicas: ["Acrílico 6 mm", "Tope frontal"], ilustracion: "atril", tono: CRISTAL, precioDesde: 189,
    variantes: [{ id: "u", etiqueta: "Cristal", precio: 189, stock: 3 }], disponibilidad: "stock", plazoDias: 1,
  },
  // ── Accesorios ──
  {
    id: "separadores", slug: "separadores-para-letreros", nombre: "Separadores metálicos para letreros (x4)", tipo: "estandar", categoriaId: "accesorios",
    resumen: "Acero inoxidable con tapa roscada, juego de 4.", descripcion: "Separadores para instalar placas y letreros de acrílico a la pared, con tornillo y tarugo incluidos.",
    caracteristicas: ["Acero inoxidable", "Incluye tornillos y tarugos", "Para acrílico de 3 a 10 mm"], ilustracion: "separador", tono: "#b9bec4", precioDesde: 24,
    variantes: [{ id: "13", etiqueta: "Ø 13 mm × 19 mm", precio: 24, stock: 40 }, { id: "19", etiqueta: "Ø 19 mm × 25 mm", precio: 32, stock: 25 }, { id: "25", etiqueta: "Ø 25 mm × 25 mm", precio: 45, stock: 0 }],
    disponibilidad: "stock", plazoDias: 1, destacado: true,
  },
  {
    id: "adhesivo", slug: "adhesivo-para-acrilico", nombre: "Adhesivo para acrílico", tipo: "estandar", categoriaId: "accesorios",
    resumen: "Pegado transparente por disolución.", descripcion: "Adhesivo líquido para unir piezas de acrílico con acabado transparente. Úsalo con aplicador y en lugar ventilado.",
    caracteristicas: ["Secado rápido", "Unión transparente", "Con aplicador de aguja (opcional)"], ilustracion: "adhesivo", tono: "#1f15c4", precioDesde: 18,
    variantes: [{ id: "100", etiqueta: "Frasco 100 ml", precio: 18, stock: 30 }, { id: "100a", etiqueta: "100 ml + aplicador de aguja", precio: 25, stock: 18 }, { id: "500", etiqueta: "Frasco 500 ml", precio: 65, stock: 6 }],
    disponibilidad: "stock", plazoDias: 1, destacado: true,
  },
  {
    id: "bisagras", slug: "bisagras-para-acrilico", nombre: "Bisagras para acrílico (par)", tipo: "estandar", categoriaId: "accesorios",
    resumen: "Para tapas y puertas de vitrinas.", descripcion: "Par de bisagras metálicas para pegar o atornillar en tapas y puertas de acrílico.",
    caracteristicas: ["Metal cromado", "Par", "Para espesores de 3 a 6 mm"], ilustracion: "bisagra", tono: "#b9bec4", precioDesde: 12,
    variantes: [{ id: "chica", etiqueta: "Chica 25 mm", precio: 12, stock: 50 }, { id: "mediana", etiqueta: "Mediana 40 mm", precio: 16, stock: 22 }],
    disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "cinta", slug: "cinta-doble-contacto", nombre: "Cinta doble contacto transparente", tipo: "estandar", categoriaId: "accesorios",
    resumen: "Alta adherencia para instalar sin perforar.", descripcion: "Cinta acrílica doble contacto transparente de alta adherencia para fijar señalética y piezas de acrílico.",
    caracteristicas: ["Transparente", "Interior y exterior", "Rollo de 5 m"], ilustracion: "cinta", tono: "#cfe8f2", precioDesde: 22,
    variantes: [{ id: "12", etiqueta: "12 mm × 5 m", precio: 22, stock: 35 }, { id: "19", etiqueta: "19 mm × 5 m", precio: 29, stock: 20 }],
    disponibilidad: "stock", plazoDias: 1, destacado: true,
  },
  {
    id: "tornillos", slug: "tornillos-con-capuchon", nombre: "Tornillos con capuchón decorativo (x10)", tipo: "estandar", categoriaId: "accesorios",
    resumen: "Acabado limpio para placas y espejos.", descripcion: "Tornillos con capuchón cromado para fijar placas de acrílico con acabado decorativo.",
    caracteristicas: ["Capuchón cromado", "Incluye tarugos", "Paquete de 10"], ilustracion: "tornillo", tono: "#b9bec4", precioDesde: 15,
    variantes: [{ id: "u", etiqueta: "Paquete x 10", precio: 15, stock: 60 }], disponibilidad: "stock", plazoDias: 1,
  },
  {
    id: "limpiador", slug: "limpiador-antiestatico", nombre: "Limpiador antiestático para acrílico", tipo: "estandar", categoriaId: "accesorios",
    resumen: "Limpia sin rayar y reduce el polvo.", descripcion: "Limpiador en spray especial para acrílico y policarbonato. Incluye paño de microfibra.",
    caracteristicas: ["250 ml", "Antiestático", "Con paño de microfibra"], ilustracion: "adhesivo", tono: "#e2cb01", precioDesde: 20,
    variantes: [{ id: "u", etiqueta: "Spray 250 ml + paño", precio: 20, stock: 28 }], disponibilidad: "stock", plazoDias: 1,
  },
  // ── Servicio ──
  {
    id: "corte-laser", slug: "corte-laser", nombre: "Servicio de corte láser", tipo: "servicio", categoriaId: "corte-laser",
    resumen: "Figuras a medida, tu archivo o un proyecto especial.", descripcion: "Cortamos piezas en acrílico y MDF con precisión láser.",
    caracteristicas: ["Figuras geométricas", "Archivos DXF y SVG", "Asesoría técnica"], ilustracion: "laser", tono: AZUL, precioDesde: 20,
    disponibilidad: "bajo-pedido", plazoDias: 2, destacado: true,
  },
];

const PLANCHAS: P[] = MATERIALES.map((m) => {
  const vs = VARIANTES_PLANCHA.filter((v) => v.materialId === m.id);
  return {
    id: `plancha-${m.id}`,
    slug: `plancha-${m.id}`,
    nombre: `Plancha de ${m.nombre.toLowerCase().startsWith("pvc") || m.nombre === "MDF" || m.nombre === "PETG" ? m.nombre : m.nombre.toLowerCase()}`,
    tipo: "plancha",
    categoriaId: "planchas",
    resumen: m.descripcion,
    descripcion: m.descripcion,
    caracteristicas: [
      `Espesores: ${m.espesores.map((e) => String(e).replace(".", ",")).join(" · ")} mm`,
      `${m.colores.length} color${m.colores.length > 1 ? "es" : ""}`,
      m.laser.compatible ? "Apto para corte láser" : "No apto para corte láser",
    ],
    ilustracion: "planchas",
    tono: m.colores[0].hex,
    precioDesde: Math.min(...vs.map((v) => v.precio)),
    materialId: m.id,
    disponibilidad: "stock",
    plazoDias: 1,
    destacado: m.id === "acrilico",
  };
});

export const PRODUCTOS: Producto[] = [...PLANCHAS, ...BASE].map((p) => ({
  ...p,
  etiquetas: p.etiquetas ?? [],
}));
