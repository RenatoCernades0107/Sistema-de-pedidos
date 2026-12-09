/**
 * Las herramientas del asistente de diseños: qué le puede pedir el modelo a la
 * app, y cómo se ejecuta cada pedido.
 *
 * El modelo no dibuja: elige una plantilla del motor CAD y le da parámetros. Por
 * eso todo lo que sabe de geometría sale de aquí —las plantillas, sus
 * esquemas, las medidas resultantes, las validaciones— y nada de su memoria.
 *
 * `ejecutarHerramienta` recibe sus dependencias (el motor, la persistencia, el
 * catálogo) en vez de importarlas: así se prueba sin red ni base, y este
 * archivo no arrastra ni el cliente de Supabase ni el de Odoo. Quien las
 * conecta de verdad es `app/api/disenos/chat/route.ts`.
 *
 * Nunca lanza: lo que salga mal vuelve como resultado, para que el modelo lo
 * lea y se corrija (un 422 del motor dice qué parámetro está mal).
 *
 * Todas las medidas en milímetros. El catálogo de planchas guarda centímetros y
 * se convierte al salir.
 */

import { z } from "zod";
import { Buscador, palabras } from "@/lib/busqueda-inteligente";
import { colorDe, espesorTexto, type GrupoPlancha } from "@/lib/cortes/catalogo";
import type { ConfigCortes } from "@/lib/cortes/config";
import type { HerramientaLlm } from "@/lib/llm/inferhub";
import { PARAMETRO_ESPESOR, type ResultadoAcomodo } from "./acomodo";
import {
  NOMBRE_CONTORNO,
  PARAMETRO_CONTORNO,
  PLANTILLA_LOGO,
  usaContorno,
  esIdContorno,
  type ContornoGuardado,
} from "./contornos";
import { HERRAMIENTA_PREGUNTAR } from "./pregunta";
import { MAX_DISENOS_POR_LLAMADA } from "./proyectos";
import { costoConAccesorios, costoDiseno } from "./costo";
import { conEspesor, conservarEspesores, espesoresDe, ESPESOR_MAX_MM, ESPESOR_MIN_MM } from "./espesores";
import {
  acomodoParaGuardar,
  costoPorGrupos,
  materialDeGrupo,
  nodosDe,
  nombreMaterial as nombreDeMaterialRef,
  planchasDelDiseno,
  type AcomodoGuardado,
  type MaterialesPorCopia,
  type PlanchasDelDiseno,
} from "./materiales";
import {
  PLANTILLA_LIBRE,
  type AccesorioCad,
  type ErrorCodigoLibre,
  type EstadoDisenoLibre,
  type MaterialDiseno,
  type ParametrosCad,
  type PiezaCad,
  type PlantillaCad,
  type ResultadoGeneracion,
  type ResultadoLibre,
  type ValidacionCad,
} from "./tipos";

/* ── Lo que necesita para trabajar ─────────────────────────────────────────── */

/** El diseño que se está editando, en su versión vigente. */
export type DisenoActual = {
  plantilla: string;
  parametros: ParametrosCad;
  version: number;
  /** De dónde vino el último cambio. */
  origen: "formulario" | "chat";
  /** Solo en un diseño libre (`plantilla === "libre"`): su código y si está aprobado. */
  codigo?: string;
  estado?: EstadoDisenoLibre;
};

/** Un grupo del catálogo de planchas (`lib/cortes/catalogo.ts`), con sus formatos activos. */
export type PlanchaCatalogo = GrupoPlancha;

/** La foto del acomodo que se guarda con la versión: un acomodo por grupo de plancha y el kerf. */
export type FotoAcomodo = AcomodoGuardado;

export interface DependenciasCad {
  /** `lib/cad/motor.ts`. Lanzan `ErrorMotorCad`. */
  listarPlantillas(): Promise<PlantillaCad[]>;
  obtenerPlantilla(codigo: string): Promise<PlantillaCad | null>;
  generarDiseno(plantilla: string, parametros: ParametrosCad): Promise<ResultadoGeneracion>;
  /** Guarda lo generado como versión nueva del diseño de esta conversación. */
  guardarVersion(entrada: {
    plantilla: string;
    parametros: ParametrosCad;
    versionPlantilla: number;
    /** Sin material, la versión hereda el de la anterior. */
    material?: MaterialDiseno;
    acomodo?: FotoAcomodo | null;
    /** El material propio de cada copia. Con `material`, conviene pasarlo siempre (si no, se pierde). */
    materiales?: MaterialesPorCopia | null;
  }): Promise<{ version: number }>;
  /** `null` si el diseño todavía no tiene ninguna versión. */
  obtenerDisenoActual(): Promise<DisenoActual | null>;
  /** El material de la versión vigente. `null` si no tiene. */
  obtenerMaterial(): Promise<MaterialDiseno | null>;
  /** El material propio de cada copia en la versión vigente. Sin ella, ninguno. */
  obtenerMaterialesPorCopia?(): Promise<MaterialesPorCopia>;
  /** Los grupos con formatos activos. */
  cargarAccesorios(): Promise<{ codigo: string; nombre: string }[]>;
  cargarPlanchas(): Promise<PlanchaCatalogo[]>;
  /** La configuración de cortes (kerf y margen en cm, láser, cobro). */
  cargarConfigCortes(): Promise<ConfigCortes>;
  /**
   * El precio en Odoo de cada código de plancha. Solo si quien chatea es
   * Administración: sin ella, `ver_costo` no da montos.
   */
  cargarPrecios?(codigos: string[]): Promise<Record<string, number>>;
  /**
   * Crea diseños dentro de un proyecto (`lib/cad/proyectos-servidor.ts`), con los
   * archivos de la conversación copiados. Sin ella, `crear_disenos_en_proyecto`
   * no está disponible.
   */
  crearDisenosEnProyecto?(entrada: {
    proyecto?: string;
    disenos: { nombre: string; descripcion: string }[];
    /** Nombres de archivo a copiar; sin ellos, todos los de la conversación. */
    adjuntos?: string[];
  }): Promise<ResultadoCrearDisenos>;
  /**
   * Saca el contorno vectorial de una región de un PDF adjunto y lo guarda con el
   * diseño (`lib/cad/contornos-servidor.ts`). Sin ella, `extraer_contorno_pdf` no
   * está disponible. No necesita el sandbox: el contorno se usa con la plantilla
   * «logo» (y, con el diseño libre, desde el código).
   */
  extraerContorno?(peticion: PeticionExtraerContorno): Promise<ResultadoExtraerContorno>;
  /** Los contornos guardados con el diseño (sin trazos). Sin ella, la plantilla «logo» no se puede usar. */
  contornos?(): Promise<ContornoGuardado[]>;
  /** Solo si el diseño libre está activo (`CAD_DISENO_LIBRE=1` y sandbox configurado). */
  libre?: DependenciasLibre;
  /**
   * El material que resolvió el subagente de material (`lib/cad/subagentes.ts`),
   * que corre en paralelo desde que empezó el turno: si todavía no terminó, se
   * espera. Sin ella (o con `null`), no hay sugerencia.
   */
  materialSugerido?(): Promise<MaterialSugerido | null>;
}

/** Lo que el subagente de material entendió del pedido. */
export type MaterialSugerido =
  | { material: string; color?: string; espesor_mm: number }
  | { no_indicado: true; motivo?: string };

/** Lo que devuelve crear diseños en un proyecto. */
export type ResultadoCrearDisenos = {
  proyecto: { id: string; nombre: string; creado: boolean };
  disenos: { id: string; nombre: string; ruta: string; adjuntosCopiados: number }[];
  adjuntosFallidos: string[];
};

/** Lo que pide el modelo al extraer un contorno. */
export type PeticionExtraerContorno = {
  adjunto: string;
  pagina: number;
  region: { x0: number; y0: number; x1: number; y1: number };
  nombre: string;
  anchoMm: number;
  incluirTrazos?: boolean;
};

/**
 * Lo que devuelve la extracción de un contorno: la medida y las imágenes para
 * revisarlo (`data:` URL: primero el contorno en rojo sobre el recorte del
 * plano, después la silueta sola), o por qué no se pudo. `imagenRuta` es la
 * superposición guardada en Storage, para la ficha del chat.
 */
export type ResultadoExtraerContorno =
  | {
      ok: true;
      anchoMm: number;
      altoMm: number;
      trazos: number;
      segmentos: number;
      /** Cuántos trazos son líneas abiertas (un dibujo de líneas, con `incluirTrazos`). */
      lineasAbiertas?: number;
      /** Cuántas marcas sueltas (esquinas de cotas, rayitas) se dejaron fuera. */
      marcasDescartadas?: number;
      imagenes: string[];
      imagenRuta?: string | null;
    }
  | { ok: false; codigo: string; mensaje: string };

/** Diseño libre: el sandbox (`lib/cad/sandbox.ts`) y la persistencia de versiones libres. */
export interface DependenciasLibre {
  /** Lanza un error con `errorCodigo` si el código falla (lo que lanza `ErrorSandboxCad`). */
  ejecutarCodigo(codigo: string): Promise<ResultadoLibre>;
  /** Guarda el código como versión nueva en borrador. */
  guardarVersionLibre(codigo: string): Promise<{ version: number }>;
  /**
   * Guarda el mismo código como versión nueva con material y acomodo. Sin ella,
   * `elegir_material` no está disponible para diseños libres.
   */
  guardarVersionLibreConMaterial?(
    codigo: string,
    material: MaterialDiseno | null,
    acomodo: FotoAcomodo | null,
    materiales?: MaterialesPorCopia | null,
  ): Promise<{ version: number }>;
  /** El render 2×2 del diseño vigente (libre o de plantilla), como `data:` URL. */
  renderizarActual(actual: DisenoActual): Promise<string>;
  listarReferencias(): Promise<{ nombre: string; bytes: number }[]>;
  leerReferencia(nombre: string): Promise<string | null>;
  /** Cuántas veces se ejecutó código en este turno; lo lleva quien arma las dependencias. */
  intentos: { n: number };
}

/** Cuántas ejecuciones de código se permiten en un turno. */
export const MAX_INTENTOS_LIBRE = 6;

/** Hasta cuántos caracteres de una referencia se le devuelven al modelo. */
export const MAX_REFERENCIA = 30_000;

export type ResultadoHerramienta = {
  ok: boolean;
  /** Lo que lee el modelo: JSON en texto. Nunca lleva el GLB. */
  contenido: string;
  /** Una línea para la ficha del chat. */
  resumen: string;
  /** Solo tras un `generar_diseno` que salió bien: lo que el visor tiene que mostrar. */
  /** Lo que el visor tiene que mostrar. Con `material`, también las pestañas Planchas y Costo. */
  diseno?: {
    plantilla: string;
    parametros: ParametrosCad;
    material?: MaterialDiseno;
    /** El material propio de cada copia, si cambió. */
    materiales?: MaterialesPorCopia;
  };
  /** Imágenes (`data:` URL) para que el modelo las mire: el render de `ver_render`, el contorno extraído. */
  imagenes?: string[];
  /** Una imagen (ruta en Storage) para que la persona la vea en la ficha del chat. */
  imagenChat?: string;
  /** Algo que la persona debe mirar aunque la herramienta saliera bien: la ficha va en ámbar. */
  aviso?: string;
};

/* ── Las definiciones que ve el modelo ─────────────────────────────────────── */

export const NOMBRES_HERRAMIENTA = [
  "listar_plantillas",
  "ver_plantilla",
  "generar_diseno",
  "ver_diseno_actual",
  "buscar_planchas",
  "buscar_accesorios",
  "elegir_material",
  "cambiar_piezas",
  "ver_costo",
  "crear_disenos_en_proyecto",
  "extraer_contorno_pdf",
] as const;

export type NombreHerramienta = (typeof NOMBRES_HERRAMIENTA)[number];

const SIN_ARGUMENTOS = { type: "object", properties: {}, additionalProperties: false };

