// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PDFDocument, rgb } from "pdf-lib";
import { ErrorContorno, extraerContornoVectorial, previsualizarContorno, previsualizarSobrePlano } from "./pdf-vector";

/** Una página de 400 × 300 pt: un logo con un agujero, una curva, una cota y objetos que no son del logo. */
async function pdfDePrueba(): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  const p = d.addPage([400, 300]);
  const negro = rgb(0, 0, 0);
  // Logo: rectángulo de 100 × 60 con un agujero de 60 × 20, arriba a la izquierda en la página (x 50, y 50).
  p.drawSvgPath("M 0 0 L 100 0 L 100 60 L 0 60 Z M 20 20 L 80 20 L 80 40 L 20 40 Z", { x: 50, y: 250, color: negro });
  // Una curva (arco) dentro de la región, a la derecha del rectángulo.
  p.drawSvgPath("M 0 0 C 0 -30 40 -30 40 0 Z", { x: 120, y: 220, color: negro });
  // Una cota (línea) dentro de la región: un trazo, no un relleno.
  p.drawLine({ start: { x: 60, y: 200 }, end: { x: 180, y: 200 }, thickness: 1, color: negro });
  // Un relleno que no es del logo: fuera de la región.
  p.drawRectangle({ x: 300, y: 20, width: 40, height: 30, color: rgb(1, 0, 0) });
  // Un fondo que cubre toda la página: tampoco entra (su caja excede la región).
  return d.save();
}

const REGION = { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.5 }; // 40–200 pt en X, 30–150 pt en Y (desde arriba)

describe("extraerContornoVectorial", () => {
  it("devuelve los rellenos de la región, a escala en mm, con la Y hacia arriba", async () => {
    const c = await extraerContornoVectorial(await pdfDePrueba(), { pagina: 1, region: REGION, anchoMm: 500 });
    // Rectángulo (con su agujero) + curva = 3 subtrazados; la cota y el rectángulo rojo no cuentan.
    expect(c.trazos).toHaveLength(3);
    // El logo mide de x = 50 (rectángulo) a x = 160 (curva): 110 pt → 500 mm.
    expect(c.anchoMm).toBe(500);
    expect(c.altoMm).toBeGreaterThan(0);
    // El rectángulo exterior arranca en su esquina superior izquierda: x = 0 mm.
    expect(c.trazos[0].startsWith("M 0 ")).toBe(true);
    expect(c.trazos[0].endsWith("Z")).toBe(true);
  });

  it("conserva las curvas como Bézier cúbicas, sin aproximarlas a rectas", async () => {
    const c = await extraerContornoVectorial(await pdfDePrueba(), { pagina: 1, region: REGION, anchoMm: 500 });
    expect(c.trazos.some((t) => / C /.test(t))).toBe(true);
  });

  it("escala en proporción: medio ancho, medio alto", async () => {
    const pdf = await pdfDePrueba();
    const grande = await extraerContornoVectorial(pdf, { pagina: 1, region: REGION, anchoMm: 400 });
    const chico = await extraerContornoVectorial(pdf, { pagina: 1, region: REGION, anchoMm: 200 });
    expect(chico.altoMm).toBeCloseTo(grande.altoMm / 2, 2);
  });

  it("con incluirTrazos también cuenta las líneas", async () => {
    const pdf = await pdfDePrueba();
    const sin = await extraerContornoVectorial(pdf, { pagina: 1, region: REGION, anchoMm: 500 });
    const con = await extraerContornoVectorial(pdf, { pagina: 1, region: REGION, anchoMm: 500, incluirTrazos: true });
    expect(con.trazos.length).toBeGreaterThan(sin.trazos.length);
  });

  it("explica el problema si la región no tiene relleno vectorial", async () => {
    const vacia = { x0: 0.6, y0: 0.6, x1: 0.9, y1: 0.9 };
    await expect(extraerContornoVectorial(await pdfDePrueba(), { pagina: 1, region: vacia, anchoMm: 100 })).rejects.toThrow(ErrorContorno);
  });

  it("rechaza una página que no existe", async () => {
    await expect(extraerContornoVectorial(await pdfDePrueba(), { pagina: 2, region: REGION, anchoMm: 100 })).rejects.toThrow(/no existe/);
  });
});

