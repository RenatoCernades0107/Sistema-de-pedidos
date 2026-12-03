import { describe, expect, it } from "vitest";
import { mensajeComprobante, nombreArchivoComprobante, textoOperaciones, tituloComprobante } from "./facturas-texto";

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

describe("textoOperaciones", () => {
  const bcp = "BCP · Soles · 191-2401358040";
  const bbva = "BBVA · Soles · 0011-0814";

  it("junta banco y operación de cada abono", () => {
    expect(textoOperaciones([{ cuenta: bcp, operacion: "123456" }, { cuenta: bcp, operacion: "777" }])).toBe(
      "BCP · 123456 | BCP · 777",
    );
  });

  it("si el texto ya nombra el banco (BBVA no da número), no lo repite", () => {
    expect(textoOperaciones([{ cuenta: bbva, operacion: "BBVA" }])).toBe("BBVA");
    expect(textoOperaciones([{ cuenta: bbva, operacion: "bbva 15:32" }])).toBe("bbva 15:32");
  });

  it("deja fuera los abonos sin texto y no repite", () => {
    expect(textoOperaciones([{ cuenta: null, operacion: null }, { cuenta: bcp, operacion: "  " }])).toBeNull();
    expect(textoOperaciones([{ cuenta: bcp, operacion: "1" }, { cuenta: bcp, operacion: "1" }])).toBe("BCP · 1");
    expect(textoOperaciones([{ cuenta: null, operacion: "ABC" }])).toBe("ABC");
  });
});
