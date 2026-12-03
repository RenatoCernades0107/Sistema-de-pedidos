import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { generarPdfCotizacion } from "./pdf-cotizacion";
import type { Cotizacion, LineaGuardada } from "./cotizaciones";

// Un PNG de 1×1.
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const linea = (posicion: number, terminado: boolean): LineaGuardada =>
  ({
    posicion,
    productoId: 1,
    nombre: "Caja",
    codigo: null,
    descripcion: null,
    cantidad: 1,
    precioUnitario: 10,
    corte: null,
    terminado: terminado
      ? ({ nombre: "Caja 20x10", productoCodigo: null, estandar: false, medidas: {}, opciones: [], texto: null, notas: null } as never)
      : null,
    importe: 10,
  }) as LineaGuardada;

const cotizacion = (lineas: LineaGuardada[]) =>
  ({
    id: "11111111-1111-1111-1111-111111111111",
    odooOrderName: "S00001",
    cliente: { id: 1, nombre: "Cliente", documento: null, telefono: null, contacto: null },
    creadoEn: "2027-01-10T15:00:00Z",
    lineas,
    montoTotal: 10,
    montoSinImpuestos: null,
    montoImpuestos: null,
  }) as unknown as Cotizacion;

const URL_3D = "https://app.example.com/ver-diseno/22222222-2222-2222-2222-222222222222";

async function enlacesDe(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().flatMap((p) => (p.node.Annots()?.asArray() ?? []).map((a) => String(doc.context.lookup(a))));
}

describe("PDF de la cotización con el 3D", () => {
  it("pone un enlace clicable al modelo 3D del terminado, con su foto", async () => {
    const pdf = await generarPdfCotizacion(cotizacion([linea(1, true)]), null, {
      vistas3d: { 1: { url: URL_3D, imagenPng: PNG } },
    });
    const anotaciones = await enlacesDe(pdf);
    expect(anotaciones).toHaveLength(1);
    expect(anotaciones[0]).toContain(URL_3D);
  });

  it("sin la foto, el enlace igual sale", async () => {
    const pdf = await generarPdfCotizacion(cotizacion([linea(1, true)]), null, { vistas3d: { 1: { url: URL_3D } } });
    expect(await enlacesDe(pdf)).toHaveLength(1);
  });

  it("no pone 3D en las líneas que no son terminados ni en las que no tienen enlace", async () => {
    const pdf = await generarPdfCotizacion(cotizacion([linea(1, false), linea(2, true)]), null, {
      vistas3d: { 1: { url: URL_3D, imagenPng: PNG } },
    });
    expect(await enlacesDe(pdf)).toHaveLength(0);
  });
});
