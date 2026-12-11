import type { Producto } from "@/lib/dominio/tipos";
import type { FiltroProductos, ServicioCatalogo, ServicioMateriales } from "../tipos";
import { CATEGORIAS, PRODUCTOS } from "./datos/catalogo";
import { MATERIALES, VARIANTES_PLANCHA } from "./datos/materiales";

const normal = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Filtra y ordena una lista de productos (lo comparten el mock y la API). Puro. */
export function filtrarProductos(productos: Producto[], f: FiltroProductos = {}): Producto[] {
  let lista = productos.slice();
  if (f.categoria) lista = lista.filter((p) => p.categoriaId === f.categoria);
  if (f.tipo && f.tipo !== "todos") lista = lista.filter((p) => p.tipo === f.tipo);
  if (f.material) lista = lista.filter((p) => p.materialId === f.material || p.plantillaId);
  if (f.q?.trim()) {
    const palabras = normal(f.q).split(/\s+/).filter(Boolean);
    lista = lista.filter((p) => {
      const texto = normal([p.nombre, p.resumen, p.descripcion, p.categoriaId, ...p.caracteristicas, ...p.etiquetas].join(" "));
      return palabras.every((w) => texto.includes(w));
    });
  }
  switch (f.orden) {
    case "precio-asc":
      lista.sort((a, b) => a.precioDesde - b.precioDesde);
      break;
    case "precio-desc":
      lista.sort((a, b) => b.precioDesde - a.precioDesde);
      break;
    case "nombre":
      lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      break;
    default:
      // Relevancia: personalizables primero (son el diferencial), luego destacados.
      lista.sort(
        (a, b) =>
          Number(b.tipo === "personalizable") - Number(a.tipo === "personalizable") ||
          Number(!!b.destacado) - Number(!!a.destacado),
      );
  }
  return lista;
}

export const catalogoMock: ServicioCatalogo = {
  async categorias() {
    return CATEGORIAS;
  },
  async categoria(slug) {
    return CATEGORIAS.find((c) => c.slug === slug) ?? null;
  },
  async productos(f = {}) {
    return filtrarProductos(PRODUCTOS, f);
  },
  async producto(slug) {
    return PRODUCTOS.find((p) => p.slug === slug) ?? null;
  },
  async productoPorId(id) {
    return PRODUCTOS.find((p) => p.id === id) ?? null;
  },
  async destacados() {
    return PRODUCTOS.filter((p) => p.destacado);
  },
};

export const materialesMock: ServicioMateriales = {
  async materiales() {
    return MATERIALES;
  },
  async material(id) {
    return MATERIALES.find((m) => m.id === id) ?? null;
  },
  async variantesPlancha(materialId) {
    return VARIANTES_PLANCHA.filter((v) => v.materialId === materialId);
  },
};
