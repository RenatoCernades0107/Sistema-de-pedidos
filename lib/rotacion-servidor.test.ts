/**
 * La sincronización de la rotación, contra el Odoo falso y una base de mentira en
 * memoria: lo que se guarda, que no se pise el historial viejo y que el stock de
 * cada cierre se rehaga desde el de hoy.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../e2e/odoo-falso.mjs";
import { ejecutar, reiniciarCacheOdoo } from "./odoo/rpc";
import { hoy } from "./fecha";
import { primerDiaDeMes, sumarMeses } from "./rotacion";
import { sincronizarRotacion } from "./rotacion-servidor";
import type { Database } from "./supabase-tipos";

type Fila = Record<string, unknown>;

/** Lo mínimo de PostgREST que usa la sincronización: select/eq/lt/order/range y upsert. */
function baseFalsa(tablas: Record<string, Fila[]>) {
  const clavesPk: Record<string, string[]> = { rotacion_productos: ["codigo"], rotacion_mensual: ["codigo", "mes"] };
  const from = (nombre: string) => {
    let filas = [...(tablas[nombre] ?? [])];
    let cuenta = false;
    const q = {
      select: (_cols?: string, opts?: { head?: boolean; count?: string }) => {
        cuenta = !!opts?.head;
        return q;
      },
      eq: (c: string, v: unknown) => ((filas = filas.filter((f) => f[c] === v)), q),
      lt: (c: string, v: string) => ((filas = filas.filter((f) => String(f[c]) < v)), q),
      order: () => q,
      range: (d: number, h: number) => ((filas = filas.slice(d, h + 1)), q),
      upsert: (nuevas: Fila[]) => {
        const pk = clavesPk[nombre];
        tablas[nombre] ??= [];
        for (const n of nuevas) {
          const i = tablas[nombre].findIndex((f) => pk.every((c) => f[c] === n[c]));
          if (i >= 0) tablas[nombre][i] = { ...tablas[nombre][i], ...n };
          else tablas[nombre].push({ ...n });
        }
        return Promise.resolve({ error: null });
      },
      then: (ok: (r: unknown) => unknown) => ok(cuenta ? { count: filas.length, error: null } : { data: filas, error: null }),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient<Database>;
}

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

async function vender(producto: number, cantidad: number) {
  const picking = await ejecutar<number>("stock.picking", "create", [{ picking_type_id: 4, partner_id: 1, origin: "prueba", location_id: 8, location_dest_id: 9 }]);
  const mov = await ejecutar<number>("stock.move", "create", [
    { picking_id: picking, product_id: producto, product_uom_qty: cantidad, product_uom: 1, location_id: 8, location_dest_id: 9, name: "x" },
  ]);
  await ejecutar("stock.picking", "action_confirm", [[picking]]);
  await ejecutar("stock.move", "write", [[mov], { quantity: cantidad, picked: true }]);
  await ejecutar("stock.picking", "button_validate", [[picking]], { context: { skip_backorder: true } });
}

const catalogo = () => ({
  formatos_plancha: [{ codigo_odoo: "F7E024", activo: true }, { codigo_odoo: "NO-ESTA", activo: true }],
  accesorios: [{ codigo_odoo: "F9.5E015", activo: true }],
  rotacion_productos: [] as Fila[],
  rotacion_mensual: [] as Fila[],
});

describe("sincronizarRotacion", () => {
  it("la primera vez trae todo el historial, guarda el producto y rehace el stock de cierre", async () => {
    await vender(20, 3);
    const tablas = catalogo();
    const r = await sincronizarRotacion(baseFalsa(tablas), {});
    expect(r).toMatchObject({ ok: true, productos: 2, completo: true, sinOdoo: ["NO-ESTA"] });

    const p = tablas.rotacion_productos.find((x) => x.codigo === "F7E024")!;
    expect(p).toMatchObject({ odoo_producto_id: 20, tipo: "plancha" });
    expect(tablas.rotacion_productos.find((x) => x.codigo === "F9.5E015")!.tipo).toBe("accesorio");

    const meses = tablas.rotacion_mensual.filter((x) => x.codigo === "F7E024");
    expect(meses).toHaveLength(12);
    const actual = meses.find((m) => m.mes === primerDiaDeMes(hoy()))!;
    expect(actual).toMatchObject({ ventas: 3, ventas_n: 1, ventas_max: 3, stock_fin: p.stock_actual });
    // El mes anterior cerró con lo de hoy más lo que se vendió después.
    const anterior = meses.find((m) => m.mes === sumarMeses(primerDiaDeMes(hoy()), -1))!;
    expect(anterior.stock_fin).toBe((p.stock_actual as number) + 3);
  });

  it("después solo recalcula los últimos meses y no toca lo cerrado", async () => {
    const tablas = catalogo();
    await sincronizarRotacion(baseFalsa(tablas), {});
    const mesViejo = sumarMeses(primerDiaDeMes(hoy()), -6);
    const viejo = tablas.rotacion_mensual.find((x) => x.codigo === "F7E024" && x.mes === mesViejo)!;
    viejo.ventas = 7; // algo que ya estaba guardado
    viejo.ventas_n = 4;
    viejo.ventas_max = 3;

    await vender(20, 2);
    const r = await sincronizarRotacion(baseFalsa(tablas), {});
    expect(r).toMatchObject({ ok: true, completo: false, meses: 2 });
    const sigue = tablas.rotacion_mensual.find((x) => x.codigo === "F7E024" && x.mes === mesViejo)!;
    expect(sigue).toMatchObject({ ventas: 7, ventas_n: 4, ventas_max: 3 }); // el detalle viejo no se pisa
    expect(tablas.rotacion_mensual.find((x) => x.codigo === "F7E024" && x.mes === primerDiaDeMes(hoy()))!.ventas).toBe(2);
    // El cierre de ese mes es el de hoy más lo vendido DESPUÉS (no lo suyo): se rehízo.
    expect(sigue.stock_fin).toBe((tablas.rotacion_productos.find((x) => x.codigo === "F7E024")!.stock_actual as number) + 2);
  });

  it("sin Odoo configurado lo dice", async () => {
    vi.stubEnv("ODOO_URL", "");
    const r = await sincronizarRotacion(baseFalsa(catalogo()), {});
    vi.stubEnv("ODOO_URL", odoo.url);
    expect(r.ok).toBe(false);
  });
});
