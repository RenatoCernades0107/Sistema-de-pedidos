import { describe, expect, it } from "vitest";
import { MATERIALES } from "@/lib/servicios/mock/datos/materiales";
import { aConfiguracion, normalizar, opcionesDe, validar, validarEstricto, valoresIniciales } from "./motor";
import { cajaAcrilico } from "./plantillas/caja-acrilico";
import { piezaLaser } from "./plantillas/pieza-laser";
import { PLANTILLAS } from "./plantillas";

const ctx = { materiales: MATERIALES };

describe("motor de configuración", () => {
  it("todas las plantillas arrancan con valores válidos", () => {
    for (const p of Object.values(PLANTILLAS)) {
      const v = valoresIniciales(p, ctx);
      expect(validar(p, v, ctx).filter((x) => x.nivel === "error"), p.id).toEqual([]);
      for (const preset of p.presets ?? []) {
        const vp = valoresIniciales(p, ctx, preset.valores);
        expect(validar(p, vp, ctx).filter((x) => x.nivel === "error"), `${p.id}/${preset.id}`).toEqual([]);
      }
    }
  });

  it("acota los números a sus límites", () => {
    const v = normalizar(cajaAcrilico, { ...valoresIniciales(cajaAcrilico, ctx), ancho: 5000, alto: -3 }, ctx);
    expect(v.ancho).toBe(1000);
    expect(v.alto).toBe(40);
  });

  it("el espesor sube si la caja crece (dependencia entre parámetros)", () => {
    const v0 = valoresIniciales(cajaAcrilico, ctx, { espesor: "2", ancho: 150, alto: 100, profundidad: 100 });
    expect(v0.espesor).toBe("2");
    const v1 = normalizar(cajaAcrilico, { ...v0, ancho: 700 }, ctx);
    expect(Number(v1.espesor)).toBeGreaterThanOrEqual(6);
  });

  it("el color cambia si no existe en el espesor elegido", () => {
    const v0 = valoresIniciales(cajaAcrilico, ctx, { espesor: "3", color: "rojo" });
    expect(v0.color).toBe("rojo");
    const v1 = normalizar(cajaAcrilico, { ...v0, espesor: "6" }, ctx);
    expect(v1.color).not.toBe("rojo");
  });

  it("el láser no ofrece materiales incompatibles", () => {
    const v = valoresIniciales(piezaLaser, ctx);
    const ops = opcionesDe(piezaLaser.parametros.find((p) => p.id === "material")!, v, ctx);
    expect(ops.find((o) => o.valor === "pvc-espumado")?.deshabilitada).toBeTruthy();
    expect(ops.find((o) => o.valor === "acrilico")?.deshabilitada).toBeFalsy();
    expect(normalizar(piezaLaser, { ...v, material: "pvc-espumado" }, ctx).material).toBe("acrilico");
  });

  it("detecta perforaciones fuera de la pieza", () => {
    const v = valoresIniciales(piezaLaser, ctx, { figura: "rectangulo", ancho: 40, alto: 30, perforaciones: true, patron: "esquinas-4", diametroPerforacion: 10, margenPerforacion: 4 });
    expect(validar(piezaLaser, v, ctx).some((p) => p.nivel === "error")).toBe(true);
  });

  it("la validación estricta rechaza valores manipulados", () => {
    const v = valoresIniciales(cajaAcrilico, ctx);
    const conf = aConfiguracion(cajaAcrilico, v, ctx, "x");
    expect(validarEstricto(cajaAcrilico, conf, ctx).ok).toBe(true);
    expect(validarEstricto(cajaAcrilico, { ...conf, valores: { ...conf.valores, ancho: 99999 } }, ctx).ok).toBe(false);
    expect(validarEstricto(cajaAcrilico, { ...conf, valores: { ...conf.valores, color: "inventado" } }, ctx).ok).toBe(false);
    expect(validarEstricto(cajaAcrilico, { ...conf, plantillaId: "otra" }, ctx).ok).toBe(false);
  });

  it("solo guarda los parámetros que aplican", () => {
    const v = valoresIniciales(cajaAcrilico, ctx, { modelo: "abierta" });
    const conf = aConfiguracion(cajaAcrilico, v, ctx, "x");
    expect(conf.valores.tapa).toBeUndefined();
    expect(conf.unidades).toBe("mm");
    expect(conf.schemaVersion).toBe(1);
  });
});
