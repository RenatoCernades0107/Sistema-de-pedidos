import { beforeEach, describe, expect, it, vi } from "vitest";

const ejecutar = vi.fn();

vi.mock("./rpc", async (original) => ({
  ...(await original<typeof import("./rpc")>()),
  ejecutar: (...a: unknown[]) => ejecutar(...a),
  camposExistentes: async (_m: string, deseados: string[]) => deseados.filter((c) => !camposAusentes.has(c)),
}));

/** Campos que el Odoo de la prueba no tiene. */
const camposAusentes = new Set<string>();

import { agruparLineasPorPartner, clientesQueCompraronPolicarbonato, comprasDePartner, rucDe, type PartnerPc } from "./marketing";

const partner = (p: Partial<PartnerPc> & { id: number; nombre: string }): PartnerPc => ({
  esEmpresa: false,
  empresaId: null,
  telefonos: [],
  ...p,
});

describe("agruparLineasPorPartner", () => {
  it("junta los contactos de una empresa, suma unidades y toma la última fecha", () => {
    const partners = new Map<number, PartnerPc>([
      [10, partner({ id: 10, nombre: "Acrílicos SAC", esEmpresa: true, telefonos: [null, "01 622 4790"] })],
      [11, partner({ id: 11, nombre: "Ana", empresaId: 10, telefonos: [null, "987 654 321"] })],
      [12, partner({ id: 12, nombre: "Beto", empresaId: 10, telefonos: ["+51 912 345 678"] })],
    ]);
    const [c] = agruparLineasPorPartner(
      [
        { partnerId: 11, cantidad: 5, fecha: "2026-01-10", codigo: "PC011" },
        { partnerId: 12, cantidad: 20, fecha: "2026-03-02", codigo: "PC015" },
        { partnerId: 11, cantidad: 1, fecha: "2025-12-01", codigo: "PC011" },
      ],
      partners,
    );
    expect(c).toEqual({
      partnerId: 10,
      nombre: "Beto",
      empresa: "Acrílicos SAC",
      telefono: "51912345678",
      ruc: null,
      email: null,
      sitioWeb: null,
      ciudad: null,
      ultimaCompra: "2026-03-02",
      unidades: 26,
      productos: ["PC011", "PC015"],
    });
  });

  it("un contacto sin empresa va solo y normaliza un celular de 9 dígitos", () => {
    const partners = new Map([[5, partner({ id: 5, nombre: "Carla", telefonos: [null, "987654321"] })]]);
    const [c] = agruparLineasPorPartner([{ partnerId: 5, cantidad: 3, fecha: null, codigo: null }], partners);
    expect(c).toMatchObject({ partnerId: 5, nombre: "Carla", empresa: null, telefono: "51987654321", productos: [] });
  });

  it("un fijo o un número raro quedan en null", () => {
    const partners = new Map([
      [1, partner({ id: 1, nombre: "Fijo", telefonos: ["(01) 622 4790"] })],
      [2, partner({ id: 2, nombre: "Raro", telefonos: ["123", "abc"] })],
    ]);
    const r = agruparLineasPorPartner(
      [
        { partnerId: 1, cantidad: 1, fecha: null, codigo: "PC011" },
        { partnerId: 2, cantidad: 2, fecha: null, codigo: "PC011" },
      ],
      partners,
    );
    expect(r.map((c) => c.telefono)).toEqual([null, null]);
    expect(r.map((c) => c.nombre)).toEqual(["Raro", "Fijo"]); // por unidades
  });

  it("si ningún contacto tiene celular válido, usa el de la empresa", () => {
    const partners = new Map<number, PartnerPc>([
      [10, partner({ id: 10, nombre: "Empresa", esEmpresa: true, telefonos: ["999888777"] })],
      [11, partner({ id: 11, nombre: "Ana", empresaId: 10, telefonos: ["01 444 5555"] })],
    ]);
    const [c] = agruparLineasPorPartner([{ partnerId: 11, cantidad: 1, fecha: null, codigo: null }], partners);
    expect(c.telefono).toBe("51999888777");
  });

  it("una empresa que compra directo es nombre y empresa a la vez", () => {
    const partners = new Map([[10, partner({ id: 10, nombre: "Empresa", esEmpresa: true })]]);
    const [c] = agruparLineasPorPartner([{ partnerId: 10, cantidad: 1, fecha: null, codigo: null }], partners);
    expect(c).toMatchObject({ partnerId: 10, nombre: "Empresa", empresa: "Empresa", telefono: null });
  });
});

