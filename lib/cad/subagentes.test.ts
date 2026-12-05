import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GrupoPlancha } from "@/lib/cortes/catalogo";
import type { EventoLlm, PeticionChat } from "@/lib/llm/inferhub";
import { catalogoResumido, hablaDeMaterial, interpretarMaterial, notaDeMaterial, primerJson, resolverMaterial } from "./subagentes";

function grupo(id: string, material: string, variante: string, detalle: string, espesorMm: number, conFormato = true): GrupoPlancha {
  return {
    id,
    material,
    variante,
    detalle,
    espesorMm,
    rotable: true,
    sobrantesActivo: false,
    formatos: conFormato
      ? [{ id: `${id}-f`, codigo: `C-${id}`, anchoCm: 122, largoCm: 183, porVerificar: false, nota: null, activo: true }]
      : [],
  };
}

const CATALOGO: GrupoPlancha[] = [
  grupo("cr3", "Acrílico ECO", "Cristal", "", 3),
  grupo("cr5", "Acrílico ECO", "Cristal", "", 5),
  grupo("bl3", "Acrílico ECO", "Blanco", "Lechoso", 3),
  grupo("ne3", "Acrílico ECO", "Colores", "Negro", 3, false),
];

/** Un modelo falso que contesta `texto` (o se queda colgado hasta que lo corten). */
const modelo = (texto: string | null) =>
  vi.fn(async function* (p: PeticionChat): AsyncGenerator<EventoLlm> {
    if (texto === null) {
      await new Promise((_, rechazar) => p.senal?.addEventListener("abort", () => rechazar(new Error("abortado"))));
    }
    yield { tipo: "texto", delta: texto ?? "" };
  });

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("catálogo resumido", () => {
  it("una línea por material y color, con sus espesores; sin los grupos sin formatos", () => {
    const r = catalogoResumido(CATALOGO);
    expect(r).toContain("- Acrílico ECO · Cristal: 3, 5 mm");
    expect(r).toContain("- Acrílico ECO · Blanco lechoso: 3 mm");
    expect(r).not.toContain("Negro");
  });

  it("si no cabe, se corta y lo dice", () => {
    expect(catalogoResumido(CATALOGO, 40)).toContain("hay más");
  });
});

describe("¿hay material que resolver?", () => {
  it.each(["caja en acrílico cristal", "de 3mm", "cotízame una caja", "¿cuánto cuesta?", "en MDF"])("%s → sí", (t) =>
    expect(hablaDeMaterial(t)).toBe(true),
  );
  it.each(["hazla más alta", "agrega una tapa"])("%s → no", (t) => expect(hablaDeMaterial(t)).toBe(false));
});

describe("interpretar lo que contestó el modelo rápido", () => {
  it("acepta JSON envuelto y lo comprueba contra el catálogo", () => {
    const r = interpretarMaterial('```json\n{"material": "acrilico eco", "color": "cristal", "espesor_mm": "3"}\n```', CATALOGO);
    expect(r).toEqual({ material: "acrilico eco", color: "cristal", espesor_mm: 3 });
  });

  it("ambiguo también vale: elegir_material dará las opciones", () => {
    expect(interpretarMaterial('{"material": "acrílico", "espesor_mm": 3}', CATALOGO)).toEqual({ material: "acrílico", espesor_mm: 3 });
  });

  it("lo que no está en el catálogo queda como no indicado, con el motivo", () => {
    const r = interpretarMaterial('{"material": "vidrio", "espesor_mm": 4}', CATALOGO);
    expect(r).toMatchObject({ no_indicado: true });
    expect("motivo" in r && r.motivo).toContain("no está en el catálogo");
  });

  it("no indicado y basura", () => {
    expect(interpretarMaterial('{"no_indicado": true, "motivo": "sin espesor"}', CATALOGO)).toEqual({ no_indicado: true, motivo: "sin espesor" });
    expect(interpretarMaterial("no sé", CATALOGO)).toMatchObject({ no_indicado: true });
    expect(primerJson("{roto")).toBeNull();
  });
});

describe("el subagente de material", () => {
  it("pide sin razonamiento, con el catálogo y el pedido, y devuelve lo resuelto", async () => {
    const transmitir = modelo('{"material": "eco", "color": "cristal", "espesor_mm": 5}');
    const r = await resolverMaterial({ mensaje: "caja en cristal de 5 mm", anteriores: "Persona: hola", catalogo: CATALOGO, transmitir });
    expect(r.sugerido).toEqual({ material: "eco", color: "cristal", espesor_mm: 5 });
    expect(r.resumen).toBe("eco · cristal · 5 mm");
    const peticion = transmitir.mock.calls[0][0];
    expect(peticion.razonamiento).toBeUndefined();
    const contenido = peticion.mensajes[0].contenido as string;
    expect(contenido).toContain("Acrílico ECO · Cristal: 3, 5 mm");
    expect(contenido).toContain("Persona: hola");
    expect(contenido).toContain("caja en cristal de 5 mm");
    expect(notaDeMaterial(r)).toContain("material_sugerido");
  });

  it("si se pasa de tiempo no lanza: queda como no indicado", async () => {
    const r = await resolverMaterial({ mensaje: "x", catalogo: CATALOGO, transmitir: modelo(null), topeMs: 20 });
    expect(r.sugerido).toEqual({ no_indicado: true, motivo: "el subagente tardó demasiado" });
    expect(notaDeMaterial(r)).toContain("no nombra una plancha");
  });
});