export const HERRAMIENTAS_CAD: HerramientaLlm[] = [
  {
    nombre: "listar_plantillas",
    descripcion:
      "Lista las plantillas de producto que el motor CAD sabe construir (código, nombre, familia y descripción). " +
      "Úsala para saber qué se puede diseñar antes de proponer nada.",
    parametros: SIN_ARGUMENTOS,
  },
  {
    nombre: "ver_plantilla",
    descripcion:
      "Devuelve los parámetros de una plantilla: nombre, descripción, tipo, valor por defecto, mínimo, máximo y opciones. " +
      "Todas las medidas son en milímetros. Úsala antes de generar con una plantilla que no hayas visto en esta conversación.",
    parametros: {
      type: "object",
      properties: {
        codigo: { type: "string", description: 'El código de la plantilla, por ejemplo "caja".' },
      },
      required: ["codigo"],
      additionalProperties: false,
    },
  },
  {
    nombre: "generar_diseno",
    descripcion:
      "Genera el diseño con una plantilla y sus parámetros, lo guarda como versión nueva y lo muestra en el visor 3D. " +
      "Devuelve los parámetros ya normalizados, las dimensiones totales, el despiece y las validaciones. " +
      "Los parámetros que no envíes toman su valor por defecto. Medidas SIEMPRE en milímetros. " +
      "Si devuelve errores de parámetros, corrígelos y vuelve a llamar. " +
      "Si ya se sabe el material, pásalo en `material` (o `material_sugerido: true` para el que entendió el subagente de material) y, si piden el costo, " +
      "`costo: true`: en UNA llamada genera, elige la plancha (con su espesor), acomoda las piezas y calcula el costo, como generar_diseno + elegir_material + ver_costo.",
    parametros: {
      type: "object",
      properties: {
        plantilla: { type: "string", description: "El código de la plantilla." },
        parametros: {
          type: "object",
          description:
            "Los parámetros de la plantilla, con los nombres exactos de la plantilla. Valores planos: número, booleano o texto.",
          additionalProperties: { type: ["number", "boolean", "string"] },
        },
        material: {
          type: "object",
          description: "Opcional. La plancha, como en elegir_material.",
          properties: {
            material: { type: "string", description: 'El material: "acrílico eco".' },
            color: { type: "string", description: 'El color o acabado: "cristal".' },
            espesor_mm: { type: "number", description: "El espesor de la plancha, en mm." },
          },
          required: ["material", "espesor_mm"],
          additionalProperties: false,
        },
        material_sugerido: {
          type: "boolean",
          description: "Opcional, en vez de `material`: true para usar la plancha que entendió el subagente de material.",
        },
        costo: { type: "boolean", description: "Opcional, con `material`: calcular también el costo (como ver_costo)." },
      },
      required: ["plantilla", "parametros"],
      additionalProperties: false,
    },
  },
  {
    nombre: "ver_diseno_actual",
    descripcion:
      "Devuelve el diseño tal como está ahora en pantalla: plantilla, parámetros, dimensiones, despiece y validaciones. " +
      "La persona puede haberlo cambiado desde el formulario: úsala antes de modificar un diseño existente si tienes dudas de su estado.",
    parametros: SIN_ARGUMENTOS,
  },
  {
    nombre: "buscar_planchas",
    descripcion:
      "Busca en el catálogo de planchas de Plexiacril qué materiales, colores y espesores existen y en qué tamaños de plancha vienen (en milímetros). " +
      "Úsala para comprobar que un espesor o un color existe, o si una pieza cabe en una plancha. No devuelve precios ni stock.",
    parametros: {
      type: "object",
      properties: {
        material: { type: "string", description: 'Parte del nombre del material: "acrílico", "eco", "mdf".' },
        espesor_mm: { type: "number", description: "El espesor exacto, en milímetros." },
        color: { type: "string", description: 'El color o acabado: "cristal", "blanco lechoso", "negro".' },
      },
      additionalProperties: false,
    },
  },
  {
    nombre: "buscar_accesorios",
    descripcion: "Busca accesorios activos del almacén por nombre o código de Odoo. Devuelve códigos y nombres, sin stock ni precios.",
    parametros: {
      type: "object",
      properties: { consulta: { type: "string", description: "Nombre o código, por ejemplo bisagra o cerradura." } },
      required: ["consulta"],
      additionalProperties: false,
    },
  },
  {
    nombre: "elegir_material",
    descripcion:
      "Elige la plancha del catálogo con la que se cortará el diseño actual. Si la plantilla tiene parámetro de espesor, lo pone al de la plancha y regenera. " +
      "Guarda una versión nueva con el material y devuelve cómo se acomodan las piezas: cuántas planchas y de qué formato, la merma, " +
      "las piezas que no entran y los problemas de espesor. Si el material es ambiguo o no existe, devuelve las opciones. " +
      "Sin argumentos usa el material que entendió el subagente de material (lo espera si todavía está buscando).",
    parametros: {
      type: "object",
      properties: {
        material: { type: "string", description: 'El material: "acrílico eco", "mdf". Omítelo (con espesor_mm) para usar el sugerido.' },
        color: { type: "string", description: 'El color o acabado: "cristal", "blanco lechoso". Omítelo si el material no tiene colores.' },
        espesor_mm: { type: "number", description: "El espesor de la plancha, en milímetros." },
      },
      additionalProperties: false,
    },
  },
  {
    nombre: "cambiar_piezas",
    descripcion:
      "Cambia el espesor y/o el material de copias concretas de piezas, sin tocar las demás: por ejemplo, la base de 5 mm o un lateral rojo. " +
      "Espesor y material son independientes: cambia solo lo que se pida. Las copias se nombran por su nodo (`nodos` en el despiece, " +
      "o el `nodo` de una cara señalada): `base`, `lateral_1`, `lateral_2`. El espesor regenera el diseño (la copia crece hacia fuera; " +
      "las uniones con las piezas vecinas no se reajustan). El material es material y color sin espesor: la plancha sale del catálogo " +
      "con ese material y el espesor de la pieza. Con null, la copia vuelve al espesor o al material del diseño. Guarda una versión nueva. " +
      "Si algo se corta en un material que NO está en el catálogo de planchas (MDF, por ejemplo), usa `corte_aparte: true` con el nombre libre del material " +
      "(«MDF 12 mm»): esa copia no se acomoda en planchas ni da error, y se baja aparte como DXF suelto.",
    parametros: {
      type: "object",
      properties: {
        nodos: {
          type: "array",
          items: { type: "string" },
          description: 'Los nodos de las copias a cambiar, p. ej. ["lateral_2"] o ["lateral_1", "lateral_2"].',
        },
        espesor_mm: {
          type: ["number", "null"],
          description: "El espesor nuevo, en mm (1 a 30). null: el del diseño. Omítelo para no cambiarlo.",
        },
        material: {
          type: ["object", "null"],
          description: "El material nuevo (sin espesor). null: el del diseño. Omítelo para no cambiarlo.",
          properties: {
            material: { type: "string", description: 'El material: "acrílico eco".' },
            color: { type: "string", description: 'El color o acabado: "rojo", "cristal".' },
            corte_aparte: {
              type: "boolean",
              description:
                "true: el material no está en el catálogo de planchas (MDF…). Va sin plancha, como corte suelto; `material` es su nombre libre y no se usa `color`.",
            },
          },
          required: ["material"],
          additionalProperties: false,
        },
      },
      required: ["nodos"],
      additionalProperties: false,
    },
  },
  {
    nombre: "ver_costo",
    descripcion:
      "Calcula lo que cuesta fabricar el diseño actual en el material elegido: planchas, minutos de láser y, solo si quien pregunta es Administración, " +
      "los montos de material, accesorios, servicio de corte y total. No es el precio al cliente (no incluye plegado, pegado ni armado). " +
      "Necesita que el diseño tenga material (elegir_material).",
    parametros: SIN_ARGUMENTOS,
  },
  {
    nombre: "crear_disenos_en_proyecto",
    descripcion:
      "Crea un diseño nuevo por cada elemento de una lámina o plano que trae VARIOS productos distintos (por ejemplo cuatro letreros), " +
      "todos dentro de un proyecto que los agrupa, y les copia los archivos adjuntos de la conversación y un mensaje inicial con su contexto. " +
      "Úsala SOLO después de proponérselo a la persona y de que acepte, y no más de una vez por plano. NO genera geometría ni toca el diseño actual: " +
      "cada diseño nuevo se abre y se trabaja con su propio chat. Si este diseño no está en un proyecto, se crea uno y este entra primero. " +
      "Describe en `descripcion` todo lo que se sabe de ese elemento (medidas, materiales, cantidad, cómo se arma) para que no haya que releer el plano.",
    parametros: {
      type: "object",
      properties: {
        proyecto: {
          type: "string",
          description: "Nombre del proyecto, solo si hay que crearlo (por ejemplo «Hurley Trujillo»). Si este diseño ya está en uno, se ignora.",
        },
        disenos: {
          type: "array",
          description: "Un elemento por cada diseño nuevo (de 1 a 10).",
          minItems: 1,
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              nombre: { type: "string", description: "Nombre corto del diseño, como se llama en el plano (máx. 120 caracteres)." },
              descripcion: { type: "string", description: "Medidas, materiales, cantidad y construcción de este elemento, según el plano (máx. 2000 caracteres)." },
            },
            required: ["nombre", "descripcion"],
            additionalProperties: false,
          },
        },
        adjuntos: {
          type: "array",
          description: "Nombres de los archivos adjuntos a copiar a cada diseño. Sin ella, se copian todos (PDF e imágenes).",
          items: { type: "string" },
        },
      },
      required: ["disenos"],
      additionalProperties: false,
    },
  },
  {
    nombre: "extraer_contorno_pdf",
    descripcion:
      "Saca el contorno VECTORIAL EXACTO de un logo (o cualquier forma) de un PDF adjunto y lo guarda con el diseño con un nombre. " +
      "Después se modela con `generar_diseno` y la plantilla «logo» (`parametros.contorno` = ese nombre): frontal, tira lateral y fondo. " +
      "Úsala cuando el plano trae el logo del cliente y hay que reproducirlo (no lo dibujes a ojo, ni uses la tipografía de las plantillas). " +
      "La región se da en FRACCIONES de la página (0 a 1), con el origen ARRIBA a la izquierda, tal como ves la página en la imagen: " +
      "encierra el logo entero y nada más (ni cotas, ni textos, ni marcos). Solo cuentan los vectores; una imagen incrustada no sirve. " +
      "Devuelve la medida y dos imágenes: el contorno en ROJO sobre el recorte del plano (la región en azul) y la silueta sola. " +
      "Compruébalas antes de seguir; si sobra o falta algo, vuelve a extraer con otra región y OTRO nombre. Cada nombre se usa una vez por diseño.",
    parametros: {
      type: "object",
      properties: {
        adjunto: { type: "string", description: "El nombre del archivo PDF, como lo adjuntó la persona." },
        pagina: { type: "integer", description: "Número de página, desde 1." },
        region: {
          type: "object",
          description: "La caja que encierra el logo, en fracciones de la página (0 a 1), origen arriba a la izquierda.",
          properties: {
            x0: { type: "number", description: "Borde izquierdo." },
            y0: { type: "number", description: "Borde de arriba." },
            x1: { type: "number", description: "Borde derecho." },
            y1: { type: "number", description: "Borde de abajo." },
          },
          required: ["x0", "y0", "x1", "y1"],
          additionalProperties: false,
        },
        nombre: {
          type: "string",
          description: 'Con qué nombre se guarda: minúsculas, números y guion bajo, empezando por letra, hasta 40. Ej.: "hurley".',
        },
        ancho_mm: {
          type: "number",
          description: "El ancho REAL del logo en milímetros (de las cotas del plano). El alto sale en proporción.",
        },
        alto_mm: {
          type: "number",
          description:
            "El alto REAL del logo según la cota del plano, si la hay. No estira nada: sirve para comprobar que el contorno salió bien " +
            "(si no coincide, la respuesta trae un aviso).",
        },
        incluir_trazos: {
          type: "boolean",
          description:
            "Solo si el logo está dibujado con líneas (sin relleno, o con franjas o bordes que son líneas): cuenta también los trazos. " +
            "Las líneas abiertas no se cierran: el motor arma las zonas que encierran todas las líneas juntas (aunque se crucen " +
            "o terminen una contra otra) y las líneas que no cierran nada (marcas, cotas) se ignoran. Por defecto no.",
        },
      },
      required: ["adjunto", "pagina", "region", "nombre", "ancho_mm"],
      additionalProperties: false,
    },
  },
];

