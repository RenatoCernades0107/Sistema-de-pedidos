/**
 * El ticket de un pedido: el comprobante largo y angosto de 80 mm que sale de
 * una impresora térmica (boleta, factura o nota de venta).
 *
 * La página mide 80 mm de ancho y tanto de alto como haga falta: se calcula
 * antes de dibujar, así la impresora corta justo al final del ticket.
 *
 * Con `pdf-lib` y Helvetica, igual que la cotización. Un ticket no es el
 * comprobante electrónico: el PDF con QR de SUNAT sigue siendo el de Odoo.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { aWinAnsi, partirEnRenglones } from "./pdf-cotizacion";
import { money } from "./formato";
import type { ConfigEmpresa } from "./empresa-config";

export type TipoTicket = "boleta" | "factura" | "nota_venta";

export const TITULO_TICKET: Record<TipoTicket, string> = {
  boleta: "BOLETA DE VENTA ELECTRÓNICA",
  factura: "FACTURA ELECTRÓNICA",
  nota_venta: "NOTA DE VENTA",
};

/** A quién se le vende cuando no se dice: es lo que pide una nota de venta sin cliente. */
export const CLIENTE_VARIOS = { nombre: "CLIENTES VARIOS", documento: "00000000" } as const;

export interface LineaTicket {
  descripcion: string;
  /** Cuántas unidades; `null` si no es una cantidad que el cliente entienda (planchas de un corte). */
  cantidad: number | null;
  importe: number | null;
}

export interface DatosTicket {
  tipo: TipoTicket;
  /** "B001-00000045", o el código del pedido en una nota de venta. */
  numero: string;
  /** "04/12/2026 15:30". */
  fecha: string;
  pedido: string;
  /** La orden de compra del cliente, si mandó una. */
  ordenCompra?: string | null;
  /** Sin cliente (o `null`): "CLIENTES VARIOS". */
  cliente?: string | null;
  /** DNI o RUC. Sin él, el de clientes varios. */
  documento?: string | null;
  lineas: LineaTicket[];
  total: number;
  pagado: number;
  /** Nota en efectivo: con cuánto pagó el cliente. Saca el vuelto en el ticket. */
  entregado?: number | null;
  empresa?: Partial<ConfigEmpresa>;
}

/** Los 80 mm del papel, en puntos (1 mm = 2,835 pt). */
export const ANCHO_TICKET = 226.77;
const M = 8;
const UTIL = ANCHO_TICKET - 2 * M;
const NEGRO = rgb(0, 0, 0);

/**
 * El cliente tal como sale en el ticket. Una nota de venta sin cliente, o con
 * uno sin documento, sale a nombre de clientes varios: no se le inventa un DNI
 * a una persona con nombre.
 */
export function clienteDeTicket(nombre?: string | null, documento?: string | null) {
  const n = nombre?.trim();
  const d = documento?.trim();
  if (!n) return { ...CLIENTE_VARIOS };
  return { nombre: n, documento: d || CLIENTE_VARIOS.documento };
}

type Renglon =
  | { t: "texto"; s: string; negrita?: boolean; tamano: number; centro?: boolean }
  | { t: "par"; izq: string; der: string; negrita?: boolean; tamano: number }
  | { t: "linea" }
  | { t: "espacio"; alto: number };

