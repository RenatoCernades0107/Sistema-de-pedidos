/** Plantilla: porta afiche (sobremesa en L, en T o de pared con separadores). */

import type { Valores } from "@/lib/dominio/tipos";
import type { Geometria, Pieza, Plantilla } from "../tipos";
import { paramCantidad, paramColor, paramEspesor, paramMaterial, resumenMaterial } from "./comunes";

const n = (v: Valores, k: string) => Number(v[k]);

const FORMATOS: Record<string, [number, number]> = {
  A6: [105, 148],
  A5: [148, 210],
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
};

/** Medidas del afiche (ancho, alto) según formato y orientación. */
export function medidasAfiche(v: Valores): [number, number] {
  const [a, b] = v.formato === "personalizado" ? [n(v, "ancho"), n(v, "alto")] : FORMATOS[String(v.formato)] ?? FORMATOS.A4;
  if (v.formato === "personalizado") return [a, b];
  return v.orientacion === "horizontal" ? [b, a] : [a, b];
}

export const portaAfiche: Plantilla = {
  id: "porta-afiche",
  version: "1.0.0-demo",
  nombre: "Porta afiche a medida",
  descripcion: "Porta afiches de sobremesa o de pared para formatos estándar o medidas especiales.",
  ilustracion: "porta-afiche",
  proceso: "fabricacion",
  plazoDias: 2,
  grupos: [
    { id: "modelo", etiqueta: "Modelo" },
    { id: "medidas", etiqueta: "Formato del afiche" },
    { id: "material", etiqueta: "Material" },
    { id: "pedido", etiqueta: "Cantidad" },
  ],
  parametros: [
    {
      id: "modelo", tipo: "opcion", etiqueta: "Modelo", grupo: "modelo", presentacion: "tarjetas", porDefecto: "l",
      opciones: [
        { valor: "l", etiqueta: "Sobremesa en L", descripcion: "Inclinado, apoyado en mesa", icono: "porta-afiche" },
        { valor: "t", etiqueta: "Sobremesa en T", descripcion: "Doble cara con base", icono: "porta-afiche" },
        { valor: "pared", etiqueta: "De pared", descripcion: "Con separadores metálicos", icono: "letrero" },
      ],
    },
    {
      id: "formato", tipo: "opcion", etiqueta: "Formato", grupo: "medidas", presentacion: "chips", porDefecto: "A4",
      opciones: [...Object.keys(FORMATOS).map((k) => ({ valor: k, etiqueta: k })), { valor: "personalizado", etiqueta: "Personalizado" }],
    },
    {
      id: "orientacion", tipo: "opcion", etiqueta: "Orientación", grupo: "medidas", presentacion: "chips", porDefecto: "vertical",
      visibleSi: (v) => v.formato !== "personalizado",
      opciones: [{ valor: "vertical", etiqueta: "Vertical" }, { valor: "horizontal", etiqueta: "Horizontal" }],
    },
    { id: "ancho", tipo: "numero", etiqueta: "Ancho del afiche", grupo: "medidas", unidad: "mm", min: 80, max: 700, paso: 1, porDefecto: 200, visibleSi: (v) => v.formato === "personalizado" },
    { id: "alto", tipo: "numero", etiqueta: "Alto del afiche", grupo: "medidas", unidad: "mm", min: 80, max: 1000, paso: 1, porDefecto: 280, visibleSi: (v) => v.formato === "personalizado" },
    paramMaterial((m) => m.familia === "acrilico"),
    paramEspesor({ porDefecto: 3, permitidos: (m) => m.espesores.filter((e) => e <= 6) }),
    paramColor(),
    paramCantidad(500),
  ],
  restricciones: [
    (v, ctx) => {
      const c = ctx.materiales.find((m) => m.id === v.material)?.colores.find((x) => x.id === v.color);
      return c && c.acabado === "opaco" ? { nivel: "aviso", parametroId: "color", mensaje: "Con un color opaco el afiche solo se verá por una cara si el frente también es opaco: el frente se fabrica transparente." } : null;
    },
    (v) => (v.modelo === "l" && medidasAfiche(v)[1] > 600 ? { nivel: "error", mensaje: "El modelo en L es para afiches de hasta 60 cm de alto. Elige el modelo de pared." } : null),
    (v) => (n(v, "cantidad") > 200 ? { nivel: "revision", mensaje: "Para más de 200 unidades preparamos una cotización." } : null),
  ],
  resumen: (v, ctx) => {
    const [w, h] = medidasAfiche(v);
    const modelo = { l: "Sobremesa en L", t: "Sobremesa en T", pared: "De pared" }[String(v.modelo)];
    return [`${modelo} · ${v.formato === "personalizado" ? "" : `${v.formato} `}${w} × ${h} mm`, resumenMaterial(v, ctx)];
  },
  geometria: (v): Geometria => {
    const [w, h] = medidasAfiche(v);
    const t = n(v, "espesor");
    const piezas: Pieza[] = [];
    if (v.modelo === "pared") {
      const W = w + 40, H = h + 40;
      piezas.push({ id: "fondo", nombre: "Placa posterior", dims: [W, H, t], posicion: [0, H / 2, 0], explosion: [0, 0, -1], rol: "estructura", dePlancha: true });
      piezas.push({ id: "frente", nombre: "Placa frontal", dims: [W, H, t], posicion: [0, H / 2, t + 8], explosion: [0, 0, 1.5], rol: "tapa", dePlancha: true, acabado: "transparente", color: "#e4f3f8" });
      piezas.push({ id: "afiche", nombre: "Afiche (referencia)", dims: [w, h, 0.5], posicion: [0, H / 2, t / 2 + 3], explosion: [0, 0, 0.6], color: "#1f15c4", acabado: "opaco", rol: "accesorio", dePlancha: false });
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        piezas.push({ id: `sep-${sx}-${sy}`, nombre: "Separador", dims: [14, 14, 25], posicion: [sx * (W / 2 - 14), H / 2 + sy * (H / 2 - 14), 6], explosion: [0, 0, 2.2], color: "#b9bec4", acabado: "metal", rol: "accesorio", dePlancha: false });
      return {
        piezas,
        cotas: [
          { desde: [-W / 2, 0, t + 8], hasta: [W / 2, 0, t + 8], desplazamiento: [0, -30, 0], etiqueta: `${W} mm` },
          { desde: [W / 2, 0, t + 8], hasta: [W / 2, H, t + 8], desplazamiento: [30, 0, 0], etiqueta: `${H} mm` },
        ],
      };
    }
    const W = w + 10, H = h + 15;
    const pie = Math.max(70, Math.round(h * 0.3));
    if (v.modelo === "l") {
      piezas.push({ id: "respaldo", nombre: "Respaldo", dims: [W, H, t], posicion: [0, H / 2 + t, -pie / 2 + t / 2], explosion: [0, 0, -1], rol: "estructura", dePlancha: true });
      piezas.push({ id: "pie", nombre: "Pie", dims: [W, t, pie], posicion: [0, t / 2, 0], explosion: [0, -1, 0], rol: "estructura", dePlancha: true });
      piezas.push({ id: "bolsillo", nombre: "Frente / bolsillo", dims: [W, H - 10, t], posicion: [0, (H - 10) / 2 + t, -pie / 2 + t * 2 + 3], explosion: [0, 0, 1.2], rol: "tapa", dePlancha: true, acabado: "transparente", color: "#e4f3f8" });
      piezas.push({ id: "afiche", nombre: "Afiche (referencia)", dims: [w, h, 0.5], posicion: [0, h / 2 + t + 4, -pie / 2 + t + 1.5], explosion: [0, 0, 0.4], color: "#1f15c4", acabado: "opaco", rol: "accesorio", dePlancha: false });
    } else {
      piezas.push({ id: "base", nombre: "Base", dims: [W, t * 2, 90], posicion: [0, t, 0], explosion: [0, -1, 0], rol: "base", dePlancha: true });
      piezas.push({ id: "cara-a", nombre: "Cara A", dims: [W, H, t], posicion: [0, H / 2 + 2 * t, -t], explosion: [0, 0, -1], rol: "estructura", dePlancha: true, acabado: "transparente", color: "#e4f3f8" });
      piezas.push({ id: "cara-b", nombre: "Cara B", dims: [W, H, t], posicion: [0, H / 2 + 2 * t, t], explosion: [0, 0, 1], rol: "estructura", dePlancha: true, acabado: "transparente", color: "#e4f3f8" });
      piezas.push({ id: "afiche", nombre: "Afiche (referencia)", dims: [w, h, 0.5], posicion: [0, h / 2 + 2 * t + 5, 0], explosion: [0, 0.3, 0], color: "#1f15c4", acabado: "opaco", rol: "accesorio", dePlancha: false });
    }
    return {
      piezas,
      cotas: [
        { desde: [-W / 2, 0, pie / 2], hasta: [W / 2, 0, pie / 2], desplazamiento: [0, 0, 40], etiqueta: `${W} mm` },
        { desde: [W / 2, 0, 0], hasta: [W / 2, H + t, 0], desplazamiento: [40, 0, 0], etiqueta: `${H} mm` },
      ],
    };
  },
};
