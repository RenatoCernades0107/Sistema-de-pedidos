import type { DetalleProceso } from "../tipos";

/**
 * OPR-03 Ventas: el piloto de la biblioteca, documentado completo.
 *
 * Sale de cómo funciona la app hoy (README "Cómo está armado", `docs/flujo-app.excalidraw`,
 * `lib/esquemas.ts`) y del "Marco Organizacional y Operativo". Lo que es una práctica
 * del negocio que la app no muestra (límites de descuento, quién confirma un pago)
 * lleva `porValidar` hasta que la empresa lo confirme.
 */
export const VENTAS: DetalleProceso = {
  alcance: {
    inicio: "Un cliente hace una consulta por tienda, teléfono, WhatsApp o correo.",
    fin: "El pedido queda registrado en la app, con su cotización y su venta confirmada en Odoo, y pasa a Pedidos y Distribución.",
    incluye: [
      "Atención y asesoría de la consulta",
      "Cotización de planchas, cortes a medida, productos terminados y diseños",
      "Negociación de descuentos, crédito y plazos",
      "Registro del pedido, del pago o adelanto y del comprobante",
    ],
    noIncluye: [
      "Producción, preparación y entrega del pedido (OPR-04)",
      "Reclamos, devoluciones y garantías (OPR-05)",
      "Cobranza de ventas a crédito ya vencidas (EST-02)",
      "Campañas de publicidad y redes sociales (APO-05)",
    ],
  },

  sipoc: {
    proveedores: [
      "Cliente",
      "Agente de WhatsApp",
      "Recepción y Almacenamiento (OPR-02): stock por almacén",
      "Gestión Financiera (EST-02): lista de precios vigente",
      "Abastecimiento e Importación (OPR-01): fechas de llegada",
      "Gestión Comercial (EST-03): metas y políticas comerciales",
    ],
    entradas: [
      "La consulta o requerimiento del cliente",
      "Medidas, planos, fotos o diseños",
      "Datos del cliente (DNI o RUC)",
      "Precios y stock en Odoo",
      "Política de descuentos y de crédito",
    ],
    salidas: [
      "Cotización enviada (PDF, enlace o WhatsApp)",
      "Pedido registrado con código P{AAMM}-{NNN}",
      "Venta confirmada en Odoo, con el stock reservado",
      "Pago o adelanto registrado y comprobante emitido",
      "Enlace de seguimiento para el cliente",
    ],
    clientes: [
      "Cliente final: empresas, talleres, publicistas, arquitectos, diseñadores, fabricantes",
      "Pedidos y Distribución (OPR-04)",
      "Administración y Finanzas: cobranza y contabilidad",
      "Gestión Comercial (EST-03): métricas de venta",
    ],
  },

  subprocesos: [
    {
      codigo: "OPR-03.01",
      nombre: "Atender la consulta",
      objetivo: "Entender qué necesita el cliente y si se le puede atender, en el menor tiempo posible.",
      raci: { "ATC-N2-01": "R", "ATC-N4-01": "A", "IMP-N4-01": "C", "LOG-N4-01": "C" },
      pasos: [
        {
          actor: "CLIENTE",
          tipo: "inicio",
          accion: "Hace una consulta",
          detalle: "Por tienda, teléfono, WhatsApp o correo.",
        },
        {
          actor: "AGENTE",
          accion: "Responde lo frecuente y deriva",
          detalle:
            "En WhatsApp, el agente contesta precios, medidas y disponibilidad generales. Lo que necesita a una persona (un corte especial, un reclamo, un cliente que lo pide) lo pasa a Conversaciones.",
          sistema: { nombre: "Conversaciones", href: "/conversaciones" },
        },
        {
          actor: "ATC-N2-01",
          accion: "Toma la consulta y levanta los datos mínimos",
          detalle:
            "Material, color, espesor, medidas, cantidad, uso, fecha en que lo necesita, dónde se entrega y si pide boleta o factura. Ver «Datos mínimos para cotizar» en las políticas.",
          sistema: { nombre: "Conversaciones", href: "/conversaciones" },
          control: "No se cotiza sin material, espesor, medidas y cantidad confirmados por el cliente.",
        },
        {
          actor: "ATC-N2-01",
          tipo: "decision",
          accion: "¿Hay stock para atenderlo?",
          detalle: "Revisa el stock por almacén en la app.",
          sistema: { nombre: "Almacén", href: "/almacen" },
          salidas: [
            { si: "Sí", entonces: "Pasa a cotizar (OPR-03.02)." },
            { si: "No", entonces: "Ofrece una alternativa (otro color, espesor o medida) o consulta la fecha de reposición." },
          ],
        },
        {
          actor: "IMP-N4-01",
          accion: "Informa la fecha de reposición",
          detalle: "Si el producto viene en una importación o compra en curso, da la fecha estimada de llegada para que el asesor la ofrezca.",
          sistema: { nombre: "Compras", href: "/compras" },
          porValidar: "Confirmar a quién consulta hoy el asesor: Importaciones o Logística.",
        },
        {
          actor: "ATC-N2-01",
          tipo: "fin",
          accion: "Confirma con el cliente qué se va a cotizar",
        },
      ],
    },
    {
      codigo: "OPR-03.02",
      nombre: "Cotizar",
      objetivo: "Entregar al cliente una cotización correcta, con los precios vigentes, el mismo día de la consulta.",
      raci: { "ATC-N2-01": "R", "ATC-N4-01": "A", "OPE-N4-01": "C", "ADF-N4-01": "I" },
      pasos: [
        {
          actor: "ATC-N2-01",
          tipo: "inicio",
          accion: "Crea la cotización con el cliente",
          guia: "crear-cotizacion",
          detalle:
            "Busca al cliente (viene de Odoo). Si es nuevo, lo registra con su DNI o, si pide factura, con su RUC.",
          sistema: { nombre: "Nueva cotización", href: "/cotizaciones/nueva" },
          control: "Si el cliente pide factura, el RUC tiene que estar registrado antes de seguir.",
        },
        {
          actor: "ATC-N2-01",
          accion: "Agrega productos, cortes y terminados",
          guia: "crear-cotizacion",
          detalle:
            "Planchas enteras con el buscador; cortes a medida con el editor de cortes (elige el formato de plancha que más conviene); productos terminados; y para piezas especiales, un diseño en Diseños.",
          sistema: { nombre: "Cotizaciones", href: "/cotizaciones" },
        },
        {
          actor: "OPE-N4-01",
          accion: "Confirma la factibilidad si es especial",
          detalle: "Solo para trabajos fuera de lo normal: plegados, armados, tolerancias finas, grabados. Confirma que el taller puede hacerlo y en qué plazo.",
          sistema: { nombre: "Chat", href: "/chat" },
          porValidar: "Confirmar qué trabajos se consideran «especiales» y necesitan el visto bueno del taller.",
        },
        {
          actor: "ATC-N2-01",
          accion: "Revisa la cotización antes de enviar",
          guia: "crear-cotizacion",
          detalle:
            "Revisa medidas, espesores, cantidades, el almacén de despacho y lo que faltaría de stock. Los precios los pone el sistema: no se cambian a mano.",
          control: "La cotización se revisa completa antes de enviarla: al enviarla queda bloqueada.",
        },
        {
          actor: "ATC-N2-01",
          accion: "Envía la cotización",
          guia: "crear-cotizacion",
          detalle: "Por WhatsApp, correo, enlace o PDF desde el detalle de la cotización. Queda «enviada» y ya no se puede editar.",
          sistema: { nombre: "Cotizaciones", href: "/cotizaciones" },
          registro: "Cotización (estado «enviada», con su orden de venta en Odoo).",
        },
        {
          actor: "CLIENTE",
          tipo: "decision",
          accion: "¿Acepta la cotización?",
          salidas: [
            { si: "Sí", entonces: "Pasa a cerrar la venta (OPR-03.04)." },
            { si: "Pide cambios", entonces: "El asesor crea una «Nueva versión»; al enviarla, la anterior queda reemplazada." },
            { si: "Pide descuento o crédito", entonces: "Pasa a negociar (OPR-03.03)." },
          ],
        },
      ],
    },
    {
      codigo: "OPR-03.03",
      nombre: "Negociar condiciones",
      objetivo: "Acordar descuentos, crédito o plazos especiales sin salirse de las políticas de la empresa.",
      raci: { "ATC-N2-01": "R", "ATC-N4-01": "A", "ADF-N4-01": "C", "DIR-N5-01": "I" },
      pasos: [
        {
          actor: "CLIENTE",
          tipo: "inicio",
          accion: "Pide descuento, crédito o plazo",
        },
        {
          actor: "ATC-N2-01",
          tipo: "decision",
          accion: "¿Está dentro de lo que el asesor puede aprobar?",
          detalle: "Revisa los límites en «Política de descuentos y crédito».",
          salidas: [
            { si: "Sí", entonces: "Lo acuerda directamente." },
            { si: "No", entonces: "Lo escala a la jefatura con el caso: cliente, monto, historial y por qué lo pide." },
          ],
          porValidar: "Fijar el porcentaje de descuento que puede dar el asesor sin aprobación.",
        },
        {
          actor: "ATC-N4-01",
          accion: "Aprueba o rechaza el descuento",
          detalle: "Decide con el margen a la vista y deja escrito el motivo en las notas de la cotización.",
          sistema: { nombre: "Costos y precios", href: "/costos-precios" },
        },
        {
          actor: "ADF-N4-01",
          accion: "Aprueba o rechaza el crédito",
          detalle: "Solo para ventas a crédito: revisa el historial de pagos del cliente y fija el plazo (1, 7, 15, 30 o 90 días).",
          control: "Una venta a crédito no se registra sin esta aprobación.",
          porValidar: "Confirmar quién aprueba el crédito y si hay un monto máximo por cliente.",
        },
        {
          actor: "ATC-N2-01",
          tipo: "fin",
          accion: "Comunica las condiciones finales",
          detalle: "Si cambia el precio o los productos, crea una nueva versión de la cotización y la envía.",
          sistema: { nombre: "Cotizaciones", href: "/cotizaciones" },
        },
      ],
    },
    {
      codigo: "OPR-03.04",
      nombre: "Cerrar la venta y registrar el pedido",
      objetivo: "Convertir la cotización aceptada en un pedido completo y correcto, con el pago o adelanto registrado.",
      raci: { "ATC-N2-01": "R", "ADF-N2-01": "R", "ATC-N4-01": "A", "OPE-N4-01": "I", "LOG-N4-01": "I" },
      pasos: [
        {
          actor: "CLIENTE",
          tipo: "inicio",
          accion: "Acepta y paga o deja adelanto",
          detalle: "Contado, a cuenta (deja un adelanto) o crédito aprobado. Por efectivo, Yape/Plin, transferencia o tarjeta.",
        },
        {
          actor: "ADF-N2-01",
          accion: "Confirma que el dinero llegó",
          detalle: "Para transferencias y Yape/Plin, verifica el abono en la cuenta antes de dar el pago por bueno.",
          control: "No se da por pagado lo que no se ve en la cuenta.",
          porValidar: "Confirmar si lo verifica Administración o el propio asesor.",
        },
        {
          actor: "ATC-N2-01",
          accion: "Crea el pedido desde la cotización",
          detalle:
            "«Crear pedido» trae todo lo cotizado. Completa: si va al taller o a la tienda, fecha de entrega, cómo se entrega (tienda, taller, domicilio o agencia a provincia), tipo y método de pago y el abono.",
          sistema: { nombre: "Nuevo pedido", href: "/pedidos/nuevo" },
          guia: "crear-pedido",
          registro: "Pedido P{AAMM}-{NNN} en estado «Registrado».",
          control: "Fecha de entrega acordada con el cliente y, para provincia, agencia y datos de quien recoge.",
        },
        {
          actor: "ATC-N2-01",
          accion: "Verifica la venta en Odoo",
          detalle: "El pedido confirma la venta en Odoo, que es lo que reserva el stock. Si Odoo falló, usa «Confirmar en Odoo» desde la cotización.",
          sistema: { nombre: "Cotizaciones", href: "/cotizaciones" },
          control: "Un pedido sin venta confirmada en Odoo no tiene el stock reservado.",
        },
        {
          actor: "ADF-N2-01",
          accion: "Emite el comprobante",
          detalle: "Boleta o factura electrónica según lo que pidió el cliente; el número queda en el pedido.",
          registro: "Boleta (B…) o factura (F…) electrónica.",
          guia: "emitir-comprobante",
          porValidar: "Confirmar en qué momento se emite: al pagar, al registrar el pedido o al entregar.",
        },
        {
          actor: "ATC-N2-01",
          tipo: "fin",
          accion: "Confirma el pedido al cliente",
          detalle: "Le envía el número de pedido, la fecha de entrega y el enlace de seguimiento. El pedido pasa a Pedidos y Distribución (OPR-04).",
        },
      ],
    },
  ],

  kpis: [
    {
      nombre: "Tiempo de primera respuesta",
      formula: "Minutos desde que el cliente escribe hasta que una persona le responde.",
      meta: "≤ 15 minutos en horario de atención",
      frecuencia: "Semanal",
      fuente: "Conversaciones",
      porValidar: "Meta propuesta.",
    },
    {
      nombre: "Tiempo de cotización",
      formula: "Horas desde la consulta hasta la cotización enviada.",
      meta: "Mismo día para cortes y planchas; 24 h para trabajos especiales",
      frecuencia: "Semanal",
      fuente: "Cotizaciones",
      porValidar: "Meta propuesta.",
    },
    {
      nombre: "Conversión de cotizaciones",
      formula: "Cotizaciones con pedido ÷ cotizaciones enviadas en el mes.",
      meta: "A definir con la línea base de los primeros 3 meses",
      frecuencia: "Mensual",
      fuente: "Cotizaciones / Métricas",
    },
    {
      nombre: "Pedidos con error de venta",
      formula: "Pedidos observados o rehechos por un dato mal tomado (medida, espesor, color) ÷ pedidos del mes.",
      meta: "≤ 2 %",
      frecuencia: "Mensual",
      fuente: "Pedidos (motivo de «Observado»)",
      porValidar: "Meta propuesta.",
    },
    {
      nombre: "Ticket promedio",
      formula: "Ventas del mes ÷ número de pedidos.",
      meta: "Seguimiento (sin meta fija)",
      frecuencia: "Mensual",
      fuente: "Métricas",
    },
  ],

  documentos: [
    { nombre: "Cotización (PDF o enlace)", tipo: "registro", donde: "App · Cotizaciones", href: "/cotizaciones" },
    { nombre: "Pedido P{AAMM}-{NNN}", tipo: "registro", donde: "App · Pedidos", href: "/pedidos" },
    { nombre: "Orden de venta", tipo: "registro", donde: "Odoo" },
    { nombre: "Boleta o factura electrónica", tipo: "comprobante", donde: "Odoo / SUNAT" },
    { nombre: "Lista de precios vigente", tipo: "referencia", donde: "App · Almacén", href: "/almacen/lista-precios" },
    { nombre: "Datos mínimos para cotizar", tipo: "formato", donde: "Políticas de este proceso" },
  ],

  control: {
    version: "0.1",
    vigenteDesde: "2026-12-01",
    proximaRevision: "2027-03-01",
    aprobadoPor: "DIR-N5-01",
    historial: [
      {
        version: "0.1",
        fecha: "2026-12-01",
        cambio: "Primera versión (borrador) armada desde la app y el Marco Organizacional. Pendiente de validar los puntos marcados.",
        autor: "Biblioteca de procesos",
      },
    ],
  },

  politicas: "opr-03-ventas.md",
};
