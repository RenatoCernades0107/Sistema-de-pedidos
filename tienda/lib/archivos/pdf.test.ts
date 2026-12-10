import { describe, expect, it } from "vitest";
import { analizarPdf, MM_POR_PUNTO, PdfSinVectores, type ModuloPdfjs } from "./pdf";

/** pdf.js para Node (sin worker: en Node usa uno "falso" en el mismo hilo). */
const pdfjs = async () => (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as ModuloPdfjs;

/**
 * Un PDF mínimo escrito a mano (con su tabla xref correcta): una o varias
 * páginas de `ancho × alto` pt, cada una con su flujo de contenido.
 */
function pdfMinimo(paginas: string[], ancho = 283.4646, alto = 141.7323, extra: { recursos?: string; objetos?: string[] } = {}): Uint8Array {
  const n = paginas.length;
  const objs: string[] = [];
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${paginas.map((_, i) => `${3 + 2 * i} 0 R`).join(" ")}] /Count ${n} >>`);
  paginas.forEach((c, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ancho} ${alto}] /Contents ${4 + 2 * i} 0 R${extra.recursos ? ` /Resources ${extra.recursos}` : ""} >>`);
    objs.push(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
  });
  objs.push(...(extra.objetos ?? []));
  let s = "%PDF-1.4\n";
  const desplazamientos: number[] = [];
  objs.forEach((o, i) => {
    desplazamientos.push(s.length);
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${desplazamientos.map((d) => `${String(d).padStart(10, "0")} 00000 n \n`).join("")}`;
  s += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(s);
}

/** mm → pt (para escribir el contenido en milímetros). */
const pt = (mm: number) => (mm / MM_POR_PUNTO).toFixed(4);

describe("lector PDF vectorial", () => {
  it("mide un rectángulo trazado de 80 × 40 mm con un agujero circular de 10 mm", async () => {
    // Rectángulo a 10 mm del borde; círculo (4 cúbicas) de radio 5 mm en (50, 25) mm.
    const k = 0.5523 * 5;
    const c = (x: number, y: number) => `${pt(x)} ${pt(y)}`;
    const contenido = [
      `0.25 w ${c(10, 10)} m ${c(90, 10)} l ${c(90, 50)} l ${c(10, 50)} l h S`,
      `${c(55, 30)} m ${c(55, 30 + k)} ${c(50 + k, 35)} ${c(50, 35)} c ${c(50 - k, 35)} ${c(45, 30 + k)} ${c(45, 30)} c`,
      `${c(45, 30 - k)} ${c(50 - k, 25)} ${c(50, 25)} c ${c(50 + k, 25)} ${c(55, 30 - k)} ${c(55, 30)} c h S`,
    ].join("\n");
    const r = await analizarPdf(pdfMinimo([contenido]), await pdfjs());
    expect(r.formato).toBe("pdf");
    expect(r.unidadSugerida).toBe("mm");
    expect(r.ancho).toBeCloseTo(80, 2);
    expect(r.alto).toBeCloseTo(40, 2);
    // 240 (rectángulo) + 2π·5 (círculo, aplanado en tramos de ~1 mm)
    expect(r.longitud).toBeCloseTo(240 + 10 * Math.PI, 0);
    expect(r.contornos).toBe(2);
    expect(r.entidades).toBe(2);
    expect(r.previa.startsWith("<svg")).toBe(true);
    expect(r.previa).toContain("<path");
    expect(r.avisos.some((a) => a.includes("abierto"))).toBe(false);
  });

  it("sigue las transformaciones (cm) y no duplica un relleno con su borde", async () => {
    // Un cuadrado de 10 pt escalado ×2 con `cm` → 20 pt; pintado como relleno y luego como trazo.
    const contenido = "q 2 0 0 2 20 20 cm 0 0 m 10 0 l 10 10 l 0 10 l h f 0 0 m 10 0 l 10 10 l 0 10 l h S Q";
    const r = await analizarPdf(pdfMinimo([contenido]), await pdfjs());
    expect(r.ancho).toBeCloseTo(20 * MM_POR_PUNTO, 3);
    expect(r.alto).toBeCloseTo(20 * MM_POR_PUNTO, 3);
    expect(r.entidades).toBe(1);
    expect(r.longitud).toBeCloseTo(80 * MM_POR_PUNTO, 3);
  });

  it("ignora un fondo blanco del tamaño de la hoja y avisa de los trazos abiertos", async () => {
    const contenido = `1 g 0 0 ${pt(100)} ${pt(50)} re f 0 G ${pt(10)} ${pt(10)} m ${pt(40)} ${pt(10)} l S`;
    const r = await analizarPdf(pdfMinimo([contenido], Number(pt(100)), Number(pt(50))), await pdfjs());
    expect(r.ancho).toBeCloseTo(30, 2);
    expect(r.longitud).toBeCloseTo(30, 2);
    expect(r.avisos.some((a) => a.includes("abierto"))).toBe(true);
    expect(r.avisos.some((a) => a.includes("fondo"))).toBe(true);
  });

  it("los recortes (W n) no son cortes", async () => {
    const contenido = `0 0 50 50 re W n 10 10 m 20 10 l 20 20 l h S`;
    const r = await analizarPdf(pdfMinimo([contenido]), await pdfjs());
    expect(r.entidades).toBe(1);
    expect(r.ancho).toBeCloseTo(10 * MM_POR_PUNTO, 3);
  });

  it("si la primera página está vacía, analiza la siguiente con dibujo y lo avisa", async () => {
    const r = await analizarPdf(pdfMinimo(["", `0 0 m ${pt(25)} 0 l ${pt(25)} ${pt(25)} l h S`]), await pdfjs());
    expect(r.ancho).toBeCloseTo(25, 2);
    expect(r.avisos.some((a) => a.includes("2 páginas") && a.includes("página 2"))).toBe(true);
  });

  it("un PDF escaneado (solo imagen) da PdfSinVectores con un mensaje claro", async () => {
    // Una imagen en línea de 2 × 2 píxeles, escalada a toda la hoja.
    const contenido = "q 200 0 0 100 0 0 cm BI /W 2 /H 2 /CS /G /BPC 8 ID \x00\xff\xff\x00 EI Q";
    const error = await analizarPdf(pdfMinimo([contenido]), await pdfjs()).catch((e) => e);
    expect(error).toBeInstanceOf(PdfSinVectores);
    expect((error as Error).message).toMatch(/imágenes/);
  });

  it("un archivo que no es PDF da un error legible", async () => {
    await expect(analizarPdf(new TextEncoder().encode("hola"), await pdfjs())).rejects.toThrow(/no es un PDF válido/);
  });
});
