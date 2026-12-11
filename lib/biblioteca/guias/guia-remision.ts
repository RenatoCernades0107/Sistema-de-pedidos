import type { Guia } from "../tipos";

/**
 * Emitir la guía de remisión electrónica de un pedido.
 *
 * Cuelga de `OPR-03.04` hasta que se escriba `OPR-04 Pedidos y Distribución`,
 * que es su lugar. Sigue `components/guia-remision.tsx`. Sin capturas todavía:
 * el formulario lee la entrega de Odoo (pestaña «Personalización Peruana») y el
 * Odoo de pruebas no la tiene; se sacan con un Odoo de pruebas completo.
 */
export const GUIA_REMISION: Guia = {
  slug: "guia-remision",
  titulo: "Emitir la guía de remisión",
  resumen: "Cuando el pedido sale de la empresa: la guía electrónica se genera en Odoo y se envía a SUNAT desde el pedido.",
  subproceso: "OPR-03.04",
  paraQuien: ["ADF-N2-01", "LOG-N4-01", "ATC-N2-01"],
  minutos: 5,
  antes: [
    "El pedido en Listo, En tránsito o Entregado.",
    "El peso bruto aproximado del paquete, en kilos.",
    "Quién lo lleva: el conductor con su DNI, licencia y placa, o la empresa de transporte con su RUC.",
    "Si va a otra dirección, la dirección y el ubigeo del distrito de llegada.",
  ],
  revisada: "2026-12-11",
  partes: [
    {
      titulo: "Abrir la guía",
      pasos: [
        {
          titulo: "Busca «Guía de remisión» en el pedido",
          corto: "En el pedido (Listo o después), sección **Guía de remisión** → **Emitir**.",
          texto:
            "Abre el pedido. Cuando está **Listo**, **En tránsito** o **Entregado** aparece la sección **Guía de remisión**, con su estado (**Sin guía** al inicio). Toca **Emitir**.",
          consejo: "Antes de Listo no aparece: la guía acompaña a lo que ya está preparado para salir.",
        },
        {
          titulo: "Revisa que la entrega esté validada",
          corto: "Arriba debe decir «Entrega … validada». Si falta stock, se dice qué y dónde hay.",
          texto:
            "El sistema lee la entrega de Odoo. Arriba debe decir **Entrega … desde … · validada**: la guía sale de una entrega validada, con el stock ya descontado. Si no está validada por falta de stock, te dice qué falta y en qué almacén hay, con la transferencia lista para mandar desde **Almacén**; cuando llegue, toca **Reintentar**.",
          cuidado: "Sin la entrega validada el botón para enviar está apagado. No se mueve stock solo: lo decide Logística.",
        },
      ],
    },
    {
      titulo: "Llenar los datos del traslado",
      pasos: [
        {
          titulo: "Dirección de llegada",
          corto: "Revisa la **Dirección de llegada**; si es otra, marca **Usar otra dirección de llegada** con su ubigeo.",
          texto:
            "Se muestra la dirección del cliente en Odoo. Si el paquete va a otro lugar, marca **Usar otra dirección de llegada** y escribe **Calle, número y referencias** y el **Ubigeo del distrito de llegada** (seis dígitos).",
        },
        {
          titulo: "Peso, fecha y modo de transporte",
          corto: "**Peso bruto (kg)**, **Fecha de traslado** y **Modo de transporte**: privado o público.",
          texto:
            "Escribe el **Peso bruto (kg)**: el sistema sugiere uno según los productos. Pon la **Fecha de traslado** (no antes de hoy, salvo que ya se entregó). En **Modo de transporte** elige **Transporte privado** (lo llevamos nosotros) o **Transporte público** (una empresa de transporte o una agencia).",
        },
        {
          titulo: "Quién lo lleva",
          corto: "Privado: conductor (documento, nombres, licencia) y placa. Público: RUC y razón social del transportista.",
          texto:
            "En **Transporte privado** llena el **Documento** y **Número** del conductor, sus **Nombres**, **Apellidos**, **Licencia de conducir** y la **Placa del vehículo**. Si es un auto o una moto (vehículo M1 o L), marca **Transporte con vehículo M1 o L** y no se piden. En **Transporte público** escribe el **RUC** del transportista y toca la lupa para traer la **Razón social** de SUNAT; el **N° registro MTC** si lo tiene.",
          consejo: "Un transportista que ya salió en otra guía se completa solo al escribir su RUC.",
        },
        {
          titulo: "Referencia y nota",
          corto: "**Referencia**: la factura o boleta del pedido. **Nota** del traslado.",
          texto:
            "En **Referencia** va el comprobante del pedido (**FACTURA** o **BOLETA** y su número): se llena solo si se emitió desde la app. En la **Nota** escribe lo que ayude al traslado; si va a provincia, la agencia, el destino y quién recoge.",
        },
      ],
    },
    {
      titulo: "Enviar a SUNAT",
      pasos: [
        {
          titulo: "Toca «Generar y enviar a SUNAT»",
          corto: "Revisa todo y toca **Generar y enviar a SUNAT**. No se deshace.",
          texto:
            "Revisa los datos y toca **Generar y enviar a SUNAT**. Se llena la entrega en Odoo, se genera la guía y se manda a SUNAT. En la sección queda su número y el estado: **Por confirmar en SUNAT** y luego **Aceptada por SUNAT**.",
          cuidado: "Lo que se envía a SUNAT no se puede deshacer. Revisa la dirección, el peso y quién lo lleva antes de enviar.",
        },
        {
          titulo: "Imprímela o descárgala",
          corto: "Con la guía aceptada: **Ver PDF** o **Descargar** para que viaje con el paquete.",
          texto:
            "Con la guía emitida, la sección muestra **Ver PDF** y **Descargar**. Imprímela para que viaje con el paquete. Si sigue **Por confirmar en SUNAT**, toca el botón de actualizar para consultar su estado.",
        },
      ],
    },
  ],
  problemas: [
    {
      problema: "Sale «La venta no tiene una entrega en Odoo».",
      solucion: "La venta no se confirmó en Odoo. Revisa la cotización y toca **Confirmar en Odoo**; luego vuelve a abrir la guía.",
    },
    {
      problema: "La guía salió «Rechazada».",
      solucion: "Lee el motivo, corrige el dato (dirección, ubigeo, documento del conductor) y toca **Reintentar**: no se genera otra, se vuelve a enviar.",
    },
    {
      problema: "No veo la sección «Guía de remisión».",
      solucion: "El pedido todavía no está en Listo, o tu usuario no ve los datos del envío. Pide que lo pasen a Listo o que la emita Administración o Logística.",
    },
  ],
};
