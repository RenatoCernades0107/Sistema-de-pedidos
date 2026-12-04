import { describe, expect, it } from "vitest";
import { ANCHO_TICKET, clienteDeTicket, generarPdfTicket } from "./pdf-ticket";
import { PDFDocument } from "pdf-lib";

describe("clienteDeTicket", () => {
  it("sin cliente, a nombre de clientes varios", () => {
    expect(clienteDeTicket(null, null)).toEqual({ nombre: "CLIENTES VARIOS", documento: "00000000" });
    expect(clienteDeTicket("  ", "123")).toEqual({ nombre: "CLIENTES VARIOS", documento: "00000000" });
  });
  it("con cliente respeta su nombre y documento", () => {
    expect(clienteDeTicket("Ana Pérez", "45678912")).toEqual({ nombre: "Ana Pérez", documento: "45678912" });
    expect(clienteDeTicket("Ana Pérez", null).documento).toBe("00000000");
  });
});

describe("generarPdfTicket", () => {
  const base = {
    numero: "NV-001",
    fecha: "2026-12-04 15:30",
    pedido: "PED-1",
    total: 120,
    pagado: 50,
    lineas: [
      { descripcion: "Caja para rifas y sorteos con tapa y cerradura de acrílico transparente", cantidad: 2, importe: 100 },
      { descripcion: "Corte láser", cantidad: null, importe: 20 },
    ],
  };
  it("sale de 80 mm de ancho y crece con las líneas", async () => {
    const corto = await PDFDocument.load(await generarPdfTicket({ ...base, tipo: "nota_venta" }));
    const largo = await PDFDocument.load(
      await generarPdfTicket({ ...base, tipo: "boleta", lineas: Array.from({ length: 30 }, () => base.lineas[0]) }),
    );
    expect(corto.getPage(0).getWidth()).toBeCloseTo(ANCHO_TICKET);
    expect(largo.getPage(0).getHeight()).toBeGreaterThan(corto.getPage(0).getHeight() * 2);
    expect(corto.getPageCount()).toBe(1);
  });
});
