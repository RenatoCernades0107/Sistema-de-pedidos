import { describe, expect, it } from "vitest";
import {
  componentesEnvio,
  componentesPlantilla,
  desdeRecientes,
  filtrarElegibles,
  filtrarPorSegmento,
  nombreParaSaludo,
  resumenDeEstados,
  validarPlantilla,
} from "./campanas";
import { PIE_BAJA, PLANTILLAS_SUGERIDAS } from "./tipos";

describe("validarPlantilla", () => {
  const base = { nombre: "liquidacion_pc", cuerpo: "Hola {{nombre}}", headerTipo: "NONE" as const };

  it("las sugeridas pasan (con su archivo)", () => {
    for (const p of PLANTILLAS_SUGERIDAS) expect(validarPlantilla({ ...p, mediaPath: "x/y.mp4" }).ok).toBe(true);
  });

  it("rechaza nombre inválido, sin {{nombre}}, largo, o sin archivo de cabecera", () => {
    expect(validarPlantilla({ ...base, nombre: "Liquidación PC" }).ok).toBe(false);
    expect(validarPlantilla({ ...base, cuerpo: "Hola" }).ok).toBe(false);
    expect(validarPlantilla({ ...base, cuerpo: `{{nombre}} ${"a".repeat(1024)}` }).ok).toBe(false);
    expect(validarPlantilla({ ...base, headerTipo: "VIDEO" }).ok).toBe(false);
  });

  it("sin cabecera descarta el archivo", () => {
    const r = validarPlantilla({ ...base, mediaPath: "algo.png", pie: "  " });
    expect(r).toEqual({ ok: true, data: { ...base, pie: null, mediaPath: null } });
  });
});

describe("componentes", () => {
  it("de la plantilla: cabecera con handle, cuerpo con ejemplo nombrado y pie", () => {
    expect(componentesPlantilla({ cuerpo: "Hola {{nombre}}", pie: PIE_BAJA, headerTipo: "VIDEO" }, "4::abc")).toEqual([
      { type: "HEADER", format: "VIDEO", example: { header_handle: ["4::abc"] } },
      { type: "BODY", text: "Hola {{nombre}}", example: { body_text_named_params: [{ param_name: "nombre", example: "Juan" }] } },
      { type: "FOOTER", text: PIE_BAJA },
    ]);
    expect(componentesPlantilla({ cuerpo: "Hola {{nombre}}", pie: null, headerTipo: "NONE" }, null)).toHaveLength(1);
  });

  it("del envío: video/imagen por enlace y el nombre como parámetro", () => {
    expect(componentesEnvio("VIDEO", "JUAN PÉREZ", "https://x/v.mp4")).toEqual([
      { type: "header", parameters: [{ type: "video", video: { link: "https://x/v.mp4" } }] },
      { type: "body", parameters: [{ type: "text", parameter_name: "nombre", text: "Juan" }] },
    ]);
    expect(componentesEnvio("IMAGE", "ana", "https://x/i.jpg")[0]).toEqual({
      type: "header",
      parameters: [{ type: "image", image: { link: "https://x/i.jpg" } }],
    });
    expect(componentesEnvio("NONE", "", null)).toEqual([
      { type: "body", parameters: [{ type: "text", parameter_name: "nombre", text: "cliente" }] },
    ]);
    expect(() => componentesEnvio("VIDEO", "Ana", null)).toThrow();
  });

  it("nombre para saludar", () => {
    expect(nombreParaSaludo("  maría   lópez ")).toBe("María");
    expect(nombreParaSaludo("20601234567 SAC")).toBe("cliente");
    expect(nombreParaSaludo(null)).toBe("cliente");
  });
});

describe("filtrarElegibles", () => {
  const c = (id: string, telefono: string | null, noContactar = false) => ({ id, telefono, noContactar });

  it("cuenta cada contacto en una sola categoría y no repite teléfonos", () => {
    const { elegibles, conteo } = filtrarElegibles(
      [c("1", "519"), c("2", null), c("3", "518", true), c("4", "517"), c("5", "516"), c("6", "519"), c("7", " ")],
      { contactos: ["4"], telefonos: ["516"] },
    );
    expect(elegibles.map((e) => e.id)).toEqual(["1"]);
    expect(conteo).toEqual({ elegibles: 1, sinTelefono: 2, noContactar: 1, recientes: 2, sinConfirmar: 0 });
  });

  it("sin recientes, todos los que tienen teléfono", () => {
    expect(filtrarElegibles([c("1", "519"), c("2", "518")]).conteo.elegibles).toBe(2);
  });

  it("los recientes son de los últimos 7 días", () => {
    expect(desdeRecientes(new Date("2026-12-08T00:00:00Z"))).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("resumenDeEstados", () => {
  it("cuenta por estado e ignora los desconocidos en el detalle", () => {
    expect(resumenDeEstados(["enviado", "enviado", "leido", "fallo", "raro"])).toEqual({
      pendiente: 0,
      enviado: 2,
      entregado: 0,
      leido: 1,
      respondio: 0,
      fallo: 1,
      total: 5,
    });
  });
});

describe("filtrarPorSegmento", () => {
  const c = (id: string, segmento: string | null, clasificacionEstado: string) => ({ id, segmento, clasificacionEstado });
  const todos = [
    c("1", "publicidad_letreros", "confirmado"),
    c("2", "publicidad_letreros", "sugerido"),
    c("3", "embalaje_industria", "confirmado"),
    c("4", null, "sin_analizar"),
    c("5", "embalaje_industria", "sugerido"),
  ];

  it("sin segmentos no filtra", () => {
    expect(filtrarPorSegmento(todos, [])).toEqual({ dentro: todos, sinConfirmar: 0 });
  });

  it("solo entran los confirmados del segmento; cuenta los que faltan revisar", () => {
    const r = filtrarPorSegmento(todos, ["publicidad_letreros"]);
    expect(r.dentro.map((x) => x.id)).toEqual(["1"]);
    // El sugerido del mismo segmento y el que nadie analizó.
    expect(r.sinConfirmar).toBe(2);
  });

  it("varios segmentos a la vez", () => {
    expect(filtrarPorSegmento(todos, ["publicidad_letreros", "embalaje_industria"]).dentro.map((x) => x.id)).toEqual(["1", "3"]);
  });
});
