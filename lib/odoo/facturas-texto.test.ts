import { describe, expect, it } from "vitest";
import { mensajeComprobante, nombreArchivoComprobante, tituloComprobante } from "./facturas-texto";

describe("textos del comprobante", () => {
  it("nombra el archivo por la serie y el correlativo", () => {
    expect(nombreArchivoComprobante("BOL B001-00000045")).toBe("B001-00000045.pdf");
    expect(nombreArchivoComprobante("INV/2026/00012")).toBe("INV_2026_00012.pdf");
    expect(nombreArchivoComprobante("")).toBe("comprobante.pdf");
  });

  it("dice si es boleta o factura", () => {
    expect(tituloComprobante("BOL B001-00000045")).toBe("Boleta B001-00000045");
    expect(tituloComprobante("FAC F001-00000123")).toBe("Factura F001-00000123");
    expect(tituloComprobante("INV/2026/00012")).toBe("Comprobante INV/2026/00012");
  });

  it("arma el mensaje para el cliente", () => {
    expect(mensajeComprobante("BOL B001-00000045", "P-120")).toBe(
      "Hola, te enviamos tu boleta B001-00000045 del pedido P-120. Gracias por tu compra en Plexiacril.",
    );
  });
});
