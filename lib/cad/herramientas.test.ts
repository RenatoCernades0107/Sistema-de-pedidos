import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HERRAMIENTAS_CAD,
  HERRAMIENTAS_LIBRE,
  MAX_INTENTOS_LIBRE,
  MAX_PLANCHAS,
  NOMBRES_HERRAMIENTA,
  lotesDeLlamadas,
  NOMBRES_HERRAMIENTA_LIBRE,
  ejecutarHerramienta,
  herramientasDisponibles,
  type DependenciasCad,
  type DependenciasLibre,
  type DisenoActual,
  type MaterialSugerido,
  type PlanchaCatalogo,
} from "./herramientas";
import { CONFIG_CORTES_DEFECTO } from "@/lib/cortes/config";
import type {
  ErrorCodigoLibre,
  MaterialDiseno,
  ParametrosCad,
  PlantillaCad,
  ResultadoGeneracion,
  ResultadoLibre,
} from "./tipos";

/* ── Apoyo ─────────────────────────────────────────────────────────────────── */

const CAJA: PlantillaCad = {
  codigo: "caja",
  nombre: "Caja",
  familia: "cajas",
  version: 2,
  descripcion: "Caja rectangular de piezas planas pegadas.",
  esquema: {
    type: "object",
    properties: {
      largo: { type: "number", title: "Largo", default: 200, minimum: 20, maximum: 1200 },
      con_tapa: { type: "boolean", title: "Con tapa", default: false },
    },
    required: [],
  },
};

const GLB = "Z2xURg".repeat(500);

function generado(parcial: Partial<ResultadoGeneracion> = {}): ResultadoGeneracion {
  return {
    plantilla: "caja",
    version_plantilla: 2,
    parametros: { largo: 200, ancho: 150, alto: 100, espesor: 3, con_tapa: true },
    dimensiones: { x: 200, y: 150, z: 100 },
    glb_base64: GLB,
    piezas: [
      { id: "base", nombre: "Base", cantidad: 1, espesor_mm: 3, ancho_mm: 200, alto_mm: 150, area_mm2: 30000, perimetro_mm: 700 },
      { id: "lado", nombre: "Lado", cantidad: 2, espesor_mm: 3, ancho_mm: 200, alto_mm: 97, area_mm2: 19400, perimetro_mm: 594 },
    ],
    validaciones: [],
    ...parcial,
  };
}

/** Lo que lanza `lib/cad/motor.ts`, con su misma forma. */
class ErrorMotorFalso extends Error {
  constructor(
    mensaje: string,
    public codigo: string,
    public estado: number,
    public errores?: { campo: string; mensaje: string }[],
  ) {
    super(mensaje);
  }
}

/** Un grupo del catálogo con formatos activos. */
function grupo(
  id: string,
  material: string,
  variante: string,
  detalle: string,
  espesorMm: number,
  formatos: { codigo: string; anchoCm: number; largoCm: number }[],
): PlanchaCatalogo {
  return {
    id,
    material,
    variante,
    detalle,
    espesorMm,
    rotable: true,
    sobrantesActivo: false,
    formatos: formatos.map((f) => ({
      id: `${id}-${f.codigo}`,
      codigo: f.codigo,
      anchoCm: f.anchoCm,
      largoCm: f.largoCm,
      porVerificar: false,
      nota: null,
      activo: true,
    })),
  };
}

const PLANCHAS: PlanchaCatalogo[] = [
  grupo("eco-cristal-3", "Acrílico ECO", "Cristal", "", 3, [
    { codigo: "F7E024", anchoCm: 122, largoCm: 183 },
    { codigo: "F7E099", anchoCm: 60.5, largoCm: 91.25 },
  ]),
  grupo("eco-blanco-3", "Acrílico ECO", "Blanco", "Lechoso", 3, [{ codigo: "F7E072", anchoCm: 122, largoCm: 183 }]),
  grupo("eco-cristal-5", "Acrílico ECO", "Cristal", "", 5, [{ codigo: "F7E030", anchoCm: 122, largoCm: 244 }]),
  grupo("mdf-3", "MDF", "", "", 3, [{ codigo: "MDF3", anchoCm: 122, largoCm: 244 }]),
  grupo("eco-negro-3", "Acrílico ECO", "Colores", "Negro", 3, []),
  grupo("eco-colores-3", "Acrílico ECO", "Varios colores", "", 3, [
    { codigo: "F7E0CC", anchoCm: 122, largoCm: 183 },
  ]),
];

function dependencias(parcial: Partial<DependenciasCad> = {}) {
  return {
    listarPlantillas: vi.fn(async () => [CAJA]),
    obtenerPlantilla: vi.fn(async (codigo: string) => (codigo === "caja" ? CAJA : null)),
    generarDiseno: vi.fn(async () => generado()),
    guardarVersion: vi.fn(async () => ({ version: 4 })),
    obtenerDisenoActual: vi.fn(async (): Promise<DisenoActual | null> => null),
    obtenerMaterial: vi.fn(async (): Promise<MaterialDiseno | null> => null),
    cargarAccesorios: vi.fn(async () => [{ codigo: "ACC-001", nombre: "Bisagra dorada" }]),
    cargarPlanchas: vi.fn(async () => PLANCHAS),
    cargarConfigCortes: vi.fn(async () => CONFIG_CORTES_DEFECTO),
    ...parcial,
  } satisfies DependenciasCad;
}

const leer = (contenido: string) => JSON.parse(contenido);

