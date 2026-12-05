import { z } from "zod";
import type { EleccionPlancha, FijasCorte, Modalidad, PiezaPedida } from "./cortes/calcular";
import { esquemaDibujo } from "./cortes/figuras";
import { esquemaFijas } from "./cortes/guardado";
import { filaDePieza, type FilaPieza } from "./cortes/filas-piezas";
import type { LugarCorte } from "./cortes/guardado";
import type { Accesorio } from "./terminados/calcular";
import type { ParametrosCad } from "./cad/tipos";

/**
 * El editor de corte a medida o de producto terminado que quedó abierto a
 * medias dentro de "Nuevo pedido" o "Nueva cotización".
 *
 * Viaja dentro del borrador del formulario, aunque el editor esté cerrado.
 * Al agregar, actualizar o eliminar la línea pendiente, se quita el borrador.
 *
 * Es lo de pantalla, sin validar: al agregar la línea, el editor calcula todo
 * de nuevo y el servidor lo vuelve a validar al crear.
 */

/** Una fila de piezas tal como se escribe. */
/** Una fila del editor de corte, tal como se escribió (con su figura, si no es rectángulo). */
export type FilaPiezaBorrador = FilaPieza;

export interface BorradorCorte {
  tipo: "corte";
  /** La línea que se estaba editando; `null`: un corte nuevo. */
  clave: string | null;
  grupoId: string | null;
  modalidad: Modalidad;
  /** Dónde se corta a mano (el láser va siempre al taller). */
  lugar: LugarCorte;
  filas: FilaPiezaBorrador[];
  eleccion: EleccionPlancha | null;
  permitidos: string[] | null;
  ignorarStock: boolean;
  /** Las piezas movidas a mano en el plano. Los borradores de antes no lo traen. */
  fijas?: FijasCorte | null;
}

/** El formulario de producto terminado de siempre (líneas sin diseño CAD). */
export interface BorradorTerminado {
  tipo: "terminado";
  clave: string | null;
  estandar: boolean;
  tipoCodigo: string | null;
  productoCodigo: string | null;
  nombre: string;
  medidaId: string | null;
  medidas: Record<string, string>;
  grupoId: string | null;
  opciones: number[];
  texto: string;
  notas: string;
  areaManual: string;
  accesorios: Accesorio[];
  cantidad: string;
  precio: string;
  reservar: boolean;
  eleccion: EleccionPlancha | null;
}

/**
 * El diseñador CAD de un producto terminado. El diseño en sí (modelo, medidas,
 * material, chat) ya se guarda solo en `disenos`: aquí va cuál era y el pie.
 */
export interface BorradorDiseno {
  tipo: "diseno";
  disenoId: string;
  /** Si el diseño se creó para esta línea, se le pone nombre al agregarla. */
  nuevo: boolean;
  clave: string | null;
  productoCodigo: string | null;
  cantidad: string;
  precio: string;
  modo?: "catalogo" | "chat" | "plantilla";
  mensaje?: string;
  modelo?: { plantilla: string; parametros: ParametrosCad };
  campos?: BorradorCamposCad;
}

export interface BorradorCamposCad {
  plantilla: string;
  valores: Record<string, string | boolean>;
}

export type EditorEnCurso = BorradorCorte | BorradorTerminado | BorradorDiseno;

/* ── Validación ──────────────────────────────────────────────────────────── */

const texto = (max: number) => z.string().max(max);
const codigo = texto(100).nullable();
const eleccion = z.object({ tipo: z.enum(["formato", "sobrante"]), codigo: texto(100) }).nullable();

const esquemaCorte = z.object({
  tipo: z.literal("corte"),
  clave: codigo,
  grupoId: texto(60).nullable(),
  modalidad: z.enum(["laser", "manual"]),
  lugar: z.enum(["taller", "tienda"]),
  filas: z
    .array(
      z.object({
        ancho: texto(40),
        alto: texto(40),
        cantidad: texto(40),
        figura: z.enum(["rectangulo", "cuadrado", "circulo", "ovalo", "triangulo", "poligono", "anillo", "archivo"]).optional(),
        dibujo: esquemaDibujo.optional(),
        proporcional: z.boolean().optional(),
        unidad: z.enum(["mm", "cm", "in"]).optional(),
        unidadDeclarada: z.boolean().optional(),
        avisos: z.array(texto(300)).max(10).optional(),
        tipoTriangulo: z.enum(["isosceles", "rectangulo"]).optional(),
        lados: texto(40).optional(),
        radio: texto(40).optional(),
        perforar: z.boolean().optional(),
        patron: z
          .enum(["esquinas-4", "superior-2", "laterales-2", "centro-1", "vertices-3", "circulo-4", "circulo-6"])
          .optional(),
        diametroOrificio: texto(40).optional(),
        margenOrificio: texto(40).optional(),
      }),
    )
    .max(500),
  eleccion,
  permitidos: z.array(texto(100)).max(100).nullable(),
  ignorarStock: z.boolean(),
  fijas: esquemaFijas.nullable().optional().catch(null),
}) satisfies z.ZodType<BorradorCorte>;

const esquemaTerminado = z.object({
  tipo: z.literal("terminado"),
  clave: codigo,
  estandar: z.boolean(),
  tipoCodigo: codigo,
  productoCodigo: codigo,
  nombre: texto(300),
  medidaId: texto(100).nullable(),
  medidas: z.record(texto(20), texto(40)),
  grupoId: texto(60).nullable(),
  opciones: z.array(z.number().int()).max(200),
  texto: texto(5000),
  notas: texto(5000),
  areaManual: texto(40),
  accesorios: z
    .array(
      z.object({
        productoId: z.number().int(),
        codigo: texto(100).nullable(),
        nombre: texto(300),
        unidad: texto(60).nullable(),
        cantidad: z.number().finite(),
        precio: z.number().finite(),
      }),
    )
    .max(200),
  cantidad: texto(40),
  precio: texto(40),
  reservar: z.boolean(),
  eleccion,
}) satisfies z.ZodType<BorradorTerminado>;

