import type { Guia } from "../tipos";

/**
 * Crear y enviar una cotización: la guía de `OPR-03.02 Cotizar`.
 *
 * Sigue la pantalla tal como está (`components/cotizaciones/form-cotizacion.tsx`
 * y `detalle-cotizacion.tsx`). Si cambia un botón o un campo, se cambia aquí y
 * se rehace la captura.
 */
export const CREAR_COTIZACION: Guia = {
  slug: "crear-cotizacion",
  titulo: "Crear y enviar una cotización",
  resumen: "Desde que el cliente pide precio hasta que tiene la cotización en su WhatsApp o correo.",
  subproceso: "OPR-03.02",
  paraQuien: ["ATC-N2-01", "ATC-N4-01"],
  minutos: 10,
  antes: [
    "Saber qué quiere el cliente: producto, color, espesor, medidas y cantidad.",
    "Su RUC si pide factura, o su DNI si pide boleta.",
    "Su teléfono o correo, para enviarle la cotización.",
  ],
  revisada: "2026-12-11",
  partes: [
    {
      titulo: "Abrir una cotización nueva",
      pasos: [
        {
          titulo: "Entra a Cotizaciones",
          corto: "Menú **Cotizaciones** → **Nueva cotización**.",
          texto: "En el menú de la izquierda toca **Cotizaciones** y luego el botón **Nueva cotización**.",
          captura: "01-lista.png",
          capturaAlt: "La lista de cotizaciones con el botón «Nueva cotización» arriba a la derecha.",
          consejo:
            "Si sales de la pantalla a medias, no se pierde: queda como borrador y la retomas desde la lista de cotizaciones.",
        },
        {
          titulo: "Elige el canal",
          corto: "En **Canal** marca **Tienda** o **WhatsApp**.",
          enHoja: true,
          texto:
            "En **Canal** marca por dónde llegó el pedido: **Tienda** (en persona o por teléfono) o **WhatsApp**. Sirve para saber de dónde vienen las ventas.",
          captura: "02-nueva.png",
          capturaAlt: "La pantalla «Nueva cotización» con las secciones 1, 2 y 3 y el canal elegido.",
        },
      ],
    },
    {
      titulo: "Elegir al cliente",
      pasos: [
        {
          titulo: "Busca al cliente",
          corto: "En **Buscar cliente** escribe nombre, RUC, DNI o teléfono y elígelo.",
          texto:
            "En **Buscar cliente** escribe su nombre, RUC, DNI o teléfono y elígelo de la lista. Los clientes vienen de Odoo: si ya compró antes, ahí está.",
          captura: "03-cliente.png",
          capturaAlt: "El buscador de clientes con resultados, cada uno con su RUC o DNI, teléfono y ciudad, y al final «Crear cliente».",
        },
        {
          titulo: "Si es nuevo, regístralo",
          corto: "¿No está? **Crear cliente «…»**, escribe el RUC o DNI (se completa solo) y **Crear cliente**. Para factura, con RUC.",
          texto:
            "Si no aparece, toca **Crear cliente «…»** al final de la lista. Escribe el **RUC o DNI**: con un RUC de 11 dígitos o un DNI de 8 el sistema completa los datos desde SUNAT o RENIEC. Revisa nombre, dirección y teléfono y toca **Crear cliente**: queda creado en Odoo y elegido para esta cotización.",
          captura: "04-nuevo-cliente.png",
          capturaAlt: "El formulario «Nuevo cliente» con RUC o DNI, nombre o razón social, dirección, ubigeo, teléfono y correo.",
          cuidado:
            "Si el cliente pide factura, regístralo con su RUC antes de seguir. Una cotización hecha con DNI no se puede facturar.",
        },
        {
          titulo: "Si es una empresa, elige quién atiende",
          corto: "Si es empresa, elige en **¿Quién atiende?** a tu contacto, o **Agregar contacto**.",
          texto:
            "Cuando el cliente es una empresa aparece **¿Quién atiende?**: elige a la persona con la que hablas. Si no está, toca **Agregar contacto**. A su teléfono es a donde se envía la cotización.",
          captura: "05-quien-atiende.png",
          capturaAlt: "El cliente elegido, una empresa con su RUC y teléfono, y debajo «¿Quién atiende?» con «Agregar contacto».",
        },
      ],
    },
    {
      titulo: "Agregar los productos",
      pasos: [
        {
          titulo: "Planchas y productos con código",
          corto: "Busca en **Código o nombre del producto…**, elígelo, escribe la cantidad y Enter.",
          texto:
            "Escribe en **Código o nombre del producto…** y elige de la lista. Para buscar con más filtros usa **Buscar plancha** (material, color, espesor y medida) o **Buscar accesorio**.",
          captura: "06-buscar-producto.png",
          capturaAlt: "El buscador de productos con resultados, cada uno con su código, nombre y precio.",
          consejo: "Al elegir un producto el cursor salta a su cantidad: escribe el número y Enter, y sigue con el siguiente.",
        },
        {
          titulo: "Cortes a medida",
          corto: "**Corte a medida**: material, tipo de corte, piezas (ancho × alto × cantidad) y **Agregar corte**.",
          texto:
            "Toca **Corte a medida**. Elige el material (o escríbelo junto en **¿Ya sabes cuál es?**, por ejemplo «eco cristal 3»), el **Tipo de corte** (láser o manual) y cada pieza con su **ancho × alto** en centímetros y su cantidad. Para otra pieza toca **Otra medida**; si el cliente mandó un plano, **Cargar PDF o DXF**. El sistema marca la plancha **Sugerida** con su precio, desperdicio y stock, y dibuja el acomodo. Toca **Agregar corte** para pasarlo a la cotización.",
          captura: "07-corte.png",
          capturaAlt: "El editor «Corte a medida» con el material, las piezas, las planchas posibles con precio y stock, y el plano del acomodo.",
        },
        {
          titulo: "Productos terminados y diseños",
          corto: "Armados: **Producto terminado**. Piezas dibujadas: en **Diseños**, **Agregar a cotización**.",
          texto:
            "Para cajas, exhibidores, letreros y otros productos armados toca **Producto terminado**, elige el tipo y sus medidas. Si es una pieza especial ya dibujada, ábrela en **Diseños** y toca **Agregar a cotización**.",
          cuidado:
            "Si el trabajo es fuera de lo normal (plegados, armados, grabados, tolerancias finas), confirma con el taller que se puede hacer antes de enviarla.",
        },
        {
          titulo: "Revisa cada línea",
          corto: "Revisa cantidad, precio y subtotal de cada línea. El precio no se cambia a mano.",
          enHoja: true,
          texto:
            "Cada producto queda como una línea con su **Cantidad**, **Precio unitario** y **Subtotal**. Usa **+** y **−** para la cantidad y el tacho para quitarla. Con **Agregar detalle (medidas, acabado)** escribes lo que el cliente tiene que leer en esa línea.",
          captura: "08-lineas.png",
          capturaAlt: "Una plancha con su cantidad, precio unitario y subtotal, y un corte láser con sus piezas y su precio.",
          cuidado:
            "El precio lo pone el sistema desde la lista de precios. No lo cambies a mano: un descuento se pide a la jefatura (ver «Negociar condiciones»).",
        },
      ],
    },
    {
      titulo: "Forma de pago y observaciones",
      pasos: [
        {
          titulo: "Elige la forma de pago",
          corto: "**Al contado** o **Al crédito** con su plazo (solo si ya está aprobado).",
          texto:
            "En la sección **2. Forma de pago** marca **Al contado** o **Al crédito**. Si es crédito, elige el plazo en días. Sale en el PDF y pasa a Odoo.",
          captura: "09-pago.png",
          capturaAlt: "Al crédito con plazo de 30 días elegido, y la sección «Observaciones y notas» con sus dos campos.",
          cuidado: "Solo da crédito a quien ya lo tiene aprobado.",
        },
        {
          titulo: "Escribe observaciones y notas",
          corto: "**Observaciones**: las lee el cliente. **Notas internas**: solo el equipo.",
          texto:
            "**Observaciones** es lo que el cliente lee en el PDF: plazo de entrega, si incluye instalación, validez. **Notas internas** es solo para el equipo: no sale en el PDF ni en Odoo.",
        },
      ],
    },
    {
      titulo: "Crear la cotización",
      pasos: [
        {
          titulo: "Toca «Crear cotización»",
          corto: "Revisa el total y toca **Crear cotización** (o Ctrl + Enter).",
          texto:
            "Abajo ves cuántos productos lleva y el **Total**. Revisa todo y toca **Crear cotización** (o **Ctrl + Enter**). Se crea en el sistema y en Odoo, y se abre su detalle.",
          captura: "10-barra-crear.png",
          capturaAlt: "La barra de abajo con el número de productos, el total y el botón «Crear cotización».",
          consejo:
            "Si falta algo, el botón te dice qué (por ejemplo, «Elige el cliente»). Corrígelo y vuelve a tocarlo.",
        },
        {
          titulo: "Revisa el detalle",
          corto: "En el detalle revisa todo y de qué almacén sale. Aún puedes **Editar**.",
          texto:
            "En el detalle revisa medidas, espesores y cantidades, y en **Sale del almacén** de dónde se despachará y si falta stock. Mientras no la envíes, aún puedes corregirla con **Editar**.",
          captura: "11-detalle.png",
          capturaAlt: "El detalle de una cotización en borrador: Compartir, Editar, Marcar como enviada y Crear pedido arriba, de qué almacén sale y qué faltaría, el cliente y los productos.",
        },
      ],
    },
    {
      titulo: "Enviarla al cliente",
      pasos: [
        {
          titulo: "Toca «Compartir» y elige cómo",
          corto: "**Compartir** → **WhatsApp**, **Gmail** o **Copiar enlace**. Ya enviada, no se edita.",
          enHoja: true,
          texto:
            "En el detalle toca **Compartir**. En **Enviar al cliente** elige **WhatsApp** o **Gmail** (el mensaje ya va escrito, con el enlace al PDF) o **Copiar enlace**. En **Archivo** puedes **Ver PDF** antes de enviarla, o bajar el **PDF** para mandarlo tú.",
          captura: "12-compartir.png",
          capturaAlt: "El menú «Compartir» abierto: WhatsApp, Gmail y Copiar enlace; Ver PDF, PDF y Texto; y lo mismo para la hoja de corte.",
          cuidado:
            "Al compartirla queda **enviada** y ya no se puede editar: lo que se le ofreció al cliente no cambia. Revísala antes.",
        },
        {
          titulo: "Si la enviaste por otro lado, márcala",
          corto: "¿La mandaste de otra forma? **Marcar como enviada**.",
          texto:
            "Si se la pasaste de otra forma (impresa, por otro teléfono), toca **Marcar como enviada** para que el sistema sepa que el cliente ya la tiene.",
        },
      ],
    },
    {
      titulo: "Si el cliente pide cambios",
      pasos: [
        {
          titulo: "Haz una nueva versión",
          corto: "¿Pide cambios? Abre la enviada → **Nueva versión**, corrige y vuelve a enviar.",
          texto:
            "Abre la cotización enviada y toca **Nueva versión**. Se copia a un borrador (v2, v3…) donde haces los cambios y la vuelves a enviar. Al enviar la nueva, la anterior queda **reemplazada** y se cancela en Odoo.",
          captura: "13-nueva-version.png",
          capturaAlt: "Los botones de una cotización ya enviada: ya no está «Editar» y aparece «Nueva versión».",
          consejo: "Si en vez de cambios pide descuento o crédito, pasa a «Negociar condiciones» antes de hacer la versión nueva.",
        },
      ],
    },
  ],
  siguientes: ["crear-pedido"],
  problemas: [
    {
      problema: "Aparece «No se creó en Odoo» en el detalle.",
      solucion: "Odoo no respondió. Toca **Reintentar**. Si vuelve a fallar, avisa a Administración con el número de la cotización.",
    },
    {
      problema: "El cliente no aparece en el buscador.",
      solucion: "Búscalo por RUC o DNI, que no tienen errores de escritura. Si no está, regístralo con **Nuevo cliente**.",
    },
    {
      problema: "No puedo editar la cotización.",
      solucion: "Ya está enviada. Haz una **Nueva versión** con los cambios.",
    },
    {
      problema: "Un producto sale sin stock.",
      solucion:
        "Ofrece otro color, espesor o medida, o cambia el almacén de despacho en el detalle. Si viene en una importación, consulta la fecha de llegada.",
    },
  ],
};