beforeEach(() => {
  // Los fallos inesperados se anotan en el log: aquí se provocan a propósito.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/* ── Definiciones ──────────────────────────────────────────────────────────── */

describe("definiciones", () => {
  it("el modo personalizado genera código sin ofrecer plantillas ni pausar para preguntar", () => {
    const nombres = herramientasDisponibles(true, true).map(h => h.nombre);
    expect(nombres).toContain("ejecutar_build123d");
    for (const excluida of ["listar_plantillas", "ver_plantilla", "generar_diseno", "preguntar_usuario"]) {
      expect(nombres).not.toContain(excluida);
    }
  });
  it("hay una por cada herramienta que el ejecutor conoce, con esquema de objeto", () => {
    expect(HERRAMIENTAS_CAD.map((h) => h.nombre).sort()).toEqual([...NOMBRES_HERRAMIENTA].sort());
    for (const h of HERRAMIENTAS_CAD) {
      expect(h.descripcion.length).toBeGreaterThan(20);
      expect(h.parametros.type).toBe("object");
    }
  });
});

/* ── Plantillas ────────────────────────────────────────────────────────────── */

describe("listar_plantillas y ver_plantilla", () => {
  it("lista sin los esquemas, que son lo que pesa", async () => {
    const r = await ejecutarHerramienta("listar_plantillas", {}, dependencias());
    expect(r.ok).toBe(true);
    expect(r.resumen).toBe("1 plantilla");
    expect(leer(r.contenido)).toEqual({
      plantillas: [
        { codigo: "caja", nombre: "Caja", familia: "cajas", descripcion: CAJA.descripcion },
      ],
    });
  });

  it("ver_plantilla devuelve el esquema de parámetros en mm", async () => {
    const deps = dependencias();
    const r = await ejecutarHerramienta("ver_plantilla", { codigo: " caja " }, deps);
    expect(deps.obtenerPlantilla).toHaveBeenCalledWith("caja");
    expect(r.ok).toBe(true);
    const datos = leer(r.contenido);
    expect(datos.unidades).toBe("mm");
    expect(datos.parametros.largo).toEqual(CAJA.esquema.properties.largo);
    expect(datos.version).toBe(2);
  });

  it("una plantilla que no existe se le dice al modelo, no se lanza", async () => {
    const r = await ejecutarHerramienta("ver_plantilla", { codigo: "barco" }, dependencias());
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("plantilla_desconocida");
  });

  it("sin código, argumentos inválidos y no se llama al motor", async () => {
    const deps = dependencias();
    const r = await ejecutarHerramienta("ver_plantilla", {}, deps);
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
    expect(deps.obtenerPlantilla).not.toHaveBeenCalled();
  });
});

/* ── generar_diseno ────────────────────────────────────────────────────────── */

describe("generar_diseno", () => {
  it("genera, guarda lo normalizado como versión y avisa al visor", async () => {
    const deps = dependencias();
    const r = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "caja", parametros: { largo: 200, con_tapa: true } },
      deps,
    );

    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", { largo: 200, con_tapa: true });
    // Se guarda lo que devolvió el motor, no lo que mandó el modelo.
    expect(deps.guardarVersion).toHaveBeenCalledWith({
      plantilla: "caja",
      parametros: generado().parametros,
      versionPlantilla: 2,
    });

    expect(r.ok).toBe(true);
    expect(r.diseno).toEqual({ plantilla: "caja", parametros: generado().parametros });
    expect(r.resumen).toBe("200 × 150 × 100 mm · versión 4");

    const datos = leer(r.contenido);
    expect(datos.dimensiones_mm).toEqual({ x: 200, y: 150, z: 100 });
    expect(datos.version_guardada).toBe(4);
    expect(datos.total_piezas).toBe(3);
    expect(datos.piezas[1]).toEqual({
      id: "lado",
      nombre: "Lado",
      cantidad: 2,
      espesor_mm: 3,
      ancho_mm: 200,
      alto_mm: 97,
      nodos: ["lado_1", "lado_2"],
    });
    expect(datos.exportable).toBe(true);
  });

  it("NUNCA le devuelve el GLB al modelo", async () => {
    const r = await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: {} }, dependencias());
    expect(r.contenido).not.toContain("glb");
    expect(r.contenido).not.toContain(GLB.slice(0, 40));
    expect(r.contenido.length).toBeLessThan(2000);
    expect(JSON.stringify(r.diseno)).not.toContain(GLB.slice(0, 40));
  });

  it("pone los errores de validación delante de los avisos y lo dice en el resumen", async () => {
    const deps = dependencias({
      generarDiseno: vi.fn(async () =>
        generado({
          validaciones: [
            { nivel: "aviso", codigo: "pared_delgada", mensaje: "Pared delgada", pieza: "base" },
            { nivel: "error", codigo: "no_cabe", mensaje: "La base no cabe en ninguna plancha" },
            { nivel: "aviso", codigo: "otra", mensaje: "Otra" },
          ],
        }),
      ),
    });
    const r = await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: {} }, deps);

    // Se genera y se guarda igual: el visor lo tiene que mostrar con su error.
    expect(r.ok).toBe(true);
    expect(deps.guardarVersion).toHaveBeenCalled();
    const datos = leer(r.contenido);
    expect(datos.validaciones.map((v: { codigo: string }) => v.codigo)).toEqual(["no_cabe", "pared_delgada", "otra"]);
    expect(datos.exportable).toBe(false);
    expect(r.resumen).toContain("1 error");
  });

  it("un 422 del motor vuelve como resultado, con los campos, y no se guarda nada", async () => {
    const deps = dependencias({
      generarDiseno: vi.fn(async () => {
        throw new ErrorMotorFalso("Hay parámetros que no son válidos.", "parametros_invalidos", 422, [
          { campo: "largo", mensaje: "Debe ser mayor o igual que 20" },
        ]);
      }),
    });
    const r = await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: { largo: 2 } }, deps);

    expect(r.ok).toBe(false);
    expect(r.diseno).toBeUndefined();
    expect(deps.guardarVersion).not.toHaveBeenCalled();
    expect(leer(r.contenido).error).toEqual({
      codigo: "parametros_invalidos",
      estado: 422,
      mensaje: "Hay parámetros que no son válidos.",
      errores: [{ campo: "largo", mensaje: "Debe ser mayor o igual que 20" }],
    });
    expect(r.resumen).toContain("largo");
  });

  it("un 404 o un 500 del motor también vuelven como resultado", async () => {
    for (const [codigo, estado] of [["plantilla_desconocida", 404], ["geometria", 500]] as const) {
      const deps = dependencias({
        generarDiseno: vi.fn(async () => {
          throw new ErrorMotorFalso("Falló", codigo, estado);
        }),
      });
      const r = await ejecutarHerramienta("generar_diseno", { plantilla: "x", parametros: {} }, deps);
      expect(r.ok).toBe(false);
      expect(leer(r.contenido).error).toEqual({ codigo, estado, mensaje: "Falló" });
    }
  });

  it("si no se puede guardar, lo dice y el visor no cambia", async () => {
    const deps = dependencias({
      guardarVersion: vi.fn(async () => {
        throw new Error("permission denied for table cad_disenos");
      }),
    });
    const r = await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: {} }, deps);
    expect(r.ok).toBe(false);
    expect(r.diseno).toBeUndefined();
    expect(leer(r.contenido).error.codigo).toBe("no_guardado");
    // El detalle de la base no es para el modelo.
    expect(r.contenido).not.toContain("permission denied");
  });

  it("rechaza parámetros anidados y la falta de plantilla sin llamar al motor", async () => {
    const deps = dependencias();
    const anidado = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "caja", parametros: { tapa: { alto: 10 } } },
      deps,
    );
    const sinPlantilla = await ejecutarHerramienta("generar_diseno", { parametros: {} }, deps);
    const sinNada = await ejecutarHerramienta("generar_diseno", undefined, deps);

    for (const r of [anidado, sinPlantilla, sinNada]) {
      expect(r.ok).toBe(false);
      expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
    }
    expect(leer(anidado.contenido).error.errores[0].campo).toBe("parametros.tapa");
    expect(deps.generarDiseno).not.toHaveBeenCalled();
  });

  it("sin parámetros genera con los valores por defecto", async () => {
    const deps = dependencias();
    const r = await ejecutarHerramienta("generar_diseno", { plantilla: "caja" }, deps);
    expect(r.ok).toBe(true);
    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", {});
  });
});

/* ── ver_diseno_actual ─────────────────────────────────────────────────────── */

describe("ver_diseno_actual", () => {
  it("un diseño sin versiones está vacío, y no se llama al motor", async () => {
    const deps = dependencias();
    const r = await ejecutarHerramienta("ver_diseno_actual", {}, deps);
    expect(r.ok).toBe(true);
    expect(leer(r.contenido).diseno).toBeNull();
    expect(deps.generarDiseno).not.toHaveBeenCalled();
  });

  it("devuelve lo vigente con sus medidas, sin guardar una versión nueva", async () => {
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ({
        plantilla: "caja",
        parametros: { largo: 250 },
        version: 7,
        origen: "formulario" as const,
      })),
    });
    const r = await ejecutarHerramienta("ver_diseno_actual", {}, deps);

    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", { largo: 250 });
    expect(deps.guardarVersion).not.toHaveBeenCalled();
    expect(r.diseno).toBeUndefined();
    const datos = leer(r.contenido);
    expect(datos.version_guardada).toBe(7);
    expect(datos.ultimo_cambio_desde).toBe("formulario");
    expect(datos.dimensiones_mm).toEqual({ x: 200, y: 150, z: 100 });
    expect(r.contenido).not.toContain(GLB.slice(0, 40));
  });

  it("si el motor no contesta, al menos da la plantilla y los parámetros", async () => {
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ({
        plantilla: "caja",
        parametros: { largo: 250 },
        version: 7,
        origen: "chat" as const,
      })),
      generarDiseno: vi.fn(async () => {
        throw new ErrorMotorFalso("No se pudo conectar con el motor CAD.", "sin_conexion", 503);
      }),
    });
    const r = await ejecutarHerramienta("ver_diseno_actual", {}, deps);
    expect(r.ok).toBe(true);
    const datos = leer(r.contenido);
    expect(datos.parametros).toEqual({ largo: 250 });
    expect(datos.aviso).toContain("No se pudo conectar");
  });
});

/* ── buscar_planchas ───────────────────────────────────────────────────────── */

describe("buscar_accesorios", () => {
  it.each(["bisagra", "ACC-001"])("encuentra el accesorio por %s", async (consulta) => {
    const r = await ejecutarHerramienta("buscar_accesorios", { consulta }, dependencias());
    expect(leer(r.contenido).accesorios).toEqual([{ codigo: "ACC-001", nombre: "Bisagra dorada" }]);
  });
});

describe("buscar_planchas", () => {
  it("convierte los centímetros del catálogo a milímetros", async () => {
    const r = await ejecutarHerramienta("buscar_planchas", { material: "eco", color: "cristal", espesor_mm: 3 }, dependencias());
    expect(r.ok).toBe(true);
    expect(leer(r.contenido)).toEqual({
      total: 1,
      planchas: [
        {
          material: "Acrílico ECO",
          color: "Cristal",
          espesor_mm: 3,
          formatos: [
            { codigo: "F7E024", ancho_mm: 1220, largo_mm: 1830 },
            { codigo: "F7E099", ancho_mm: 605, largo_mm: 912.5 },
          ],
        },
      ],
    });
    expect(r.resumen).toBe("1 plancha");
  });

  it("busca sin tildes ni mayúsculas, por material, color y espesor", async () => {
    const deps = dependencias();
    const total = async (args: unknown) => leer((await ejecutarHerramienta("buscar_planchas", args, deps)).contenido).total;

    expect(await total({ material: "ACRILICO" })).toBe(4);
    expect(await total({ color: "blanco lech" })).toBe(1);
    expect(await total({ espesor_mm: 3 })).toBe(4);
    expect(await total({ espesor_mm: 5 })).toBe(1);
    expect(await total({ material: "mdf", color: "cristal" })).toBe(0);
    // Sin filtros, todo lo que tiene algún formato.
    expect(await total({})).toBe(5);
    expect(await total(undefined)).toBe(5);
  });

  it("recorta los resultados y avisa de cuántos había", async () => {
    const muchas = Array.from({ length: MAX_PLANCHAS + 5 }, (_, i) =>
      grupo(`g${i}`, "Acrílico", `Color ${i}`, "", 3, [{ codigo: `C${i}`, anchoCm: 122, largoCm: 244 }]),
    );
    const r = await ejecutarHerramienta("buscar_planchas", {}, dependencias({ cargarPlanchas: vi.fn(async () => muchas) }));
    const datos = leer(r.contenido);
    expect(datos.total).toBe(MAX_PLANCHAS + 5);
    expect(datos.planchas).toHaveLength(MAX_PLANCHAS);
    expect(datos.aviso).toContain(String(MAX_PLANCHAS + 5));
  });

  it("un espesor que no es número es un argumento inválido", async () => {
    const r = await ejecutarHerramienta("buscar_planchas", { espesor_mm: "3 mm" }, dependencias());
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
  });
});

