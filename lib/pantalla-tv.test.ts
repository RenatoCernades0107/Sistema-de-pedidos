import { describe, expect, it } from "vitest";
import type { Pedido } from "./dominio";
import {
  alcanceTV,
  alcancesTV,
  avisosEntre,
  columnasTV,
  duracionTexto,
  entroAEstado,
  iniciales,
  instanteDeLima,
  codigoTV,
} from "./pantalla-tv";

function pedido(cambios: Partial<Pedido>): Pedido {
  return {
    codigo: "LCL_0001_AAAA",
    cliente: "Cliente",
    telefonoCliente: null,
    items: [],
    tipos: ["CL"],
    producto: null,
    cantidad: 1,
    estado: "registrado",
    ubicacion: "taller",
    entrega: "tienda",
    fechaPrometida: "2026-12-12",
    fechaCreacion: "2026-12-10",
    tipoPago: "contado",
    plazoCredito: null,
    montoTotal: 0,
    montoPagado: 0,
    responsable: null,
    responsableId: null,
    detalle: "",
    observaciones: null,
    numeroComprobante: null,
    tieneComprobante: false,
    esProvincia: false,
    adjuntos: [],
    abonos: [],
    historial: [],
    auditoria: [],
    creadoPorMi: false,
    ...cambios,
  };
}

describe("instanteDeLima", () => {
  it("lee la hora de Lima como UTC-5", () => {
    expect(instanteDeLima("2026-12-11T10:00")).toBe(Date.parse("2026-12-11T15:00:00Z"));
  });
  it("no inventa una hora para un día suelto", () => {
    expect(instanteDeLima("2026-12-11")).toBeNull();
    expect(instanteDeLima("")).toBeNull();
  });
});

describe("entroAEstado", () => {
  it("toma la última vez que el pedido entró al estado", () => {
    const p = pedido({
      historial: [
        { estado: "en_proceso", usuario: "a", rol: "operaciones", fecha: "2026-12-10T09:00" },
        { estado: "observado", usuario: "a", rol: "operaciones", fecha: "2026-12-10T10:00" },
        { estado: "en_proceso", usuario: "a", rol: "operaciones", fecha: "2026-12-11T08:30" },
      ],
    });
    expect(entroAEstado(p, "en_proceso")).toBe(instanteDeLima("2026-12-11T08:30"));
    expect(entroAEstado(p, "listo")).toBeNull();
  });
});

describe("duracionTexto", () => {
  it("crece en minutos, horas y días", () => {
    expect(duracionTexto(12 * 60_000)).toBe("12 min");
    expect(duracionTexto(108 * 60_000)).toBe("1 h 48 min");
    expect(duracionTexto((51 * 60 + 5) * 60_000)).toBe("2 d 3 h");
    expect(duracionTexto(-5000)).toBe("0 min");
  });
});

describe("columnasTV", () => {
  it("reparte por estado y ordena los listos por el último terminado", () => {
    const listoViejo = pedido({
      codigo: "LCL_0002_AAAA",
      estado: "listo",
      historial: [{ estado: "listo", usuario: "a", rol: "operaciones", fecha: "2026-12-10T09:00" }],
    });
    const listoNuevo = pedido({
      codigo: "LCL_0003_AAAA",
      estado: "listo",
      historial: [{ estado: "listo", usuario: "a", rol: "operaciones", fecha: "2026-12-11T09:00" }],
    });
    const c = columnasTV(
      [
        pedido({ codigo: "LCL_0001_AAAA", fechaPrometida: "2026-12-11" }),
        pedido({ codigo: "LCL_0004_AAAA", estado: "en_proceso" }),
        pedido({ codigo: "LCL_0005_AAAA", estado: "observado" }),
        pedido({ codigo: "LCL_0006_AAAA", estado: "entregado", fechaPrometida: "2026-12-11" }),
        listoViejo,
        listoNuevo,
      ],
      "2026-12-11",
    );
    expect(c.cola.map((p) => p.codigo)).toEqual(["LCL_0001_AAAA"]);
    expect(c.trabajando.map((p) => p.codigo)).toEqual(["LCL_0004_AAAA"]);
    expect(c.detenidos.map((p) => p.codigo)).toEqual(["LCL_0005_AAAA"]);
    expect(c.listos.map((p) => p.codigo)).toEqual(["LCL_0003_AAAA", "LCL_0002_AAAA"]);
    // Lo entregado ya no cuenta como entrega pendiente de hoy.
    expect(c.entregasHoy.map((p) => p.codigo)).toEqual(["LCL_0001_AAAA"]);
  });
});

describe("avisosEntre", () => {
  const a = pedido({ codigo: "LCL_0001_AAAA" });
  const antes = new Map([[a.codigo, a]]);

  it("avisa del pedido nuevo, del responsable asignado y del pedido listo", () => {
    const nuevo = pedido({ codigo: "LCL_0009_AAAA" });
    const asignado = { ...a, responsableId: "u1", responsable: "Jorge" };
    expect(avisosEntre(antes, [asignado, nuevo]).map((x) => x.id)).toEqual([
      "asignado:LCL_0001_AAAA:u1",
      "nuevo:LCL_0009_AAAA",
    ]);
    expect(avisosEntre(antes, [{ ...a, estado: "listo" }]).map((x) => x.tipo)).toEqual(["listo"]);
  });

  it("no avisa de un pedido que aparece ya cerrado", () => {
    expect(avisosEntre(antes, [a, pedido({ codigo: "LCL_0010_AAAA", estado: "entregado" })])).toEqual([]);
  });
});

describe("codigoTV e iniciales", () => {
  it("deja solo el correlativo si el pedido es de este mes", () => {
    expect(codigoTV("P2612-036", "2026-12-11")).toEqual(["", "036"]);
  });
  it("muestra el código entero si es de otro mes", () => {
    expect(codigoTV("P2611-142", "2026-12-11")).toEqual(["P2611-", "142"]);
    expect(codigoTV("P2512-036", "2026-12-11")).toEqual(["P2512-", "036"]);
  });
  it("no recorta un código del formato viejo", () => {
    expect(codigoTV("LCL_0142_K7QM", "2026-12-11")).toEqual(["LCL_0142_K7QM", ""]);
  });
  it("saca dos letras del nombre", () => {
    expect(iniciales("Jorge Medina")).toBe("JM");
    expect(iniciales("ana")).toBe("AN");
  });
});

describe("alcanceTV", () => {
  const admin = { alcances: ["todos", "mios", "taller", "tienda", "logistica"] as const };
  const taller = { alcances: ["taller"] as const };
  const ventas = { alcances: ["mios", "tienda", "todos"] as const };

  it("respeta lo elegido si el rol lo tiene", () => {
    expect(alcanceTV({ alcances: [...admin.alcances] }, "tienda")).toBe("tienda");
    expect(alcanceTV({ alcances: [...ventas.alcances] }, "taller")).toBe("todos");
  });
  it("sin elección abre con todos, o con lo único que le toca", () => {
    expect(alcanceTV({ alcances: [...admin.alcances] }, null)).toBe("todos");
    expect(alcanceTV({ alcances: [...taller.alcances] }, "tienda")).toBe("taller");
  });
  it("lista solo los que el rol tiene, en orden", () => {
    expect(alcancesTV({ alcances: [...ventas.alcances] })).toEqual(["todos", "tienda"]);
    expect(alcancesTV({ alcances: [...taller.alcances] })).toEqual(["taller"]);
  });
});
