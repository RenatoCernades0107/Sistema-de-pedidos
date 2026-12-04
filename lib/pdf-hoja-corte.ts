/**
 * La hoja de corte de una cotización en PDF: lo que el taller se lleva a la
 * mesa, con la misma cabecera y los mismos colores que el PDF de la cotización
 * (`pdf-cotizacion.ts`) para que, juntas, parezcan un solo documento.
 *
 * Una sección por corte: sus piezas numeradas por medida y cada plancha dibujada
 * a escala —de dónde sale, qué pieza va dónde y qué pedazo se corta primero
 * cuando se cobra una fracción—. Nunca lleva precios: es la hoja que se puede
 * mandar al cliente o dejar en el taller.
 *
 * Con `pdf-lib` y Helvetica estándar, como la cotización: corre en cualquier
 * route handler de Node.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { referenciaDe, type Cotizacion } from "./cotizaciones";
import { EMPRESA } from "./compartir";
import { fechaCompleta } from "./formato";
import { diaEnLima } from "./fecha";
import type { ConfigEmpresa } from "./empresa-config";
import { filaDe } from "./cortes/calcular";
import { fraccionEnPalabras, planchasPorFormato, totalPiezas } from "./cortes/guardado";
import { formaEnPanel, nombreForma, puntoApaisado, type FormaPieza, type Pt } from "./cortes/figuras";
import { cortesParaPlano, resumenCortes } from "./cortes/metros";
import type { Panel } from "./cortes/optimizador";
import { origenDePlancha, piezasDePlancha, seCorta, vistaDeCorte, type VistaCorte } from "./hoja-corte";
import {
  A4,
  AZUL,
  FONDO,
  GRIS,
  LINEA,
  MARGEN,
  NEGRO,
  aWinAnsi,
  dibujarCabecera,
  escribirTexto,
  partirEnRenglones,
} from "./pdf-cotizacion";

type ParaHoja = Pick<Cotizacion, "id" | "odooOrderName" | "cliente" | "creadoEn" | "lineas">;

const n = (x: number) => String(+x.toFixed(2));
const ANCHO = A4[0] - 2 * MARGEN;
/** El borde de abajo de una hoja: de ahí no se escribe (queda el pie). */
const PIE = MARGEN + 24;
const VERDE = rgb(0.86, 0.94, 0.88);
const VERDE_BORDE = rgb(0.4, 0.62, 0.46);
const AZUL_SUAVE = rgb(0.89, 0.9, 0.99);
const GRIS_SUAVE = rgb(0.93, 0.94, 0.95);

/** ¿Tiene esta cotización algo que cortar? Sin cortes no hay hoja. */
export const tieneHojaDeCorte = (c: Pick<Cotizacion, "lineas">): boolean => c.lineas.some(seCorta);

/** "Hoja-de-corte-S04254.pdf": ASCII, para el `filename` de la descarga. */
export const nombreArchivoHoja = (c: Pick<Cotizacion, "id" | "odooOrderName">) =>
  `Hoja-de-corte-${referenciaDe(c)}`.replace(/[^\w.\-]/g, "_") + ".pdf";

/** "Cotizacion-S04254-con-hoja-de-corte.pdf". */
export const nombreArchivoCotizacionConHoja = (c: Pick<Cotizacion, "id" | "odooOrderName">) =>
  `Cotizacion-${referenciaDe(c)}-con-hoja-de-corte`.replace(/[^\w.\-]/g, "_") + ".pdf";

/** Pega los PDF uno detrás de otro, en el orden dado. */
export async function unirPdfs(pdfs: Uint8Array[]): Promise<Uint8Array> {
  const salida = await PDFDocument.create();
  for (const bytes of pdfs) {
    const origen = await PDFDocument.load(bytes);
    const paginas = await salida.copyPages(origen, origen.getPageIndices());
    for (const p of paginas) salida.addPage(p);
  }
  return salida.save();
}

