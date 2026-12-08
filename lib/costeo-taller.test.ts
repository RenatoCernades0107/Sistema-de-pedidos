import { describe, expect, it } from "vitest";
import { costearLaser, costearLote, esquemaLaser, esquemaLote, tarifaLaserNeta, type Lote } from "./costeo-taller";

const lote: Lote = {
  tipo: "lote",
  nombre: "Caja",
  detalle: "",
  unidades: 10,
  planchas: [{ nombre: "Cristal", cantidad: 0.5, precio: 120 }],
  accesorios: [{ nombre: "Bisagra", cantidad: 2, precio: 3 }],
  minutosLaser: 20,
  tarifaLaser: 1.8,
  costoMinLaser: 1.1,
  costoMateriales: 75,
  preparacion: 10,
  doblado: 1,
  pegado: 2,
  montaje: 2,
  tarifaOperario: 30,
  encendido: 30,
  tarifaDoblador: 10,
  ml: 2,
  costoMl: 0.5,
  otros: 5,
  factor: 2.5,
  igv: 18,
};

describe("Costeo del taller", () => {
  it("aplica el factor solo a la transformación y el IGV una vez al lote", () => {
    expect(costearLote(esquemaLote.parse(lote))).toMatchObject({
      planchas: 60,
      accesorios: 60,
      laser: 36,
      manoObra: 30,
      transformacion: 50,
      neto: 281,
      total: 331.58,
      costo: 147,
    });
    expect(costearLote({ ...lote, factor: 3 }).neto).toBe(306);
  });
  it.each([[2, 0, 18], [1.8, 18, 18], [2, 18, 0], [0, 18, 18]])(
    "conserva el precio de corte con tarifa %s e IGV de servicio %s y de lote %s",
    (precio, igvServicio, igvLote) => {
      const tarifaLaser = tarifaLaserNeta({ costoPorMinuto: precio, igvPct: igvServicio }, igvLote);
      const actualizado = esquemaLote.parse({ ...lote, tarifaLaser, igv: igvLote });
      expect(costearLote(actualizado).laser * (1 + igvLote / 100)).toBeCloseTo(
        lote.minutosLaser * precio * (1 + igvServicio / 100),
      );
    },
  );
  it("puede cotizar sin conocer aún el costo interno", () => {
    expect(costearLote({ ...lote, costoMinLaser: null }).costo).toBeNull();
    expect(costearLote({ ...lote, minutosLaser: 0, costoMinLaser: null }).costo).toBe(125);
  });
  it("evita factores fuera de rango, unidades fraccionarias y operaciones sin tarifa", () => {
    for (const cambio of [{ factor: 3.1 }, { unidades: 1.5 }, { tarifaOperario: 0 }, { costoMl: 0 }]) {
      expect(esquemaLote.safeParse({ ...lote, ...cambio }).success).toBe(false);
    }
  });
  it("prorratea el costo mensual entre los minutos vendidos", () => {
    const mes = esquemaLaser.parse({
      tipo: "laser",
      mes: "2026-12",
      minutosVendidos: 1200,
      ingreso: 2280,
      minutosOperario: 1800,
      horasProductivas: 150,
      costoLaboral: 3000,
      kwh: 200,
      precioKwh: 1,
      mantenimiento: 200,
      consumibles: 200,
      desgaste: 600,
    });
    expect(costearLaser(mes)).toMatchObject({
      manoObra: 600,
      energia: 200,
      total: 1800,
      porMinuto: 1.5,
      ventaMinuto: 1.9,
    });
    expect(esquemaLaser.safeParse({ ...mes, minutosVendidos: 0 }).success).toBe(false);
  });
});
