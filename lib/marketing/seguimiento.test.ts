import { describe, expect, it } from "vitest";
import {
  armarTablero,
  etapaAutomatica,
  etapaEfectiva,
  resumenPorContacto,
  siguienteRecordatorio,
  validarMovimiento,
  validarPasos,
  type EnvioSeguimiento,
} from "./seguimiento";
import type { PasoCampana } from "./tipos";

const T0 = "2026-12-01T15:00:00.000Z";
const dias = (n: number) => new Date(new Date(T0).getTime() + n * 86_400_000);

const envio = (e: Partial<EnvioSeguimiento> = {}): EnvioSeguimiento => ({
  contactoId: "c1",
  paso: 1,
  estado: "entregado",
  error: null,
  enviadoEn: T0,
  actualizadoEn: T0,
  ...e,
});

const PASOS: PasoCampana[] = [
  { paso: 2, plantillaId: "p2", diasEspera: 4 },
  { paso: 3, plantillaId: "p3", diasEspera: 6 },
];

describe("validarPasos", () => {
  const aprobadas = new Set(["p2", "p3", "p4"]);

  it("numera desde 2 y valida días y plantillas", () => {
    expect(
      validarPasos(
        [
          { plantillaId: "p2", diasEspera: 4 },
          { plantillaId: "p3", diasEspera: 6 },
        ],
        { aprobadas },
      ),
    ).toEqual({ ok: true, data: PASOS });
    expect(validarPasos([], { aprobadas })).toEqual({ ok: true, data: [] });
    expect(validarPasos([{ plantillaId: "p2", diasEspera: 0 }], { aprobadas }).ok).toBe(false);
    expect(validarPasos([{ plantillaId: "p2", diasEspera: 2.5 }], { aprobadas }).ok).toBe(false);
    expect(validarPasos([{ plantillaId: "x", diasEspera: 3 }], { aprobadas }).ok).toBe(false);
    expect(validarPasos(Array(6).fill({ plantillaId: "p2", diasEspera: 1 }), { aprobadas }).ok).toBe(false);
  });

  it("no deja quitar ni cambiar la plantilla de un paso que ya se envió", () => {
    const conEnvios = new Map([[2, "p2"]]);
    expect(validarPasos([], { aprobadas, conEnvios }).ok).toBe(false);
    expect(validarPasos([{ plantillaId: "p4", diasEspera: 4 }], { aprobadas, conEnvios }).ok).toBe(false);
    // Sí sus días, y aunque la plantilla ya no esté aprobada.
    expect(validarPasos([{ plantillaId: "p2", diasEspera: 9 }], { aprobadas: new Set(), conEnvios }).ok).toBe(true);
  });
});

describe("etapas", () => {
  it("la automática sale de los envíos", () => {
    expect(etapaAutomatica([envio({ estado: "pendiente", enviadoEn: null })])).toBe("por_contactar");
    expect(etapaAutomatica([envio({ estado: "fallo", enviadoEn: null })])).toBe("por_contactar");
    expect(etapaAutomatica([envio({ estado: "leido" })])).toBe("contactado");
    expect(etapaAutomatica([envio(), envio({ paso: 2, estado: "respondio" })])).toBe("respondio");
  });

  it("lo manual del tramo de venta manda; entre automáticas gana la más avanzada", () => {
    expect(etapaEfectiva(null, "contactado")).toBe("contactado");
    expect(etapaEfectiva("cotizado", "respondio")).toBe("cotizado");
    expect(etapaEfectiva("contactado", "respondio")).toBe("respondio");
    expect(etapaEfectiva("respondio", "contactado")).toBe("respondio");
  });

  it("la baja lo pierde, salvo que ya esté en venta", () => {
    expect(etapaEfectiva(null, "respondio", true)).toBe("perdido");
    expect(etapaEfectiva("calificado", "respondio", true)).toBe("calificado");
  });
});

