import { describe, expect, it } from "vitest";
import { CONFIG_CORTES_DEFECTO } from "./config";
import { tiempoLaser } from "./laser";

const laser = CONFIG_CORTES_DEFECTO.laser;

describe("tiempoLaser con el contorno real", () => {
  it("sin perímetro ni inicios es exactamente como antes (rectángulo, un inicio)", () => {
    const antes = tiempoLaser([{ ancho: 20, alto: 10, cantidad: 3 }], 3, laser);
    const explicito = tiempoLaser([{ ancho: 20, alto: 10, cantidad: 3, perimetroMm: 600, inicios: 1 }], 3, laser);
    expect(explicito.segundos).toBeCloseTo(antes.segundos, 9);
    expect(explicito.costo).toBeCloseTo(antes.costo, 9);
  });

  it("un círculo cuesta menos que su cuadrado envolvente", () => {
    const cuadrado = tiempoLaser([{ ancho: 15, alto: 15, cantidad: 5 }], 3, laser);
    const circulo = tiempoLaser([{ ancho: 15, alto: 15, cantidad: 5, perimetroMm: Math.PI * 150 }], 3, laser);
    expect(circulo.segundos).toBeLessThan(cuadrado.segundos);
  });

  it("cada perforación suma un inicio de corte", () => {
    const una = tiempoLaser([{ ancho: 30, alto: 20, cantidad: 1, perimetroMm: 1000 }], 3, laser);
    const cinco = tiempoLaser([{ ancho: 30, alto: 20, cantidad: 1, perimetroMm: 1000, inicios: 5 }], 3, laser);
    expect(cinco.segundos).toBeGreaterThan(una.segundos);
  });

  it("valores no válidos caen al rectángulo y a un inicio", () => {
    const base = tiempoLaser([{ ancho: 20, alto: 10, cantidad: 1 }], 3, laser);
    const raro = tiempoLaser([{ ancho: 20, alto: 10, cantidad: 1, perimetroMm: -5, inicios: 0 }], 3, laser);
    expect(raro.segundos).toBeCloseTo(base.segundos, 9);
  });
});
