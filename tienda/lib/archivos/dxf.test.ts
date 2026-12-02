import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analizarDxf } from "./dxf";

describe("lector DXF", () => {
  it("mide la placa de ejemplo", () => {
    const r = analizarDxf(readFileSync("public/ejemplos/placa-ventilacion.dxf", "utf8"));
    expect(r.ancho).toBeCloseTo(300);
    expect(r.alto).toBeCloseTo(200);
    expect(r.unidadSugerida).toBe("mm");
    // 1000 (placa) + 4·2π·3 + 200 (ranura) + π·25 (arco) + 50 (línea)
    expect(r.longitud).toBeCloseTo(1000 + 24 * Math.PI + 200 + 25 * Math.PI + 50, 0);
    expect(r.avisos.some((a) => a.includes("abierto"))).toBe(true);
  });
  it("rechaza un DXF sin entidades", () => {
    expect(() => analizarDxf("0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n")).toThrow();
  });
});