describe("siguienteRecordatorio", () => {
  it("le toca el paso siguiente a los días de espera del último enviado", () => {
    expect(siguienteRecordatorio([envio()], PASOS, "contactado", false)).toEqual({
      paso: 2,
      desde: dias(4).toISOString(),
    });
    const conDos = [envio(), envio({ paso: 2, enviadoEn: dias(4).toISOString() })];
    expect(siguienteRecordatorio(conDos, PASOS, "contactado", false)).toEqual({
      paso: 3,
      desde: dias(10).toISOString(),
    });
  });

  it("se corta si respondió, avanzó, pidió baja, ya está en cola, falló o no hay más pasos", () => {
    expect(siguienteRecordatorio([envio()], PASOS, "respondio", false)).toBeNull();
    expect(siguienteRecordatorio([envio()], PASOS, "calificado", false)).toBeNull();
    expect(siguienteRecordatorio([envio()], PASOS, "contactado", true)).toBeNull();
    expect(
      siguienteRecordatorio([envio(), envio({ paso: 2, estado: "pendiente", enviadoEn: null })], PASOS, "contactado", false),
    ).toBeNull();
    expect(
      siguienteRecordatorio([envio(), envio({ paso: 2, estado: "fallo", enviadoEn: null })], PASOS, "contactado", false),
    ).toBeNull();
    expect(siguienteRecordatorio([envio()], [], "contactado", false)).toBeNull();
    expect(siguienteRecordatorio([envio({ estado: "pendiente", enviadoEn: null })], PASOS, "contactado", false)).toBeNull();
  });
});

describe("armarTablero", () => {
  const contactos = [
    { id: "c1", nombre: "Ana", empresa: "Cajas SAC", telefono: "51900000001", noContactar: false },
    { id: "c2", nombre: "Beto", empresa: null, telefono: "51900000002", noContactar: false },
    { id: "c3", nombre: "Caro", empresa: null, telefono: "51900000003", noContactar: true },
    { id: "c4", nombre: "Sin envío", empresa: null, telefono: "51900000004", noContactar: false },
  ];
  const envios = [
    envio({ contactoId: "c1" }),
    envio({ contactoId: "c2", estado: "respondio" }),
    envio({ contactoId: "c3" }),
  ];

  it("arma una tarjeta por contacto con envíos y cuenta los listos", () => {
    const { tarjetas, listos } = armarTablero(
      {
        contactos,
        envios,
        seguimientos: [
          { contactoId: "c2", etapa: "cotizado", motivoPerdida: null, nota: "Pidió 40", actualizadoEn: dias(1).toISOString() },
        ],
        pasos: PASOS,
      },
      dias(5),
    );
    expect(tarjetas.map((t) => [t.contactoId, t.etapa])).toEqual([
      ["c1", "contactado"],
      ["c2", "cotizado"],
      ["c3", "perdido"],
    ]);
    expect(tarjetas[1].nota).toBe("Pidió 40");
    expect(tarjetas[1].actualizadoEn).toBe(dias(1).toISOString());
    expect(tarjetas[2].motivoPerdida).toBe("pidio_baja");
    expect(tarjetas[0]).toMatchObject({ pasoEnviado: 1, siguientePaso: 2, listo: true });
    expect(listos.map((t) => t.contactoId)).toEqual(["c1"]);
  });

  it("antes de los días de espera nadie está listo", () => {
    const { listos, proximo } = armarTablero({ contactos, envios, seguimientos: [], pasos: PASOS }, dias(3));
    expect(listos).toEqual([]);
    expect(proximo).toBe(dias(4).toISOString());
  });
});

describe("validarMovimiento", () => {
  it("perdido exige motivo; las demás lo descartan", () => {
    expect(validarMovimiento({ etapa: "perdido" }).ok).toBe(false);
    expect(validarMovimiento({ etapa: "perdido", motivoPerdida: "caro" }).ok).toBe(false);
    expect(validarMovimiento({ etapa: "perdido", motivoPerdida: "precio", nota: "  " })).toEqual({
      ok: true,
      data: { etapa: "perdido", motivoPerdida: "precio", nota: null },
    });
    expect(validarMovimiento({ etapa: "cotizado", motivoPerdida: "precio", nota: " 40 planchas " })).toEqual({
      ok: true,
      data: { etapa: "cotizado", motivoPerdida: null, nota: "40 planchas" },
    });
    expect(validarMovimiento({ etapa: "vendido" }).ok).toBe(false);
  });
});

describe("resumenPorContacto", () => {
  it("cuenta cada contacto una vez, con su envío más avanzado", () => {
    const r = resumenPorContacto([
      { contactoId: "a", estado: "leido" },
      { contactoId: "a", estado: "respondio" },
      { contactoId: "b", estado: "entregado" },
      { contactoId: "b", estado: "pendiente" },
    ]);
    expect(r.total).toBe(2);
    expect(r.respondio).toBe(1);
    expect(r.entregado).toBe(1);
    expect(r.pendiente).toBe(0);
  });
});
