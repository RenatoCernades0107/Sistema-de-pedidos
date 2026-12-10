import { describe, expect, it } from "vitest";
import { MAX_INICIOS, medidasDeArchivo, piezasDeArchivo } from "./cotizar";

describe("pieza de un diseño subido", () => {
  it("el navegador y el servidor cotizan con las mismas cifras redondeadas", () => {
    const guardadas = medidasDeArchivo({ ancho: 123.46, alto: 80.04, perimetro: 569.6, contornos: 6 });
    expect(guardadas).toEqual({ anchoMm: 123.5, altoMm: 80, perimetroMm: 570, inicios: 6 });
    // Lo que se guarda en la línea del carrito (y revalida el servidor) da la misma pieza.
    const json = JSON.parse(JSON.stringify(guardadas)) as Record<string, unknown>;
    expect(piezasDeArchivo(json, 10)).toEqual(piezasDeArchivo(guardadas, 10));
    expect(piezasDeArchivo(guardadas, 10)).toEqual([{ ancho: 12.35, alto: 8, cantidad: 10, perimetroMm: 570, inicios: 6 }]);
  });

  it("respeta los límites de la API del sistema (inicios ≤ 500)", () => {
    const g = medidasDeArchivo({ ancho: 600, alto: 400, perimetro: 50_000, contornos: 1200 });
    expect(g.inicios).toBe(MAX_INICIOS);
    expect(piezasDeArchivo({ ...g, inicios: 1200 }, 1)![0].inicios).toBe(MAX_INICIOS);
  });

  it("sin medidas no hay pieza", () => {
    expect(piezasDeArchivo({ anchoMm: 0, altoMm: 10 }, 1)).toBeNull();
  });
});
