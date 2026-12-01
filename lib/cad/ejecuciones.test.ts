import { describe, expect, it } from "vitest";
import type { MensajeLlm } from "@/lib/llm/inferhub";
import { IMAGENES_CONSERVADAS, SEGUNDOS_LATIDO_VIEJO, deEjecucion, hayQueRetomar, recortarImagenes } from "./ejecuciones";
import { leerPregunta } from "./pregunta";

describe("hayQueRetomar", () => {
  const ahora = Date.parse("2026-11-29T12:00:00Z");
  const hace = (s: number) => new Date(ahora - s * 1000).toISOString();

  it("retoma las pausadas", () => {
    expect(hayQueRetomar({ estado: "pausada", latidoEn: hace(1) }, ahora)).toBe(true);
  });
  it("retoma las que corren sin latido hace rato, no las vivas", () => {
    expect(hayQueRetomar({ estado: "corriendo", latidoEn: hace(SEGUNDOS_LATIDO_VIEJO + 1) }, ahora)).toBe(true);
    expect(hayQueRetomar({ estado: "corriendo", latidoEn: hace(10) }, ahora)).toBe(false);
  });
  it("no toca las que esperan respuesta ni las terminadas", () => {
    expect(hayQueRetomar({ estado: "esperando_respuesta", latidoEn: hace(9999) }, ahora)).toBe(false);
    expect(hayQueRetomar({ estado: "completada", latidoEn: hace(9999) }, ahora)).toBe(false);
  });
});

describe("leerPregunta", () => {
  it("lee la pregunta con sus opciones", () => {
    expect(
      leerPregunta({ pregunta: "¿Qué espesor?", opciones: [{ etiqueta: "3 mm (recomendado)" }, { etiqueta: "5 mm", descripcion: "Más rígido" }] }),
    ).toEqual({
      pregunta: "¿Qué espesor?",
      opciones: [{ etiqueta: "3 mm (recomendado)" }, { etiqueta: "5 mm", descripcion: "Más rígido" }],
      multiple: false,
    });
  });
  it("rechaza lo que no se entiende", () => {
    expect(leerPregunta({ pregunta: "", opciones: [] })).toBeNull();
    expect(leerPregunta(null)).toBeNull();
  });
});

describe("deEjecucion", () => {
  it("un estado desconocido se lee como error y la pregunta se valida", () => {
    const e = deEjecucion({
      id: "x",
      diseno_id: "d",
      proyecto_id: null,
      estado: "raro",
      pregunta: { pregunta: "¿Sí?", opciones: [{ etiqueta: "Sí" }, { etiqueta: "No" }] },
      resumen: null,
      error: null,
      latido_en: "2026-11-29T12:00:00Z",
      creado_en: "2026-11-29T12:00:00Z",
      actualizado_en: "2026-11-29T12:00:00Z",
    });
    expect(e.estado).toBe("error");
    expect(e.pregunta?.opciones).toHaveLength(2);
  });
});

describe("recortarImagenes", () => {
  const herramienta = (id: string, imagenes?: string[]): MensajeLlm => ({
    rol: "herramienta",
    idLlamada: id,
    contenido: "{}",
    ...(imagenes ? { imagenes } : {}),
  });

  it("conserva las imágenes de los últimos resultados que las traen y quita las de antes", () => {
    const turno: MensajeLlm[] = [
      herramienta("a", ["img-a"]),
      { rol: "asistente", contenido: "" },
      herramienta("b", ["img-b"]),
      herramienta("c"),
      herramienta("d", ["img-d1", "img-d2"]),
    ];
    const r = recortarImagenes(turno);
    expect(IMAGENES_CONSERVADAS).toBe(2);
    const imagenes = (m: MensajeLlm) => (m.rol === "herramienta" ? m.imagenes : undefined);
    expect(imagenes(r[0])).toBeUndefined();
    expect(r[0].rol === "herramienta" && r[0].contenido).toContain("ya no se conservan");
    expect(imagenes(r[2])).toEqual(["img-b"]);
    expect(imagenes(r[4])).toEqual(["img-d1", "img-d2"]);
    expect(r[3]).toBe(turno[3]);
    // No toca el original.
    expect(imagenes(turno[0])).toEqual(["img-a"]);
  });
});