/**
 * "12 piezas en 3 planchas de 122×244 cm P-122" — lo mismo que dice la hoja en
 * pantalla, sin el aviso de no girar (ese va aparte).
 */
function resumenDeCorte(v: VistaCorte): string {
  const piezas = totalPiezas(v.piezas);
  const porFormato = planchasPorFormato(v);
  const planchas =
    porFormato.length > 1
      ? porFormato
          .map(
            ({ formato: f, cantidad }, i) =>
              `${cantidad} ${i === 0 ? (cantidad === 1 ? "plancha " : "planchas ") : ""}de ${n(f.ancho)}×${n(f.alto)} cm ${f.codigo}`,
          )
          .join(" + ")
      : `${v.planchas.length} ${v.planchas.length === 1 ? "plancha" : "planchas"} de ${n(v.formato.ancho)}×${n(v.formato.alto)} cm ${v.formato.codigo}`;
  return `${v.unidades ? `${v.unidades}: ` : ""}${piezas} ${piezas === 1 ? "pieza" : "piezas"} en ${planchas}`;
}

export async function generarPdfHojaCorte(
  c: ParaHoja,
  logoPng?: Uint8Array | null,
  { empresa }: { empresa?: Partial<ConfigEmpresa> } = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const referencia = referenciaDe(c);
  pdf.setTitle(aWinAnsi(`Hoja de corte ${referencia}`));
  pdf.setAuthor(EMPRESA);
  pdf.setCreator(EMPRESA);

  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  let logo: PDFImage | null = null;
  if (logoPng) {
    try {
      logo = await pdf.embedPng(logoPng);
    } catch {
      logo = null; // Sin logo, el PDF igual sirve.
    }
  }

  let pagina: PDFPage = pdf.addPage(A4);
  let y = 0;

  const escribir = (
    texto: string,
    x: number,
    yy: number,
    { fuente = normal, tamano = 10, color = NEGRO, derecha = false } = {},
  ) => escribirTexto(pagina, texto, x, yy, fuente, { tamano, color, derecha });
  const raya = (yy: number, color = LINEA, grosor = 0.75) =>
    pagina.drawLine({ start: { x: MARGEN, y: yy }, end: { x: A4[0] - MARGEN, y: yy }, thickness: grosor, color });
  const casilla = (x: number, yy: number, lado = 9) =>
    pagina.drawRectangle({ x, y: yy, width: lado, height: lado, borderColor: NEGRO, borderWidth: 0.8, opacity: 0 });

  /** Si no cabe `alto`, sigue en una hoja nueva. */
  const asegurar = (alto: number) => {
    if (y - alto >= PIE) return;
    pagina = pdf.addPage(A4);
    y = A4[1] - MARGEN;
    escribir(`Hoja de corte ${referencia} (continuación)`, MARGEN, y, { fuente: negrita, tamano: 10, color: GRIS });
    y -= 24;
  };

  /* Cabecera y cliente. */
  y = dibujarCabecera(pagina, { normal, negrita, logo }, {
    titulo: "HOJA DE CORTE",
    referencia,
    fecha: fechaCompleta(diaEnLima(c.creadoEn)),
    empresa,
  });
  escribir("CLIENTE", MARGEN, y, { fuente: negrita, tamano: 8, color: GRIS });
  y -= 15;
  for (const r of partirEnRenglones(c.cliente.nombre, negrita, 12, ANCHO)) {
    escribir(r, MARGEN, y, { fuente: negrita, tamano: 12 });
    y -= 15;
  }
  if (c.cliente.documento) {
    escribir(`Documento: ${c.cliente.documento}`, MARGEN, y, { tamano: 10, color: GRIS });
    y -= 14;
  }
  y -= 8;

  /* Un corte tras otro. */
  const cortes = c.lineas.filter(seCorta);
  cortes.forEach((linea, i) => {
    const v = vistaDeCorte(linea);
    const formas = v.piezas.map((p) => p.forma);
    const conNombre = v.piezas.some((p) => p.nombre);

    /* Título del corte, en una franja como la cabecera de la tabla de la cotización. */
    const titulo = `${cortes.length > 1 ? `Corte ${i + 1} de ${cortes.length}  ·  ` : ""}${v.titulo}`;
    const rTitulo = partirEnRenglones(titulo, negrita, 10, ANCHO - 16);
    const rResumen = partirEnRenglones(
      `${resumenDeCorte(v)}${v.rotable ? "" : " · no girar las piezas: el material tiene veta o dibujo"}`,
      normal,
      8.5,
      ANCHO,
    );
    asegurar(rTitulo.length * 13 + 12 + rResumen.length * 11 + 16 + 3 * 16);
    y -= 4;
    const altoFranja = rTitulo.length * 13 + 8;
    pagina.drawRectangle({ x: MARGEN, y: y - altoFranja + 11, width: ANCHO, height: altoFranja, color: FONDO });
    pagina.drawRectangle({ x: MARGEN, y: y - altoFranja + 11, width: 3, height: altoFranja, color: AZUL });
    for (const r of rTitulo) {
      escribir(r, MARGEN + 10, y, { fuente: negrita, tamano: 10 });
      y -= 13;
    }
    y -= 6;
    for (const r of rResumen) {
      escribir(r, MARGEN, y, { tamano: 8.5, color: GRIS });
      y -= 11;
    }
    y -= 6;

    /* Piezas: número, medida, cantidad y casilla para marcar. */
    const X = { n: MARGEN + 4, nombre: MARGEN + 34, medida: conNombre ? MARGEN + 190 : MARGEN + 34, cant: MARGEN + 400, hecho: A4[0] - MARGEN - 20 };
    const cabecera = () => {
      pagina.drawRectangle({ x: MARGEN, y: y - 5, width: ANCHO, height: 16, color: GRIS_SUAVE });
      const op = { fuente: negrita, tamano: 7.5, color: GRIS };
      escribir("N.º", X.n, y, op);
      if (conNombre) escribir("PIEZA", X.nombre, y, op);
      escribir("MEDIDA", X.medida, y, op);
      escribir("CANT.", X.cant, y, { ...op, derecha: true });
      escribir("HECHO", X.hecho + 12, y, { ...op, derecha: true });
      y -= 18;
    };
    cabecera();
    v.piezas.forEach((p, k) => {
      if (y - 16 < PIE) {
        asegurar(1e6);
        cabecera();
      }
      const medida = p.forma ? nombreForma(p.forma) : `${n(p.ancho)} × ${n(p.alto)} cm`;
      escribir(String(k + 1), X.n, y, { fuente: negrita, tamano: 9 });
      if (conNombre && p.nombre) escribir(p.nombre, X.nombre, y, { tamano: 9 });
      escribir(medida, X.medida, y, { tamano: 9 });
      escribir(String(Math.floor(p.cantidad)), X.cant, y, { tamano: 9, derecha: true });
      casilla(X.hecho, y - 1.5);
      y -= 6;
      raya(y + 1);
      y -= 10;
    });
    y -= 8;

    /* Planchas, dos por fila y a escala. */
    const COLUMNAS = 2;
    const SEP = 16;
    const anchoCelda = (ANCHO - SEP) / COLUMNAS;
    const TOPE_ALTO = 190;
    for (let f = 0; f < v.planchas.length; f += COLUMNAS) {
      const fila = v.planchas.slice(f, f + COLUMNAS).map((p, k) => {
        const idx = f + k;
        const girar = p.alto > p.ancho;
        const W = girar ? p.alto : p.ancho;
        const H = girar ? p.ancho : p.alto;
        const escala = Math.min((anchoCelda - 14) / W, TOPE_ALTO / H);
        const cortesManual = cortesParaPlano(p, v.manual);
        const pieza = piezasDePlancha(p)
          .map((x) => `${x.cantidad} × N.º ${x.fila}`)
          .join(", ");
        const extra =
          (p.cobro.factor < 1
            ? ` · cortar primero ${fraccionEnPalabras(p.cobro.nombre)} (${n(p.cobro.ancho)}×${n(p.cobro.alto)}): el resto vuelve al almacén`
            : "") + (cortesManual ? ` · ${resumenCortes(cortesManual)}` : "");
        const rCabeza = partirEnRenglones(`Plancha ${idx + 1} de ${v.planchas.length} · ${origenDePlancha(p, v)}`, negrita, 8.5, anchoCelda - 14);
        const rPie = partirEnRenglones(`${pieza}${extra}`, normal, 7.5, anchoCelda - 14);
        return { p, girar, W, H, escala, rCabeza, rPie, alto: rCabeza.length * 11 + rPie.length * 9 + H * escala + 22 };
      });
      asegurar(Math.max(...fila.map((x) => x.alto)) + 6);
      const arriba = y;
      // Los dibujos de una fila empiezan a la misma altura, tenga el pie el largo que tenga.
      const altoPie = Math.max(...fila.map((x) => x.rCabeza.length * 11 + x.rPie.length * 9));
      fila.forEach((cel, k) => {
        const x0 = MARGEN + k * (anchoCelda + SEP);
        let yy = arriba;
        casilla(x0, yy - 0.5, 8);
        for (const r of cel.rCabeza) {
          escribir(r, x0 + 13, yy, { fuente: negrita, tamano: 8.5 });
          yy -= 11;
        }
        for (const r of cel.rPie) {
          escribir(r, x0 + 13, yy + 1, { tamano: 7.5, color: GRIS });
          yy -= 9;
        }
        yy = arriba - altoPie - 6;
        dibujarPlancha(pagina, cel.p, { x: x0, y: yy, escala: cel.escala, girar: cel.girar, W: cel.W, H: cel.H }, formas, { normal, negrita });
      });
      y = arriba - Math.max(...fila.map((x) => x.alto)) - 6;
    }

    /* Lo que el taller anota al terminar. */
    if (v.esCorte) {
      asegurar(24);
      escribir("Planchas usadas:", MARGEN, y, { tamano: 9 });
      pagina.drawLine({ start: { x: MARGEN + 80, y: y - 2 }, end: { x: MARGEN + 130, y: y - 2 }, thickness: 0.8, color: NEGRO });
      y -= 22;
    }
    y -= 8;
  });

  /* Pie de cada hoja. */
  const hojas = pdf.getPages();
  hojas.forEach((h, i) => {
    pagina = h;
    escribir(`${EMPRESA} — Hoja de corte ${referencia}`, MARGEN, MARGEN - 18, { tamano: 8, color: GRIS });
    escribir(`Página ${i + 1} de ${hojas.length}`, A4[0] - MARGEN, MARGEN - 18, { tamano: 8, color: GRIS, derecha: true });
  });

  return pdf.save();
}

