import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consultarDni, ErrorDni } from "./dni";

beforeEach(() => vi.stubEnv("DECOLECTA_TOKEN", "tok"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("consultarDni", () => {
  it("devuelve el nombre completo y manda el token", async () => {
    const f = vi.fn().mockResolvedValue(
      Response.json({
        first_name: "ROXANA KARINA",
        first_last_name: "DELGADO",
        second_last_name: "HUAMANI",
        full_name: "DELGADO HUAMANI ROXANA KARINA",
        document_number: "46027897",
      }),
    );
    vi.stubGlobal("fetch", f);
    expect(await consultarDni("46027897")).toEqual({ dni: "46027897", nombre: "DELGADO HUAMANI ROXANA KARINA" });
    expect(f.mock.calls[0][0]).toBe("https://api.decolecta.com/v1/reniec/dni?numero=46027897");
    expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer tok");
  });

  it("arma el nombre si no viene full_name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ first_name: "ROXANA KARINA", first_last_name: "DELGADO", second_last_name: "HUAMANI" }),
      ),
    );
    expect((await consultarDni("46027897")).nombre).toBe("DELGADO HUAMANI ROXANA KARINA");
  });

  it("sin token no consulta", async () => {
    vi.stubEnv("DECOLECTA_TOKEN", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await expect(consultarDni("46027897")).rejects.toMatchObject({ status: 503 });
    expect(f).not.toHaveBeenCalled();
  });

  it("404 es 'no encontrado'", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })));
    await expect(consultarDni("46027897")).rejects.toMatchObject({ status: 404 });
  });

  it("una respuesta sin nombre es un 502", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ document_number: "46027897" })));
    await expect(consultarDni("46027897")).rejects.toMatchObject({ status: 502 });
  });

  it("una caída del servicio es un ErrorDni", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("red")));
    await expect(consultarDni("46027897")).rejects.toBeInstanceOf(ErrorDni);
  });
});