/** Las herramientas del diseño libre: solo se ofrecen con el diseño libre activo. */
export const NOMBRES_HERRAMIENTA_LIBRE = ["leer_referencia_cad", "ejecutar_build123d", "ver_render"] as const;

export type NombreHerramientaLibre = (typeof NOMBRES_HERRAMIENTA_LIBRE)[number];

export const HERRAMIENTAS_LIBRE: HerramientaLlm[] = [
  {
    nombre: "leer_referencia_cad",
    descripcion:
      "Lee un archivo de referencia de build123d (guías y ejemplos). Sin nombre, o con un nombre que no existe, devuelve la lista. " +
      'Útiles: "quick-reference.md" y "advanced-patterns.md". Úsala solo para diseño libre, cuando dudes de la API.',
    parametros: {
      type: "object",
      properties: { nombre: { type: "string", description: 'Ruta o nombre del archivo, p. ej. "quick-reference.md".' } },
      additionalProperties: false,
    },
  },
  {
    nombre: "ejecutar_build123d",
    descripcion:
      "En modo personalizado, o si ninguna plantilla sirve, ejecuta código Python build123d para un diseño libre. " +
      "El código DEBE asignar `piezas = [pieza(...), ...]` " +
      "con las ayudas de `from diseno import ...`. Devuelve medidas, despiece y validaciones. Solo guarda y muestra " +
      "un nuevo BORRADOR si la geometría pasa la validación y cumple las medidas exteriores esperadas.",
    parametros: {
      type: "object",
      properties: {
        codigo: { type: "string", description: "El programa completo, en Python." },
        medidas_esperadas_mm: {
          type: "object",
          description: "Medidas exteriores que debe tener el conjunto armado, según las cotas pedidas o las que estimaste para el borrador.",
          properties: {
            x: { type: "number", exclusiveMinimum: 0, description: "Largo exterior (X), en mm." },
            y: { type: "number", exclusiveMinimum: 0, description: "Fondo exterior (Y), en mm." },
            z: { type: "number", exclusiveMinimum: 0, description: "Alto exterior (Z), en mm." },
          },
          required: ["x", "y", "z"],
          additionalProperties: false,
        },
      },
      required: ["codigo", "medidas_esperadas_mm"],
      additionalProperties: false,
    },
  },
  {
    nombre: "ver_render",
    descripcion:
      "Devuelve una imagen del diseño vigente con cuatro vistas (isométrica, frente, planta, lateral) para comprobar que se ve como se pidió.",
    parametros: SIN_ARGUMENTOS,
  },
];

/**
 * Las herramientas que solo leen: si el modelo pide varias en la misma vuelta,
 * corren a la vez (`lib/cad/ejecucion.ts`). Las demás cambian el diseño y van
 * de a una, en el orden en que se pidieron.
 */
export const HERRAMIENTAS_SOLO_LECTURA: ReadonlySet<string> = new Set([
  "listar_plantillas",
  "ver_plantilla",
  "ver_diseno_actual",
  "buscar_planchas",
  "buscar_accesorios",
  "ver_costo",
  "leer_referencia_cad",
  // Las del agente del proyecto.
  "listar_disenos_proyecto",
  "ver_resultado_diseno",
]);

/**
 * Parte las llamadas de una vuelta en lotes: las de solo lectura seguidas van
 * juntas (corren a la vez); cada una de las demás, sola y en su orden.
 */
export function lotesDeLlamadas<T extends { nombre: string }>(llamadas: readonly T[]): T[][] {
  const lotes: T[][] = [];
  for (const l of llamadas) {
    const ultimo = lotes[lotes.length - 1];
    if (ultimo && HERRAMIENTAS_SOLO_LECTURA.has(l.nombre) && HERRAMIENTAS_SOLO_LECTURA.has(ultimo[0].nombre)) ultimo.push(l);
    else lotes.push([l]);
  }
  return lotes;
}

/** Las herramientas que se le ofrecen al modelo en este turno. */
export const herramientasDisponibles = (libreActivo: boolean, personalizado = false): HerramientaLlm[] =>
  personalizado ? [
    ...HERRAMIENTAS_CAD.filter(h => ["ver_diseno_actual", "buscar_planchas", "buscar_accesorios", "elegir_material", "cambiar_piezas", "ver_costo", "extraer_contorno_pdf"].includes(h.nombre)),
    ...(libreActivo ? HERRAMIENTAS_LIBRE : []),
  ] : libreActivo ? [...HERRAMIENTAS_CAD, ...HERRAMIENTAS_LIBRE, HERRAMIENTA_PREGUNTAR] : [...HERRAMIENTAS_CAD, HERRAMIENTA_PREGUNTAR];

/* ── Argumentos ────────────────────────────────────────────────────────────── */

const esquemaVerPlantilla = z.object({ codigo: z.string().trim().min(1).max(80) });

const esquemaPedidoMaterial = z.object({
  material: z.string().trim().min(1).max(80),
  color: z.string().trim().max(80).optional(),
  espesor_mm: z.number().positive(),
});

const esquemaGenerar = z.object({
  plantilla: z.string().trim().min(1).max(80),
  parametros: z
    .record(z.string().min(1).max(80), z.union([z.number(), z.boolean(), z.string().max(500)]))
    .default({}),
  material: esquemaPedidoMaterial.optional(),
  material_sugerido: z.boolean().optional(),
  costo: z.boolean().optional(),
});

const esquemaReferencia = z.object({ nombre: z.string().trim().max(300).optional() });

const medidaPositiva = z.number().finite().positive();
const esquemaCodigo = z.object({
  codigo: z.string().min(1).max(60_000),
  medidas_esperadas_mm: z.object({ x: medidaPositiva, y: medidaPositiva, z: medidaPositiva }),
});

const esquemaCrearDisenos = z.object({
  proyecto: z.string().trim().max(120).optional(),
  disenos: z
    .array(
      z.object({
        nombre: z.string().trim().min(1).max(120),
        descripcion: z.string().trim().max(2000),
      }),
    )
    .min(1)
    .max(MAX_DISENOS_POR_LLAMADA),
  adjuntos: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
});

const fraccion = z.number().min(0).max(1);
const esquemaExtraerContorno = z.object({
  adjunto: z.string().trim().min(1).max(200),
  pagina: z.number().int().min(1).max(1000),
  region: z
    .object({ x0: fraccion, y0: fraccion, x1: fraccion, y1: fraccion })
    .refine((r) => r.x0 < r.x1 && r.y0 < r.y1, { message: "La región tiene que ir de x0 < x1 y de y0 < y1 (arriba a abajo)." }),
  nombre: z.string().trim().regex(NOMBRE_CONTORNO, "Minúsculas, números y guion bajo; empieza por letra; hasta 40."),
  ancho_mm: z.number().positive().max(100_000),
  alto_mm: z.number().positive().max(100_000).optional(),
  incluir_trazos: z.boolean().optional(),
});

const esquemaBuscarPlanchas = z.object({
  material: z.string().trim().max(80).optional(),
  espesor_mm: z.number().positive().optional(),
  color: z.string().trim().max(80).optional(),
});

/** Sin `material` ni `espesor_mm`: el material sugerido por el subagente. */
const esquemaElegirMaterial = z.union([
  esquemaPedidoMaterial,
  z.object({}).strict(),
]);

const esquemaCambiarPiezas = z.object({
  nodos: z.array(z.string().trim().regex(/^[a-z0-9_]{1,56}$/)).min(1).max(200),
  espesor_mm: z.number().min(ESPESOR_MIN_MM).max(ESPESOR_MAX_MM).nullable().optional(),
  material: z
    .object({
      material: z.string().trim().min(1).max(80),
      color: z.string().trim().max(80).optional(),
      /** Un material que no está en el catálogo (MDF…): no va en planchas, se baja como corte suelto. */
      corte_aparte: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});

/* ── Apoyo ─────────────────────────────────────────────────────────────────── */

/** Hasta cuántos grupos de planchas se le devuelven al modelo de una vez. */
export const MAX_PLANCHAS = 30;

export const exito = (
  datos: unknown,
  resumen: string,
  extra?: Pick<ResultadoHerramienta, "diseno" | "imagenes">,
): ResultadoHerramienta => ({
  ok: true,
  contenido: JSON.stringify(datos),
  resumen,
  ...extra,
});

export const fallo = (datos: { codigo: string; mensaje: string } & Record<string, unknown>, resumen?: string): ResultadoHerramienta => ({
  ok: false,
  contenido: JSON.stringify({ error: datos }),
  resumen: resumen ?? datos.mensaje,
});

export function argumentosInvalidos(error: z.ZodError): ResultadoHerramienta {
  return fallo(
    {
      codigo: "argumentos_invalidos",
      mensaje: "Los argumentos de la herramienta no son válidos.",
      errores: error.issues.map((i) => ({ campo: i.path.join("."), mensaje: i.message })),
    },
    "Argumentos inválidos",
  );
}

/**
 * Un `ErrorMotorCad` (`lib/cad/motor.ts`), reconocido por su forma y no por
 * `instanceof`: así este archivo no importa el transporte del motor.
 */
function errorDeMotor(e: unknown): { codigo: string; estado: number; mensaje: string; errores?: { campo: string; mensaje: string }[] } | null {
  if (!(e instanceof Error)) return null;
  const m = e as Error & { codigo?: unknown; estado?: unknown; errores?: unknown };
  if (typeof m.codigo !== "string" || typeof m.estado !== "number") return null;
  const errores = Array.isArray(m.errores)
    ? m.errores.filter(
        (x): x is { campo: string; mensaje: string } =>
          !!x && typeof x.campo === "string" && typeof x.mensaje === "string",
      )
    : [];
  return { codigo: m.codigo, estado: m.estado, mensaje: m.message, ...(errores.length ? { errores } : {}) };
}

/** Cualquier fallo, como resultado para el modelo. Lo inesperado se anota en el log. */
export function falloDe(e: unknown, herramienta: string): ResultadoHerramienta {
  const motor = errorDeMotor(e);
  if (motor) {
    const campos = motor.errores?.map((x) => x.campo).filter(Boolean).join(", ");
    return fallo(motor, campos ? `${motor.mensaje} (${campos})` : motor.mensaje);
  }
  console.error(`[cad] herramienta ${herramienta}`, e);
  return fallo({ codigo: "interno", mensaje: "La herramienta falló por un problema interno. No lo reintentes sin cambios." });
}

/** 200 → "200", 12.50 → "12.5". */
const num = (n: number) => String(+n.toFixed(2));

const medidas = (d: ResultadoGeneracion["dimensiones"]) => `${num(d.x)} × ${num(d.y)} × ${num(d.z)} mm`;

/** Los errores primero: son los que impiden mandar el diseño a producción. */
const ordenarValidaciones = (v: ValidacionCad[]): ValidacionCad[] =>
  [...v].sort((a, b) => Number(b.nivel === "error") - Number(a.nivel === "error"));

/** Lo que el modelo necesita de una generación. Sin `glb_base64`, a propósito. */
function resumenDeGeneracion(r: ResultadoGeneracion) {
  const validaciones = ordenarValidaciones(r.validaciones ?? []);
  const piezas: PiezaCad[] = r.piezas ?? [];
  return {
    plantilla: r.plantilla,
    version_plantilla: r.version_plantilla,
    parametros: r.parametros,
    dimensiones_mm: r.dimensiones,
    piezas: piezas.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      cantidad: p.cantidad,
      espesor_mm: p.espesor_mm,
      ancho_mm: p.ancho_mm,
      alto_mm: p.alto_mm,
      // Con ellos se le cambia espesor o material a una copia (cambiar_piezas).
      nodos: nodosDe(p),
    })),
    ...(Object.keys(espesoresDe(r.parametros)).length
      ? { espesores_por_copia_mm: espesoresDe(r.parametros) }
      : {}),
    total_piezas: piezas.reduce((suma, p) => suma + p.cantidad, 0),
    validaciones,
    exportable: !validaciones.some((v) => v.nivel === "error"),
  };
}

/** Si cada palabra buscada empieza alguna palabra del texto: "blanco lech" ↔ "Blanco Lechoso". */
function coincide(texto: string, buscado: string | undefined): boolean {
  if (!buscado) return true;
  const en = palabras(texto);
  return palabras(buscado).every((b) => en.some((p) => p.startsWith(b)));
}

