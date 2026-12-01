import type { Proceso } from "../tipos";
import { VENTAS } from "./opr-03-ventas";

/**
 * Los 14 procesos del mapa de procesos de Plexiacril, con el objetivo que les da
 * el "Marco Organizacional y Operativo". Código: macroproceso + número
 * (`EST-01`, `OPR-03`, `APO-05`). Un proceso se documenta agregándole su
 * `detalle` en un archivo propio, como `opr-03-ventas.ts`.
 *
 * Los dueños de los procesos que aún no están documentados son una propuesta:
 * se confirman al documentarlos.
 */
export const PROCESOS: Proceso[] = [
  /* ── Estratégicos ── */
  {
    codigo: "EST-01",
    macro: "EST",
    nombre: "Planeamiento Estratégico",
    objetivo: "Definir, implementar y evaluar las estrategias de la empresa, con el ciclo de mejora continua (PHVA).",
    dueno: "DIR-N5-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Métricas", href: "/metricas" }],
    relacionados: [],
  },
  {
    codigo: "EST-02",
    macro: "EST",
    nombre: "Gestión Financiera",
    objetivo: "Administrar y controlar los recursos financieros: presupuestos, costos, ingresos y apoyo a las decisiones.",
    dueno: "ADF-N4-01",
    estado: "pendiente",
    modulosApp: [
      { titulo: "Costos y precios", href: "/costos-precios" },
      { titulo: "Métricas", href: "/metricas" },
    ],
    relacionados: [{ codigo: "OPR-03", relacion: "entrega a" }],
  },
  {
    codigo: "EST-03",
    macro: "EST",
    nombre: "Gestión Comercial",
    objetivo: "Planificar y ejecutar las actividades comerciales para cumplir las metas de venta y fidelizar a los clientes.",
    dueno: "ATC-N4-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Métricas", href: "/metricas" }],
    relacionados: [{ codigo: "OPR-03", relacion: "entrega a" }],
  },
  {
    codigo: "EST-04",
    macro: "EST",
    nombre: "Gestión de Calidad",
    objetivo: "Asegurar el cumplimiento de los estándares de calidad, gestionando reclamos, controles y acciones de mejora continua.",
    dueno: "DIR-N5-01",
    estado: "pendiente",
    modulosApp: [],
    relacionados: [{ codigo: "OPR-05", relacion: "recibe de" }],
  },

  /* ── Operativos ── */
  {
    codigo: "OPR-01",
    macro: "OPR",
    nombre: "Abastecimiento e Importación",
    objetivo: "Gestionar la compra e importación de materiales, asegurando el abastecimiento oportuno de productos.",
    dueno: "IMP-N4-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Compras", href: "/compras" }],
    relacionados: [{ codigo: "OPR-02", relacion: "entrega a" }],
  },
  {
    codigo: "OPR-02",
    macro: "OPR",
    nombre: "Recepción y Almacenamiento",
    objetivo: "Recibir, verificar, registrar y almacenar los productos, garantizando su correcta conservación.",
    dueno: "LOG-N4-01",
    estado: "pendiente",
    modulosApp: [
      { titulo: "Almacén", href: "/almacen" },
      { titulo: "Compras", href: "/compras" },
    ],
    relacionados: [
      { codigo: "OPR-01", relacion: "recibe de" },
      { codigo: "OPR-03", relacion: "entrega a" },
    ],
  },
  {
    codigo: "OPR-03",
    macro: "OPR",
    nombre: "Ventas",
    objetivo: "Atender a los clientes, cotizar, negociar y cerrar ventas, coordinando con las áreas operativas.",
    dueno: "ATC-N4-01",
    estado: "borrador",
    modulosApp: [
      { titulo: "Conversaciones", href: "/conversaciones" },
      { titulo: "Cotizaciones", href: "/cotizaciones" },
      { titulo: "Pedidos", href: "/pedidos" },
      { titulo: "Almacén", href: "/almacen" },
    ],
    relacionados: [
      { codigo: "OPR-02", relacion: "recibe de" },
      { codigo: "EST-02", relacion: "recibe de" },
      { codigo: "EST-03", relacion: "recibe de" },
      { codigo: "OPR-04", relacion: "entrega a" },
      { codigo: "OPR-05", relacion: "entrega a" },
    ],
    detalle: VENTAS,
  },
  {
    codigo: "OPR-04",
    macro: "OPR",
    nombre: "Pedidos y Distribución",
    objetivo: "Preparar, despachar y distribuir los pedidos, asegurando entregas oportunas y correctas.",
    dueno: "OPE-N4-01",
    estado: "pendiente",
    modulosApp: [
      { titulo: "Pedidos", href: "/pedidos" },
      { titulo: "Diseños", href: "/disenos" },
    ],
    relacionados: [
      { codigo: "OPR-03", relacion: "recibe de" },
      { codigo: "OPR-05", relacion: "entrega a" },
    ],
  },
  {
    codigo: "OPR-05",
    macro: "OPR",
    nombre: "Servicio Postventa",
    objetivo: "Atender reclamos, devoluciones y consultas, fortaleciendo la satisfacción del cliente.",
    dueno: "ATC-N4-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Conversaciones", href: "/conversaciones" }],
    relacionados: [
      { codigo: "OPR-04", relacion: "recibe de" },
      { codigo: "EST-04", relacion: "entrega a" },
    ],
  },

  /* ── Apoyo ── */
  {
    codigo: "APO-01",
    macro: "APO",
    nombre: "Recursos Humanos",
    objetivo: "Gestionar la administración del personal: contratación, capacitación y desempeño.",
    dueno: "ADF-N4-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Puestos", href: "/procesos/puestos" }],
    relacionados: [],
  },
  {
    codigo: "APO-02",
    macro: "APO",
    nombre: "Sistemas y Tecnología",
    objetivo: "Administrar los sistemas de información y el soporte tecnológico de la empresa.",
    dueno: "DIR-N5-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Configuración", href: "/configuracion" }],
    relacionados: [],
  },
  {
    codigo: "APO-03",
    macro: "APO",
    nombre: "Logística Interna",
    objetivo: "Coordinar el movimiento interno de materiales y productos.",
    dueno: "LOG-N4-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Almacén", href: "/almacen" }],
    relacionados: [],
  },
  {
    codigo: "APO-04",
    macro: "APO",
    nombre: "Contabilidad Operativa",
    objetivo: "Registrar y controlar las operaciones contables y tributarias.",
    dueno: "ADF-N4-01",
    estado: "pendiente",
    modulosApp: [],
    relacionados: [{ codigo: "OPR-03", relacion: "recibe de" }],
  },
  {
    codigo: "APO-05",
    macro: "APO",
    nombre: "Marketing",
    objetivo: "Gestionar la promoción de los productos y el posicionamiento de la marca.",
    dueno: "DIR-N5-01",
    estado: "pendiente",
    modulosApp: [{ titulo: "Agente de WhatsApp", href: "/agente-whatsapp" }],
    relacionados: [],
  },
];

export const procesoPorCodigo = (codigo: string) => PROCESOS.find((p) => p.codigo === codigo);