/* ── elegir_material y ver_costo ───────────────────────────────────────────── */

const CAJA_CON_ESPESOR: PlantillaCad = {
  ...CAJA,
  esquema: {
    ...CAJA.esquema,
    properties: { ...CAJA.esquema.properties, espesor: { type: "number", title: "Espesor", default: 3 } },
  },
};

const ACTUAL_CAJA: DisenoActual = {
  plantilla: "caja",
  parametros: { largo: 200, ancho: 150, alto: 100, espesor: 5, con_tapa: true },
  version: 3,
  origen: "formulario",
};

/** El motor de verdad devuelve las piezas con el espesor pedido. */
const motorConEspesor = () =>
  vi.fn(async (_plantilla: string, ps: ParametrosCad) => {
    const e = typeof ps.espesor === "number" ? ps.espesor : 3;
    const base = generado();
    return generado({
      parametros: { ...base.parametros, ...ps },
      piezas: base.piezas.map((p) => ({ ...p, espesor_mm: e })),
    });
  });

describe("elegir_material", () => {
  it("fija el espesor de la plancha, regenera y guarda la versión con material y acomodo", async () => {
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA),
      obtenerPlantilla: vi.fn(async () => CAJA_CON_ESPESOR),
      generarDiseno: motorConEspesor(),
    });
    const r = await ejecutarHerramienta(
      "elegir_material",
      { material: "acrilico eco", color: "cristal", espesor_mm: 3 },
      deps,
    );
    expect(r.ok).toBe(true);
    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", { ...ACTUAL_CAJA.parametros, espesor: 3 });

    const guardado = vi.mocked(deps.guardarVersion).mock.calls[0][0];
    expect(guardado.material).toEqual({ grupoPlanchaId: "eco-cristal-3", color: null });
    expect(guardado.parametros.espesor).toBe(3);
    expect(guardado.acomodo?.kerfMm).toBe(CONFIG_CORTES_DEFECTO.corte.kerfLaser * 10);
    expect(guardado.acomodo?.version).toBe(2);
    expect(guardado.acomodo?.grupos[0].planchas.length).toBeGreaterThan(0);

    const datos = leer(r.contenido);
    expect(datos.material).toBe("Acrílico ECO · Cristal · 3 mm");
    expect(datos.planchas).toBe(1);
    expect(datos.formato.codigo).toMatch(/^F7E0/);
    expect(typeof datos.merma_pct).toBe("number");
    expect(datos.piezas_que_no_entran).toEqual([]);
    expect(datos.problemas).toEqual([]);
    expect(datos.version_guardada).toBe(4);
    expect(r.diseno).toEqual({ plantilla: "caja", parametros: guardado.parametros, material: { grupoPlanchaId: "eco-cristal-3", color: null } });
    expect(r.resumen).toContain("1 plancha");
  });

  it("sin parámetro de espesor no lo toca y avisa si las piezas no coinciden con la plancha", async () => {
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA),
      generarDiseno: motorConEspesor(),
    });
    const r = await ejecutarHerramienta("elegir_material", { material: "mdf", espesor_mm: 3 }, deps);
    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", ACTUAL_CAJA.parametros);
    const datos = leer(r.contenido);
    expect(datos.problemas.join(" ")).toContain("5 mm");
    expect(r.resumen).toContain("espesor");
  });

  it("avisa de las piezas que no entran en ninguna plancha", async () => {
    const enorme = generado();
    enorme.piezas = [{ ...enorme.piezas[0], id: "panel", nombre: "Panel", ancho_mm: 3000, alto_mm: 2000 }];
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA),
      generarDiseno: vi.fn(async () => enorme),
    });
    const r = await ejecutarHerramienta(
      "elegir_material",
      { material: "eco", color: "cristal", espesor_mm: 3 },
      deps,
    );
    expect(r.ok).toBe(true);
    const datos = leer(r.contenido);
    expect(datos.piezas_que_no_entran).toEqual([{ id: "panel", nombre: "Panel", copias: 1 }]);
    expect(datos.problemas.join(" ")).toContain("«Panel»");
    expect(datos.aviso).toContain("no entran");
    expect(r.resumen).toContain("no entra");
  });

  it("si el material es ambiguo devuelve las opciones y no guarda nada", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA) });
    const r = await ejecutarHerramienta("elegir_material", { material: "acrílico", espesor_mm: 3 }, deps);
    expect(r.ok).toBe(false);
    const { error } = leer(r.contenido);
    expect(error.codigo).toBe("material_ambiguo");
    // El negro no tiene formatos: no es una opción.
    expect(error.opciones.map((o: { color: string }) => o.color)).toEqual([
      "Cristal",
      "Blanco lechoso",
      "Varios colores",
    ]);
    expect(deps.guardarVersion).not.toHaveBeenCalled();
  });

  it("un color que no es de ningún grupo no se inventa: se ofrecen los que hay", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA) });
    const r = await ejecutarHerramienta(
      "elegir_material",
      { material: "eco", color: "Rojo", espesor_mm: 3 },
      deps,
    );
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("material_ambiguo");
    expect(deps.guardarVersion).not.toHaveBeenCalled();
  });

  it("un material que no existe o un diseño vacío se le dicen al modelo", async () => {
    const vacio = await ejecutarHerramienta("elegir_material", { material: "mdf", espesor_mm: 3 }, dependencias());
    expect(leer(vacio.contenido).error.codigo).toBe("sin_diseno");

    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA) });
    const r = await ejecutarHerramienta("elegir_material", { material: "vidrio", espesor_mm: 4 }, deps);
    expect(leer(r.contenido).error.codigo).toBe("material_no_encontrado");
    expect(deps.generarDiseno).not.toHaveBeenCalled();

    const sinEspesor = await ejecutarHerramienta("elegir_material", { material: "mdf" }, deps);
    expect(leer(sinEspesor.contenido).error.codigo).toBe("argumentos_invalidos");
  });

  it("en un diseño libre, sin la persistencia con material, dice que no está disponible", async () => {
    const libreDeps = depsLibre();
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL_CAJA, plantilla: "libre", parametros: {}, codigo: CODIGO })),
      libre: libreDeps,
    });
    const r = await ejecutarHerramienta("elegir_material", { material: "mdf", espesor_mm: 3 }, deps);
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("material_libre_no_disponible");
    expect(libreDeps.ejecutarCodigo).not.toHaveBeenCalled();
    expect(deps.guardarVersion).not.toHaveBeenCalled();
  });

  it("en un diseño libre con la persistencia, ejecuta el código y guarda material y acomodo", async () => {
    const guardarVersionLibreConMaterial = vi.fn(async () => ({ version: 8 }));
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL_CAJA, plantilla: "libre", parametros: {}, codigo: CODIGO })),
      libre: depsLibre({ guardarVersionLibreConMaterial }),
    });
    const r = await ejecutarHerramienta("elegir_material", { material: "mdf", espesor_mm: 3 }, deps);
    expect(r.ok).toBe(true);
    const [codigo, material, acomodo] = guardarVersionLibreConMaterial.mock.calls[0] as unknown as [
      string,
      MaterialDiseno,
      { grupos: { planchas: unknown[] }[] },
    ];
    expect(codigo).toBe(CODIGO);
    expect(material).toEqual({ grupoPlanchaId: "mdf-3", color: null });
    expect(acomodo.grupos[0].planchas).toHaveLength(1);
    expect(r.diseno).toEqual({ plantilla: "libre", parametros: {}, material: { grupoPlanchaId: "mdf-3", color: null } });
    expect(deps.generarDiseno).not.toHaveBeenCalled();
  });
});