/* ── Cada herramienta ──────────────────────────────────────────────────────── */

async function listarPlantillas(deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const plantillas = await deps.listarPlantillas();
  return exito(
    {
      plantillas: plantillas.map((p) => ({
        codigo: p.codigo,
        nombre: p.nombre,
        familia: p.familia,
        descripcion: p.descripcion,
      })),
    },
    plantillas.length === 1 ? "1 plantilla" : `${plantillas.length} plantillas`,
  );
}

async function verPlantilla(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const a = esquemaVerPlantilla.safeParse(args);
  if (!a.success) return argumentosInvalidos(a.error);

  const p = await deps.obtenerPlantilla(a.data.codigo);
  if (!p) {
    return fallo(
      {
        codigo: "plantilla_desconocida",
        mensaje: `No existe la plantilla "${a.data.codigo}". Usa listar_plantillas para ver las que hay.`,
      },
      `No existe la plantilla "${a.data.codigo}"`,
    );
  }
  return exito(
    {
      codigo: p.codigo,
      nombre: p.nombre,
      familia: p.familia,
      version: p.version,
      descripcion: p.descripcion,
      unidades: "mm",
      parametros: p.esquema?.properties ?? {},
      obligatorios: p.esquema?.required ?? [],
    },
    p.nombre,
  );
}

/**
 * Pone en `parametros.contorno` el id del contorno guardado que pidió el modelo
 * (por nombre o por id). Si no lo mandó y el diseño ya es un logo, sigue con el
 * mismo; nunca cae en la forma de muestra sin querer.
 */
async function contornoDelLogo(
  parametros: ParametrosCad,
  actual: DisenoActual | null,
  deps: DependenciasCad,
  plantilla: string = PLANTILLA_LOGO,
): Promise<{ parametros: ParametrosCad } | { error: ResultadoHerramienta }> {
  if (!deps.contornos) {
    return { error: fallo({ codigo: "no_disponible", mensaje: `La plantilla «${plantilla}» no está disponible en este momento.` }) };
  }
  let pedido = parametros[PARAMETRO_CONTORNO];
  if ((pedido === undefined || pedido === "") && actual?.plantilla === plantilla) pedido = actual.parametros[PARAMETRO_CONTORNO];
  const guardados = await deps.contornos();
  const disponibles = guardados.length
    ? `Contornos de este diseño: ${guardados.map((c) => `«${c.nombre}» (${c.ancho_mm} × ${c.alto_mm} mm)`).join(", ")}.`
    : "Este diseño todavía no tiene contornos: extráelo del plano con `extraer_contorno_pdf`.";
  if (typeof pedido !== "string" || !pedido.trim()) {
    return {
      error: fallo(
        { codigo: "falta_contorno", mensaje: `La plantilla «${plantilla}» necesita parametros.contorno con el nombre del contorno. ${disponibles}` },
        "Falta el contorno del logo",
      ),
    };
  }
  const buscado = pedido.trim();
  const encontrado = esIdContorno(buscado)
    ? guardados.find((c) => c.id.toLowerCase() === buscado.toLowerCase())
    : // El más nuevo con ese nombre (los nombres no se repiten, pero por si acaso).
      [...guardados].reverse().find((c) => c.nombre === buscado.toLowerCase());
  if (!encontrado) {
    return {
      error: fallo(
        { codigo: "contorno_desconocido", mensaje: `No hay un contorno «${buscado}» en este diseño. ${disponibles}` },
        `No hay un contorno «${buscado}»`,
      ),
    };
  }
  return { parametros: { ...parametros, [PARAMETRO_CONTORNO]: encontrado.id } };
}

async function generarDiseno(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const a = esquemaGenerar.safeParse(args);
  if (!a.success) return argumentosInvalidos(a.error);

  // Los espesores elegidos copia por copia se conservan si se sigue en la misma
  // plantilla: el modelo suele mandar solo los parámetros de la plantilla.
  const actual = await deps.obtenerDisenoActual().catch(() => null);
  let parametros =
    actual && actual.plantilla === a.data.plantilla
      ? conservarEspesores(a.data.parametros, actual.parametros)
      : a.data.parametros;

  // La figura con logo y el letrero con logo guardan el id del contorno; el modelo lo pide por su nombre.
  if (usaContorno(a.data.plantilla, parametros)) {
    const resuelto = await contornoDelLogo(parametros, actual, deps, a.data.plantilla);
    if ("error" in resuelto) return resuelto.error;
    parametros = resuelto.parametros;
  }

  if (a.data.material || a.data.material_sugerido) {
    const conMaterial = await generarConMaterial(a.data.plantilla, parametros, a.data.material, a.data.costo ?? false, deps);
    if (conMaterial) return conMaterial;
  }

  // Si el motor rechaza los parámetros (422) no se guarda nada: el error sale
  // por `falloDe` con el detalle por campo.
  const generado = await deps.generarDiseno(a.data.plantilla, parametros);

  // Se guardan los parámetros que devuelve el motor, ya normalizados y con los
  // valores por defecto puestos: es lo que el formulario va a mostrar.
  let version: number;
  try {
    ({ version } = await deps.guardarVersion({
      plantilla: generado.plantilla,
      parametros: generado.parametros,
      versionPlantilla: generado.version_plantilla,
    }));
  } catch (e) {
    console.error("[cad] guardar versión del chat", e);
    return fallo(
      {
        codigo: "no_guardado",
        mensaje:
          "El diseño se generó pero no se pudo guardar, así que el visor no cambió. Dile a la persona que lo intente de nuevo.",
      },
      "No se pudo guardar el diseño",
    );
  }

  const resumen = resumenDeGeneracion(generado);
  const errores = resumen.validaciones.filter((v) => v.nivel === "error").length;
  return exito(
    { ...resumen, version_guardada: version },
    `${medidas(generado.dimensiones)} · versión ${version}` +
      (errores > 0 ? ` · ${errores} ${errores === 1 ? "error" : "errores"}` : ""),
    { diseno: { plantilla: generado.plantilla, parametros: generado.parametros } },
  );
}

/**
 * Generar con el material ya decidido: se genera UNA vez, con el espesor de la
 * plancha, se acomoda y se guarda una sola versión con el material; con `costo`,
 * además el costo. Es generar_diseno + elegir_material + ver_costo en una vuelta.
 *
 * Si el material no se puede resolver (ambiguo, no existe, no se indicó),
 * devuelve `null` con el problema guardado en `pendiente`: se genera sin
 * material y el problema va junto al diseño, para que el modelo pregunte.
 */
async function generarConMaterial(
  plantilla: string,
  parametros: ParametrosCad,
  pedidoExplicito: PedidoMaterial | undefined,
  costo: boolean,
  deps: DependenciasCad,
): Promise<ResultadoHerramienta | null> {
  const pedido = await pedidoDeMaterial(pedidoExplicito, deps);
  const [catalogo, config] = await Promise.all([deps.cargarPlanchas(), deps.cargarConfigCortes()]);
  const elegido = esResultado(pedido) ? pedido : resolverOFallo(catalogo, pedido);
  if (esResultado(elegido)) {
    const solo = await generarDiseno({ plantilla, parametros }, deps);
    if (!solo.ok) return solo;
    return {
      ...solo,
      contenido: JSON.stringify({ ...JSON.parse(solo.contenido), material_pendiente: JSON.parse(elegido.contenido).error }),
      resumen: `${solo.resumen} · ${elegido.resumen}`,
    };
  }

  const material: MaterialDiseno = { grupoPlanchaId: elegido.grupo.id, color: elegido.color };
  const r = await materialSobre({ plantilla, parametros }, elegido.grupo, material, catalogo, corteDe(config), deps);
  if (!r.ok) return r.fallo;
  const deMaterial = resultadoDeMaterial(r, elegido.grupo, material);
  const generacion = resumenDeGeneracion(r.generado);
  const datos: Record<string, unknown> = { ...generacion, version_guardada: r.version, material: JSON.parse(deMaterial.contenido) };
  const resumenes = [`${medidas(r.generado.dimensiones)}`, deMaterial.resumen];
  let aviso = deMaterial.aviso;
  if (costo) {
    const c = await verCosto(deps, r.generado);
    datos.costo = JSON.parse(c.contenido);
    resumenes.push(c.resumen);
    aviso ??= c.aviso;
  }
  const errores = generacion.validaciones.filter((v) => v.nivel === "error").length;
  if (errores > 0) resumenes.push(`${errores} ${errores === 1 ? "error" : "errores"}`);
  return { ok: true, contenido: JSON.stringify(datos), resumen: resumenes.join(" · "), diseno: deMaterial.diseno, ...(aviso ? { aviso } : {}) };
}

async function verDisenoActual(deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const actual = await deps.obtenerDisenoActual();
  if (!actual) {
    return exito(
      { diseno: null, mensaje: "El diseño está vacío: todavía no se ha generado nada." },
      "Diseño vacío",
    );
  }

  const base = {
    plantilla: actual.plantilla,
    version_guardada: actual.version,
    ultimo_cambio_desde: actual.origen,
  };

  if (actual.plantilla === PLANTILLA_LIBRE) return verDisenoLibreActual(actual, base, deps);

  // Las medidas y las validaciones no se guardan: se le vuelven a pedir al
  // motor. Si no contesta, al menos van la plantilla y los parámetros.
  try {
    const generado = await deps.generarDiseno(actual.plantilla, actual.parametros);
    return exito({ ...resumenDeGeneracion(generado), ...base }, `${medidas(generado.dimensiones)} · versión ${actual.version}`);
  } catch (e) {
    const motor = errorDeMotor(e);
    if (!motor) console.error("[cad] herramienta ver_diseno_actual", e);
    return exito(
      {
        ...base,
        parametros: actual.parametros,
        aviso: `No se pudieron recalcular medidas ni validaciones: ${motor?.mensaje ?? "el motor CAD falló"}`,
      },
      `Versión ${actual.version}`,
    );
  }
}

async function buscarPlanchas(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const a = esquemaBuscarPlanchas.safeParse(args ?? {});
  if (!a.success) return argumentosInvalidos(a.error);
  const { material, espesor_mm, color } = a.data;

  const grupos = (await deps.cargarPlanchas()).filter(
    (g) =>
      g.formatos.length > 0 &&
      coincide(g.material, material) &&
      coincide(`${g.variante} ${g.detalle}`, color) &&
      (espesor_mm === undefined || Math.abs(g.espesorMm - espesor_mm) < 0.01),
  );

  const planchas = grupos.slice(0, MAX_PLANCHAS).map((g) => ({
    material: g.material,
    color: [g.variante, g.detalle].filter((t) => t.trim()).join(" · "),
    espesor_mm: g.espesorMm,
    // El catálogo está en centímetros.
    formatos: g.formatos.map((f) => ({
      codigo: f.codigo,
      ancho_mm: +(f.anchoCm * 10).toFixed(1),
      largo_mm: +(f.largoCm * 10).toFixed(1),
    })),
  }));

  const datos: Record<string, unknown> = { total: grupos.length, planchas };
  if (grupos.length > MAX_PLANCHAS) {
    datos.aviso = `Hay ${grupos.length} resultados y solo se muestran ${MAX_PLANCHAS}. Afina con material, espesor_mm o color.`;
  }
  if (grupos.length === 0) {
    datos.aviso = "Ninguna plancha del catálogo coincide. Prueba con menos filtros.";
  }
  return exito(datos, grupos.length === 1 ? "1 plancha" : `${grupos.length} planchas`);
}

/* ── Material y costo ──────────────────────────────────────────────────────── */

/** Hasta cuántas opciones se devuelven cuando el material es ambiguo. */
const MAX_OPCIONES_MATERIAL = 15;

const textoColor = (g: Pick<GrupoPlancha, "variante" | "detalle">) => `${g.variante} ${g.detalle}`;

/** Si el texto dice exactamente lo buscado, sin tildes, mayúsculas ni separadores. */
const igual = (texto: string, buscado: string) => palabras(texto).join(" ") === palabras(buscado).join(" ");

