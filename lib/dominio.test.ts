import { describe, expect, it } from "vitest";
import { ROLES, gruposDe, tiposDeLineas, transicionesValidas, type Pedido } from "./dominio";
import { FORMATO_CODIGO } from "./esquemas";

describe("tiposDeLineas", () => {
  it("un corte láser es CL y uno manual CM", () => {
    expect(tiposDeLineas([{ corte: { modalidad: "laser" } }])).toEqual(["CL"]);
    expect(tiposDeLineas([{ corte: { modalidad: "manual" } }])).toEqual(["CM"]);
  });

  it("un producto terminado es PT y un producto de Odoo tal cual, SP", () => {
    expect(tiposDeLineas([{ terminado: {} }])).toEqual(["PT"]);
    expect(tiposDeLineas([{}])).toEqual(["SP"]);
  });

  it("combina sin repetir y siempre en el mismo orden", () => {
    expect(
      tiposDeLineas([
        { terminado: {} },
        {},
        { corte: { modalidad: "laser" } },
        { corte: { modalidad: "laser" } },
      ]),
    ).toEqual(["CL", "SP", "PT"]);
  });
});

describe("FORMATO_CODIGO", () => {
  it("acepta el código nuevo y el de los pedidos anteriores", () => {
    expect(FORMATO_CODIGO.test("P2611-001")).toBe(true);
    expect(FORMATO_CODIGO.test("P2611-999")).toBe(true);
    expect(FORMATO_CODIGO.test("LCL_2026_H4TP")).toBe(true);
    expect(FORMATO_CODIGO.test("PMX_2026_H4TP")).toBe(true);
  });

  it("rechaza lo que no es un código", () => {
    expect(FORMATO_CODIGO.test("P2611-1000")).toBe(false);
    expect(FORMATO_CODIGO.test("P2611-01")).toBe(false);
    expect(FORMATO_CODIGO.test("p2611-001")).toBe(false);
  });
});

describe("gruposDe", () => {
  const resumen = (rol: keyof typeof ROLES, excluir?: string[]) =>
    gruposDe(ROLES[rol], excluir).map((g) => [
      g.id,
      g.vistas.map((v) => v.titulo),
    ]);

  it("a Administración le da las tres secciones en orden", () => {
    expect(resumen("administracion")).toEqual([
      ["principal", ["Cotizaciones", "Chat", "Conversaciones", "Procesos"]],
      ["taller", ["Diseños", "Almacén"]],
      ["gestion", ["Compras", "Costos y precios", "Métricas", "Agente de WhatsApp", "Marketing WhatsApp", "Configuración"]],
    ]);
  });

  it("a Logística le da Compras en Gestión, sin costos ni métricas", () => {
    expect(resumen("logistica")).toEqual([
      ["principal", ["Chat", "Procesos"]],
      ["taller", ["Diseños", "Almacén"]],
      ["gestion", ["Compras"]],
    ]);
  });

  it("a Ventas le da Cotizaciones, Chat, Conversaciones, Diseños y Almacén: ni Métricas ni Configuración", () => {
    expect(resumen("ventas")).toEqual([
      ["principal", ["Cotizaciones", "Chat", "Conversaciones", "Procesos"]],
      ["taller", ["Diseños", "Almacén"]],
    ]);
  });

  it("Ventas cotiza y registra pedidos, ve precios, y no gestiona stock ni cambia pedidos", () => {
    const v = ROLES.ventas;
    expect([v.gestionarCotizaciones, v.crearPedido, v.verAlmacen, v.verPrecios, v.usarCad]).toEqual([true, true, true, true, true]);
    expect([v.gestionarStock, v.editarPrecios, v.verMetricas, v.configurar, v.editarTodo, v.editarUbicacion]).toEqual([
      false, false, false, false, false, false,
    ]);
    expect([v.verMontos, v.verEnvioCompleto]).toEqual([true, true]);
  });

  it("sin el Chat, que en el celular tiene pestaña propia, al grupo principal le queda Procesos", () => {
    expect(resumen("operaciones", ["/chat"])).toEqual([
      ["principal", ["Procesos"]],
      ["taller", ["Diseños", "Almacén"]],
    ]);
  });

  it("la biblioteca de procesos la leen todos los roles", () => {
    expect(Object.values(ROLES).every((r) => r.verProcesos)).toBe(true);
  });
});

describe("estados para Ventas y notas de venta", () => {
  const pedido = (p: Partial<Pedido>) => ({ estado: "registrado", esProvincia: false, entrega: "domicilio", ubicacion: "taller", ...p }) as Pedido;

  it("una nota de venta puede pasar de Registrado a Entregado; una boleta o factura, no", () => {
    expect(transicionesValidas(pedido({ tipoDocumentoVenta: "nota_venta" }))).toContain("entregado");
    expect(transicionesValidas(pedido({ tipoDocumentoVenta: "boleta_factura" }))).not.toContain("entregado");
  });

  it("Ventas mueve solo los pedidos de tienda; los demás roles, todos", () => {
    expect(ROLES.ventas.moverEstado(pedido({ entrega: "tienda" }))).toBe(true);
    expect(ROLES.ventas.moverEstado(pedido({ ubicacion: "tienda" }))).toBe(true);
    expect(ROLES.ventas.moverEstado(pedido({}))).toBe(false);
    expect(ROLES.logistica.moverEstado(pedido({}))).toBe(true);
  });
});