describe("clientesQueCompraronPolicarbonato", () => {
  beforeEach(() => {
    camposAusentes.clear();
    ejecutar.mockReset();
    ejecutar.mockImplementation(async (modelo: string, metodo: string, args: unknown[]) => {
      if (modelo === "sale.order.line" && metodo === "search_read") {
        return [
          { id: 1, order_partner_id: [11, "Ana"], product_uom_qty: 4, product_id: [100, "[PC011] Policarbonato 0.6"], create_date: "2026-02-01 10:00:00" },
          { id: 2, order_partner_id: [10, "Empresa"], product_uom_qty: 2, product_id: [101, "Policarbonato 0.8"], create_date: "2026-04-01 09:00:00" },
        ];
      }
      if (modelo === "product.product") return [{ id: 100, default_code: "PC011" }, { id: 101, default_code: "PC015" }];
      if (modelo === "res.partner") {
        const ids = args[0] as number[];
        const todos: Record<number, Record<string, unknown>> = {
          10: { id: 10, name: "Empresa SAC", is_company: true, phone: false, mobile: false, parent_id: false, commercial_partner_id: [10, "Empresa SAC"], vat: "PE20123456789", email: "ventas@empresa.pe", website: "https://empresa.pe", city: "Lima" },
          11: { id: 11, name: "Ana", is_company: false, phone: "987654321", mobile: false, parent_id: [10, "Empresa SAC"], commercial_partner_id: [10, "Empresa SAC"] },
        };
        return ids.map((id) => todos[id]);
      }
      return [];
    });
  });

  it("lee las líneas confirmadas de PC y las agrupa por empresa", async () => {
    const r = await clientesQueCompraronPolicarbonato();
    expect(r).toEqual([
      {
        partnerId: 10,
        nombre: "Ana",
        empresa: "Empresa SAC",
        telefono: "51987654321",
        ruc: "20123456789",
        email: "ventas@empresa.pe",
        sitioWeb: "https://empresa.pe",
        ciudad: "Lima",
        ultimaCompra: "2026-04-01",
        unidades: 6,
        productos: ["PC011", "PC015"],
      },
    ]);
    const busqueda = ejecutar.mock.calls.find(([m, met]) => m === "sale.order.line" && met === "search_read")!;
    expect(busqueda[2][0]).toContainEqual(["state", "in", ["sale", "done"]]);
    expect(busqueda[2][0]).toContainEqual(["product_id.default_code", "=like", "PC%"]);
  });

  it("sin ventas no consulta nada más", async () => {
    ejecutar.mockImplementation(async () => []);
    expect(await clientesQueCompraronPolicarbonato()).toEqual([]);
    expect(ejecutar).toHaveBeenCalledTimes(1);
  });
});

describe("rucDe", () => {
  it("lee el RUC con o sin prefijo de país y separadores", () => {
    expect(rucDe("20123456789")).toBe("20123456789");
    expect(rucDe("PE20123456789")).toBe("20123456789");
    expect(rucDe("10-4567890-12")).toBe("10456789012");
  });
  it("un DNI o un vacío no es RUC", () => {
    expect(rucDe("45678901")).toBeNull();
    expect(rucDe("")).toBeNull();
    expect(rucDe(null)).toBeNull();
    expect(rucDe("99123456789")).toBeNull();
  });
});

describe("comprasDePartner", () => {
  beforeEach(() => {
    ejecutar.mockReset();
    ejecutar.mockImplementation(async (modelo: string) => {
      if (modelo === "sale.order.line") {
        return [
          { product_id: [1, "Acrílico 3mm"], product_uom_qty: 2 },
          { product_id: [2, "Tira LED"], product_uom_qty: 10 },
          { product_id: [1, "Acrílico 3mm"], product_uom_qty: 3 },
        ];
      }
      if (modelo === "product.product") return [{ id: 1, categ_id: [5, "Acrílicos"] }, { id: 2, categ_id: false }];
      return [];
    });
  });

  it("suma por producto, ordena por unidades y trae la categoría", async () => {
    expect(await comprasDePartner(7)).toEqual([
      { producto: "Tira LED", categoria: null, unidades: 10 },
      { producto: "Acrílico 3mm", categoria: "Acrílicos", unidades: 5 },
    ]);
    const [, , args] = ejecutar.mock.calls[0];
    expect(args[0]).toContainEqual(["order_id.partner_id", "child_of", 7]);
  });
});