describe("ver_costo", () => {
  const conMaterial = (parcial: Partial<DependenciasCad> = {}) =>
    dependencias({
      obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL_CAJA, parametros: { ...ACTUAL_CAJA.parametros, espesor: 3 } })),
      obtenerMaterial: vi.fn(async () => ({ grupoPlanchaId: "eco-cristal-3", color: null })),
      ...parcial,
    });

  it("sin material pide elegirlo primero", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ACTUAL_CAJA) });
    const r = await ejecutarHerramienta("ver_costo", {}, deps);
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("sin_material");
    expect(deps.generarDiseno).not.toHaveBeenCalled();
  });

  it("a Administración le da los montos", async () => {
    const cargarPrecios = vi.fn(async () => ({ F7E024: 300, F7E099: 90 }));
    const r = await ejecutarHerramienta("ver_costo", {}, conMaterial({ cargarPrecios }));
    expect(r.ok).toBe(true);
    expect(cargarPrecios).toHaveBeenCalledWith(["F7E024", "F7E099"]);
    const datos = leer(r.contenido);
    expect(datos.total).toBeGreaterThan(0);
    expect(datos.costo_material).toBeGreaterThan(0);
    expect(datos.minutos_laser).toBeGreaterThan(0);
    expect(datos.problemas).toEqual([]);
    expect(r.resumen).toMatch(/^S\/ /);
  });

  it("incluye los herrajes del diseño libre en el total y respeta la visibilidad de montos", async () => {
    const accesorios = [{ codigo: "BIS", nombre: "Bisagra", cantidad: 2 }];
    const deps = conMaterial({
      obtenerDisenoActual: async () => ({ ...ACTUAL_CAJA, plantilla: "libre", codigo: CODIGO }),
      libre: depsLibre({ ejecutarCodigo: async () => ({ ...libre(), accesorios }) }),
    });
    const precios = { F7E024: 300, F7E099: 90, BIS: 4.5 };
    const conMontos = await ejecutarHerramienta("ver_costo", {}, { ...deps, cargarPrecios: async () => precios });
    const datos = leer(conMontos.contenido);
    expect(datos.costo_accesorios).toBe(9);
    expect(datos.total).toBeCloseTo(datos.costo_material + datos.servicio_corte + 9);
    const sinMontos = leer((await ejecutarHerramienta("ver_costo", {}, deps)).contenido);
    expect(sinMontos.accesorios).toEqual(accesorios);
    expect(sinMontos).not.toHaveProperty("total");
  });

  it("a los demás solo planchas y minutos, sin montos", async () => {
    const r = await ejecutarHerramienta("ver_costo", {}, conMaterial());
    expect(r.ok).toBe(true);
    const datos = leer(r.contenido);
    expect(datos.planchas).toBeGreaterThan(0);
    expect(datos.minutos_laser).toBeGreaterThan(0);
    for (const clave of ["total", "costo_material", "servicio_corte"]) expect(datos).not.toHaveProperty(clave);
    expect(datos.montos).toContain("Administración");
    // Sin precios no hay queja de precios que faltan.
    expect(datos.problemas).toEqual([]);
    expect(r.resumen).not.toContain("S/");
  });

  it("si Odoo falla, avisa y sigue", async () => {
    const r = await ejecutarHerramienta(
      "ver_costo",
      {},
      conMaterial({
        cargarPrecios: vi.fn(async () => {
          throw new Error("Odoo caído");
        }),
      }),
    );
    expect(r.ok).toBe(true);
    expect(leer(r.contenido).avisos.join(" ")).toContain("Odoo");
  });
});

/* ── El ejecutor ───────────────────────────────────────────────────────────── */

describe("ejecutarHerramienta", () => {
  it("una herramienta que no existe se le dice al modelo", async () => {
    const r = await ejecutarHerramienta("borrar_todo", {}, dependencias());
    expect(r.ok).toBe(false);
    const { error } = leer(r.contenido);
    expect(error.codigo).toBe("herramienta_desconocida");
    expect(error.mensaje).toContain("generar_diseno");
  });

  it("un fallo inesperado no se lanza ni le cuenta los detalles al modelo", async () => {
    const deps = dependencias({
      listarPlantillas: vi.fn(async () => {
        throw new Error("ECONNRESET 10.0.0.3:5432");
      }),
    });
    const r = await ejecutarHerramienta("listar_plantillas", {}, deps);
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("interno");
    expect(r.contenido).not.toContain("ECONNRESET");
    expect(console.error).toHaveBeenCalled();
  });
});

/* ── Diseño libre ──────────────────────────────────────────────────────────── */

const CODIGO = 'from diseno import pieza, rectangulo\npiezas = [pieza("a", "A", rectangulo(10, 10), 3)]\n';
const ARGUMENTOS_CODIGO = { codigo: CODIGO, medidas_esperadas_mm: { x: 80, y: 100, z: 110 } };

function libre(): ResultadoLibre {
  return {
    codigo: CODIGO,
    nombre: "Soporte",
    dimensiones: ARGUMENTOS_CODIGO.medidas_esperadas_mm,
    glb_base64: GLB,
    piezas: [
      { id: "base", nombre: "Base", cantidad: 1, espesor_mm: 3, ancho_mm: 80, alto_mm: 100, area_mm2: 8000, perimetro_mm: 360 },
    ],
    validaciones: [{ nivel: "aviso", codigo: "pared_delgada", mensaje: "Fina" }],
  };
}

/** Lo que lanza `lib/cad/sandbox.ts` cuando el código falla. */
class ErrorSandboxFalso extends Error {
  codigo = "codigo_invalido";
  estado = 422;
  constructor(public errorCodigo: ErrorCodigoLibre) {
    super(errorCodigo.mensaje);
  }
}

function depsLibre(parcial: Partial<DependenciasLibre> = {}) {
  return {
    ejecutarCodigo: vi.fn(async () => libre()),
    guardarVersionLibre: vi.fn(async () => ({ version: 7 })),
    renderizarActual: vi.fn(async () => "data:image/png;base64,iVBOR"),
    listarReferencias: vi.fn(async () => [{ nombre: "plugins/build123d/skills/build123d/references/quick-reference.md", bytes: 10 }]),
    leerReferencia: vi.fn(async (n: string) => (n === "quick-reference.md" ? "# build123d" : null)),
    intentos: { n: 0 },
    ...parcial,
  } satisfies DependenciasLibre;
}