const esquemaDiseno = z.object({
  tipo: z.literal("diseno"),
  disenoId: z.uuid(),
  nuevo: z.boolean(),
  clave: codigo,
  productoCodigo: codigo,
  cantidad: texto(40),
  precio: texto(40),
  modo: z.enum(["catalogo", "chat", "plantilla"]).optional(),
  mensaje: z.string().optional(),
  modelo: z.object({
    plantilla: texto(80),
    parametros: z.record(texto(80), z.union([z.number(), z.boolean(), z.string()])),
  }).optional(),
  campos: z.object({
    plantilla: texto(80),
    valores: z.record(texto(80), z.union([z.string(), z.boolean()])),
  }).optional(),
}) satisfies z.ZodType<BorradorDiseno>;

export const esquemaEditorEnCurso = z.discriminatedUnion("tipo", [esquemaCorte, esquemaTerminado, esquemaDiseno]);
export const esquemaEditoresPendientes = z.array(esquemaEditorEnCurso).max(502);

/* ── Lo que se ve en la lista ────────────────────────────────────────────── */

export type ClaseEnCurso = "corte" | "terminado";

/** Qué quedó a medio armar, para la lista de borradores. */
export const claseEnCurso = (e: EditorEnCurso | null | undefined): ClaseEnCurso | undefined =>
  !e ? undefined : e.tipo === "corte" ? "corte" : "terminado";

export function actualizarEditor(
  editores: EditorEnCurso[],
  clase: ClaseEnCurso,
  clave: string | null,
  borrador: EditorEnCurso | null,
): EditorEnCurso[] {
  const indice = editores.findIndex((editor) => claseEnCurso(editor) === clase && editor.clave === clave);
  if (!borrador) return indice === -1 ? editores : editores.filter((_, i) => i !== indice);
  const guardado = { ...borrador, clave };
  if (indice === -1) return [...editores, guardado];
  return editores.map((editor, i) => i === indice ? guardado : editor);
}

export const TEXTO_EN_CURSO: Record<ClaseEnCurso, string> = {
  corte: "un corte a medio armar",
  terminado: "un producto terminado a medio armar",
};

/* ── Del editor al borrador y de vuelta ──────────────────────────────────── */

/** Las filas con algo escrito: las vacías no cuentan como contenido. */
export const filasEscritas = (filas: FilaPiezaBorrador[]) => filas.filter((f) => f.ancho || f.alto || f.cantidad);

/** Cómo arranca el editor de corte: el borrador manda; si no, la línea que se edita; si no, vacío. */
export function estadoInicialCorte(
  inicial: {
    grupoId: string;
    modalidad: Modalidad;
    lugar?: LugarCorte | null;
    piezas: Pick<PiezaPedida, "ancho" | "alto" | "cantidad" | "forma">[];
    eleccion?: EleccionPlancha | null;
    formatosPermitidos?: string[] | null;
    fijas?: FijasCorte | null;
  } | null,
  borrador: BorradorCorte | null = null,
): Omit<BorradorCorte, "tipo" | "clave"> {
  if (borrador) {
    const { grupoId, modalidad, lugar, filas, eleccion, permitidos, ignorarStock, fijas } = borrador;
    return {
      grupoId,
      modalidad,
      lugar,
      filas: filas.length > 0 ? filas : [{ ancho: "", alto: "", cantidad: "" }],
      eleccion,
      permitidos,
      ignorarStock,
      ...(fijas ? { fijas } : {}),
    };
  }
  return {
    grupoId: inicial?.grupoId ?? null,
    modalidad: inicial?.modalidad ?? "laser",
    lugar: inicial?.lugar ?? "tienda",
    filas: inicial
      ? inicial.piezas.map(filaDePieza)
      : [{ ancho: "", alto: "", cantidad: "" }],
    eleccion: inicial?.eleccion ?? null,
    permitidos: inicial?.formatosPermitidos ?? null,
    ignorarStock: false,
    ...(inicial?.fijas?.piezas.length ? { fijas: inicial.fijas } : {}),
  };
}

/**
 * ¿El corte en pantalla difiere de cómo abrió el editor (la línea o vacío)?
 * Si difiere, se guarda como borrador.
 */
export function corteCambiado(
  actual: Omit<BorradorCorte, "tipo" | "clave">,
  alAbrir: Omit<BorradorCorte, "tipo" | "clave">,
): boolean {
  return (
    actual.grupoId !== alAbrir.grupoId ||
    actual.modalidad !== alAbrir.modalidad ||
    actual.lugar !== alAbrir.lugar ||
    JSON.stringify(actual.eleccion) !== JSON.stringify(alAbrir.eleccion) ||
    JSON.stringify(actual.permitidos) !== JSON.stringify(alAbrir.permitidos) ||
    JSON.stringify(actual.fijas ?? null) !== JSON.stringify(alAbrir.fijas ?? null) ||
    JSON.stringify(filasConConfiguracion(actual.filas)) !== JSON.stringify(filasConConfiguracion(alAbrir.filas))
  );
}

function filasConConfiguracion(filas: FilaPiezaBorrador[]) {
  return filas.filter((f) =>
    f.ancho || f.alto || f.cantidad || f.dibujo || (f.figura && f.figura !== "rectangulo") ||
    f.perforar || f.radio || f.diametroOrificio || f.margenOrificio || (f.unidad && f.unidad !== "cm"),
  );
}
