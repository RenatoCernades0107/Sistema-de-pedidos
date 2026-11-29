/** Lo que la rotación le pide a Odoo, contra el Odoo falso. */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../../e2e/odoo-falso.mjs";
import { resumirMovimientos } from "../rotacion";
import { movimientosExternos, stockTotalPorId } from "./rotacion";
import { ejecutar, reiniciarCacheOdoo } from "./rpc";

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

beforeEach(() => {
  odoo.reiniciar();
  reiniciarCacheOdoo();
});

async function mover(producto: number, desde: number, hacia: number, cantidad: number) {
  const picking = await ejecutar<number>("stock.picking", "create", [{ picking_type_id: 4, partner_id: 1, origin: "prueba", location_id: desde, location_dest_id: hacia }]);
  const mov = await ejecutar<number>("stock.move", "create", [
    { picking_id: picking, product_id: producto, product_uom_qty: cantidad, product_uom: 1, location_id: desde, location_dest_id: hacia, name: "x" },
  ]);
  await ejecutar("stock.picking", "action_confirm", [[picking]]);
  await ejecutar("stock.move", "write", [[mov], { quantity: cantidad, picked: true }]);
  await ejecutar("stock.picking", "button_validate", [[picking]], { context: { skip_backorder: true } });
}

describe("movimientosExternos", () => {
  it("trae lo que cruza el borde de la empresa, con el uso de cada ubicación", async () => {
    await mover(20, 8, 9, 3); // venta
    await mover(20, 9, 8, 1); // reembolso
    await mover(21, 8, 10, 4); // a producción
    await mover(21, 8, 12, 2); // baja
    const movs = await movimientosExternos([20, 21], "2000-01-01 00:00:00", "2100-01-01 00:00:00");
    expect(movs).toHaveLength(4);

    const mes = [...resumirMovimientos(movs).get(20)!.values()];
    expect(mes).toHaveLength(1);
    expect(mes[0].ventas).toBe(2);
    const otro = [...resumirMovimientos(movs).get(21)!.values()][0];
    expect(otro).toMatchObject({ produccion: 4, ajustes: 2 });
  });

  it("respeta el período y los productos pedidos", async () => {
    await mover(20, 8, 9, 3);
    await mover(21, 8, 9, 3);
    expect(await movimientosExternos([20], "2100-01-01 00:00:00", "2100-02-01 00:00:00")).toEqual([]);
    const solo = await movimientosExternos([20], "2000-01-01 00:00:00", "2100-01-01 00:00:00");
    expect(solo.map((m) => m.productoId)).toEqual([20]);
    expect(await movimientosExternos([], "2000-01-01 00:00:00", "2100-01-01 00:00:00")).toEqual([]);
  });
});

describe("stockTotalPorId", () => {
  it("lee lo que hay de cada producto", async () => {
    const r = await stockTotalPorId([20, 21]);
    expect([...r.keys()].sort()).toEqual([20, 21]);
  });
});