describe("diseño libre", () => {
  it("sin diseño libre activo no se ofrecen sus herramientas y no se ejecutan", async () => {
    expect(herramientasDisponibles(false).map((h) => h.nombre)).toEqual([...NOMBRES_HERRAMIENTA, "preguntar_usuario"]);
    expect(herramientasDisponibles(true).map((h) => h.nombre)).toEqual([
      ...NOMBRES_HERRAMIENTA,
      ...NOMBRES_HERRAMIENTA_LIBRE,
      "preguntar_usuario",
    ]);
    expect(HERRAMIENTAS_LIBRE.map((h) => h.nombre).sort()).toEqual([...NOMBRES_HERRAMIENTA_LIBRE].sort());
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, dependencias());
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("diseno_libre_no_disponible");
  });

  it("guarda el borrador con avisos y medidas dentro de tolerancia", async () => {
    const l = depsLibre();
    const r = await ejecutarHerramienta(
      "ejecutar_build123d",
      { codigo: CODIGO, medidas_esperadas_mm: { x: 80, y: 100, z: 110.01 } },
      dependencias({ libre: l }),
    );
    expect(r.ok).toBe(true);
    expect(l.ejecutarCodigo).toHaveBeenCalledWith(CODIGO);
    expect(l.guardarVersionLibre).toHaveBeenCalledWith(CODIGO);
    expect(r.diseno).toEqual({ plantilla: "libre", parametros: {} });
    const datos = leer(r.contenido);
    expect(datos.estado).toBe("borrador");
    expect(datos.version_guardada).toBe(7);
    expect(datos.aviso).toMatch(/aprob/);
    expect(r.contenido).not.toContain(GLB);
    expect(r.resumen).toContain("borrador");
  });

  it.each(["ACC-001", "INEXISTENTE"])("comprueba el accesorio %s antes de guardar", async (codigo) => {
    const accesorios = [{ codigo, nombre: "Bisagra dorada", cantidad: 2 }];
    const l = depsLibre({ ejecutarCodigo: async () => ({ ...libre(), accesorios }) });
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, dependencias({ libre: l }));
    expect(l.guardarVersionLibre).toHaveBeenCalledTimes(codigo === "ACC-001" ? 1 : 0);
    if (r.ok) expect(leer(r.contenido).accesorios).toEqual(accesorios);
    else expect(leer(r.contenido).error.codigo).toBe("accesorios_invalidos");
  });

  it("rechaza errores del sandbox antes de guardar o cambiar el visor", async () => {
    const interferencia = { nivel: "error", codigo: "interferencia", mensaje: "Frente y lateral se pisan." } as const;
    const l = depsLibre({ ejecutarCodigo: vi.fn(async () => ({ ...libre(), validaciones: [interferencia] })) });
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, dependencias({ libre: l }));
    expect(r.ok).toBe(false);
    expect(r.diseno).toBeUndefined();
    expect(l.guardarVersionLibre).not.toHaveBeenCalled();
    expect(leer(r.contenido).error).toMatchObject({
      codigo: "validacion_diseno",
      dimensiones_mm: libre().dimensiones,
      medidas_esperadas_mm: ARGUMENTOS_CODIGO.medidas_esperadas_mm,
      validaciones: [interferencia],
      intentos_restantes: MAX_INTENTOS_LIBRE - 1,
    });
  });

  it.each([false, true])("rechaza el lateral invertido con o sin el error dimensional del sandbox (%s)", async (validaSandbox) => {
    const esperadas = { x: 1230, y: 250, z: 350 };
    const reales = { ...esperadas, z: 700 };
    const errorMedidas = {
      nivel: "error",
      codigo: "dimensiones_no_coinciden",
      mensaje: "El conjunto armado mide 1230 × 250 × 700 mm y se pidió 1230 × 250 × 350 mm.",
    } as const;
    const l = depsLibre({
      ejecutarCodigo: vi.fn(async () => ({ ...libre(), dimensiones: reales, validaciones: validaSandbox ? [errorMedidas] : [] })),
    });
    const r = await ejecutarHerramienta(
      "ejecutar_build123d",
      { codigo: CODIGO, medidas_esperadas_mm: esperadas },
      dependencias({ libre: l }),
    );
    expect(r.ok).toBe(false);
    expect(r.diseno).toBeUndefined();
    expect(l.guardarVersionLibre).not.toHaveBeenCalled();
    expect(leer(r.contenido).error).toMatchObject({
      codigo: "validacion_diseno",
      dimensiones_mm: reales,
      medidas_esperadas_mm: esperadas,
      validaciones: [errorMedidas],
      intentos_restantes: MAX_INTENTOS_LIBRE - 1,
    });
  });

  it("exige medidas esperadas antes de ejecutar código", async () => {
    const l = depsLibre();
    const r = await ejecutarHerramienta("ejecutar_build123d", { codigo: CODIGO }, dependencias({ libre: l }));
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error).toMatchObject({
      codigo: "argumentos_invalidos",
      errores: [{ campo: "medidas_esperadas_mm" }],
    });
    expect(l.ejecutarCodigo).not.toHaveBeenCalled();
    expect(l.guardarVersionLibre).not.toHaveBeenCalled();
  });

  it.each([0, -1, Infinity])("rechaza una medida esperada inválida (%s) antes de ejecutar código", async (z) => {
    const l = depsLibre();
    const r = await ejecutarHerramienta(
      "ejecutar_build123d",
      { codigo: CODIGO, medidas_esperadas_mm: { x: 80, y: 100, z } },
      dependencias({ libre: l }),
    );
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
    expect(l.ejecutarCodigo).not.toHaveBeenCalled();
  });

  it("un error del código vuelve estructurado, con pista, y no se guarda", async () => {
    const l = depsLibre({
      ejecutarCodigo: vi.fn(async () => {
        throw new ErrorSandboxFalso({ tipo: "ejecucion", mensaje: "NameError: x", linea: 4, traza: "diseno_libre.py, línea 4" });
      }),
    });
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, dependencias({ libre: l }));
    expect(r.ok).toBe(false);
    const { error } = leer(r.contenido);
    expect(error).toMatchObject({ codigo: "codigo_invalido", tipo: "ejecucion", linea: 4, mensaje: "NameError: x" });
    expect(error.pista).toBeTruthy();
    expect(error.intentos_restantes).toBe(MAX_INTENTOS_LIBRE - 1);
    expect(l.guardarVersionLibre).not.toHaveBeenCalled();
    expect(r.resumen).toBe("Error de ejecucion (línea 4)");
  });

  it("si el sandbox no está disponible, lo dice y no deja reintentar", async () => {
    const caido = Object.assign(new Error("El sandbox CAD no tiene la ruta /ejecutar"), {
      codigo: "ruta_inexistente",
      estado: 404,
    });
    const l = depsLibre({
      ejecutarCodigo: vi.fn(async () => {
        throw caido;
      }),
    });
    const deps = dependencias({ libre: l });
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, deps);
    expect(r.ok).toBe(false);
    const { error } = leer(r.contenido);
    expect(error).toMatchObject({ codigo: "sandbox_no_disponible", causa: "ruta_inexistente" });
    expect(error.mensaje).toContain("No vuelvas a llamarlo");
    // Le ofrece la salida que no depende del sandbox.
    expect(error.mensaje).toContain("«logo»");
    expect(r.resumen).toBe("Diseño libre no disponible · tiene mal configurada la dirección");

    const otra = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, deps);
    expect(leer(otra.contenido).error.codigo).toBe("demasiados_intentos");
    expect(l.ejecutarCodigo).toHaveBeenCalledTimes(1);
  });

  it("ver_render con el sandbox caído también dice que no está disponible", async () => {
    const l = depsLibre({
      renderizarActual: vi.fn(async () => {
        throw Object.assign(new Error("No se pudo conectar con el sandbox CAD."), { codigo: "sin_conexion", estado: 503 });
      }),
    });
    const deps = dependencias({
      libre: l,
      obtenerDisenoActual: vi.fn(async () => ({ plantilla: "libre", parametros: {}, version: 7, origen: "chat" as const, codigo: CODIGO })),
    });
    const r = await ejecutarHerramienta("ver_render", {}, deps);
    expect(leer(r.contenido).error.codigo).toBe("sandbox_no_disponible");
    expect(l.intentos.n).toBe(MAX_INTENTOS_LIBRE);
  });

  it("un pedido demasiado grande (413) no es que el sandbox esté caído: deja seguir", async () => {
    const l = depsLibre({
      ejecutarCodigo: vi.fn(async () => {
        throw Object.assign(new Error("El pedido es demasiado grande para el sandbox."), { codigo: "muy_grande", estado: 413 });
      }),
    });
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, dependencias({ libre: l }));
    expect(leer(r.contenido).error.codigo).toBe("muy_grande");
    expect(l.intentos.n).toBeLessThan(MAX_INTENTOS_LIBRE);
  });

  it("corta tras el máximo de intentos del turno", async () => {
    const l = depsLibre({ intentos: { n: MAX_INTENTOS_LIBRE } });
    const r = await ejecutarHerramienta("ejecutar_build123d", ARGUMENTOS_CODIGO, dependencias({ libre: l }));
    expect(leer(r.contenido).error.codigo).toBe("demasiados_intentos");
    expect(l.ejecutarCodigo).not.toHaveBeenCalled();
  });

  it("ver_render devuelve la imagen aparte del texto", async () => {
    const l = depsLibre();
    const actual = { plantilla: "libre", parametros: {}, version: 7, origen: "chat" as const, codigo: CODIGO };
    const deps = dependencias({
      libre: l,
      obtenerDisenoActual: vi.fn(async () => actual),
    });
    const r = await ejecutarHerramienta("ver_render", {}, deps);
    expect(r.ok).toBe(true);
    expect(l.renderizarActual).toHaveBeenCalledWith(actual);
    expect(r.imagenes).toEqual(["data:image/png;base64,iVBOR"]);
    expect(r.contenido).not.toContain("iVBOR");
  });

  it("leer_referencia_cad lee una y, si no existe, lista las que hay", async () => {
    const deps = dependencias({ libre: depsLibre() });
    const r = await ejecutarHerramienta("leer_referencia_cad", { nombre: "quick-reference.md" }, deps);
    expect(leer(r.contenido).contenido).toBe("# build123d");
    const otra = await ejecutarHerramienta("leer_referencia_cad", { nombre: "../../etc/passwd" }, deps);
    expect(otra.ok).toBe(true);
    expect(leer(otra.contenido).referencias).toHaveLength(1);
    expect(leer(otra.contenido).aviso).toContain("No existe");
  });

  it("ver_diseno_actual de un diseño libre lo vuelve a ejecutar, sin pasar por el motor", async () => {
    const l = depsLibre();
    const deps = dependencias({
      libre: l,
      obtenerDisenoActual: vi.fn(async () => ({
        plantilla: "libre",
        parametros: {},
        version: 7,
        origen: "chat" as const,
        codigo: CODIGO,
        estado: "borrador" as const,
      })),
    });
    const r = await ejecutarHerramienta("ver_diseno_actual", {}, deps);
    expect(deps.generarDiseno).not.toHaveBeenCalled();
    expect(l.ejecutarCodigo).toHaveBeenCalledWith(CODIGO);
    const datos = leer(r.contenido);
    expect(datos).toMatchObject({ plantilla: "libre", estado: "borrador", codigo: CODIGO, dimensiones_mm: { x: 80, y: 100, z: 110 } });
  });
});