/** De varios candidatos, los que coinciden exactamente; si ninguno, todos. */
function exactos<T>(candidatos: T[], texto: (c: T) => string, buscado: string | undefined): T[] {
  if (!buscado || candidatos.length < 2) return candidatos;
  const iguales = candidatos.filter((c) => igual(texto(c), buscado));
  return iguales.length > 0 ? iguales : candidatos;
}

/**
 * El grupo del catálogo que nombra la persona. Cada color tiene su grupo (y su
 * código en Odoo): un color que no es el de ningún grupo no existe, y se le
 * ofrecen los que hay.
 */
export function resolverGrupo(
  catalogo: PlanchaCatalogo[],
  pedido: { material: string; color?: string; espesor_mm?: number },
): { grupo: PlanchaCatalogo; color: string | null } | { candidatos: PlanchaCatalogo[] } {
  const color = pedido.color?.trim() || undefined;
  const base = catalogo.filter(
    (g) =>
      g.formatos.length > 0 &&
      coincide(g.material, pedido.material) &&
      (pedido.espesor_mm === undefined || Math.abs(g.espesorMm - pedido.espesor_mm) < 0.01),
  );

  let candidatos = color ? base.filter((g) => coincide(textoColor(g), color)) : base;
  if (color && candidatos.length === 0) return { candidatos: base };
  candidatos = exactos(candidatos, textoColor, color);
  candidatos = exactos(candidatos, (g) => g.material, pedido.material);
  if (candidatos.length !== 1) return { candidatos };
  return { grupo: candidatos[0], color: null };
}

const opcionDeGrupo = (g: PlanchaCatalogo) => ({
  material: g.material,
  color: colorDe(g),
  espesor_mm: g.espesorMm,
});

const nombreMaterial = (g: PlanchaCatalogo, color: string | null) =>
  `${g.material} · ${color ?? colorDe(g)} · ${espesorTexto(g.espesorMm)}`;

/** El kerf y el margen de la configuración de cortes, de cm a mm. */
const corteDe = (config: ConfigCortes) => ({
  kerfMm: config.corte.kerfLaser * 10,
  margenMm: config.corte.margen * 10,
});

/** El formato de un acomodo, en mm. */
function formatoDe(grupo: PlanchaCatalogo, acomodo: ResultadoAcomodo | null) {
  const f = acomodo ? grupo.formatos.find((x) => x.id === acomodo.formatoId) : undefined;
  return f ? { codigo: f.codigo, ancho_mm: +(f.anchoCm * 10).toFixed(1), largo_mm: +(f.largoCm * 10).toFixed(1) } : null;
}

/** Las copias que no entran en el formato elegido, por pieza. */
function piezasFueraDe(acomodo: ResultadoAcomodo | null, piezas: PiezaCad[]) {
  const porId = new Map<string, number>();
  for (const c of acomodo?.noCaben ?? []) porId.set(c.id, (porId.get(c.id) ?? 0) + 1);
  return [...porId].map(([id, copias]) => ({
    id,
    nombre: piezas.find((p) => p.id === id)?.nombre ?? id,
    copias,
  }));
}

/** El resumen del acomodo para el modelo y su línea para la ficha. */
function resumenDeAcomodo(planchas: PlanchasDelDiseno, piezas: PiezaCad[]) {
  const grupos = planchas.grupos.map((g) => {
    const a = g.acomodo;
    const formato = formatoDe(g.grupo, a);
    return {
      material: g.etiqueta,
      copias: g.copias,
      planchas: a?.planchas.length ?? 0,
      formato,
      merma_pct: a ? +a.mermaPct.toFixed(1) : null,
      piezas_que_no_entran: piezasFueraDe(a, piezas),
    };
  });
  const fuera = grupos.flatMap((g) => g.piezas_que_no_entran);
  const datos = {
    ...(grupos.length === 1 ? grupos[0] : { planchas_por_material: grupos }),
    piezas_que_no_entran: fuera,
    problemas: planchas.problemas,
    // Piezas que se cortan en la plancha elegida aunque su espesor no sea exacto (10 mm → 9.8 mm).
    ...(planchas.avisos.length > 0 ? { avisos_espesor: planchas.avisos } : {}),
  };
  const partes = grupos.map((g) =>
    g.formato
      ? `${g.material}: ${g.planchas} ${g.planchas === 1 ? "plancha" : "planchas"} ${num(g.formato.ancho_mm / 10)}×${num(g.formato.largo_mm / 10)} cm, merma ${num(+(g.merma_pct ?? 0).toFixed(0))} %`
      : g.material,
  );
  const copiasFuera = fuera.reduce((s, f) => s + f.copias, 0);
  if (copiasFuera > 0) partes.push(`${copiasFuera} ${copiasFuera === 1 ? "pieza no entra" : "piezas no entran"}`);
  else if (planchas.problemas.length > 0) partes.push("revisar material y espesor");
  return { datos, resumen: partes.join(" · ") };
}

/** Los grupos de plancha del diseño con el material del diseño y los de cada copia. */
async function planchasDe(
  deps: DependenciasCad,
  catalogo: PlanchaCatalogo[],
  material: MaterialDiseno | null,
  parametros: ParametrosCad,
  piezas: PiezaCad[],
  corte: { kerfMm: number; margenMm: number },
  porCopia?: MaterialesPorCopia,
) {
  const materiales = porCopia ?? (await deps.obtenerMaterialesPorCopia?.()) ?? {};
  return {
    materiales,
    planchas: planchasDelDiseno({ catalogo, porDefecto: material, porCopia: materiales, parametros, piezas, corte }),
  };
}

const AVISO_PIEZAS_FUERA =
  "Hay piezas que no entran en ninguna plancha de este material: díselo a la persona y propón achicarlas, dividirlas u otro material.";

function sinDiseno(): ResultadoHerramienta {
  return fallo(
    { codigo: "sin_diseno", mensaje: "Todavía no hay un diseño. Genera uno antes de elegir material o calcular el costo." },
    "Diseño vacío",
  );
}

type PedidoMaterial = { material: string; color?: string; espesor_mm: number };

const esResultado = (x: object): x is ResultadoHerramienta => "contenido" in x && "resumen" in x;

/** El material pedido o, sin él, el que entendió el subagente de material (si hace falta, lo espera). */
async function pedidoDeMaterial(pedido: PedidoMaterial | undefined, deps: DependenciasCad): Promise<PedidoMaterial | ResultadoHerramienta> {
  if (pedido) return pedido;
  const sugerido = deps.materialSugerido ? await deps.materialSugerido().catch(() => null) : null;
  if (!sugerido) {
    return fallo(
      {
        codigo: "sin_material_sugerido",
        mensaje: "No hay material sugerido. Pásalo tú (material, color y espesor) o pregúntaselo a la persona.",
      },
      "Sin material sugerido",
    );
  }
  if ("no_indicado" in sugerido) {
    return fallo(
      {
        codigo: "material_no_indicado",
        mensaje: `La persona no indicó el material${sugerido.motivo ? ` (${sugerido.motivo})` : ""}. Pregúntale material, color y espesor en una sola pregunta.`,
      },
      "Material no indicado",
    );
  }
  return sugerido;
}

/** El grupo del catálogo, o el fallo con las opciones para preguntar. */
function resolverOFallo(
  catalogo: PlanchaCatalogo[],
  pedido: PedidoMaterial,
): { grupo: PlanchaCatalogo; color: string | null } | ResultadoHerramienta {
  const elegido = resolverGrupo(catalogo, pedido);
  if (!("candidatos" in elegido)) return elegido;
  const { candidatos } = elegido;
  return fallo(
    {
      codigo: candidatos.length === 0 ? "material_no_encontrado" : "material_ambiguo",
      mensaje:
        candidatos.length === 0
          ? "Ninguna plancha del catálogo coincide con ese material y espesor. Busca con buscar_planchas y pregunta a la persona."
          : "Hay varias planchas que coinciden: pregunta a la persona cuál, o vuelve a llamar con el color exacto.",
      opciones: candidatos.slice(0, MAX_OPCIONES_MATERIAL).map(opcionDeGrupo),
    },
    candidatos.length === 0 ? "Material no encontrado" : `${candidatos.length} materiales posibles`,
  );
}

type MaterialAplicado =
  | {
      ok: true;
      generado: ResultadoGeneracion;
      planchas: PlanchasDelDiseno;
      piezas: PiezaCad[];
      version: number;
      conEspesor: boolean;
    }
  | { ok: false; fallo: ResultadoHerramienta };

/**
 * Aplica la plancha a un diseño de plantilla: pone su espesor (si la plantilla
 * lo tiene), genera, acomoda y guarda la versión con el material.
 */
async function materialSobre(
  base: { plantilla: string; parametros: ParametrosCad },
  grupo: PlanchaCatalogo,
  material: MaterialDiseno,
  catalogo: PlanchaCatalogo[],
  corte: ReturnType<typeof corteDe>,
  deps: DependenciasCad,
): Promise<MaterialAplicado> {
  // Elegir la plancha es también elegir el espesor, si la plantilla lo tiene.
  const plantilla = await deps.obtenerPlantilla(base.plantilla);
  const conEspesor = plantilla?.esquema?.properties?.[PARAMETRO_ESPESOR]?.type === "number";
  const generado = await deps.generarDiseno(
    base.plantilla,
    conEspesor ? { ...base.parametros, [PARAMETRO_ESPESOR]: grupo.espesorMm } : base.parametros,
  );
  const piezas = generado.piezas ?? [];
  const { planchas, materiales } = await planchasDe(deps, catalogo, material, generado.parametros, piezas, corte);

  try {
    const { version } = await deps.guardarVersion({
      plantilla: generado.plantilla,
      parametros: generado.parametros,
      versionPlantilla: generado.version_plantilla,
      material,
      acomodo: acomodoParaGuardar(planchas.grupos, corte.kerfMm),
      materiales,
    });
    return { ok: true, generado, planchas, piezas, version, conEspesor };
  } catch (e) {
    console.error("[cad] guardar material del chat", e);
    return {
      ok: false,
      fallo: fallo(
        { codigo: "no_guardado", mensaje: "No se pudo guardar el material. Dile a la persona que lo intente de nuevo." },
        "No se pudo guardar el material",
      ),
    };
  }
}

function resultadoDeMaterial(r: Extract<MaterialAplicado, { ok: true }>, grupo: PlanchaCatalogo, material: MaterialDiseno): ResultadoHerramienta {
  const { generado, planchas, piezas, version, conEspesor } = r;
  const { datos, resumen } = resumenDeAcomodo(planchas, piezas);
  return exito(
    {
      ...datos,
      version_guardada: version,
      ...(conEspesor ? { espesor_aplicado_mm: grupo.espesorMm, dimensiones_mm: generado.dimensiones } : {}),
      ...(datos.piezas_que_no_entran.length > 0 ? { aviso: AVISO_PIEZAS_FUERA } : {}),
    },
    `${resumen} · versión ${version}`,
    { diseno: { plantilla: generado.plantilla, parametros: generado.parametros, material } },
  );
}

async function elegirMaterial(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const a = esquemaElegirMaterial.safeParse(args ?? {});
  if (!a.success) return argumentosInvalidos(a.error);

  const actual = await deps.obtenerDisenoActual();
  if (!actual) return sinDiseno();

  const explicito = a.data.material !== undefined ? (a.data as PedidoMaterial) : undefined;
  const pedido = await pedidoDeMaterial(explicito, deps);
  if (esResultado(pedido)) return pedido;
  const [catalogo, config] = await Promise.all([deps.cargarPlanchas(), deps.cargarConfigCortes()]);
  const elegido = resolverOFallo(catalogo, pedido);
  if (esResultado(elegido)) return elegido;
  const { grupo, color } = elegido;
  const material: MaterialDiseno = { grupoPlanchaId: grupo.id, color };
  const corte = corteDe(config);

  if (actual.plantilla === PLANTILLA_LIBRE) return elegirMaterialLibre(actual, catalogo, material, corte, deps);

  const r = await materialSobre({ plantilla: actual.plantilla, parametros: actual.parametros }, grupo, material, catalogo, corte, deps);
  return r.ok ? resultadoDeMaterial(r, grupo, material) : r.fallo;
}

