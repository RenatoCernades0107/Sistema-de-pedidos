import { afterEach, describe, expect, it, vi } from "vitest";
import { consultarDni, ErrorDni } from "./dni";

afterEach(() => vi.unstubAllGlobals());

describe("consultarDni", () => {
  it("devuelve el nombre completo", async () => {
    const f = vi.fn().mockResolvedValue(Response.json({ dni: "46027897", nombre_completo: "PEREZ GOMEZ JUAN", source: "RENIEC" }));
    vi.stubGlobal("fetch", f);
    expect(await consultarDni("46027897")).toEqual({ dni: "46027897", nombre: "PEREZ GOMEZ JUAN", source: "RENIEC" });
    expect(f.mock.calls[0][0]).toBe("https://openruc.com/api/dni/46027897");
  });

  it("arma el nombre si viene repartido", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ apellido_paterno: "PEREZ", apellido_materno: "GOMEZ", nombres: "JUAN CARLOS" }),
      ),
    );
    expect((await consultarDni("46027897")).nombre).toBe("PEREZ GOMEZ JUAN CARLOS");
  });

  it("404 es 'no encontrado'", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })));
    await expect(consultarDni("46027897")).rejects.toMatchObject({ status: 404 });
  });

  it("una respuesta sin nombre es un 502", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ dni: "46027897" })));
    await expect(consultarDni("46027897")).rejects.toMatchObject({ status: 502 });
  });

  it("una caída del servicio es un ErrorDni", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("red")));
    await expect(consultarDni("46027897")).rejects.toBeInstanceOf(ErrorDni);
  });
});
