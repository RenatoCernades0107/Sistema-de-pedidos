import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, CLAVE, USUARIO, crearOdooFalso } from "../../e2e/odoo-falso.mjs";
import { pdfTicketDeFactura } from "./facturas";
import { cobrarNotaPos, emitirNotaVentaPos, prepararNotaPos, recuperarNotaPos } from "./punto-de-venta";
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

describe("la nota de venta de Odoo (NV01-…)", () => {
  const texto = (pdf: Uint8Array) => Buffer.from(pdf).toString();

  it("factura la venta de caja con el tipo «(00) Otros», como la caja, e imprime su ticket", async () => {
    const cobrada = await cobrarNotaPos(await prepararNotaPos(datos), "P2612-010");
    const nota = await emitirNotaVentaPos(cobrada.id);

    expect(nota).toMatchObject({ nombre: "N NV01-00000001" });
    expect(odoo.estado().notasPos[0]).toMatchObject({ state: "invoiced", l10n_latam_document_type_id: [16, ""] });
    expect(odoo.estado().facturas).toHaveLength(1);
    expect(odoo.estado().facturas[0]).toMatchObject({ id: nota!.id, state: "posted", l10n_latam_document_type_id: [16, "Otros"] });
    const llamada = odoo.estado().llamadas.find((l) => l.metodo === "action_pos_order_invoice");
    expect(llamada?.kwargs?.context).toMatchObject({ default_l10n_latam_document_type_id: 16 });

    // El ticket es el mismo reporte «Ticket» que Odoo usa para boletas y facturas.
    expect(texto((await pdfTicketDeFactura(nota!.id))!.pdf)).toBe("%PDF-1.4 ticket N NV01-00000001");
  });

  it("no emite otra nota si ya la tiene", async () => {
    const cobrada = await cobrarNotaPos(await prepararNotaPos(datos), "P2612-011");
    const primera = await emitirNotaVentaPos(cobrada.id);
    expect(await emitirNotaVentaPos(cobrada.id)).toEqual(primera);
    expect(odoo.estado().facturas).toHaveLength(1);
    expect(odoo.estado().llamadas.filter((l) => l.metodo === "action_pos_order_invoice")).toHaveLength(1);
  });

  it("sin el tipo «(00) Otros» en Odoo, null: la app arma su ticket", async () => {
    const cobrada = await cobrarNotaPos(await prepararNotaPos(datos), "P2612-012");
    const tipos = odoo.estado().tiposDocumento;
    tipos.splice(0, tipos.length, ...tipos.filter((t) => t.code !== "00"));
    expect(await emitirNotaVentaPos(cobrada.id)).toBeNull();
    expect(odoo.estado().facturas).toHaveLength(0);
  });

  it("una venta de caja sin cobrar no se factura", async () => {
    const cobrada = await cobrarNotaPos(await prepararNotaPos(datos), "P2612-013");
    odoo.estado().notasPos[0].state = "draft";
    await expect(emitirNotaVentaPos(cobrada.id)).rejects.toThrow(/no está cobrada/);
    expect(odoo.estado().facturas).toHaveLength(0);
  });
});