async function elegirMaterialLibre(
  actual: DisenoActual,
  catalogo: PlanchaCatalogo[],
  material: MaterialDiseno,
  corte: { kerfMm: number; margenMm: number },
  deps: DependenciasCad,
): Promise<ResultadoHerramienta> {
  const guardar = deps.libre?.guardarVersionLibreConMaterial;
  if (!deps.libre || !guardar || !actual.codigo) {
    return fallo(
      {
        codigo: "material_libre_no_disponible",
        mensaje:
          "Todavía no se puede elegir el material de un diseño personalizado desde el chat. Dile a la persona que lo elija en la pestaña Planchas.",
      },
      "No disponible en diseño personalizado",
    );
  }

  const r = await deps.libre.ejecutarCodigo(actual.codigo);
  const piezas = r.piezas ?? [];
  // En un diseño libre el espesor lo fija el código: cada pieza busca la plancha de su espesor.
  const { planchas, materiales } = await planchasDe(deps, catalogo, material, {}, piezas, corte);

  let version: number;
  try {
    ({ version } = await guardar(actual.codigo, material, acomodoParaGuardar(planchas.grupos, corte.kerfMm), materiales));
  } catch (e) {
    console.error("[cad] guardar material libre del chat", e);
    return fallo(
      { codigo: "no_guardado", mensaje: "No se pudo guardar el material. Dile a la persona que lo intente de nuevo." },
      "No se pudo guardar el material",
    );
  }

  const { datos, resumen } = resumenDeAcomodo(planchas, piezas);
  const estado = actual.estado ?? "borrador";
  return exito(
    {
      ...datos,
      version_guardada: version,
      // El código no cambió: la versión nueva conserva la aprobación que tuviera.
      estado,
      ...(datos.piezas_que_no_entran.length > 0 ? { aviso: AVISO_PIEZAS_FUERA } : {}),
      nota:
        "En un diseño personalizado el espesor lo fija el código. Si no hay plancha de ese espesor exacto, se corta en la elegida si es la de espesor más cercano (avisos_espesor); si el diseño tiene ranuras o encastres que dependen del espesor, corrige el código.",
    },
    `${resumen} · versión ${version}${estado === "borrador" ? " · borrador" : ""}`,
    { diseno: { plantilla: PLANTILLA_LIBRE, parametros: {}, material } },
  );
}

/**
 * El material (sin espesor) que se pide: el de un grupo si solo uno coincide, o
 * el de varios grupos que solo difieren en el espesor.
 */
function resolverMaterial(
  catalogo: PlanchaCatalogo[],
  pedido: { material: string; color?: string },
): { ref: ReturnType<typeof materialDeGrupo> } | { candidatos: PlanchaCatalogo[] } {
  const r = resolverGrupo(catalogo, pedido);
  if ("grupo" in r) return { ref: materialDeGrupo(r.grupo, r.color) };
  const distintos = new Map<string, PlanchaCatalogo>();
  for (const g of r.candidatos) distintos.set(`${g.material}|${g.variante}|${g.detalle}`.toLowerCase(), g);
  if (distintos.size !== 1) return { candidatos: [...distintos.values()] };
  return { ref: materialDeGrupo([...distintos.values()][0], null) };
}

async function cambiarPiezas(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  const a = esquemaCambiarPiezas.safeParse(args);
  if (!a.success) return argumentosInvalidos(a.error);
  const { nodos, espesor_mm, material: pedidoMaterial } = a.data;
  if (espesor_mm === undefined && pedidoMaterial === undefined) {
    return fallo(
      { codigo: "nada_que_cambiar", mensaje: "Indica espesor_mm, material o los dos." },
      "Nada que cambiar",
    );
  }

  const actual = await deps.obtenerDisenoActual();
  if (!actual) return sinDiseno();
  const libre = actual.plantilla === PLANTILLA_LIBRE;
  if (libre && espesor_mm !== undefined) {
    return fallo(
      {
        codigo: "espesor_libre",
        mensaje:
          "En un diseño personalizado el espesor de cada pieza lo fija el código: cámbialo en el código con ejecutar_build123d.",
      },
      "Espesor en diseño personalizado",
    );
  }

  const catalogo = await deps.cargarPlanchas();
  let ref: ReturnType<typeof materialDeGrupo> | null | undefined = undefined;
  if (pedidoMaterial === null) ref = null;
  else if (pedidoMaterial?.corte_aparte) {
    // No se busca en el catálogo: es justo lo que el catálogo no tiene.
    ref = { material: pedidoMaterial.material, variante: "", detalle: "", color: null, corteAparte: true };
  } else if (pedidoMaterial) {
    const r = resolverMaterial(catalogo, pedidoMaterial);
    if ("candidatos" in r) {
      return fallo(
        {
          codigo: r.candidatos.length === 0 ? "material_no_encontrado" : "material_ambiguo",
          mensaje:
            r.candidatos.length === 0
              ? "Ningún material del catálogo coincide. Busca con buscar_planchas y pregunta a la persona."
              : "Hay varios materiales que coinciden: pregunta a la persona cuál, o vuelve a llamar con el color exacto.",
          opciones: r.candidatos.slice(0, MAX_OPCIONES_MATERIAL).map(opcionDeGrupo),
        },
        r.candidatos.length === 0 ? "Material no encontrado" : `${r.candidatos.length} materiales posibles`,
      );
    }
    ref = r.ref;
  }

  // La geometría: con espesor nuevo se regenera; si no, la de ahora.
  let piezas: PiezaCad[];
  let generado: ResultadoGeneracion | null = null;
  if (libre) {
    if (!deps.libre || !actual.codigo) return sinLibre("cambiar_piezas");
    piezas = (await deps.libre.ejecutarCodigo(actual.codigo)).piezas ?? [];
  } else {
    const parametros = espesor_mm !== undefined ? conEspesor(actual.parametros, nodos, espesor_mm) : actual.parametros;
    generado = await deps.generarDiseno(actual.plantilla, parametros);
    piezas = generado.piezas ?? [];
  }

  const existentes = new Set(piezas.flatMap(nodosDe));
  const desconocidos = nodos.filter((n) => !existentes.has(n));
  if (desconocidos.length > 0) {
    return fallo(
      {
        codigo: "nodo_desconocido",
        mensaje: `No hay copias llamadas ${desconocidos.join(", ")}. Usa los nodos del despiece (ver_diseno_actual).`,
        nodos: [...existentes],
      },
      "Pieza no encontrada",
    );
  }

  const materiales: MaterialesPorCopia = { ...((await deps.obtenerMaterialesPorCopia?.()) ?? {}) };
  if (ref !== undefined) {
    for (const nodo of nodos) {
      if (ref) materiales[nodo] = ref;
      else delete materiales[nodo];
    }
  }
  for (const nodo of Object.keys(materiales)) if (!existentes.has(nodo)) delete materiales[nodo];

  const material = await deps.obtenerMaterial();
  const config = await deps.cargarConfigCortes();
  const corte = corteDe(config);
  const { planchas } = await planchasDe(
    deps,
    catalogo,
    material,
    generado?.parametros ?? {},
    piezas,
    corte,
    materiales,
  );
  const acomodo = acomodoParaGuardar(planchas.grupos, corte.kerfMm);

  let version: number;
  try {
    if (libre) {
      const guardar = deps.libre?.guardarVersionLibreConMaterial;
      if (!guardar || !actual.codigo) {
        return fallo(
          {
            codigo: "material_libre_no_disponible",
            mensaje: "Todavía no se puede cambiar el material desde el chat en un diseño personalizado. Que lo cambie en el visor.",
          },
          "No disponible en diseño personalizado",
        );
      }
      ({ version } = await guardar(actual.codigo, material, acomodo, materiales));
    } else {
      ({ version } = await deps.guardarVersion({
        plantilla: generado!.plantilla,
        parametros: generado!.parametros,
        versionPlantilla: generado!.version_plantilla,
        ...(material ? { material } : {}),
        acomodo,
        materiales,
      }));
    }
  } catch (e) {
    console.error("[cad] guardar cambio de piezas del chat", e);
    return fallo(
      { codigo: "no_guardado", mensaje: "No se pudo guardar el cambio. Dile a la persona que lo intente de nuevo." },
      "No se pudo guardar",
    );
  }

  const cambios = [
    ...(espesor_mm !== undefined ? [espesor_mm === null ? "espesor del diseño" : espesorTexto(espesor_mm)] : []),
    ...(ref !== undefined ? [ref === null ? "material del diseño" : nombreDeMaterialRef(ref)] : []),
  ];
  const acomodado = material || Object.keys(materiales).length ? resumenDeAcomodo(planchas, piezas) : null;
  const datos = {
    ...(generado ? resumenDeGeneracion(generado) : {}),
    copias_cambiadas: nodos,
    materiales_por_copia: Object.fromEntries(Object.entries(materiales).map(([n, m]) => [n, nombreDeMaterialRef(m)])),
    ...(acomodado ? { planchas: acomodado.datos } : { planchas: "El diseño todavía no tiene material: elígelo con elegir_material." }),
    version_guardada: version,
  };
  return exito(
    datos,
    `${nodos.length === 1 ? nodos[0] : `${nodos.length} copias`}: ${cambios.join(" y ")} · versión ${version}`,
    {
      diseno: {
        plantilla: generado?.plantilla ?? PLANTILLA_LIBRE,
        parametros: generado?.parametros ?? {},
        ...(material ? { material } : {}),
        materiales,
      },
    },
  );
}

export async function crearDisenosEnProyectoHerramienta(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  if (!deps.crearDisenosEnProyecto) {
    return fallo({ codigo: "no_disponible", mensaje: "No se pueden crear diseños en un proyecto en este momento." });
  }
  const a = esquemaCrearDisenos.safeParse(args ?? {});
  if (!a.success) return argumentosInvalidos(a.error);
  const nombres = a.data.disenos.map((d) => d.nombre.toLowerCase());
  if (new Set(nombres).size !== nombres.length) {
    return fallo({ codigo: "nombres_repetidos", mensaje: "Dos diseños tienen el mismo nombre. Dale a cada uno un nombre distinto." });
  }
  const r = await deps.crearDisenosEnProyecto(a.data);
  return exito(
    {
      proyecto: r.proyecto.nombre,
      proyecto_nuevo: r.proyecto.creado,
      disenos: r.disenos.map((d) => ({ nombre: d.nombre, ruta: d.ruta, archivos_copiados: d.adjuntosCopiados })),
      ...(r.adjuntosFallidos.length ? { no_se_pudieron_copiar: r.adjuntosFallidos } : {}),
      nota:
        "No se generó ninguna geometría: cada diseño se abre desde el proyecto y se trabaja con su propio chat, que ya tiene el contexto y el plano. " +
        "Este diseño sigue siendo el que la persona tiene abierto. Dile cuántos diseños se crearon y cómo llegar a ellos.",
    },
    `${r.disenos.length === 1 ? "1 diseño creado" : `${r.disenos.length} diseños creados`} en «${r.proyecto.nombre}»`,
  );
}