/**
 * Una plancha con sus piezas, a escala y apaisada (como en pantalla: se lee
 * mejor y ocupa menos alto). `x` e `y` son la esquina de arriba a la izquierda.
 * Lo que sobra va en gris; lo que queda fuera de lo cobrado, en verde y con su
 * medida; la línea de rayas es el primer corte.
 */
function dibujarPlancha(
  pagina: PDFPage,
  p: { ancho: number; alto: number; paneles: Panel[]; cobro: { factor: number; ancho: number; alto: number } },
  { x, y, escala: k, girar, W, H }: { x: number; y: number; escala: number; girar: boolean; W: number; H: number },
  formas: (FormaPieza | undefined)[],
  { normal, negrita }: { normal: PDFFont; negrita: PDFFont },
) {
  const caja = (b: { x1: number; y1: number; x2: number; y2: number }) =>
    girar ? { x: b.y1, y: b.x1, w: b.y2 - b.y1, h: b.x2 - b.x1 } : { x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 };
  /** Un rectángulo del plano (cm, y hacia abajo) a la hoja (pt, y hacia arriba). */
  const rect = (b: { x: number; y: number; w: number; h: number }) => ({
    x: x + b.x * k,
    y: y - (b.y + b.h) * k,
    width: b.w * k,
    height: b.h * k,
  });
  const centrado = (texto: string, cx: number, cy: number, tamano: number, fuente: PDFFont, color = NEGRO) => {
    const t = aWinAnsi(texto);
    pagina.drawText(t, { x: cx - fuente.widthOfTextAtSize(t, tamano) / 2, y: cy - tamano * 0.35, size: tamano, font: fuente, color });
  };

  pagina.drawRectangle({ x, y: y - H * k, width: W * k, height: H * k, borderColor: GRIS, borderWidth: 0.8, color: rgb(1, 1, 1) });

  for (const panel of p.paneles) {
    const b = caja(panel);
    const r = rect(b);
    if (panel.libre) {
      // Lo que queda fuera de lo cobrado vuelve al almacén; lo demás es desperdicio.
      const sobrante = !!panel.sobrante;
      pagina.drawRectangle({
        ...r,
        color: sobrante ? VERDE : GRIS_SUAVE,
        borderColor: sobrante ? VERDE_BORDE : LINEA,
        borderWidth: 0.5,
      });
      if (sobrante && r.width > 56 && r.height > 18) {
        centrado("Sobrante", r.x + r.width / 2, r.y + r.height / 2 + 4, 7, negrita, rgb(0.2, 0.4, 0.27));
        centrado(`${n(panel.x2 - panel.x1)}×${n(panel.y2 - panel.y1)}`, r.x + r.width / 2, r.y + r.height / 2 - 5, 6.5, normal, rgb(0.2, 0.4, 0.27));
      }
      continue;
    }

    const fila = filaDe(panel.piezaId ?? "");
    const forma = formas[fila - 1];
    const medida = `${n(panel.x2 - panel.x1)}×${n(panel.y2 - panel.y1)}`;
    pagina.drawRectangle({
      ...r,
      color: forma ? undefined : AZUL_SUAVE,
      borderColor: AZUL,
      borderOpacity: forma ? 0.35 : 1,
      borderWidth: forma ? 0.4 : 0.7,
    });
    let cx = r.x + r.width / 2;
    let cy = r.y + r.height / 2;
    if (forma) {
      const f = formaEnPanel(forma, panel);
      const punto = ([a, bb]: Pt): Pt => (girar ? puntoApaisado(panel, [a, bb]) : [a, bb]);
      const trazo = (pts: Pt[]) => `M${pts.map((q) => punto(q).join(",")).join("L")}Z`;
      pagina.drawSvgPath(trazo(f.contorno), { x, y, scale: k, color: AZUL_SUAVE, borderColor: AZUL, borderWidth: 0.7 });
      // pdf-lib no rellena a "par-impar": los agujeros se tapan en blanco.
      for (const a of f.agujeros) pagina.drawSvgPath(trazo(a), { x, y, scale: k, color: rgb(1, 1, 1), borderColor: AZUL, borderWidth: 0.7 });
      const [px, py] = punto(f.centro);
      cx = x + px * k;
      cy = y - py * k;
    }
    if (r.width > 11 && r.height > 11) {
      centrado(String(fila), cx, cy + (forma || r.height < 24 ? 0 : 4), 8.5, negrita);
      if (!forma && r.width > 34 && r.height > 24) centrado(medida, cx, cy - 5, 6.5, normal, GRIS);
    }
  }

  // El primer corte, cuando se cobra solo una fracción de la plancha.
  if (p.cobro.factor < 1) {
    const r = rect(caja({ x1: 0, y1: 0, x2: p.cobro.ancho, y2: p.cobro.alto }));
    pagina.drawRectangle({ ...r, borderColor: rgb(0.1, 0.1, 0.1), borderWidth: 0.9, borderDashArray: [4, 3], opacity: 0, borderOpacity: 1 });
  }

}
