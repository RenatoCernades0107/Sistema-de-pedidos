/**
 * El ticket de 80 mm como página HTML, para imprimirlo igual que lo hace el
 * Punto de Venta de Odoo. Un PDF mandado a una impresora térmica pasa por el
 * visor de PDF del navegador: lo encaja en una hoja de tamaño fijo (queda papel
 * en blanco arriba) y lo convierte en imagen, y el texto sale corrido y borroso.
 * Con HTML, el texto lo imprime la impresora y el papel corta donde termina.
 */

import { money } from "./formato";
import { TITULO_TICKET, clienteDeTicket, type DatosTicket } from "./pdf-ticket";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function generarHtmlTicket(d: DatosTicket): string {
  const e = d.empresa ?? {};
  const lugar = [e.direccion, e.distrito].map((t) => t?.trim()).filter(Boolean).join(", ");
  const tel = [e.telefono, e.celular?.split(/[,;]/)[0]].map((t) => t?.trim()).filter(Boolean).join(" / ");
  const cliente = clienteDeTicket(d.cliente, d.documento);
  const etiquetaDoc = cliente.documento.length === 11 ? "RUC" : "DNI";
  const saldo = Math.max(0, d.total - d.pagado);
  const par = (izq: string, der: string, clase = "") =>
    `<div class="par ${clase}"><span>${esc(izq)}</span><span class="der">${esc(der)}</span></div>`;

  const lineas = d.lineas.map((l) => {
    const cant = l.cantidad && l.cantidad > 0 ? `${Number.isInteger(l.cantidad) ? l.cantidad : l.cantidad.toFixed(2)} x ` : "";
    return par(`${cant}${l.descripcion}`, l.importe == null ? "" : money(l.importe));
  }).join("");

  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>${esc(TITULO_TICKET[d.tipo])} ${esc(d.numero)}</title>
<style>
  @page { margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body { width: 72mm; margin: 0 auto; padding: 2mm 0 6mm; font: 12px/1.35 Arial, Helvetica, sans-serif; }
  .c { text-align: center; }
  .b { font-weight: bold; }
  .grande { font-size: 15px; }
  .chico { font-size: 11px; }
  hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
  .par { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
  .der { text-align: right; white-space: nowrap; }
  .total { font-size: 15px; font-weight: bold; }
  .esp { height: 6px; }
</style></head><body>
${e.razonSocial?.trim() ? `<div class="c b grande">${esc(e.razonSocial.trim())}</div>` : ""}
${e.ruc?.trim() ? `<div class="c b">RUC ${esc(e.ruc.trim())}</div>` : ""}
${lugar ? `<div class="c chico">${esc(lugar)}</div>` : ""}
${tel ? `<div class="c chico">Tel. ${esc(tel)}</div>` : ""}
<hr>
<div class="c b">${esc(TITULO_TICKET[d.tipo])}</div>
<div class="c b grande">${esc(d.numero)}</div>
<hr>
${par("Fecha:", d.fecha)}
${par("Pedido:", d.pedido)}
${d.ordenCompra?.trim() ? `<div>Orden de compra: ${esc(d.ordenCompra.trim())}</div>` : ""}
<div>Cliente: ${esc(cliente.nombre)}</div>
<div>${etiquetaDoc}: ${esc(cliente.documento)}</div>
<hr>
${par("DESCRIPCIÓN", "IMPORTE", "b chico")}
<hr>
${lineas}
<hr>
${par("TOTAL", money(d.total), "total")}
${d.pagado > 0 ? par("Pagado", money(d.pagado)) : ""}
${par("Saldo", money(saldo), saldo > 0 ? "b" : "")}
${d.entregado && d.entregado > 0 ? par("Efectivo entregado", money(d.entregado)) + par("Vuelto", money(Math.max(0, d.entregado - d.pagado)), "b") : ""}
<div class="esp"></div>
${d.tipo === "nota_venta" ? `<div class="c chico">Documento sin valor tributario.<br>Canjeable por boleta o factura.</div><div class="esp"></div>` : ""}
<div class="c b">¡Gracias por su compra!</div>
</body></html>`;
}