describe("previsualizarContorno", () => {
  it("devuelve un PNG", async () => {
    const c = await extraerContornoVectorial(await pdfDePrueba(), { pagina: 1, region: REGION, anchoMm: 500 });
    const png = Buffer.from(await previsualizarContorno(c), "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
  });
});

describe("la escala sale de la curva, no de sus puntos de control", () => {
  /** Una sola media luna: sus puntos de control se salen 40 pt de la curva por la izquierda. */
  async function pdfMediaLuna(): Promise<Uint8Array> {
    const d = await PDFDocument.create();
    const p = d.addPage([400, 300]);
    // Una curva de (100, 250) a (100, 50) con controles en x = 60 (la curva llega a x = 70), y vuelta recta.
    p.drawSvgPath("M 40 0 C 0 50 0 150 40 200 L 100 200 L 100 0 Z", { x: 60, y: 250, color: rgb(0, 0, 0) });
    return d.save();
  }

  it("el ancho pedido es el de la forma de verdad", async () => {
    const region = { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.95 };
    const c = await extraerContornoVectorial(await pdfMediaLuna(), { pagina: 1, region, anchoMm: 400 });
    // x(t) = 40·(1−t)³ + 40·t³ llega a 10 en t = ½: la forma mide 90 pt (no los 100 de los controles).
    expect(c.anchoMm).toBe(400);
    expect(c.altoMm).toBeCloseTo((200 / 90) * 400, 2);
    expect(c.transformacion.k).toBeCloseTo(400 / 90, 6);
  });
});

describe("previsualizarSobrePlano", () => {
  it("devuelve un JPEG del recorte del plano con el contorno encima", async () => {
    const pdf = await pdfDePrueba();
    const c = await extraerContornoVectorial(pdf, { pagina: 1, region: REGION, anchoMm: 500 });
    const jpeg = await previsualizarSobrePlano(pdf, { pagina: 1, region: REGION, contorno: c });
    expect(jpeg.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(jpeg.length).toBeGreaterThan(1000);
  });

  it("solo rasteriza el recorte: una región diminuta no pide un lienzo gigante", async () => {
    const pdf = await pdfDePrueba();
    const region = { x0: 0.12, y0: 0.16, x1: 0.2, y1: 0.24 };
    const c = await extraerContornoVectorial(pdf, { pagina: 1, region: REGION, anchoMm: 500 });
    const jpeg = await previsualizarSobrePlano(pdf, { pagina: 1, region, contorno: c });
    expect(jpeg.length).toBeLessThan(2_000_000);
  });
});

describe("extraerTrazosPdf", () => {
  it("lee rellenos y líneas de la página a tamaño real, en mm", async () => {
    const { extraerTrazosPdf } = await import("./pdf-vector");
    const t = await extraerTrazosPdf(await pdfDePrueba(), { pagina: 1 });
    expect(t.paginas).toBe(1);
    // Rectángulo, su agujero, la curva, la cota (abierta) y el rectángulo rojo.
    expect(t.trazos).toHaveLength(5);
    expect(t.trazos.filter((x) => !x.cerrado)).toHaveLength(1);
    // El rectángulo exterior: 100 pt = 35.28 mm de ancho.
    const xs = t.trazos[0].puntos.map((p) => p[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo((100 * 25.4) / 72, 1);
  });

  it("rechaza una página que no existe", async () => {
    const { extraerTrazosPdf } = await import("./pdf-vector");
    await expect(extraerTrazosPdf(await pdfDePrueba(), { pagina: 3 })).rejects.toThrow(/no existe/);
  });
});
