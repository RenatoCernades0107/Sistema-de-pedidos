import "server-only";

/**
 * Fuente de datos real (`TIENDA_FUENTE_DATOS=api`): catálogo, precios y
 * cotización de corte del sistema administrativo, por `/api/tienda/v1`.
 *
 * Pedidos y cotizaciones: de demostración, salvo con NEXT_PUBLIC_PEDIDOS_REALES=1
 * (ver `comercial.ts`). Lo que siempre es real es el precio con el que se validan.
 */

import type { LineaCarrito, Producto } from "@/lib/dominio/tipos";
import { piezasParaCotizar } from "@/lib/laser/cotizar";
import type { LineaRevalidada, ServicioCatalogo, ServicioCortes, ServicioMateriales, ServicioPrecios } from "../tipos";
import { CATEGORIAS, PRODUCTOS } from "../mock/datos/catalogo";
import { filtrarProductos } from "../mock/catalogo";
import { adaptarAccesorios, adaptarCatalogo, claveGrupo, PREFIJO_ACCESORIOS, productosDePlanchas, type CatalogoAdaptado } from "./adaptar";
import { ErrorApi, llamar } from "./cliente";
import type { AccesorioApi, MaterialApi, RespuestaCotizarApi } from "./contrato";

/** El catálogo cambia poco: se guarda un minuto. */
const CACHE_S = 60;

export async function catalogoActual(): Promise<CatalogoAdaptado> {
  try {
    const { materiales } = await llamar<{ materiales: MaterialApi[] }>("/materiales", { revalidar: CACHE_S });
    return adaptarCatalogo(materiales);
  } catch (e) {
    console.error("[tienda] catálogo del sistema:", (e as Error).message);
    return adaptarCatalogo([]);
  }
}

/** Los accesorios del Almacén del sistema, como productos (uno por categoría). */
export async function accesoriosActuales(): Promise<Producto[]> {
  try {
    const { accesorios } = await llamar<{ accesorios: AccesorioApi[] }>("/accesorios", { revalidar: CACHE_S });
    return adaptarAccesorios(accesorios);
  } catch (e) {
    console.error("[tienda] accesorios del sistema:", (e as Error).message);
    return [];
  }
}

/** Las categorías que vienen del sistema; el resto del catálogo sigue siendo el de demostración (oculto por módulos). */
const DEL_SISTEMA = new Set(["planchas", "accesorios"]);

async function productosActuales(): Promise<Producto[]> {
  const [cat, accesorios] = await Promise.all([catalogoActual(), accesoriosActuales()]);
  return [...productosDePlanchas(cat), ...accesorios, ...PRODUCTOS.filter((p) => !DEL_SISTEMA.has(p.categoriaId))];
}

/**
 * Catálogo con datos reales: planchas (grupos publicados) y accesorios (los del
 * Almacén con precio en Odoo). Terminados y el servicio láser siguen siendo los
 * de demostración, y los primeros están ocultos por `MODULOS`.
 */
export const catalogoApi: ServicioCatalogo = {
  async categorias() {
    return CATEGORIAS;
  },
  async categoria(slug) {
    return CATEGORIAS.find((c) => c.slug === slug) ?? null;
  },
  async productos(f = {}) {
    return filtrarProductos(await productosActuales(), f);
  },
  async producto(slug) {
    return (await productosActuales()).find((p) => p.slug === slug) ?? null;
  },
  async productoPorId(id) {
    return (await productosActuales()).find((p) => p.id === id) ?? null;
  },
  async destacados() {
    return (await productosActuales()).filter((p) => p.destacado);
  },
};

export const materialesApi: ServicioMateriales = {
  async materiales() {
    return (await catalogoActual()).materiales;
  },
  async material(id) {
    return (await catalogoActual()).materiales.find((m) => m.id === id) ?? null;
  },
  async variantesPlancha(materialId) {
    return (await catalogoActual()).variantes.filter((v) => v.materialId === materialId);
  },
};

