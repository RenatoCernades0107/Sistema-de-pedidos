import { describe, expect, it } from "vitest";
import { PROCESOS } from "./procesos";
import { PUESTOS } from "./puestos";
import { responsabilidadesDe } from "./consultas";
import { validarBiblioteca } from "./validar";
import type { Proceso } from "./tipos";

describe("biblioteca de procesos", () => {
  it("cumple todas las reglas", () => {
    expect(validarBiblioteca(PROCESOS, PUESTOS)).toEqual([]);
  });

  it("tiene los 14 procesos del mapa", () => {
    expect(PROCESOS.filter((p) => p.macro === "EST")).toHaveLength(4);
    expect(PROCESOS.filter((p) => p.macro === "OPR")).toHaveLength(5);
    expect(PROCESOS.filter((p) => p.macro === "APO")).toHaveLength(5);
  });

  it("las responsabilidades de un puesto salen del RACI", () => {
    const ventas = responsabilidadesDe("ATC-N2-01");
    expect(ventas.map((r) => r.subproceso.codigo)).toEqual(["OPR-03.01", "OPR-03.02", "OPR-03.03", "OPR-03.04"]);
  });

  it("detecta una actividad sin aprobador y un paso sin RACI", () => {
    const ventas = PROCESOS.find((p) => p.codigo === "OPR-03")!;
    const roto: Proceso = structuredClone(ventas);
    const sub = roto.detalle!.subprocesos[0];
    sub.raci = { "ATC-N2-01": "R" };
    const errores = validarBiblioteca([roto], PUESTOS);
    expect(errores).toContain("Subproceso OPR-03.01: tiene 0 A en el RACI; debe tener exactamente una");
    expect(errores.some((e) => e.includes("IMP-N4-01 hace el paso pero no está en el RACI"))).toBe(true);
  });

  it("detecta un código de puesto que no coincide con su área y nivel", () => {
    const mal = { ...PUESTOS[1], codigo: "ADF-N2-09" };
    const errores = validarBiblioteca([], [PUESTOS[0], mal]);
    expect(errores).toContain("Puesto ADF-N2-09: el código debe ser ADF-N4-NN");
  });
});
