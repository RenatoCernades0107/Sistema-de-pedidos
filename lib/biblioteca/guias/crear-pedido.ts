import type { Guia } from "../tipos";

/**
 * Pasar una cotización aceptada a pedido: la guía de `OPR-03.04 Cerrar la venta
 * y registrar el pedido`.
 *
 * Sigue `components/nuevo-pedido-form.tsx` abierto desde «Crear pedido» de la
 * cotización. Si cambia un botón o un campo, se cambia aquí y se rehace la captura.
 */
export const CREAR_PEDIDO: Guia = {
  slug: "crear-pedido",
  titulo: "Convertir una cotización en pedido",
  resumen: "Cuando el cliente acepta: de la cotización enviada al pedido registrado, con su entrega y su pago.",
  subproceso: "OPR-03.04",
  paraQuien: ["ATC-N2-01", "ADF-N2-01"],
  minutos: 5,
  antes: [
    "La cotización ya enviada y aceptada por el cliente.",
    "Cómo paga (contado, a cuenta o crédito) y, si ya pagó, por dónde y el número de operación.",
    "La fecha de entrega acordada y cómo la recibe (tienda, taller, domicilio o agencia a provincia).",
  ],
  revisada: "2026-12-11",
  partes: [
    {
      titulo: "Abrir el pedido desde la cotización",
      pasos: [
        {
          titulo: "Toca «Crear pedido»",
          corto: "Abre la cotización y toca **Crear pedido**.",
          texto:
            "Abre la cotización que el cliente aceptó (menú **Cotizaciones**) y toca **Crear pedido**. El pedido trae solo al cliente y todo lo cotizado: no hay que volver a escribirlo.",
          captura: "01-crear-pedido.png",
          capturaAlt: "Los botones de una cotización enviada; a la derecha, «Crear pedido».",
          consejo: "Si el botón está apagado, pasa el mouse encima: dice por qué (por ejemplo, que la cotización aún no está en Odoo).",
        },
        {
          titulo: "Elige el tipo de documento",
          corto: "Elige **Boleta/Factura** o **Nota de venta**.",
          enHoja: true,
          texto:
            "En **Tipo de documento** elige **Boleta/Factura** si el cliente quiere comprobante electrónico, o **Nota de venta** si no. Recién entonces aparece el resto del formulario.",
          captura: "02-tipo-documento.png",
          capturaAlt: "«Nuevo pedido desde la cotización», con el código que se generará y los botones Boleta/Factura y Nota de venta.",
          consejo: "El formulario se guarda solo como borrador: si sales, lo retomas desde la misma cotización.",
        },
        {
          titulo: "Revisa el cliente y los productos",
          corto: "Revisa cliente y productos. Aquí no se cambian.",
          texto:
            "Arriba están el cliente y cada producto con su precio. En cada uno puedes escribir **Indicaciones para el taller** o **Adjuntar archivos** (un plano, una foto).",
          captura: "03-cliente-productos.png",
          capturaAlt: "El cliente con su RUC y teléfono, y un producto con «Indicaciones para el taller» y «Adjuntar archivos».",
          cuidado:
            "Lo cotizado no se cambia en el pedido. Si el cliente cambió algo, haz una **Nueva versión** de la cotización, envíasela y crea el pedido desde esa.",
        },
      ],
    },
    {
      titulo: "La entrega",
      pasos: [
        {
          titulo: "Quién lo atiende y cómo se entrega",
          corto: "**Área**: Taller o Tienda. **Destino**: Lima o provincia. **Cómo se entrega** y **Fecha prometida**.",
          enHoja: true,
          texto:
            "En **Área que lo atiende** elige **Taller** si hay que cortarlo o fabricarlo, o **Tienda** si sale tal cual. En **Destino del envío**, **Lima** o **Envío a provincia**. En **Cómo se entrega**, **Recoge en tienda**, **Recoge en taller** o **A domicilio** (pide la dirección). Pon la **Fecha prometida** con los atajos **Hoy**, **Mañana**, **En 3 días** o **En una semana**, o en el calendario.",
          captura: "04-entrega.png",
          capturaAlt: "La sección «Entrega» con Taller elegido, responsable en taller, Lima, Recoge en tienda y la fecha prometida en 3 días.",
          cuidado: "La fecha prometida es la que acordaste con el cliente: el taller ordena su trabajo por ella y después no se cambia.",
        },
        {
          titulo: "Si va a provincia",
          corto: "Provincia: departamento, provincia, agencia, quién recoge con su documento y teléfono, y el flete.",
          texto:
            "Con **Envío a provincia** aparecen **Departamento**, **Provincia**, **Nombre de la agencia**, **Persona que recoge** con su **Tipo de documento** y **Número**, **Teléfono**, **Monto del flete** y **Estado del flete**. Todo sale en la guía de remisión y en el mensaje al cliente.",
        },
      ],
    },
    {
      titulo: "El pago",
      pasos: [
        {
          titulo: "Elige el tipo de pago",
          corto: "**Al contado**, **A cuenta** (con el abono) o **Al crédito** (con su plazo).",
          texto:
            "En **Tipo de pago**: **Al contado** si paga todo (el pedido queda pagado); **A cuenta** si deja un adelanto (escribe el **Abono inicial** y ves el **Saldo**); **Al crédito** si ya tiene crédito aprobado (elige el plazo). Si es contado pero el cliente pide el comprobante antes de pagar, marca **Cobrar después**.",
          captura: "05-pago.png",
          capturaAlt: "La sección «Pago» con Al contado, Cobrar después, el total, el método de pago y la orden de compra.",
        },
        {
          titulo: "Dinos por dónde entró el dinero",
          corto: "**Método de pago**; si no es efectivo, la cuenta y el **N.º de operación**.",
          texto:
            "En **Método de pago** elige **Efectivo**, **Yape / Plin**, **Transferencia**, **Tarjeta** u **Otro**. Si no es efectivo, elige la **Cuenta donde entró** y, para transferencias, el **N.º de operación o referencia**. Si pagó por dos medios, toca **Agregar otro método de pago**. Si el cliente mandó su **Orden de compra**, escribe su número: sale en la factura.",
          cuidado: "No registres como pagado lo que todavía no se ve en la cuenta. Si dudas, confírmalo con Administración.",
        },
      ],
    },
    {
      titulo: "Registrar y avisar",
      pasos: [
        {
          titulo: "Toca «Registrar pedido»",
          corto: "Toca **Registrar pedido** (o Ctrl + Enter).",
          texto:
            "Abajo ves los ítems y el total. Toca **Registrar pedido** (o **Ctrl + Enter**). Si falta algo, el botón te dice qué. El pedido se crea con su código (P…), confirma la venta en Odoo y queda **Registrado**.",
          captura: "06-registrar.png",
          capturaAlt: "La barra de abajo con los ítems, el total y el botón «Registrar pedido».",
        },
        {
          titulo: "Revisa el pedido y avísale al cliente",
          corto: "En el pedido revisa entrega y pago, y manda al cliente **Compartir seguimiento**.",
          texto:
            "Se abre el pedido: arriba su código, el estado y la fecha prometida; a la izquierda la entrega y el pago. Si falta material, lo dice en rojo. Toca **Compartir seguimiento** para mandarle al cliente el número de pedido y el enlace donde ve cómo va.",
          captura: "07-detalle.png",
          capturaAlt: "El pedido recién registrado: código, estado Registrado, fecha prometida, entrega, pago y los ítems.",
        },
      ],
    },
  ],
  problemas: [
    {
      problema: "«Crear pedido» está apagado.",
      solucion: "La cotización todavía no está en Odoo o tiene cambios sin pasar. Ábrela y toca **Reintentar** o **Refrescar en Odoo**.",
    },
    {
      problema: "Dice «Solo Administración registra pedidos».",
      solucion: "Tu usuario no puede crear pedidos. Pásale la cotización a Administración o a tu jefatura.",
    },
    {
      problema: "Aparece «Falta material donde se trabaja este pedido».",
      solucion: "No hay stock en el almacén que lo atiende. Avisa a Logística: lo mueve desde otro almacén o lo compra.",
    },
  ],
  siguientes: ["emitir-comprobante"],
};
