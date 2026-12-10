import { describe, expect, it } from "vitest";
import {
  departamentoDe,
  esLimaOCallao,
  esquemaPedidoTienda,
  notasDeTienda,
  sumarDiasHabiles,
  totalMostrado,
  type PedidoTienda,
} from "./escritura";

const deps = [
  { id: 1, nombre: "Áncash" },
  { id: 2, nombre: "Arequipa" },
  { id: 3, nombre: "Lima" },
];

const pedido: PedidoTienda = {
  claveIdempotencia: "clave-1234",
  cliente: { nombre: "Ana Pérez", email: "ana@example.com", telefono: "999888777", tipoDocumento: "RUC", numeroDocumento: "20123456789", razonSocial: "Acrílicos SAC" },
  lineas: [
    { tipo: "corte", grupoId: "00000000-0000-4000-8000-000000000001", piezas: [{ ancho: 8, alto: 10, cantidad: 5 }], total: 32, descripcion: "Corte láser", revision: false },
  ],
  comprobante: "factura",
  entrega: { tipo: "recojo" },
  plazoDias: 3,
  notas: "Llamar antes",
};

describe("tienda → sistema (puros)", () => {
  it("reconoce el departamento sin importar tildes ni mayúsculas", () => {
    expect(departamentoDe("ANCASH", deps)?.id).toBe(1);
    expect(departamentoDe(" arequipa ", deps)?.id).toBe(2);
    expect(departamentoDe("Narnia", deps)).toBeNull();
  });

  it("Lima y Callao no son envío a provincia", () => {
    expect(esLimaOCallao("Lima")).toBe(true);
    expect(esLimaOCallao("Callao")).toBe(true);
    expect(esLimaOCallao("Arequipa")).toBe(false);
  });

  it("suma días hábiles saltando domingos", () => {
    // 2026-12-04 es viernes: +1 → sábado 5, +2 → lunes 7 (salta el domingo).
    expect(sumarDiasHabiles("2026-12-04", 1)).toBe("2026-12-05");
    expect(sumarDiasHabiles("2026-12-04", 2)).toBe("2026-12-07");
  });

  it("las notas dicen que el pago está pendiente y a quién facturar", () => {
    const n = notasDeTienda("pedido", pedido);
    expect(n).toContain("pendiente de validar");
    expect(n).toContain("factura a Acrílicos SAC (RUC 20123456789)");
    expect(n).toContain("Notas del cliente: Llamar antes");
  });

  it("el esquema rechaza un pedido sin entrega o con precios negativos", () => {
    expect(esquemaPedidoTienda.safeParse(pedido).success).toBe(true);
    expect(esquemaPedidoTienda.safeParse({ ...pedido, entrega: undefined }).success).toBe(false);
    const malo = { ...pedido, lineas: [{ ...pedido.lineas[0], total: -1 }] };
    expect(esquemaPedidoTienda.safeParse(malo).success).toBe(false);
  });
});

describe("totalMostrado", () => {
  it("suma planchas (precio × cantidad) y cortes (total de la línea)", () => {
    const lineas: PedidoTienda["lineas"] = [
      ...pedido.lineas,
      { tipo: "plancha", grupoId: "00000000-0000-4000-8000-000000000001", anchoCm: 122, largoCm: 183, cantidad: 2, precioUnitario: 73.5 },
    ];
    expect(totalMostrado(lineas)).toBe(179);
  });

  it("suma accesorios (precio × cantidad)", () => {
    const lineas: PedidoTienda["lineas"] = [
      ...pedido.lineas,
      { tipo: "accesorio", accesorioId: "00000000-0000-4000-8000-000000000002", cantidad: 3, precioUnitario: 12.5 },
    ];
    expect(totalMostrado(lineas)).toBe(69.5);
  });

  it("el esquema acepta accesorios con id del Almacén y cantidad entera", () => {
    const linea = { tipo: "accesorio", accesorioId: "00000000-0000-4000-8000-000000000002", cantidad: 2, precioUnitario: 12 };
    expect(esquemaPedidoTienda.safeParse({ ...pedido, lineas: [linea] }).success).toBe(true);
    expect(esquemaPedidoTienda.safeParse({ ...pedido, lineas: [{ ...linea, accesorioId: "ACC003" }] }).success).toBe(false);
    expect(esquemaPedidoTienda.safeParse({ ...pedido, lineas: [{ ...linea, cantidad: 1.5 }] }).success).toBe(false);
  });
});
