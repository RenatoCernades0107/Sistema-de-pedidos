import { describe, expect, it } from "vitest";
import { PROMPT_DISENO_LIBRE, PROMPT_SIN_DISENO_LIBRE, contextoDisenoActual, promptDeTurno, seccionPlantillas } from "./prompt";
import type { PlantillaCad } from "./tipos";

describe("materiales fuera del catálogo", () => {
  it("el prompt explica el corte aparte", () => {
    const p = promptDeTurno(null);
    expect(p).toContain("corte_aparte");
    expect(p).toContain("MDF");
  });
});

describe("planos con varios productos", () => {
  it("el prompt base manda proponerlo, esperar la aceptación y usar la herramienta una vez", () => {
    for (const libre of [false, true]) {
      const p = promptDeTurno(null, { disenoLibre: libre });
      expect(p).toContain("crear_disenos_en_proyecto");
      expect(p).toContain("espera a que la persona acepte");
    }
  });
});

describe("logos de un plano", () => {
  it("con o sin diseño libre: extraer, revisar la superposición y usar la plantilla logo", () => {
    for (const libre of [false, true]) {
      const p = promptDeTurno(null, { disenoLibre: libre });
      for (const clave of [
        "extraer_contorno_pdf",
        "alto_mm",
        "ROJO",
        "`logo`",
        "parametros.contorno",
        "incluir_trazos",
        // Un frente de varios colores: mosaico por zonas, y no cambiar el logo por un óvalo.
        "por_partes",
        "lineas_sueltas",
        "No reemplaces el logo por un óvalo",
      ]) {
        expect(p).toContain(clave);
      }
    }
  });
});

describe("prompt del diseño libre", () => {
  it("sin la bandera dice que no está disponible y no explica el sandbox", () => {
    const p = promptDeTurno(null);
    expect(p).toContain(PROMPT_SIN_DISENO_LIBRE);
    expect(p).not.toContain("ejecutar_build123d");
  });

  it("con la bandera explica el contrato, el ciclo y la aprobación", () => {
    const p = promptDeTurno(null, { disenoLibre: true });
    expect(p).toContain(PROMPT_DISENO_LIBRE);
    for (const clave of ["piezas = [", "ver_render", "BORRADOR", "kerf", "build123d.exporters", "uvx", "extraer_contorno_pdf", "caras_de_contorno"]) {
      expect(p).toContain(clave);
    }
    expect(p).not.toMatch(/\$\{/);
  });

  it("el modo personalizado incluye el ejemplo de esquinas y las cotas para el primer intento", () => {
    const p = promptDeTurno(null, { personalizado: true });
    for (const clave of ["rectangulo_redondeado", "ubicar_vertical", "superior_derecha", "medidas_esperadas_mm"]) {
      expect(p).toContain(clave);
    }
  });

  it("el diseño actual libre lleva su código y su estado", () => {
    const c = contextoDisenoActual({
      plantilla: "libre",
      parametros: {},
      version: 3,
      origen: "chat",
      codigo: "piezas = []",
      estado: "borrador",
    });
    expect(c).toContain("piezas = []");
    expect(c).toContain("borrador");
  });
});

describe("prompt de material y costo", () => {
  it("pide el material antes de cotizar y avisa de las piezas que no entran", () => {
    const p = promptDeTurno(null);
    for (const clave of ["elegir_material", "ver_costo", "no entran", "pregúntale primero material"]) {
      expect(p).toContain(clave);
    }
    // Sin montos, no se inventan.
    expect(p).toMatch(/no des ni estimes precios/);
  });
});

describe("caras señaladas", () => {
  it("explica el bloque que llega con el mensaje, con o sin diseño libre", () => {
    for (const p of [promptDeTurno(null), promptDeTurno(null, { disenoLibre: true })]) {
      expect(p).toContain("# Caras señaladas");
      // El mismo encabezado que pone `referenciasATexto`.
      expect(p).toContain("[Caras señaladas en el visor 3D");
      expect(p).toContain("frente = −Y");
    }
    expect(promptDeTurno(null, { disenoLibre: true })).toContain("usa su centro y su normal");
  });
});

describe("precarga de plantillas y catálogo", () => {
  const caja: PlantillaCad = {
    codigo: "caja",
    nombre: "Caja",
    familia: "cajas",
    version: 1,
    descripcion: "Caja de piezas pegadas",
    esquema: {
      type: "object",
      properties: {
        alto: { type: "number", default: 100, minimum: 20, maximum: 600 },
        construccion: { type: "string", default: "cortada", enum: ["cortada", "doblada"] },
      },
      required: ["alto"],
    },
  };

  it("pone cada plantilla con sus parámetros en una línea", () => {
    const s = seccionPlantillas([caja]);
    expect(s).toContain("## caja — Caja: Caja de piezas pegadas");
    expect(s).toContain("- alto (number) = 100 [20–600]");
    expect(s).toContain('- construccion (string) = "cortada" {cortada|doblada}');
    expect(s).toContain("Obligatorios: alto");
  });

  it("si no caben, las que sobran van solo nombradas (con ver_plantilla)", () => {
    const s = seccionPlantillas([caja, { ...caja, codigo: "atril", nombre: "Atril" }], 200);
    expect(s).toContain("## atril — Atril");
    expect(s).toContain("(parámetros: usa ver_plantilla)");
  });

  it("el prompt lleva las secciones precargadas y las reglas de rapidez", () => {
    const p = promptDeTurno(null, { plantillas: [caja], catalogo: "- Acrílico ECO · Cristal: 2, 3 mm" });
    expect(p).toContain("# Plantillas disponibles");
    expect(p).toContain("# Catálogo de planchas");
    expect(p).toContain("Acrílico ECO · Cristal: 2, 3 mm");
    expect(p).toContain("material_sugerido");
    expect(p).toContain("Subagente de material");
  });

  it("sin precarga no aparecen las secciones", () => {
    const p = promptDeTurno(null);
    expect(p).not.toContain("# Plantillas disponibles");
    expect(p).not.toContain("# Catálogo de planchas");
  });
});
