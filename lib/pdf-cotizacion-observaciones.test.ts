import { describe, expect, it } from "vitest";
import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { generarPdfCotizacion } from "./pdf-cotizacion";
import { textoCotizacion } from "./compartir";
import type { Cotizacion, LineaGuardada } from "./cotizaciones";

const linea = (posicion: number): LineaGuardada =>
  ({
    posicion,
    productoId: 1,
    nombre: "Plancha",
    codigo: null,
    descripcion: null,
    cantidad: 1,
    precioUnitario: 10,
    corte: null,
    terminado: null,
    importe: 10,
  }) as LineaGuardada;

const cotizacion = (extra: Partial<Cotizacion> = {}) =>
  ({
    id: "11111111-1111-1111-1111-111111111111",
    odooOrderName: "S00001",
    cliente: { id: 1, nombre: "Cliente", documento: null, telefono: null, contacto: null },
    creadoEn: "2027-01-10T15:00:00Z",
    lineas: [linea(1)],
    montoTotal: 10,
    montoSinImpuestos: null,
    montoImpuestos: null,
    notas: "Solo para el taller",
    observaciones: null,
    ...extra,
  }) as unknown as Cotizacion;

/** Todo el texto que dibuja el PDF (las fuentes estándar lo escriben como cadenas hexadecimales). */
async function textoDe(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  let texto = "";
  for (const pagina of doc.getPages()) {
    const contenido = pagina.node.Contents();
    const flujos = contenido && "asArray" in contenido ? contenido.asArray() : contenido ? [contenido] : [];
    for (const ref of flujos) {
      const flujo = doc.context.lookup(ref as never);
      if (!(flujo instanceof PDFRawStream)) continue;
      const crudo = Buffer.from(decodePDFRawStream(flujo).decode()).toString("latin1");
      for (const [, hex] of crudo.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        texto += Buffer.from(hex, "hex").toString("latin1") + "\n";
      }
    }
  }
  return texto;
}

describe("observaciones de la cotización", () => {
  it("salen en el PDF, y las notas internas no", async () => {
    const pdf = await generarPdfCotizacion(cotizacion({ observaciones: "Entrega en 5 días hábiles" }), null);
    const texto = await textoDe(pdf);
    expect(texto).toContain("OBSERVACIONES");
    expect(texto).toContain("Entrega en 5 días hábiles");
    expect(texto).not.toContain("Solo para el taller");
  });

  it("sin observaciones no hay sección", async () => {
    const texto = await textoDe(await generarPdfCotizacion(cotizacion(), null));
    expect(texto).not.toContain("OBSERVACIONES");
  });

  it("un texto largo se reparte en renglones y hojas sin perderse", async () => {
    const largo = Array.from({ length: 400 }, (_, i) => `Condición número ${i + 1} de la venta`).join(". ");
    const pdf = await generarPdfCotizacion(cotizacion({ observaciones: largo }), null);
    // Los renglones se cortan donde toca: se compara sin saltos.
    const texto = (await textoDe(pdf)).replace(/\s+/g, " ");
    expect(texto).toContain("Condición número 1 de la venta.");
    expect(texto).toContain("Condición número 400 de la venta");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(1);
  });

  it("respeta los saltos de línea que escribió la persona", async () => {
    const pdf = await generarPdfCotizacion(cotizacion({ observaciones: "Primera condición\nSegunda condición" }), null);
    const lineas = (await textoDe(pdf)).split("\n");
    expect(lineas).toContain("Primera condición");
    expect(lineas).toContain("Segunda condición");
  });

  it("van en el texto que se comparte, sin las notas internas", () => {
    const t = textoCotizacion(cotizacion({ observaciones: "Entrega en 5 días hábiles" }));
    expect(t).toContain("OBSERVACIONES\nEntrega en 5 días hábiles");
    expect(t).not.toContain("Solo para el taller");
  });
});
