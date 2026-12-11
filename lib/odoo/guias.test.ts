import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MetaCampo } from "../guias";
import { direccionDeEntrega, emitirGuia, entregaDeVenta, type DatosGuia } from "./guias";
import { reiniciarCacheOdoo } from "./rpc";

const { ejecutar } = vi.hoisted(() => ({ ejecutar: vi.fn() }));
vi.mock("./rpc", async (original) => ({ ...(await original<typeof import("./rpc")>()), ejecutar }));

const entrega = { pickingId: 14, nombre: "A2/OUT/0014", estado: "done", ubicacion: null, ubicacionId: null };
const datos: DatosGuia = {
  pesoBruto: 26,
  fechaTraslado: "2026-12-07",
  fechaEmision: "2026-12-07",
  modalidad: "VENTA",
  modoTransporte: "Transporte privado",
  vehiculoM1: true,
  nota: "AGENCIA SELVA",
  referencia: null,
  transporte: { transportista: null, conductor: null, placa: null },
};
const llegada = { direccion: "Av. Industrial 350, almacén 2", ubigeo: "150101" };
const botones = `<form>
  <button name="generar" string="Generar Guía Electrónica" type="object"/>
  <button name="enviar" string="Enviar a SUNAT" type="object"/>
</form>`;

let meta: Record<string, MetaCampo>;
let numero: string | null;
let distrito: Record<string, unknown>[];
let contactos: number[];

beforeEach(() => {
  reiniciarCacheOdoo();
  meta = {
    es_guia: { type: "boolean", string: "Es Guía Electrónica" },
    guia: { type: "char", string: "Guía Electrónica" },
    estado: { type: "char", string: "Estado de Guía SUNAT" },
  };
  numero = null;
  distrito = [{ id: 7, city_id: [8, "Lima"] }];
  contactos = [];
  ejecutar.mockReset();
  ejecutar.mockImplementation(async (modelo: string, metodo: string) => {
    if (modelo === "stock.picking") {
      if (metodo === "fields_get") return meta;
      if (metodo === "read") return [{ guia: numero, partner_id: [9, "Andina SAC"] }];
      if (metodo === "get_views") return { views: { form: { arch: botones } } };
      if (metodo === "generar") numero = "T001-00000001";
      if (["write", "generar", "enviar"].includes(metodo)) return true;
    }
    if (modelo === "l10n_pe.res.city.district" && metodo === "search_read") return distrito;
    if (modelo === "res.city" && metodo === "read") return [{ name: "Lima", state_id: [2, "Lima"], country_id: [3, "Perú"] }];
    if (modelo === "res.partner") {
      if (metodo === "read") return [{ commercial_partner_id: [9, "Andina SAC"], contact_address: "Jr. Lima 100\nLima" }];
      if (metodo === "search") return contactos;
      if (metodo === "create") return 21;
    }
    throw new Error(`RPC inesperada: ${modelo}.${metodo}`);
  });
});

const llamada = (modelo: string, metodo: string) => ejecutar.mock.calls.find(([m, f]) => m === modelo && f === metodo);

describe("entrega para la guía", () => {
  it("usa la salida validada de la nota de caja aunque haya otra salida en curso", async () => {
    ejecutar.mockResolvedValueOnce([{ picking_ids: [14, 15] }]);
    ejecutar.mockResolvedValueOnce([
      { id: 15, state: "assigned" },
      { id: 14, name: "A2/OUT/0014", state: "done" },
    ]);

    expect(await entregaDeVenta({ tipo: "pos", id: 9 })).toEqual(entrega);
    expect(llamada("pos.order", "read")?.[2]).toEqual([[9]]);
    expect(llamada("stock.picking", "search_read")?.[2]).toEqual([[
      ["picking_type_code", "=", "outgoing"],
      ["state", "!=", "cancel"],
      ["id", "in", [14, 15]],
    ]]);
  });

  it("no busca otras salidas cuando la nota de caja no tiene movimientos", async () => {
    ejecutar.mockResolvedValueOnce([{ picking_ids: [] }]);

    expect(await entregaDeVenta({ tipo: "pos", id: 9 })).toBeNull();
    expect(llamada("stock.picking", "search_read")).toBeUndefined();
  });

  it("mantiene la búsqueda de la entrega por orden de venta", async () => {
    ejecutar.mockResolvedValueOnce([{ id: 14, name: "A2/OUT/0014", state: "done" }]);

    expect(await entregaDeVenta({ tipo: "venta", id: 9 })).toEqual(entrega);
    expect(llamada("stock.picking", "search_read")?.[2][0]).toContainEqual(["sale_id", "=", 9]);
    expect(llamada("pos.order", "read")).toBeUndefined();
  });
});