/** Con `yaGenerado` (lo que se acaba de generar con este material) no se vuelve a llamar al motor. */
async function verCosto(deps: DependenciasCad, yaGenerado?: ResultadoGeneracion): Promise<ResultadoHerramienta> {
  const actual = await deps.obtenerDisenoActual();
  if (!actual) return sinDiseno();

  const material = await deps.obtenerMaterial();
  if (!material) {
    return fallo(
      {
        codigo: "sin_material",
        mensaje:
          "El diseño no tiene material. Pregunta a la persona material, color y espesor, y elígelo con elegir_material antes de calcular el costo.",
      },
      "Falta el material",
    );
  }

  const [catalogo, config] = await Promise.all([deps.cargarPlanchas(), deps.cargarConfigCortes()]);
  const grupo = catalogo.find((g) => g.id === material.grupoPlanchaId);
  if (!grupo) {
    return fallo(
      {
        codigo: "material_fuera_de_catalogo",
        mensaje: "El material del diseño ya no está en el catálogo (o no tiene formatos activos). Elige otro con elegir_material.",
      },
      "Material fuera del catálogo",
    );
  }

  // Las piezas no se guardan: se recalculan con el motor o el sandbox.
  let piezas: PiezaCad[];
  let accesorios: AccesorioCad[] = [];
  let parametros: ParametrosCad = {};
  let validaciones: ValidacionCad[];
  const avisos: string[] = [];
  if (actual.plantilla === PLANTILLA_LIBRE) {
    if (!deps.libre || !actual.codigo) return sinLibre("ver_costo");
    const r = await deps.libre.ejecutarCodigo(actual.codigo);
    piezas = r.piezas ?? [];
    accesorios = r.accesorios ?? [];
    validaciones = r.validaciones ?? [];
    if (actual.estado !== "aprobado") {
      avisos.push("Es un diseño personalizado en borrador: Administración tiene que aprobarlo antes de cotizarlo.");
    }
  } else {
    const r = yaGenerado ?? (await deps.generarDiseno(actual.plantilla, actual.parametros));
    piezas = r.piezas ?? [];
    accesorios = r.accesorios ?? [];
    parametros = r.parametros;
    validaciones = r.validaciones ?? [];
  }
  if (validaciones.some((v) => v.nivel === "error")) {
    avisos.push("El diseño tiene errores de validación: hay que corregirlos antes de cotizarlo.");
  }

  const { planchas } = await planchasDe(deps, catalogo, material, parametros, piezas, corteDe(config));
  const codigos = [...new Set([
    ...planchas.grupos.flatMap((g) => g.grupo.formatos.map((f) => f.codigo)),
    ...accesorios.map((a) => a.codigo),
  ])];
  const conMontos = !!deps.cargarPrecios;
  let precios: Record<string, number>;
  if (deps.cargarPrecios) {
    try {
      precios = await deps.cargarPrecios(codigos);
    } catch (e) {
      console.error("[cad] precios de planchas (chat)", e);
      precios = {};
      avisos.push("No se pudieron leer los precios de Odoo: el material sale en cero.");
    }
  } else {
    // Sin montos, el precio no importa: con cero, el costo no se queja de que falte.
    precios = Object.fromEntries(codigos.map((c) => [c, 0]));
  }

  const costo = costoPorGrupos(planchas.grupos, costoDiseno, { precios, config });
  const nombre = nombreMaterial(grupo, material.color);
  if (!costo) {
    return fallo(
      {
        codigo: "sin_acomodo",
        mensaje: "No se pudo calcular el costo: las piezas no se pudieron acomodar en las planchas de este material.",
        material: nombre,
        problemas: planchas.problemas,
      },
      "Costo no disponible",
    );
  }

  const compra = costoConAccesorios(costo.total, accesorios, precios, 1);
  if (conMontos && compra.pendientes.length) {
    avisos.push(`Falta el precio de ${compra.pendientes.join(", ")} en Odoo. El total está pendiente.`);
  }
  const problemas = [...planchas.problemas, ...(costo.problema ? [costo.problema] : [])];
  const fuera = planchas.grupos.flatMap((g) => piezasFueraDe(g.acomodo, piezas));
  const varios = planchas.grupos.length > 1;
  const formato = varios ? null : formatoDe(planchas.grupos[0].grupo, planchas.grupos[0].acomodo);
  const datos = {
    material: nombre,
    accesorios: conMontos ? compra.detalle : accesorios,
    planchas: +costo.planchas.toFixed(2),
    ...(varios
      ? {
          por_material: costo.grupos.map((g, i) => ({
            material: g.etiqueta,
            planchas: g.costo ? +g.costo.planchas.toFixed(2) : null,
            formato: formatoDe(planchas.grupos[i].grupo, planchas.grupos[i].acomodo),
            minutos_laser: g.costo ? +g.costo.minutosLaser.toFixed(1) : null,
            ...(conMontos && g.costo ? { total: g.costo.total } : {}),
          })),
        }
      : { formato }),
    minutos_laser: +costo.minutosLaser.toFixed(1),
    ...(conMontos
      ? {
          moneda: "PEN (soles)",
          costo_material: costo.material,
          servicio_corte: costo.servicio,
          costo_accesorios: compra.subtotal,
          total: compra.total,
        }
      : { montos: "Solo Administración ve los montos. No des ni estimes precios: da planchas y minutos de láser." }),
    piezas_que_no_entran: fuera,
    problemas,
    ...(avisos.length ? { avisos } : {}),
    nota: "El costo incluye planchas, corte láser y accesorios. El armado y los acabados se cotizan aparte.",
  };

  const partes = [
    ...(conMontos ? [compra.total === null ? "Total pendiente" : `S/ ${compra.total.toFixed(2)}`] : []),
    `${num(costo.planchas)} ${costo.planchas === 1 ? "plancha" : "planchas"}${formato ? ` ${formato.codigo}` : ""}`,
    `${num(+costo.minutosLaser.toFixed(1))} min de láser`,
  ];
  if (problemas.length > 0) partes.push(fuera.length > 0 ? "piezas que no entran" : "con problemas");
  return exito(datos, partes.join(" · "));
}

/* ── Diseño libre ──────────────────────────────────────────────────────────── */

/** El error de código que trae un `ErrorSandboxCad`, reconocido por su forma. */
function errorDeCodigo(e: unknown): ErrorCodigoLibre | null {
  if (!(e instanceof Error)) return null;
  const x = (e as Error & { errorCodigo?: unknown }).errorCodigo;
  if (!x || typeof x !== "object" || typeof (x as ErrorCodigoLibre).mensaje !== "string") return null;
  return x as ErrorCodigoLibre;
}

const PISTAS_ERROR: Record<ErrorCodigoLibre["tipo"], string> = {
  sintaxis: "Corrige la sintaxis en la línea indicada.",
  prohibido:
    "El sandbox solo admite `import math`, `from build123d import ...` y `from diseno import ...`, sin archivos, sin atributos con guion bajo, sin clases ni try/with. Reescribe esa parte.",
  ejecucion: "Lee la traza: la línea indicada es la de tu código. Corrige y vuelve a ejecutar.",
  tiempo: "Tardó demasiado: quita bucles largos o geometría con demasiados detalles.",
  memoria: "Usó demasiada memoria: simplifica la geometría.",
  contrato:
    "Asigna `piezas = [pieza(id, nombre, contorno, espesor, ubicaciones=[ubicar(...)])]` con caras planas de `diseno`, no sólidos 3D.",
  geometria: "Las piezas no forman geometría válida: revisa que los contornos sean cerrados y no se crucen.",
  salida: "El resultado fue demasiado grande: reduce piezas o detalles.",
};

/**
 * Un fallo del sandbox que no es del código (URL equivocada, clave rechazada,
 * caído, sin conexión): reintentar no sirve. Se reconoce por la forma de
 * `ErrorSandboxCad` sin `errorCodigo` y con un estado que no es 422.
 */
function errorDeSandbox(e: unknown): { codigo: string; mensaje: string } | null {
  if (errorDeCodigo(e)) return null;
  const x = errorDeMotor(e);
  if (!x || x.estado === 422) return null;
  return { codigo: x.codigo, mensaje: x.mensaje };
}

/**
 * Corre una herramienta del diseño libre. Si el sandbox no está disponible,
 * agota los intentos del turno y le dice al modelo que no reintente.
 */
async function conSandbox(
  herramienta: () => Promise<ResultadoHerramienta>,
  deps: DependenciasCad,
): Promise<ResultadoHerramienta> {
  try {
    return await herramienta();
  } catch (e) {
    const error = errorDeSandbox(e);
    if (!error) throw e;
    // Demasiado grande no es que el sandbox esté caído: se arregla con un contorno más simple.
    if (error.codigo === "muy_grande") {
      return fallo({ codigo: "muy_grande", mensaje: error.mensaje }, "Demasiado grande para el diseño libre");
    }
    console.error(`[cad] sandbox no disponible (${error.codigo}): ${error.mensaje}`);
    if (deps.libre) deps.libre.intentos.n = MAX_INTENTOS_LIBRE;
    const causa = CAUSAS_SANDBOX[error.codigo] ?? "falló";
    return fallo(
      {
        codigo: "sandbox_no_disponible",
        causa: error.codigo,
        mensaje:
          `El diseño libre no está disponible ahora (${error.mensaje}); ya se reintentó. No vuelvas a llamarlo en este turno. ` +
          `Si es un logo sacado del plano, modélalo con la plantilla «${PLANTILLA_LOGO}» (generar_diseno, parametros.contorno = el nombre ` +
          "del contorno), que no necesita este servicio. Si no hay plantilla que sirva, dile a la persona qué parte no se pudo hacer " +
          `y por qué (el servicio de diseño personalizado ${causa}).`,
      },
      `Diseño libre no disponible · ${causa}`,
    );
  }
}

/** Por qué no respondió el sandbox, dicho para la ficha del chat. */
const CAUSAS_SANDBOX: Record<string, string> = {
  sin_conexion: "sin conexión",
  tiempo_agotado: "no respondió a tiempo",
  sandbox: "devolvió un error",
  respuesta: "respondió algo ilegible",
  no_autorizado: "rechazó la clave",
  ruta_inexistente: "tiene mal configurada la dirección",
  no_configurado: "no está configurado",
};

function sinLibre(nombre: string): ResultadoHerramienta {
  return fallo(
    {
      codigo: "diseno_libre_no_disponible",
      mensaje: `El diseño libre no está disponible ahora, así que "${nombre}" no se puede usar. Usa una plantilla.`,
    },
    "Diseño libre no disponible",
  );
}

async function leerReferenciaCad(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  if (!deps.libre) return sinLibre("leer_referencia_cad");
  const a = esquemaReferencia.safeParse(args ?? {});
  if (!a.success) return argumentosInvalidos(a.error);

  const listar = async (aviso?: string) => {
    const lista = await deps.libre!.listarReferencias();
    return exito(
      { ...(aviso ? { aviso } : {}), referencias: lista.map((r) => r.nombre) },
      `${lista.length} referencias`,
    );
  };
  if (!a.data.nombre) return listar();

  const texto = await deps.libre.leerReferencia(a.data.nombre);
  if (texto === null) return listar(`No existe la referencia "${a.data.nombre}". Estas son las que hay.`);
  const recortado = texto.length > MAX_REFERENCIA;
  return exito(
    {
      nombre: a.data.nombre,
      nota:
        "Material de referencia de build123d (VibeCAD). Adáptalo a las reglas del sandbox: nada de uvx ni exportar archivos; " +
        "el resultado es `piezas = [...]` de `diseno`.",
      contenido: recortado ? `${texto.slice(0, MAX_REFERENCIA)}\n…(recortado)` : texto,
    },
    a.data.nombre.split("/").pop() ?? a.data.nombre,
  );
}

/** Lo que el modelo necesita de una ejecución. Sin `glb_base64`. */
function resumenDeLibre(r: ResultadoLibre) {
  const validaciones = ordenarValidaciones(r.validaciones ?? []);
  const piezas: PiezaCad[] = r.piezas ?? [];
  return {
    nombre: r.nombre ?? null,
    accesorios: r.accesorios ?? [],
    dimensiones_mm: r.dimensiones,
    piezas: piezas.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      cantidad: p.cantidad,
      espesor_mm: p.espesor_mm,
      ancho_mm: p.ancho_mm,
      alto_mm: p.alto_mm,
    })),
    total_piezas: piezas.reduce((suma, p) => suma + p.cantidad, 0),
    validaciones,
    ...(r.salida ? { salida: r.salida.slice(0, 2000) } : {}),
  };
}

/** La tolerancia del motor (`cad/motor/validacion.py`), en mm. */
const TOLERANCIA_MEDIDA_MM = 0.01;

