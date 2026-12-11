import type { Guia } from "../tipos";

/**
 * Emitir la boleta o la factura de un pedido y mandársela al cliente: el paso
 * «Emite el comprobante» de `OPR-03.04`.
 *
 * Sigue `components/emitir-comprobante.tsx` y `compartir-comprobante.tsx`, en la
 * tarjeta «Pago» del pedido.
 */
export const EMITIR_COMPROBANTE: Guia = {
  slug: "emitir-comprobante",
  titulo: "Emitir la boleta o la factura",
  resumen: "Desde el pedido: se emite en Odoo, va a SUNAT y se le manda al cliente por WhatsApp o correo.",
  subproceso: "OPR-03.04",
  paraQuien: ["ADF-N2-01", "ADF-N4-01"],
  minutos: 3,
  antes: [
    "El pedido registrado (con su venta en Odoo).",
    "Si es factura, que el cliente esté con su RUC; si es boleta, con DNI.",
    "El plazo de pago, si es al crédito.",
  ],
  revisada: "2026-12-11",
  partes: [
    {
      titulo: "Emitir",
      pasos: [
        {
          titulo: "Abre el pedido y toca «Emitir comprobante»",
          corto: "En el pedido, tarjeta **Pago** → **Emitir comprobante**.",
          texto:
            "Abre el pedido (menú **Pedidos**). En la tarjeta **Pago**, debajo del total, lo abonado y el saldo, toca **Emitir comprobante**.",
          captura: "01-pago.png",
          capturaAlt: "La tarjeta «Pago» con el total, lo abonado, el saldo y el botón «Emitir comprobante».",
          consejo: "El botón solo aparece si el pedido es Boleta/Factura, tiene su venta en Odoo y aún no tiene comprobante.",
        },
        {
          titulo: "Elige el tipo y el plazo",
          corto: "**Tipo**: Factura o Boleta. **Plazo de pago**. Toca **Emitir en Odoo**.",
          enHoja: true,
          texto:
            "El sistema propone **Factura** si el cliente tiene RUC y **Boleta** si tiene DNI. Revisa el **Plazo de pago** (**Pago inmediato** o los días del crédito) y toca **Emitir en Odoo**. Odoo la publica y la manda a SUNAT.",
          captura: "02-dialogo.png",
          capturaAlt: "La ventana «Emitir comprobante en Odoo» con el pedido, el total, el tipo Factura y el plazo Pago inmediato.",
          cuidado:
            "Lo que se manda a SUNAT no se deshace. Revisa el cliente, el tipo y el total antes de emitir. Una factura necesita RUC: si el cliente solo tiene DNI, va boleta.",
        },
        {
          titulo: "Revisa que quedó emitida",
          corto: "Queda el número (F… o B…) en el pedido.",
          texto:
            "En la tarjeta **Pago** aparece el **Comprobante** con su número (F… para factura, B… para boleta), el botón **Imprimir factura** y el menú del comprobante. Los números de operación de cada abono pasan solos a las observaciones de la factura.",
          captura: "03-emitido.png",
          capturaAlt: "La tarjeta «Pago» con «Imprimir factura», el comprobante F001-00000001 y el menú «Factura F001-00000001».",
        },
      ],
    },
    {
      titulo: "Mandársela al cliente",
      pasos: [
        {
          titulo: "Envíala por WhatsApp o correo",
          corto: "Menú del comprobante → **WhatsApp** o **Gmail** (se descarga el PDF para adjuntarlo).",
          enHoja: true,
          texto:
            "Toca el menú **Factura F…** (o **Boleta B…**). En **Enviar al cliente** elige **WhatsApp** o **Gmail**: el mensaje va escrito y se descarga el PDF para que lo adjuntes. En **Archivo** puedes **Ver PDF** o **Descargar PDF**.",
          captura: "04-enviar.png",
          capturaAlt: "El menú del comprobante: WhatsApp, Gmail, el aviso de que se descarga el PDF, Ver PDF y Descargar PDF.",
        },
      ],
    },
  ],
  problemas: [
    {
      problema: "Sale «Odoo no la emitió».",
      solucion: "Lee el motivo en el aviso. Corrige lo que pide (por ejemplo, el RUC del cliente) y toca **Reintentar comprobante**.",
    },
    {
      problema: "Aparece «Pagos en Odoo».",
      solucion: "El comprobante salió, pero un abono no se registró como pago en Odoo. Avisa a Administración para registrarlo allí.",
    },
    {
      problema: "No veo «Emitir comprobante».",
      solucion: "Es una nota de venta, el pedido ya tiene comprobante, o tu usuario no emite comprobantes. Pídeselo a Administración.",
    },
  ],
  siguientes: ["guia-remision"],
};
