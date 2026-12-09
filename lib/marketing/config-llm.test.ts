import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cargar = vi.fn();
vi.mock("@/lib/llm/modelos-servidor", () => ({ cargarConfigModelos: () => cargar() }));

const { marketingConfigurado, perfilDeMarketing } = await import("./config-llm");

const vacio = { modelo: "", respaldo: [] };

describe("perfilDeMarketing", () => {
  beforeEach(() => {
    vi.stubEnv("INFERHUB_API_KEY", "compartida");
    vi.stubEnv("MARKETING_INFERHUB_API_KEY", "  propia ");
    vi.stubEnv("MARKETING_INFERHUB_MODELO", "");
    vi.stubEnv("MARKETING_INFERHUB_MODELOS_RESPALDO", "");
    vi.stubEnv("INFERHUB_MODELO_RAPIDO", "");
    cargar.mockResolvedValue({ diseno: vacio, whatsapp: vacio, rapido: vacio });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("usa su propia clave, nunca la compartida", async () => {
    expect((await perfilDeMarketing()).clave).toBe("propia");
    vi.stubEnv("MARKETING_INFERHUB_API_KEY", "");
    expect(marketingConfigurado()).toBe(false);
    expect((await perfilDeMarketing()).clave).toBe("");
  });

  it("prefiere el modelo propio de marketing", async () => {
    vi.stubEnv("MARKETING_INFERHUB_MODELO", "m/propio");
    vi.stubEnv("MARKETING_INFERHUB_MODELOS_RESPALDO", "m/a, m/b");
    cargar.mockResolvedValue({ diseno: vacio, whatsapp: vacio, rapido: { modelo: "m/config", respaldo: [] } });
    expect(await perfilDeMarketing()).toEqual({ clave: "propia", modelo: "m/propio", respaldo: ["m/a", "m/b"] });
  });

  it("luego el rápido de /configuracion", async () => {
    cargar.mockResolvedValue({ diseno: vacio, whatsapp: vacio, rapido: { modelo: "m/config", respaldo: ["m/r"] } });
    expect(await perfilDeMarketing()).toEqual({ clave: "propia", modelo: "m/config", respaldo: ["m/r"] });
  });

  it("luego INFERHUB_MODELO_RAPIDO, aunque falle leer la configuración", async () => {
    cargar.mockRejectedValue(new Error("sin red"));
    vi.stubEnv("INFERHUB_MODELO_RAPIDO", "m/entorno");
    expect((await perfilDeMarketing()).modelo).toBe("m/entorno");
  });

  it("y si no hay nada, uno fijo", async () => {
    expect((await perfilDeMarketing()).modelo).toBeTruthy();
  });
});
