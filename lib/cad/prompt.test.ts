import { describe, expect, it } from "vitest";
import { PROMPT_DISENO_LIBRE, PROMPT_SIN_DISENO_LIBRE, contextoDisenoActual, promptDeTurno } from "./prompt";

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
      for (const clave of ["extraer_contorno_pdf", "alto_mm", "ROJO", "`logo`", "parametros.contorno", "incluir_trazos"]) {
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