/* ── Espesor y material por copia ──────────────────────────────────────────── */

describe("espesor y material por copia", () => {
  const ACTUAL: DisenoActual = {
    plantilla: "caja",
    parametros: { largo: 200, espesor: 3, "espesor@lado_2": 5 },
    version: 3,
    origen: "formulario",
  };

  it("generar_diseno conserva los espesores propios en la misma plantilla", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ACTUAL) });
    await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: { largo: 300 } }, deps);
    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", { largo: 300, "espesor@lado_2": 5 });
  });

  it("cambiar_piezas con espesor regenera con la clave por nodo y guarda", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL, parametros: { largo: 200 } })) });
    const r = await ejecutarHerramienta("cambiar_piezas", { nodos: ["lado_1"], espesor_mm: 6 }, deps);
    expect(r.ok).toBe(true);
    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", { largo: 200, "espesor@lado_1": 6 });
    expect(deps.guardarVersion).toHaveBeenCalled();
  });

  it("cambiar_piezas con material lo guarda por copia, sin tocar el espesor", async () => {
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL, parametros: { largo: 200 } })),
      obtenerMaterial: vi.fn(async () => ({ grupoPlanchaId: "eco-cristal-3", color: null })),
      obtenerMaterialesPorCopia: vi.fn(async () => ({})),
    });
    const r = await ejecutarHerramienta(
      "cambiar_piezas",
      { nodos: ["lado_2"], material: { material: "eco", color: "blanco lechoso" } },
      deps,
    );
    expect(r.ok).toBe(true);
    expect(deps.generarDiseno).toHaveBeenCalledWith("caja", { largo: 200 });
    const guardado = vi.mocked(deps.guardarVersion).mock.calls[0][0];
    expect(guardado.materiales).toEqual({
      lado_2: { material: "Acrílico ECO", variante: "Blanco", detalle: "Lechoso", color: null },
    });
    // Dos planchas: cristal 3 mm para la base y un lado, blanco 3 mm para el otro lado.
    expect(guardado.acomodo?.grupos.map((g) => g.grupoPlanchaId)).toEqual(["eco-cristal-3", "eco-blanco-3"]);
    expect(r.diseno?.materiales).toEqual(guardado.materiales);
  });

  it("guarda el material de una pieza personalizada y lo devuelve al editor", async () => {
    const guardar = vi.fn(async () => ({ version: 8 }));
    const material = { grupoPlanchaId: "eco-cristal-3", color: null };
    const deps = dependencias({
      obtenerDisenoActual: async () => ({ ...ACTUAL_CAJA, plantilla: "libre", codigo: CODIGO }),
      obtenerMaterial: async () => material,
      libre: depsLibre({ guardarVersionLibreConMaterial: guardar }),
    });
    const r = await ejecutarHerramienta("cambiar_piezas", {
      nodos: ["base"], material: { material: "eco", color: "blanco lechoso" },
    }, deps);
    const materiales = { base: { material: "Acrílico ECO", variante: "Blanco", detalle: "Lechoso", color: null } };
    expect(guardar).toHaveBeenCalledWith(CODIGO, material, expect.anything(), materiales);
    expect(r.diseno).toMatchObject({ plantilla: "libre", material, materiales });
  });

  it("cambiar_piezas con corte_aparte guarda un material fuera del catálogo, sin buscarlo ni dar error", async () => {
    const deps = dependencias({
      obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL, parametros: { largo: 200 } })),
      obtenerMaterial: vi.fn(async () => ({ grupoPlanchaId: "eco-cristal-3", color: null })),
      obtenerMaterialesPorCopia: vi.fn(async () => ({})),
    });
    const r = await ejecutarHerramienta(
      "cambiar_piezas",
      { nodos: ["lado_2"], material: { material: "MDF 12 mm", corte_aparte: true } },
      deps,
    );
    expect(r.ok).toBe(true);
    const guardado = vi.mocked(deps.guardarVersion).mock.calls[0][0];
    expect(guardado.materiales).toEqual({
      lado_2: { material: "MDF 12 mm", variante: "", detalle: "", color: null, corteAparte: true },
    });
    // El resto del diseño sigue en su plancha; la copia de corte aparte no aparece en ningún grupo.
    expect(guardado.acomodo?.grupos.map((g) => g.grupoPlanchaId)).toEqual(["eco-cristal-3"]);
    const datos = leer(r.contenido);
    expect(datos.materiales_por_copia).toEqual({ lado_2: "MDF 12 mm" });
    expect(JSON.stringify(datos)).not.toMatch(/catálogo no tiene/);
  });

  it("cambiar_piezas con corte_aparte: null o sin nombre no inventa nada", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ({ ...ACTUAL, parametros: { largo: 200 } })) });
    const r = await ejecutarHerramienta("cambiar_piezas", { nodos: ["lado_2"], material: { corte_aparte: true } }, deps);
    expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
  });

  it("cambiar_piezas rechaza nodos que no existen", async () => {
    const deps = dependencias({ obtenerDisenoActual: vi.fn(async () => ACTUAL) });
    const r = await ejecutarHerramienta("cambiar_piezas", { nodos: ["tapa"], espesor_mm: 4 }, deps);
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error.codigo).toBe("nodo_desconocido");
    expect(deps.guardarVersion).not.toHaveBeenCalled();
  });

  it("cambiar_piezas pide algo que cambiar", async () => {
    const r = await ejecutarHerramienta("cambiar_piezas", { nodos: ["base"] }, dependencias());
    expect(leer(r.contenido).error.codigo).toBe("nada_que_cambiar");
  });
});