export async function generarPdfTicket(d: DatosTicket): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fuente = (b?: boolean): PDFFont => (b ? negrita : normal);

  const r: Renglon[] = [];
  const texto = (s: string, o: { negrita?: boolean; tamano?: number; centro?: boolean } = {}) => {
    const tamano = o.tamano ?? 8;
    for (const linea of partirEnRenglones(s, fuente(o.negrita), tamano, UTIL)) {
      if (linea) r.push({ t: "texto", s: linea, negrita: o.negrita, tamano, centro: o.centro });
    }
  };
  const par = (izq: string, der: string, o: { negrita?: boolean; tamano?: number } = {}) =>
    r.push({ t: "par", izq: aWinAnsi(izq), der: aWinAnsi(der), negrita: o.negrita, tamano: o.tamano ?? 8 });
  const linea = () => r.push({ t: "linea" });
  const espacio = (alto = 4) => r.push({ t: "espacio", alto });

  /* Encabezado: la empresa. */
  const e = d.empresa ?? {};
  if (e.razonSocial?.trim()) texto(e.razonSocial.trim(), { negrita: true, tamano: 10, centro: true });
  if (e.ruc?.trim()) texto(`RUC ${e.ruc.trim()}`, { centro: true, negrita: true });
  const lugar = [e.direccion, e.distrito].map((t) => t?.trim()).filter(Boolean).join(", ");
  if (lugar) texto(lugar, { centro: true, tamano: 7.5 });
  const tel = [e.telefono, e.celular?.split(/[,;]/)[0]].map((t) => t?.trim()).filter(Boolean).join(" / ");
  if (tel) texto(`Tel. ${tel}`, { centro: true, tamano: 7.5 });
  espacio(6);

  /* Qué es y su número. */
  linea();
  texto(TITULO_TICKET[d.tipo], { negrita: true, tamano: 9, centro: true });
  texto(d.numero, { negrita: true, tamano: 10, centro: true });
  linea();
  espacio();

  /* Fecha y cliente. */
  const cliente = clienteDeTicket(d.cliente, d.documento);
  const etiquetaDoc = cliente.documento.length === 11 ? "RUC" : "DNI";
  par("Fecha:", d.fecha);
  par("Pedido:", d.pedido);
  if (d.ordenCompra?.trim()) texto(`Orden de compra: ${d.ordenCompra.trim()}`);
  texto(`Cliente: ${cliente.nombre}`);
  texto(`${etiquetaDoc}: ${cliente.documento}`);
  espacio();

  /* Productos. */
  linea();
  par("DESCRIPCIÓN", "IMPORTE", { negrita: true, tamano: 7.5 });
  linea();
  for (const l of d.lineas) {
    const cant = l.cantidad && l.cantidad > 0 ? `${Number.isInteger(l.cantidad) ? l.cantidad : l.cantidad.toFixed(2)} x ` : "";
    const importe = l.importe == null ? "" : money(l.importe);
    // El importe va en el último renglón de la descripción, alineado a la derecha.
    const ancho = UTIL - normal.widthOfTextAtSize(importe || "0", 8) - 6;
    const partes = partirEnRenglones(`${cant}${l.descripcion}`, normal, 8, ancho);
    partes.forEach((p, i) => (i === partes.length - 1 ? par(p, importe) : texto(p)));
  }
  linea();

  /* Totales. */
  const saldo = Math.max(0, d.total - d.pagado);
  par("TOTAL", money(d.total), { negrita: true, tamano: 10 });
  if (d.pagado > 0) par("Pagado", money(d.pagado));
  par("Saldo", money(saldo), { negrita: saldo > 0 });
  if (d.entregado && d.entregado > 0) {
    par("Efectivo entregado", money(d.entregado));
    par("Vuelto", money(Math.max(0, d.entregado - d.pagado)), { negrita: true });
  }
  espacio(8);

  if (d.tipo === "nota_venta") {
    texto("Documento sin valor tributario.", { centro: true, tamano: 7 });
    texto("Canjeable por boleta o factura.", { centro: true, tamano: 7 });
    espacio(4);
  }
  texto("¡Gracias por su compra!", { centro: true, negrita: true });
  espacio(14);

  /* Alto: lo que sumen los renglones, y se dibuja de arriba abajo. */
  const alto = (x: Renglon) => (x.t === "espacio" ? x.alto : x.t === "linea" ? 5 : x.tamano + 3);
  const total = r.reduce((s, x) => s + alto(x), 2 * M);
  const pagina = pdf.addPage([ANCHO_TICKET, total]);

  let y = total - M;
  for (const x of r) {
    const h = alto(x);
    if (x.t === "texto") {
      const w = fuente(x.negrita).widthOfTextAtSize(x.s, x.tamano);
      pagina.drawText(x.s, {
        x: x.centro ? (ANCHO_TICKET - w) / 2 : M,
        y: y - x.tamano,
        size: x.tamano,
        font: fuente(x.negrita),
        color: NEGRO,
      });
    } else if (x.t === "par") {
      const f = fuente(x.negrita);
      pagina.drawText(x.izq, { x: M, y: y - x.tamano, size: x.tamano, font: f, color: NEGRO });
      const w = f.widthOfTextAtSize(x.der, x.tamano);
      pagina.drawText(x.der, { x: ANCHO_TICKET - M - w, y: y - x.tamano, size: x.tamano, font: f, color: NEGRO });
    } else if (x.t === "linea") {
      pagina.drawLine({
        start: { x: M, y: y - 2 },
        end: { x: ANCHO_TICKET - M, y: y - 2 },
        thickness: 0.6,
        color: NEGRO,
        dashArray: [2, 2],
      });
    }
    y -= h;
  }

  return pdf.save();
}