async function ejecutarBuild123d(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  if (!deps.libre) return sinLibre("ejecutar_build123d");
  const a = esquemaCodigo.safeParse(args);
  if (!a.success) return argumentosInvalidos(a.error);
  const { codigo, medidas_esperadas_mm: esperadas } = a.data;

  if (deps.libre.intentos.n >= MAX_INTENTOS_LIBRE) {
    return fallo(
      {
        codigo: "demasiados_intentos",
        mensaje: `Ya se ejecutó código ${MAX_INTENTOS_LIBRE} veces en este turno. Detente, explica a la persona qué falta resolver y pregunta cómo seguir.`,
      },
      "Demasiados intentos",
    );
  }
  deps.libre.intentos.n++;

  let generado: ResultadoLibre;
  try {
    generado = await deps.libre.ejecutarCodigo(codigo);
  } catch (e) {
    const error = errorDeCodigo(e);
    if (!error) throw e;
    const linea = error.linea ? ` (línea ${error.linea})` : "";
    return fallo(
      {
        codigo: "codigo_invalido",
        tipo: error.tipo,
        mensaje: error.mensaje,
        ...(error.linea ? { linea: error.linea } : {}),
        ...(error.traza ? { traza: error.traza } : {}),
        ...(error.salida ? { salida: error.salida } : {}),
        pista: PISTAS_ERROR[error.tipo] ?? PISTAS_ERROR.ejecucion,
        intentos_restantes: MAX_INTENTOS_LIBRE - deps.libre.intentos.n,
      },
      `Error de ${error.tipo}${linea}`,
    );
  }

  const resumen = resumenDeLibre(generado);
  if (resumen.accesorios.length) {
    const catalogo = new Map((await deps.cargarAccesorios()).map((a) => [a.codigo, a.nombre]));
    const desconocidos = resumen.accesorios.filter((a) => catalogo.get(a.codigo) !== a.nombre);
    if (desconocidos.length) {
      return fallo(
        {
          codigo: "accesorios_invalidos",
          accesorios: desconocidos,
          mensaje: "Busca los accesorios con buscar_accesorios y copia el código y nombre exactos del catálogo activo.",
        },
        "Revisa los accesorios",
      );
    }
  }
  if (
    (["x", "y", "z"] as const).some((eje) => {
      const real = generado.dimensiones[eje];
      const esperado = esperadas[eje];
      return Math.abs(real - esperado) > TOLERANCIA_MEDIDA_MM + Number.EPSILON * Math.max(real, esperado);
    }) &&
    !resumen.validaciones.some((v) => v.codigo === "dimensiones_no_coinciden" && v.nivel === "error")
  ) {
    resumen.validaciones.unshift({
      nivel: "error",
      codigo: "dimensiones_no_coinciden",
      mensaje: `El conjunto armado mide ${medidas(generado.dimensiones)} y se pidió ${medidas(esperadas)}.`,
    });
  }
  if (resumen.validaciones.some((v) => v.nivel === "error")) {
    return fallo(
      {
        codigo: "validacion_diseno",
        mensaje: "El armado tiene errores de validación. Corrige el código y vuelve a ejecutar con las medidas exteriores pedidas.",
        ...resumen,
        medidas_esperadas_mm: esperadas,
        intentos_restantes: MAX_INTENTOS_LIBRE - deps.libre.intentos.n,
      },
      `Corrige el armado · ${medidas(generado.dimensiones)}`,
    );
  }

  let version: number;
  try {
    ({ version } = await deps.libre.guardarVersionLibre(codigo));
  } catch (e) {
    console.error("[cad] guardar versión libre", e);
    return fallo(
      {
        codigo: "no_guardado",
        mensaje: "El código funcionó pero no se pudo guardar, así que el visor no cambió. Dile a la persona que lo intente de nuevo.",
      },
      "No se pudo guardar el diseño",
    );
  }

  return exito(
    {
      ...resumen,
      version_guardada: version,
      estado: "borrador",
      aviso:
        "Es un diseño personalizado en BORRADOR: Administración tiene que aprobarlo antes de bajar el DXF para producción. Díselo a la persona.",
      siguiente_paso: "Usa ver_render para comprobar que se ve como se pidió.",
    },
    `Personalizado · ${medidas(generado.dimensiones)} · versión ${version} · borrador`,
    { diseno: { plantilla: PLANTILLA_LIBRE, parametros: {} } },
  );
}

/** Cuánto puede diferir el alto extraído del de la cota del plano sin avisar. */
export const TOLERANCIA_ALTO_CONTORNO = 0.03;

async function extraerContornoPdf(args: unknown, deps: DependenciasCad): Promise<ResultadoHerramienta> {
  if (!deps.extraerContorno) {
    return fallo({ codigo: "no_disponible", mensaje: "No se pueden extraer contornos de PDF en este momento." });
  }
  const a = esquemaExtraerContorno.safeParse(args ?? {});
  if (!a.success) return argumentosInvalidos(a.error);
  const r = await deps.extraerContorno({
    adjunto: a.data.adjunto,
    pagina: a.data.pagina,
    region: a.data.region,
    nombre: a.data.nombre,
    anchoMm: a.data.ancho_mm,
    incluirTrazos: a.data.incluir_trazos,
  });
  if (!r.ok) return fallo({ codigo: r.codigo, mensaje: r.mensaje }, r.mensaje);

  const nombre = a.data.nombre;
  const cota = a.data.alto_mm;
  const desvio = cota ? Math.abs(r.altoMm - cota) / cota : 0;
  const aviso =
    cota && desvio > TOLERANCIA_ALTO_CONTORNO
      ? `El plano dice ${cota} mm de alto y el contorno salió de ${r.altoMm} mm (${Math.round(desvio * 100)} % de diferencia). ` +
        "Mira la imagen: si la región agarró cotas, textos o un marco, o le falta un trozo, vuelve a extraer con otra región. " +
        "Si el contorno está bien, la cota del plano mide otra cosa (con el fondo, con un borde…): pregúntaselo a la persona antes de modelar."
      : undefined;
  const imagenes = r.imagenes.length;
  return exito(
    {
      nombre,
      ancho_mm: r.anchoMm,
      alto_mm: r.altoMm,
      ...(cota ? { alto_segun_plano_mm: cota } : {}),
      ...(aviso ? { aviso } : {}),
      trazos: r.trazos,
      segmentos: r.segmentos,
      ...(r.lineasAbiertas ? { lineas_abiertas: r.lineasAbiertas } : {}),
      ...(r.marcasDescartadas ? { marcas_descartadas: r.marcasDescartadas } : {}),
      uso: {
        plantilla_logo: `generar_diseno con plantilla "${PLANTILLA_LOGO}" y parametros.${PARAMETRO_CONTORNO} = "${nombre}"`,
        ...(deps.libre ? { diseno_libre: `from diseno import caras_de_contorno
caras = caras_de_contorno("${nombre}")` } : {}),
      },
      nota:
        (imagenes > 1
          ? "Las imágenes que siguen son: 1) el contorno extraído en ROJO sobre el recorte del plano (en azul la región que pediste) y 2) la silueta sola. "
          : imagenes === 1
            ? "La imagen que sigue es el contorno extraído. "
            : "No hay imagen del contorno: no lo des por bueno sin comprobar las medidas. ") +
        "Comprueba que el rojo cubre el logo entero y nada más (ni cotas, ni textos). Si no, vuelve a llamar con otra región y OTRO nombre " +
        `(p. ej. «${nombre}_2»). Un logo de varias formas (como «)(») da varias piezas.` +
        (r.lineasAbiertas
          ? ` Trae ${r.lineasAbiertas} línea(s) abiertas (un dibujo de líneas): en la imagen se ven como líneas rojas, sin relleno. ` +
            "Eso está bien: el motor arma la silueta y las zonas con las líneas que se cierran entre sí. Para un frente de " +
            `colores (franjas, letras), genera con la plantilla "${PLANTILLA_LOGO}" y frontal = "por_partes"; si el diseño avisa ` +
            "«lineas_sueltas», mira el render: una línea que debía separar dos zonas no llega."
          : "") +
        (r.marcasDescartadas
          ? ` Se dejaron fuera ${r.marcasDescartadas} marca(s) sueltas (líneas chicas que no tocan el dibujo, como las esquinas ` +
            "de la caja de una cota): no cuentan para la medida. Si alguna era parte del logo, achica la región o pide el vectorial."
          : ""),
    },
    `Contorno «${nombre}»: ${r.anchoMm} × ${r.altoMm} mm` + (aviso ? ` · el plano dice ${cota} de alto` : ""),
    {
      imagenes: r.imagenes,
      ...(r.imagenRuta ? { imagenChat: r.imagenRuta } : {}),
      ...(aviso ? { aviso } : {}),
    },
  );
}

async function verRender(deps: DependenciasCad): Promise<ResultadoHerramienta> {
  if (!deps.libre) return sinLibre("ver_render");
  const actual = await deps.obtenerDisenoActual();
  if (!actual) {
    return fallo({ codigo: "sin_diseno", mensaje: "Todavía no hay un diseño que mirar." }, "Diseño vacío");
  }
  const imagen = await deps.libre.renderizarActual(actual);
  return exito(
    {
      version: actual.version,
      vistas: ["isométrica (arriba a la izquierda)", "frente", "planta", "lateral"],
      nota: "La imagen va a continuación. Cada pieza tiene un color distinto.",
    },
    `Render de la versión ${actual.version}`,
    { imagenes: [imagen] },
  );
}

async function verDisenoLibreActual(
  actual: DisenoActual,
  base: Record<string, unknown>,
  deps: DependenciasCad,
): Promise<ResultadoHerramienta> {
  const datos = { ...base, tipo: "diseño libre", estado: actual.estado ?? "borrador", codigo: actual.codigo ?? "" };
  if (!deps.libre || !actual.codigo) {
    return exito(
      { ...datos, aviso: "El diseño libre no está disponible ahora: no se pueden recalcular medidas." },
      `Versión ${actual.version} · personalizado`,
    );
  }
  try {
    const r = await deps.libre.ejecutarCodigo(actual.codigo);
    return exito({ ...resumenDeLibre(r), ...datos }, `${medidas(r.dimensiones)} · versión ${actual.version} · personalizado`);
  } catch (e) {
    const error = errorDeCodigo(e) ?? errorDeMotor(e);
    if (!error) console.error("[cad] herramienta ver_diseno_actual (libre)", e);
    return exito(
      { ...datos, aviso: `No se pudieron recalcular medidas: ${error?.mensaje ?? "el sandbox falló"}` },
      `Versión ${actual.version} · personalizado`,
    );
  }
}

/* ── El ejecutor ───────────────────────────────────────────────────────────── */

/**
 * Ejecuta una herramienta pedida por el modelo. Siempre devuelve un resultado:
 * los errores (del motor, de los argumentos, internos) van dentro, para el
 * modelo.
 */
export async function ejecutarHerramienta(
  nombre: string,
  argumentos: unknown,
  deps: DependenciasCad,
): Promise<ResultadoHerramienta> {
  try {
    switch (nombre as NombreHerramienta) {
      case "listar_plantillas":
        return await listarPlantillas(deps);
      case "ver_plantilla":
        return await verPlantilla(argumentos, deps);
      case "generar_diseno":
        return await generarDiseno(argumentos, deps);
      case "ver_diseno_actual":
        return await verDisenoActual(deps);
      case "buscar_accesorios": {
        const a = z.object({ consulta: z.string().trim().min(1).max(150) }).safeParse(argumentos);
        if (!a.success) return argumentosInvalidos(a.error);
        const catalogo = await deps.cargarAccesorios();
        const buscador = new Buscador(catalogo, (p) => ({ nombre: p.nombre, codigos: [p.codigo] }));
        const accesorios = buscador.buscar(a.data.consulta, { limite: 20 }).map((r) => r.item);
        return exito({ accesorios }, `${accesorios.length} accesorios encontrados`);
      }
      case "buscar_planchas":
        return await buscarPlanchas(argumentos, deps);
      case "elegir_material":
        return await elegirMaterial(argumentos, deps);
      case "cambiar_piezas":
        return await cambiarPiezas(argumentos, deps);
      case "ver_costo":
        return await verCosto(deps);
      case "crear_disenos_en_proyecto":
        return await crearDisenosEnProyectoHerramienta(argumentos, deps);
      case "extraer_contorno_pdf":
        return await extraerContornoPdf(argumentos, deps);
    }
    switch (nombre as NombreHerramientaLibre) {
      case "leer_referencia_cad":
        return await conSandbox(() => leerReferenciaCad(argumentos, deps), deps);
      case "ejecutar_build123d":
        return await conSandbox(() => ejecutarBuild123d(argumentos, deps), deps);
      case "ver_render":
        return await conSandbox(() => verRender(deps), deps);
      default:
        return fallo(
          {
            codigo: "herramienta_desconocida",
            mensaje: `No existe la herramienta "${nombre}". Las disponibles: ${[
              ...NOMBRES_HERRAMIENTA,
              ...(deps.libre ? NOMBRES_HERRAMIENTA_LIBRE : []),
            ].join(", ")}.`,
          },
          "Herramienta desconocida",
        );
    }
  } catch (e) {
    return falloDe(e, nombre);
  }
}