describe("extraer_contorno_pdf", () => {
  const args = {
    adjunto: "plano.pdf",
    pagina: 1,
    region: { x0: 0.1, y0: 0.2, x1: 0.5, y1: 0.4 },
    nombre: "hurley",
    ancho_mm: 3470,
  };
  const SUPERPUESTA = "data:image/jpeg;base64,/9j/SUPER";
  const SILUETA = "data:image/png;base64,iVBOR";
  const bien = {
    ok: true as const,
    anchoMm: 3470,
    altoMm: 830,
    trazos: 2,
    segmentos: 120,
    imagenes: [SUPERPUESTA, SILUETA],
    imagenRuta: "00000000-0000-4000-8000-000000000000/00000000-0000-4000-8000-000000000001.jpg",
  };

  it("pasa la petición a quien extrae, devuelve la medida y las imágenes, y dice cómo usarlo con la plantilla logo", async () => {
    const extraerContorno = vi.fn(async () => bien);
    const r = await ejecutarHerramienta("extraer_contorno_pdf", args, dependencias({ extraerContorno }));
    expect(r.ok).toBe(true);
    expect(extraerContorno).toHaveBeenCalledWith({
      adjunto: "plano.pdf",
      pagina: 1,
      region: args.region,
      nombre: "hurley",
      anchoMm: 3470,
      incluirTrazos: undefined,
    });
    expect(r.imagenes).toEqual([SUPERPUESTA, SILUETA]);
    expect(r.imagenChat).toBe(bien.imagenRuta);
    expect(r.aviso).toBeUndefined();
    const datos = leer(r.contenido);
    expect(datos).toMatchObject({ nombre: "hurley", ancho_mm: 3470, alto_mm: 830 });
    expect(datos.uso.plantilla_logo).toContain('"logo"');
    expect(datos.uso.plantilla_logo).toContain('"hurley"');
    // Sin diseño libre no se le enseña el código.
    expect(datos.uso.diseno_libre).toBeUndefined();
    expect(datos.nota).toContain("ROJO");
    expect(r.contenido).not.toContain("iVBOR");
    expect(r.resumen).toContain("3470");
  });

  it("con diseño libre también dice cómo pedirlo desde el código", async () => {
    const r = await ejecutarHerramienta(
      "extraer_contorno_pdf",
      args,
      dependencias({ extraerContorno: vi.fn(async () => bien), libre: depsLibre() }),
    );
    expect(leer(r.contenido).uso.diseno_libre).toContain('caras_de_contorno("hurley")');
  });

  it("si el alto no coincide con la cota del plano, avisa (al modelo y en la ficha)", async () => {
    const extraerContorno = vi.fn(async () => ({ ...bien, anchoMm: 400, altoMm: 376.413 }));
    const r = await ejecutarHerramienta(
      "extraer_contorno_pdf",
      { ...args, ancho_mm: 400, alto_mm: 430 },
      dependencias({ extraerContorno }),
    );
    expect(r.ok).toBe(true);
    const datos = leer(r.contenido);
    expect(datos.alto_segun_plano_mm).toBe(430);
    expect(datos.aviso).toContain("430");
    expect(datos.aviso).toContain("376.413");
    expect(r.aviso).toBe(datos.aviso);
    expect(r.resumen).toContain("el plano dice 430");
  });

  it("si el alto coincide con la cota (dentro del 3 %), no avisa", async () => {
    const extraerContorno = vi.fn(async () => ({ ...bien, anchoMm: 400, altoMm: 425 }));
    const r = await ejecutarHerramienta("extraer_contorno_pdf", { ...args, ancho_mm: 400, alto_mm: 430 }, dependencias({ extraerContorno }));
    expect(leer(r.contenido).aviso).toBeUndefined();
    expect(r.aviso).toBeUndefined();
  });

  it("un dibujo de líneas: dice cuántas líneas trae, las marcas que dejó fuera y que use el frontal por partes", async () => {
    const extraerContorno = vi.fn(async () => ({ ...bien, lineasAbiertas: 14, marcasDescartadas: 4 }));
    const r = await ejecutarHerramienta("extraer_contorno_pdf", { ...args, incluir_trazos: true }, dependencias({ extraerContorno }));
    expect(extraerContorno).toHaveBeenCalledWith(expect.objectContaining({ incluirTrazos: true }));
    const datos = leer(r.contenido);
    expect(datos).toMatchObject({ lineas_abiertas: 14, marcas_descartadas: 4 });
    expect(datos.nota).toContain("por_partes");
    expect(datos.nota).toContain("4 marca(s) sueltas");
  });

  it("un logo de rellenos no habla de líneas", async () => {
    const r = await ejecutarHerramienta("extraer_contorno_pdf", args, dependencias({ extraerContorno: vi.fn(async () => bien) }));
    const datos = leer(r.contenido);
    expect(datos.lineas_abiertas).toBeUndefined();
    expect(datos.marcas_descartadas).toBeUndefined();
    expect(datos.nota).not.toContain("por_partes");
  });

  it("sin imágenes lo dice, para que no lo dé por revisado", async () => {
    const extraerContorno = vi.fn(async () => ({ ...bien, imagenes: [], imagenRuta: null }));
    const r = await ejecutarHerramienta("extraer_contorno_pdf", args, dependencias({ extraerContorno }));
    expect(r.imagenes).toEqual([]);
    expect(r.imagenChat).toBeUndefined();
    expect(leer(r.contenido).nota).toContain("No hay imagen");
  });

  it("un fallo de la extracción vuelve como resultado para que el modelo lo corrija", async () => {
    const extraerContorno = vi.fn(async () => ({ ok: false as const, codigo: "contorno_no_encontrado", mensaje: "No hay relleno vectorial." }));
    const r = await ejecutarHerramienta("extraer_contorno_pdf", args, dependencias({ extraerContorno }));
    expect(r.ok).toBe(false);
    expect(leer(r.contenido).error).toMatchObject({ codigo: "contorno_no_encontrado", mensaje: "No hay relleno vectorial." });
  });

  it("rechaza argumentos inválidos sin extraer nada", async () => {
    const extraerContorno = vi.fn(async () => bien);
    const deps = dependencias({ extraerContorno });
    for (const malos of [
      { ...args, nombre: "Con Espacios" },
      { ...args, region: { x0: 0.5, y0: 0.2, x1: 0.1, y1: 0.4 } },
      { ...args, region: { x0: 0, y0: 0, x1: 1.5, y1: 1 } },
      { ...args, ancho_mm: 0 },
      { ...args, alto_mm: -3 },
      { ...args, pagina: 0 },
    ]) {
      const r = await ejecutarHerramienta("extraer_contorno_pdf", malos, deps);
      expect(r.ok).toBe(false);
      expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
    }
    expect(extraerContorno).not.toHaveBeenCalled();
  });

  it("no necesita el diseño libre; sin quien extraiga dice que no está disponible", async () => {
    expect(herramientasDisponibles(false).map((h) => h.nombre)).toContain("extraer_contorno_pdf");
    const r = await ejecutarHerramienta("extraer_contorno_pdf", args, dependencias());
    expect(leer(r.contenido).error.codigo).toBe("no_disponible");
  });
});

describe("generar_diseno con la plantilla logo", () => {
  const ID = "3f1c2a4e-0b7d-4c1e-9a55-2b8f6d0e1a23";
  const OTRO = "9d2e8b10-5c3a-4f7e-8d21-6a4b3c2d1e0f";
  const CONTORNOS = [
    { id: OTRO, nombre: "simbolo_probador", ancho_mm: 400, alto_mm: 928.261 },
    { id: ID, nombre: "simbolo_probador_2", ancho_mm: 400, alto_mm: 376.413 },
  ];
  const generado = (parametros: ParametrosCad) => ({
    plantilla: "logo",
    version_plantilla: 1,
    parametros,
    dimensiones: { x: 400, y: 376.413, z: 65 },
    piezas: [],
    validaciones: [],
    glb_base64: "",
  });

  it("cambia el nombre del contorno por su id antes de generar y guardar", async () => {
    const generarDiseno = vi.fn(async (_p: string, parametros: ParametrosCad) => generado(parametros));
    const deps = dependencias({ generarDiseno, contornos: vi.fn(async () => CONTORNOS) });
    const r = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "logo", parametros: { contorno: "simbolo_probador_2", profundidad: 50 } },
      deps,
    );
    expect(r.ok).toBe(true);
    expect(generarDiseno).toHaveBeenCalledWith("logo", { contorno: ID, profundidad: 50 });
    expect(deps.guardarVersion).toHaveBeenCalledWith(expect.objectContaining({ parametros: { contorno: ID, profundidad: 50 } }));
  });

  it("acepta también el id (el que ve en el diseño actual)", async () => {
    const generarDiseno = vi.fn(async (_p: string, parametros: ParametrosCad) => generado(parametros));
    await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "logo", parametros: { contorno: ID.toUpperCase() } },
      dependencias({ generarDiseno, contornos: vi.fn(async () => CONTORNOS) }),
    );
    expect(generarDiseno).toHaveBeenCalledWith("logo", { contorno: ID });
  });

  it("si no manda el contorno y el diseño ya es un logo, sigue con el mismo; nunca cae en la muestra", async () => {
    const generarDiseno = vi.fn(async (_p: string, parametros: ParametrosCad) => generado(parametros));
    const actual = { plantilla: "logo", parametros: { contorno: ID, profundidad: 50 }, version: 2, origen: "chat" as const };
    await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "logo", parametros: { profundidad: 80 } },
      dependencias({ generarDiseno, contornos: vi.fn(async () => CONTORNOS), obtenerDisenoActual: vi.fn(async () => actual) }),
    );
    expect(generarDiseno).toHaveBeenCalledWith("logo", { profundidad: 80, contorno: ID });

    const sinNada = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "logo", parametros: {} },
      dependencias({ generarDiseno, contornos: vi.fn(async () => CONTORNOS) }),
    );
    expect(leer(sinNada.contenido).error.codigo).toBe("falta_contorno");
    expect(leer(sinNada.contenido).error.mensaje).toContain("simbolo_probador_2");
  });

  it("un contorno que no existe no genera nada y dice cuáles hay", async () => {
    const generarDiseno = vi.fn();
    const r = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "logo", parametros: { contorno: "hurley" } },
      dependencias({ generarDiseno, contornos: vi.fn(async () => CONTORNOS) }),
    );
    expect(r.ok).toBe(false);
    const { error } = leer(r.contenido);
    expect(error.codigo).toBe("contorno_desconocido");
    expect(error.mensaje).toContain("«simbolo_probador» (400 × 928.261 mm)");
    expect(generarDiseno).not.toHaveBeenCalled();

    const vacio = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "logo", parametros: { contorno: "hurley" } },
      dependencias({ generarDiseno, contornos: vi.fn(async () => []) }),
    );
    expect(leer(vacio.contenido).error.mensaje).toContain("extraer_contorno_pdf");
  });

  it("otras plantillas no tocan los contornos", async () => {
    const contornos = vi.fn(async () => CONTORNOS);
    await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: { largo: 200 } }, dependencias({ contornos }));
    expect(contornos).not.toHaveBeenCalled();
  });
});

