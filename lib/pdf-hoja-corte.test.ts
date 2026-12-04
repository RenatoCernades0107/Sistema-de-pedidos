import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { generarPdfCotizacion } from "./pdf-cotizacion";
import { generarPdfHojaCorte, nombreArchivoHoja, tieneHojaDeCorte, unirPdfs } from "./pdf-hoja-corte";
import type { Cotizacion, LineaGuardada } from "./cotizaciones";
import type { CorteGuardado } from "./cortes/guardado";

const panel = (x1: number, y1: number, x2: number, y2: number, f: number, k: number) => ({
  x1,
  y1,
  x2,
  y2,
  libre: false,
  piezaId: `f${f}#${k}`,
});

/** Un corte láser: dos planchas de 122×244, una con una fracción cobrada. */
const corte = {
  version: 1,
  grupoId: "g",
  material: "Acrílico ECO",
  color: "Cristal",
  espesorMm: 3,
  modalidad: "laser",
  lugar: "taller",
  rotable: true,
  piezas: [
    { ancho: 60, alto: 80, cantidad: 4 },
    { ancho: 30, alto: 30, cantidad: 2, forma: { figura: "circulo", ancho: 30 } },
  ],
  formato: { codigo: "F8E024", ancho: 122, alto: 244, precio: 100 },
  planchas: [
    {
      origen: { tipo: "plancha" },
      ancho: 122,
      alto: 244,
      usoPct: 70,
      piezas: 4,
      cobro: { nombre: "1", factor: 1, recargoPct: 0, ancho: 122, alto: 244, monto: 100 },
      paneles: [
        panel(0, 0, 60, 80, 1, 0),
        panel(60, 0, 120, 80, 1, 1),
        panel(0, 80, 60, 160, 1, 2),
        panel(60, 80, 120, 160, 1, 3),
        { x1: 0, y1: 160, x2: 122, y2: 244, libre: true },
      ],
    },
    {
      origen: { tipo: "plancha" },
      ancho: 122,
      alto: 244,
      usoPct: 10,
      piezas: 2,
      cobro: { nombre: "1/4", factor: 0.25, recargoPct: 0, ancho: 61, alto: 122, monto: 30 },
      paneles: [
        panel(0, 0, 30, 30, 2, 0),
        panel(30, 0, 60, 30, 2, 1),
        { x1: 0, y1: 30, x2: 61, y2: 122, libre: true },
        { x1: 61, y1: 0, x2: 122, y2: 244, libre: true, sobrante: true },
        { x1: 0, y1: 122, x2: 61, y2: 244, libre: true, sobrante: true },
      ],
    },
  ],
  montoMaterial: 130,
  montoServicio: 20,
  total: 150,
  minutosLaser: 12,
  desglose: [],
  servicio: { productoId: 1, codigo: "SERV", nombre: "Corte láser" },
  sobrantes: false,
} as unknown as CorteGuardado;

const linea = (posicion: number, conCorte: boolean): LineaGuardada =>
  ({
    posicion,
    productoId: 1,
    nombre: conCorte ? "Plancha" : "Llavero",
    codigo: null,
    descripcion: null,
    cantidad: 2,
    precioUnitario: 10,
    corte: conCorte ? corte : null,
    terminado: null,
    importe: 150,
  }) as LineaGuardada;

const cotizacion = (lineas: LineaGuardada[]) =>
  ({
    id: "11111111-1111-1111-1111-111111111111",
    odooOrderName: "S04254",
    cliente: { id: 1, nombre: "Inversiones Ñandú S.A.C.", documento: "20123456789", telefono: null, contacto: null },
    creadoEn: "2027-01-10T15:00:00Z",
    lineas,
    montoTotal: 150,
    montoSinImpuestos: 127.12,
    montoImpuestos: 22.88,
  }) as unknown as Cotizacion;

describe("hoja de corte en PDF", () => {
  it("solo hay hoja si alguna línea se corta", () => {
    expect(tieneHojaDeCorte(cotizacion([linea(1, false)]))).toBe(false);
    expect(tieneHojaDeCorte(cotizacion([linea(1, false), linea(2, true)]))).toBe(true);
  });

  it("genera un PDF válido con las planchas dibujadas", async () => {
    const bytes = await generarPdfHojaCorte(cotizacion([linea(1, true)]), null, { empresa: { razonSocial: "Plexiacril SAC", ruc: "20600000001" } });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(doc.getTitle()).toBe("Hoja de corte S04254");
  });

  it("junto con la cotización suma las hojas una detrás de la otra", async () => {
    const c = cotizacion([linea(1, true)]);
    const solo = await generarPdfCotizacion(c, null);
    const hoja = await generarPdfHojaCorte(c, null);
    const junto = await unirPdfs([solo, hoja]);
    const [a, b, j] = await Promise.all([solo, hoja, junto].map((x) => PDFDocument.load(x)));
    expect(j.getPageCount()).toBe(a.getPageCount() + b.getPageCount());
  });

  it("el nombre del archivo es ASCII", () => {
    expect(nombreArchivoHoja(cotizacion([]))).toBe("Hoja-de-corte-S04254.pdf");
  });
});