describe("transporte privado de la guía", () => {
  const transporte = {
    transportista: null,
    conductor: { tipoDocumento: "DNI" as const, numero: "12345678", nombres: "Ana", apellidos: "Pérez", licencia: "Q12345678" },
    placa: "ABC-123",
  };

  it("omite los datos del conductor y la placa de una guía M1 o L aunque el formulario anterior los envíe", async () => {
    meta.x_m1 = { type: "boolean", string: "Traslado en vehículo M1 o L" };

    await emitirGuia(entrega, { ...datos, transporte });

    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true, x_m1: true }]);
    expect(llamada("stock.picking", "enviar")).toBeDefined();
  });

  it("bloquea una guía fuera de M1 o L si la entrega carece de campos del conductor", async () => {
    await expect(emitirGuia(entrega, { ...datos, vehiculoM1: false, transporte })).rejects.toThrow("no tiene los campos del conductor");

    expect(llamada("stock.picking", "write")).toBeUndefined();
    expect(llamada("stock.picking", "enviar")).toBeUndefined();
  });
});

describe("nota de la entrega", () => {
  it("deja una nota vacía en vez de False: el módulo de la guía de Odoo falla con «expected string or bytes-like object»", async () => {
    meta.note = { type: "html", string: "Notes" };

    await emitirGuia(entrega, { ...datos, nota: "  " });

    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true, note: "<p><br></p>" }]);
    expect(llamada("stock.picking", "generar")).toBeDefined();
  });

  it("no pisa la nota que la entrega ya tiene cuando la guía no trae nota", async () => {
    meta.note = { type: "html", string: "Notes" };
    const original = ejecutar.getMockImplementation()!;
    ejecutar.mockImplementation(async (modelo: string, metodo: string, args: unknown[], kw?: { fields?: string[] }) =>
      modelo === "stock.picking" && metodo === "read" && kw?.fields?.includes("note")
        ? [{ note: "<p>Recoge Juan</p>" }]
        : original(modelo, metodo, args, kw));

    await emitirGuia(entrega, { ...datos, nota: "" });

    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true }]);
  });

  it("escribe la nota de la guía", async () => {
    meta.note = { type: "html", string: "Notes" };

    await emitirGuia(entrega, datos);

    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true, note: "AGENCIA SELVA" }]);
  });
});

describe("dirección de llegada de la guía", () => {
  it("muestra la dirección actual de la entrega", async () => {
    expect(await direccionDeEntrega(14)).toBe("Jr. Lima 100\nLima");
  });

  it("escribe el punto de llegada de la guía antes de generar y enviar", async () => {
    meta.x_llegada = { type: "char", string: "Dirección de llegada" };
    meta.x_ubigeo = { type: "char", string: "Ubigeo de llegada" };

    await emitirGuia(entrega, { ...datos, llegada });

    const llamadas = ejecutar.mock.calls.filter(([m, f]) => m === "stock.picking" && ["write", "generar", "enviar"].includes(f));
    expect(llamadas.map(([, f]) => f)).toEqual(["write", "generar", "enviar"]);
    expect(llamadas[0][2]).toEqual([[14], { es_guia: true, x_llegada: llegada.direccion, x_ubigeo: llegada.ubigeo }]);
    expect(llamada("res.partner", "create")).toBeUndefined();
  });

  it("crea una dirección hija del titular y la asigna únicamente a la entrega", async () => {
    await emitirGuia(entrega, { ...datos, llegada });

    expect(llamada("res.partner", "create")?.[2][0]).toMatchObject({
      parent_id: 9, type: "delivery", street: llegada.direccion, l10n_pe_district: 7, city_id: 8, state_id: 2, country_id: 3,
    });
    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true, partner_id: 21 }]);
    expect(llamada("res.partner", "write")).toBeUndefined();
    expect(llamada("sale.order", "write")).toBeUndefined();
  });

  it("reutiliza la dirección hija y respeta el campo de contacto de llegada si existe", async () => {
    meta.x_destino = { type: "many2one", relation: "res.partner", string: "Punto de destino" };
    contactos = [22];

    await emitirGuia(entrega, { ...datos, llegada });

    expect(llamada("res.partner", "create")).toBeUndefined();
    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true, x_destino: 22 }]);
  });

  it("detiene la emisión cuando el ubigeo es desconocido", async () => {
    distrito = [];

    await expect(emitirGuia(entrega, { ...datos, llegada })).rejects.toThrow("El ubigeo de llegada no existe");
    expect(llamada("stock.picking", "write")).toBeUndefined();
    expect(llamada("stock.picking", "generar")).toBeUndefined();
  });

  it("conserva la dirección existente cuando se omite el cambio", async () => {
    await emitirGuia(entrega, datos);

    expect(llamada("stock.picking", "write")?.[2]).toEqual([[14], { es_guia: true }]);
    expect(llamada("l10n_pe.res.city.district", "search_read")).toBeUndefined();
  });

  it("rechaza el cambio de dirección de una guía que ya fue generada", async () => {
    numero = "T001-00000001";

    await expect(emitirGuia(entrega, { ...datos, llegada })).rejects.toThrow("ya fue generada");
    expect(llamada("stock.picking", "write")).toBeUndefined();
    expect(llamada("stock.picking", "enviar")).toBeUndefined();
  });
});
