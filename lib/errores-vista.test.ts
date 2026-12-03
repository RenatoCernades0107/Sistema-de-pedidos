import { describe, expect, it } from "vitest";
import { leerErrorDeVista } from "./errores-vista";

describe("leerErrorDeVista", () => {
  it("deja solo los campos conocidos y los recorta", () => {
    expect(leerErrorDeVista({ mensaje: "x".repeat(900), ruta: "/disenos", otro: "no", digest: 5 })).toEqual({
      mensaje: "x".repeat(500),
      ruta: "/disenos",
    });
  });

  it("sin nombre, mensaje ni digest no hay nada que anotar", () => {
    for (const cuerpo of [null, "texto", {}, { ruta: "/" }]) expect(leerErrorDeVista(cuerpo)).toBeNull();
  });
});