describe("crear_disenos_en_proyecto", () => {
  const args = {
    proyecto: "Hurley Trujillo",
    disenos: [
      { nombre: "Logo fachada", descripcion: "347 × 83 cm, acrílico blanco de 3 mm." },
      { nombre: "Fitting room", descripcion: "125 × 50 cm, acrílico negro de 3 mm." },
    ],
  };
  const hecho = {
    proyecto: { id: "p1", nombre: "Hurley Trujillo", creado: true },
    disenos: [
      { id: "d1", nombre: "Logo fachada", ruta: "/disenos/d1", adjuntosCopiados: 1 },
      { id: "d2", nombre: "Fitting room", ruta: "/disenos/d2", adjuntosCopiados: 1 },
    ],
    adjuntosFallidos: [] as string[],
  };

  it("se ofrece siempre (no necesita el sandbox)", () => {
    expect(herramientasDisponibles(false).map((h) => h.nombre)).toContain("crear_disenos_en_proyecto");
  });

  it("pasa los diseños a quien los crea y le dice al modelo cómo llegar a ellos", async () => {
    const crear = vi.fn(async () => hecho);
    const r = await ejecutarHerramienta("crear_disenos_en_proyecto", args, dependencias({ crearDisenosEnProyecto: crear }));
    expect(r.ok).toBe(true);
    expect(crear).toHaveBeenCalledWith(args);
    const datos = leer(r.contenido);
    expect(datos).toMatchObject({ proyecto: "Hurley Trujillo", proyecto_nuevo: true });
    expect(datos.disenos).toEqual([
      { nombre: "Logo fachada", ruta: "/disenos/d1", archivos_copiados: 1 },
      { nombre: "Fitting room", ruta: "/disenos/d2", archivos_copiados: 1 },
    ]);
    expect(datos.nota).toMatch(/No se generó ninguna geometría/);
    expect(datos.no_se_pudieron_copiar).toBeUndefined();
    expect(r.resumen).toBe("2 diseños creados en «Hurley Trujillo»");
  });

  it("avisa de los archivos que no se pudieron copiar", async () => {
    const crear = vi.fn(async () => ({ ...hecho, adjuntosFallidos: ["plano.pdf"] }));
    const r = await ejecutarHerramienta("crear_disenos_en_proyecto", args, dependencias({ crearDisenosEnProyecto: crear }));
    expect(leer(r.contenido).no_se_pudieron_copiar).toEqual(["plano.pdf"]);
  });

  it("rechaza argumentos inválidos y nombres repetidos sin crear nada", async () => {
    const crear = vi.fn(async () => hecho);
    const deps = dependencias({ crearDisenosEnProyecto: crear });
    for (const malos of [
      {},
      { disenos: [] },
      { disenos: Array.from({ length: 11 }, (_, i) => ({ nombre: `d${i}`, descripcion: "" })) },
      { disenos: [{ nombre: "  ", descripcion: "x" }] },
      { disenos: [{ nombre: "A", descripcion: "x".repeat(2001) }] },
    ]) {
      const r = await ejecutarHerramienta("crear_disenos_en_proyecto", malos, deps);
      expect(leer(r.contenido).error.codigo).toBe("argumentos_invalidos");
    }
    const repetidos = await ejecutarHerramienta(
      "crear_disenos_en_proyecto",
      { disenos: [{ nombre: "Logo", descripcion: "a" }, { nombre: "logo", descripcion: "b" }] },
      deps,
    );
    expect(leer(repetidos.contenido).error.codigo).toBe("nombres_repetidos");
    expect(crear).not.toHaveBeenCalled();
  });

  it("sin quien lo cree dice que no está disponible", async () => {
    const r = await ejecutarHerramienta("crear_disenos_en_proyecto", args, dependencias());
    expect(leer(r.contenido).error.codigo).toBe("no_disponible");
  });
});

/* ── Rapidez: material sugerido, todo en una llamada, lotes ────────────────── */

/** Dependencias que recuerdan lo que se guardó, como la base de verdad. */
function conMemoria(parcial: Partial<DependenciasCad> = {}) {
  let actual: DisenoActual | null = ACTUAL_CAJA;
  let material: MaterialDiseno | null = null;
  return dependencias({
    obtenerPlantilla: vi.fn(async () => CAJA_CON_ESPESOR),
    generarDiseno: motorConEspesor(),
    obtenerDisenoActual: vi.fn(async () => actual),
    obtenerMaterial: vi.fn(async () => material),
    guardarVersion: vi.fn(async (e) => {
      actual = { plantilla: e.plantilla, parametros: e.parametros, version: (actual?.version ?? 0) + 1, origen: "chat" };
      if (e.material) material = e.material;
      return { version: actual.version };
    }),
    ...parcial,
  });
}

describe("elegir_material sin argumentos (el del subagente)", () => {
  it("usa el material que resolvió el subagente, esperándolo si hace falta", async () => {
    let soltar!: (m: MaterialSugerido) => void;
    const pendiente = new Promise<MaterialSugerido>((r) => (soltar = r));
    const deps = conMemoria({ materialSugerido: vi.fn(() => pendiente) });
    const llamada = ejecutarHerramienta("elegir_material", {}, deps);
    soltar({ material: "acrilico eco", color: "cristal", espesor_mm: 3 });
    const r = await llamada;
    expect(r.ok).toBe(true);
    expect(vi.mocked(deps.guardarVersion).mock.calls[0][0].material).toEqual({ grupoPlanchaId: "eco-cristal-3", color: null });
  });

  it("si la persona no lo indicó, le pide que pregunte", async () => {
    const deps = conMemoria({ materialSugerido: vi.fn(async () => ({ no_indicado: true as const, motivo: "falta el espesor" })) });
    const r = await ejecutarHerramienta("elegir_material", {}, deps);
    expect(r.ok).toBe(false);
    const { error } = leer(r.contenido);
    expect(error.codigo).toBe("material_no_indicado");
    expect(error.mensaje).toContain("falta el espesor");
    expect(deps.guardarVersion).not.toHaveBeenCalled();
  });

  it("sin subagente dice que no hay sugerencia", async () => {
    const r = await ejecutarHerramienta("elegir_material", {}, conMemoria());
    expect(leer(r.contenido).error.codigo).toBe("sin_material_sugerido");
  });
});

describe("generar_diseno con material y costo (una sola vuelta)", () => {
  it("genera una vez con el espesor de la plancha, guarda una sola versión con material y calcula el costo", async () => {
    const cargarPrecios = vi.fn(async () => ({ F7E024: 300, F7E099: 90 }));
    const deps = conMemoria({ cargarPrecios });
    const r = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "caja", parametros: { largo: 200 }, material: { material: "eco", color: "cristal", espesor_mm: 3 }, costo: true },
      deps,
    );
    expect(r.ok).toBe(true);
    expect(deps.generarDiseno).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.generarDiseno).mock.calls[0][1]).toMatchObject({ espesor: 3 });
    expect(deps.guardarVersion).toHaveBeenCalledTimes(1);
    const datos = leer(r.contenido);
    expect(datos.dimensiones_mm).toBeDefined();
    expect(datos.validaciones).toEqual([]);
    expect(datos.material.material).toBe("Acrílico ECO · Cristal · 3 mm");
    expect(datos.costo.total).toBeGreaterThan(0);
    expect(r.diseno?.material).toEqual({ grupoPlanchaId: "eco-cristal-3", color: null });
    expect(r.resumen).toContain("S/");
  });

  it("con material_sugerido usa el del subagente", async () => {
    const deps = conMemoria({ materialSugerido: vi.fn(async () => ({ material: "mdf", espesor_mm: 3 })) });
    const r = await ejecutarHerramienta("generar_diseno", { plantilla: "caja", parametros: {}, material_sugerido: true }, deps);
    expect(r.ok).toBe(true);
    expect(leer(r.contenido).material.material).toContain("MDF");
    expect(leer(r.contenido)).not.toHaveProperty("costo");
  });

  it("si el material es ambiguo genera igual y deja el problema para preguntar", async () => {
    const deps = conMemoria();
    const r = await ejecutarHerramienta(
      "generar_diseno",
      { plantilla: "caja", parametros: {}, material: { material: "acrílico", espesor_mm: 3 }, costo: true },
      deps,
    );
    expect(r.ok).toBe(true);
    const datos = leer(r.contenido);
    expect(datos.material_pendiente.codigo).toBe("material_ambiguo");
    expect(datos.material_pendiente.opciones.length).toBeGreaterThan(1);
    expect(datos).not.toHaveProperty("costo");
    expect(vi.mocked(deps.guardarVersion).mock.calls[0][0].material).toBeUndefined();
  });
});

describe("lotesDeLlamadas", () => {
  it("junta las de solo lectura seguidas y deja las que cambian el diseño solas y en orden", () => {
    const n = (...nombres: string[]) => nombres.map((nombre) => ({ nombre }));
    const lotes = lotesDeLlamadas(n("ver_plantilla", "buscar_planchas", "generar_diseno", "elegir_material", "ver_costo", "ver_diseno_actual"));
    expect(lotes.map((l) => l.map((x) => x.nombre))).toEqual([
      ["ver_plantilla", "buscar_planchas"],
      ["generar_diseno"],
      ["elegir_material"],
      ["ver_costo", "ver_diseno_actual"],
    ]);
  });
});