export const cortesApi: ServicioCortes = {
  async cotizar({ material, espesor, color, piezas }) {
    const grupo = (await catalogoActual()).grupos.get(claveGrupo(material, espesor, color));
    if (!grupo) return { ok: false, problema: "Esa combinación de material, espesor y color no está disponible." };
    if (!grupo.laser) return { ok: false, problema: "Ese material no se corta con láser." };
    try {
      return await llamar<RespuestaCotizarApi>("/cortes/cotizar", { method: "POST", body: { grupoId: grupo.id, piezas } });
    } catch (e) {
      if (e instanceof ErrorApi && e.status < 500) return { ok: false, problema: e.message };
      throw e;
    }
  },
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** La presentación (accesorio del sistema) de una línea estándar del carrito, con su precio de ahora. */
export async function accesorioDeLinea(l: LineaCarrito) {
  if (!l.productoId.startsWith(PREFIJO_ACCESORIOS) || !l.varianteId) return null;
  // Se busca por la presentación (el id del accesorio): sigue valiendo si cambió de categoría.
  for (const p of await accesoriosActuales()) {
    const v = p.variantes?.find((x) => x.id === l.varianteId);
    if (v) return v;
  }
  return null;
}

async function revalidarUna(l: LineaCarrito): Promise<LineaRevalidada> {
  const base = { id: l.id, precioAnterior: l.precioUnitario };
  const mal = (problemas: string[]): LineaRevalidada => ({ ...base, valida: false, precioUnitario: l.precioUnitario, requiereRevision: true, problemas });
  const bien = (precioUnitario: number, revision?: string): LineaRevalidada => ({
    ...base,
    valida: true,
    precioUnitario,
    requiereRevision: !!revision,
    problemas: revision ? [revision] : [],
  });

  switch (l.tipo) {
    case "plancha": {
      const v = (await catalogoActual()).variantes.find((x) => x.sku === l.varianteId);
      return v ? bien(v.precio) : mal(["La plancha ya no está disponible."]);
    }
    case "laser-lote":
    case "laser-archivo": {
      const conf = l.configuracion;
      const comun = conf?.valores ?? {};
      const piezas = l.tipo === "laser-lote" ? piezasParaCotizar(conf?.piezas ?? [], comun, l.cantidad).piezas : piezasDeArchivo(comun, l.cantidad);
      if (!piezas?.length) return mal(["Faltan las medidas de las piezas."]);
      const r = await cortesApi.cotizar({ material: String(comun.material), espesor: Number(comun.espesor), color: String(comun.color), piezas });
      if (!r.ok) return mal([r.problema]);
      const unitario = r2(r.cotizacion.total / l.cantidad);
      return l.tipo === "laser-archivo" ? bien(unitario, "Diseño propio: requiere revisión técnica del archivo.") : bien(unitario);
    }
    case "estandar": {
      const a = await accesorioDeLinea(l);
      return a ? bien(a.precio) : mal(["Este accesorio ya no está disponible."]);
    }
    default:
      return mal(["Este producto aún no se vende en la tienda."]);
  }
}

/** Un diseño subido se cotiza por su caja envolvente y su contorno declarado. */
export function piezasDeArchivo(v: Record<string, unknown>, cantidad: number) {
  const ancho = Number(v.anchoMm), alto = Number(v.altoMm);
  if (!(ancho > 0 && alto > 0)) return null;
  const perimetro = Number(v.perimetroMm);
  const inicios = Number(v.inicios);
  return [
    {
      ancho: ancho / 10,
      alto: alto / 10,
      cantidad,
      ...(perimetro > 0 ? { perimetroMm: perimetro } : {}),
      ...(inicios >= 1 ? { inicios: Math.floor(inicios) } : {}),
    },
  ];
}

export const preciosApi: ServicioPrecios = {
  async revalidar(lineas) {
    return Promise.all(
      lineas.map((l) =>
        revalidarUna(l).catch(() => ({
          id: l.id,
          valida: false,
          precioUnitario: l.precioUnitario,
          precioAnterior: l.precioUnitario,
          requiereRevision: true,
          problemas: ["No pudimos confirmar el precio ahora. Intenta en unos minutos."],
        })),
      ),
    );
  },
};
