import type { Puesto } from "./tipos";

/**
 * Los puestos de Plexiacril, a partir del organigrama del "Marco Organizacional y
 * Operativo": Gerencia General arriba, cinco áreas debajo y operarios en Logística
 * y Operaciones.
 *
 * Cómo agregar un puesto (también en /procesos/guia):
 * 1. Elegir el área y el nivel. El nivel ya fija autonomía, qué decide y a quién supervisa.
 * 2. Código `ÁREA-NIVEL-NN`, con el siguiente número libre de esa área y nivel.
 * 3. A quién reporta y con qué rol entra a la app.
 * 4. Marcar sus letras en el RACI de cada subproceso donde participa. Sus
 *    responsabilidades en la ficha salen de ahí; no se escriben a mano.
 *
 * Lo que no se pudo confirmar desde el documento va en `porValidar`.
 */
export const PUESTOS: Puesto[] = [
  {
    codigo: "DIR-N5-01",
    nombre: "Gerente General",
    corto: "Gerencia",
    area: "DIR",
    nivel: "N5",
    reportaA: null,
    rolSistema: "administracion",
    proposito: "Dirigir la empresa hacia su visión: fijar la estrategia, aprobar las políticas y asegurar los resultados.",
    competencias: [
      "Visión del negocio de importación y comercialización de plásticos",
      "Lectura de estados financieros y de indicadores",
      "Negociación con proveedores, bancos y clientes clave",
      "Liderazgo de las jefaturas",
    ],
  },
  {
    codigo: "ADF-N4-01",
    nombre: "Jefe de Administración y Finanzas",
    corto: "Jefe Adm. y Fin.",
    area: "ADF",
    nivel: "N4",
    reportaA: "DIR-N5-01",
    rolSistema: "administracion",
    proposito: "Asegurar que el dinero entre, salga y se registre bien: cobranza, pagos, crédito a clientes, costos y contabilidad.",
    competencias: [
      "Contabilidad y tributación peruana (SUNAT, IGV, percepciones)",
      "Evaluación de crédito a clientes",
      "Costeo de importaciones",
      "Odoo (ventas, compras, contabilidad)",
    ],
  },
  {
    codigo: "ADF-N2-01",
    nombre: "Asistente administrativo (caja y facturación)",
    corto: "Asist. Adm.",
    area: "ADF",
    nivel: "N2",
    reportaA: "ADF-N4-01",
    rolSistema: "administracion",
    proposito: "Confirmar los pagos que llegan, emitir los comprobantes y llevar el control de los abonos de cada pedido.",
    competencias: [
      "Emisión de boletas y facturas electrónicas",
      "Conciliación de transferencias, Yape/Plin y depósitos",
      "Atención al detalle y orden",
    ],
    porValidar: "Confirmar si este puesto existe hoy o si lo cubre la jefatura de Administración y Finanzas.",
  },
  {
    codigo: "ATC-N4-01",
    nombre: "Jefe de Atención al Cliente",
    corto: "Jefe ATC",
    area: "ATC",
    nivel: "N4",
    reportaA: "DIR-N5-01",
    rolSistema: "ventas",
    proposito: "Que cada cliente reciba una respuesta rápida y segura y que las ventas cumplan sus metas, dentro de las políticas comerciales.",
    competencias: [
      "Conocimiento técnico de acrílicos, policarbonato, PETG y Plexistone",
      "Negociación y manejo de objeciones",
      "Gestión de un equipo de ventas e indicadores",
      "Uso de la app: cotizaciones, pedidos, conversaciones",
    ],
    porValidar: "Confirmar el rol de sistema: si debe ver métricas, necesitaría el de Administración.",
  },
  {
    codigo: "ATC-N2-01",
    nombre: "Asesor de ventas",
    corto: "Asesor",
    area: "ATC",
    nivel: "N2",
    reportaA: "ATC-N4-01",
    rolSistema: "ventas",
    proposito: "Atender las consultas de los clientes, cotizar con precisión y registrar las ventas como pedidos listos para producir.",
    competencias: [
      "Conocimiento de la línea de productos, espesores, medidas y usos",
      "Lectura de medidas y planos simples",
      "Cotizar cortes a medida en la app",
      "Atención por tienda, teléfono y WhatsApp",
    ],
  },
  {
    codigo: "IMP-N4-01",
    nombre: "Jefe de Importaciones",
    corto: "Jefe Imp.",
    area: "IMP",
    nivel: "N4",
    reportaA: "DIR-N5-01",
    rolSistema: "logistica",
    proposito: "Mantener el abastecimiento: comprar a tiempo, negociar con proveedores y llevar cada importación hasta el almacén.",
    competencias: [
      "Comercio exterior: Incoterms, DAM, agentes de aduana, almacenes aduaneros",
      "Negociación con proveedores extranjeros",
      "Planificación de compras según rotación y stock",
    ],
    porValidar: "La app no tiene un rol de Importaciones: hoy usaría el de Logística (gestiona compras). Confirmar.",
  },
  {
    codigo: "LOG-N4-01",
    nombre: "Jefe de Logística",
    corto: "Jefe Log.",
    area: "LOG",
    nivel: "N4",
    reportaA: "DIR-N5-01",
    rolSistema: "logistica",
    proposito: "Que la mercadería esté donde tiene que estar: recepción, almacenes, transferencias y despachos a tiempo.",
    competencias: [
      "Gestión de almacenes e inventarios (kárdex, conteos)",
      "Coordinación de transporte y agencias a provincia",
      "Uso de la app: almacén, compras, pedidos",
    ],
  },
  {
    codigo: "LOG-N1-01",
    nombre: "Operario de almacén y despacho",
    corto: "Op. Almacén",
    area: "LOG",
    nivel: "N1",
    reportaA: "LOG-N4-01",
    rolSistema: "logistica",
    proposito: "Recibir, ordenar, preparar y despachar la mercadería cuidando que no se dañe.",
    competencias: ["Manipulación segura de planchas", "Orden y limpieza del almacén", "Registro de movimientos en la app"],
    porValidar: "Confirmar si entra a la app y con qué rol.",
  },
  {
    codigo: "OPE-N4-01",
    nombre: "Jefe de Operaciones",
    corto: "Jefe Ope.",
    area: "OPE",
    nivel: "N4",
    reportaA: "DIR-N5-01",
    rolSistema: "operaciones",
    proposito: "Que el taller produzca cada pedido a tiempo, con la calidad acordada y aprovechando el material.",
    competencias: [
      "Corte láser y manual, plegado y armado de acrílico",
      "Planificación de la producción y asignación de trabajos",
      "Lectura de planos y hojas de corte",
    ],
    porValidar: "Con el rol de Operaciones no puede asignar responsables; si debe hacerlo, necesita el de Logística.",
  },
  {
    codigo: "OPE-N1-01",
    nombre: "Operario de corte y fabricación",
    corto: "Op. Taller",
    area: "OPE",
    nivel: "N1",
    reportaA: "OPE-N4-01",
    rolSistema: "operaciones",
    proposito: "Cortar y fabricar las piezas de cada pedido según la hoja de corte.",
    competencias: ["Manejo de la cortadora láser y de corte manual", "Medición precisa", "Seguridad en el taller"],
  },
];

export const puestoPorCodigo = (codigo: string) => PUESTOS.find((p) => p.codigo === codigo);
