import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../../e2e/odoo-falso.mjs";
import { cobrarNotaPos, prepararNotaPos, recuperarNotaPos } from "./punto-de-venta";
import { reiniciarCacheOdoo } from "./rpc";

const datos = {
  id: "5a1e729d-b8ba-47a9-82ad-4c5c7080b64e", clienteId: 5, destino: "zarela" as const,
  lineas: [{
    productoId: 20, nombreProducto: "Acrílico", codigo: "F7E024", cantidad: 2,
    precioUnitario: 120, descripcion: "Corte de muestra",
  }],
};
let odoo: Awaited<ReturnType<typeof crearOdooFalso>>;

beforeAll(async () => {
  odoo = await crearOdooFalso();
  vi.stubEnv("ODOO_URL", odoo.url);
  vi.stubEnv("ODOO_DB", BASE);
  vi.stubEnv("ODOO_USERNAME", USUARIO);
  vi.stubEnv("ODOO_PASSWORD", CLAVE);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await odoo.cerrar();
});

beforeEach(async () => {
  await fetch(`${odoo.url}/__reiniciar`, { method: "POST" });
  reiniciarCacheOdoo();
});

describe("notas de venta en el Punto de Venta", () => {
  it("abre Caja Andahuaylas, cobra y descuenta el stock sin crear una orden de venta", async () => {
    const preparada = await prepararNotaPos(datos);
    expect(preparada.total).toBe(283.20);
    expect(odoo.estado().notasPos).toHaveLength(0);
    expect(odoo.estado().sesionesPos[0]).toMatchObject({ config_id: 1, state: "opened", cash_register_balance_start: 40 });

    await cobrarNotaPos(preparada, "P2612-001");

    expect(odoo.estado().ordenes).toHaveLength(0);
    expect(odoo.estado().notasPos[0]).toMatchObject({ state: "paid", to_invoice: false, general_note: "Cobro: Yape/Plin · Zarela" });
    expect(odoo.estado().cobrosPos[0]).toMatchObject({ payment_method_id: 2, name: "Yape/Plin · Zarela", amount: 283.20 });
    expect(odoo.estado().productos.find((p) => p.id === 20)?.qty_available).toBe(8);
  });

  it("reutiliza la sesión abierta y asigna el efectivo al método de Caja", async () => {
    await prepararNotaPos(datos);
    const segunda = await prepararNotaPos({ ...datos, destino: "caja" });
    await cobrarNotaPos(segunda, "P2612-002");

    expect(odoo.estado().llamadas.filter((l) => l.metodo === "open_ui")).toHaveLength(1);
    expect(odoo.estado().llamadas.filter((l) => l.metodo === "set_opening_control")).toHaveLength(1);
    expect(odoo.estado().cobrosPos[0]).toMatchObject({ payment_method_id: 1, name: "Efectivo · Caja" });
  });

  it("rechaza el total con impuestos por encima del límite antes del cobro", async () => {
    await expect(prepararNotaPos({ ...datos, lineas: [{ ...datos.lineas[0], cantidad: 8 }] })).rejects.toThrow(/S\/ 1,000/);
    expect(odoo.estado().notasPos).toHaveLength(0);
    expect(odoo.estado().cobrosPos).toHaveLength(0);
    expect(odoo.estado().productos.find((p) => p.id === 20)?.qty_available).toBe(10);
  });

  it("recupera un cobro cuya respuesta se perdió sin volver a cobrar ni descontar", async () => {
    const preparada = await prepararNotaPos({ ...datos, destino: "clever" });
    await fetch(`${odoo.url}/__modo`, {
      method: "POST", body: JSON.stringify({ modo: "perder-respuesta-pos" }),
    });
    const inicial = await cobrarNotaPos(preparada, "P2612-003");

    expect(await recuperarNotaPos(datos.id, preparada.total)).toEqual(inicial);
    expect(await cobrarNotaPos(preparada, "P2612-003")).toEqual(inicial);
    expect(odoo.estado().cobrosPos).toHaveLength(1);
    expect(odoo.estado().cobrosPos[0].name).toBe("Yape/Plin · Clever");
    expect(odoo.estado().productos.find((p) => p.id === 20)?.qty_available).toBe(8);
  });
});
