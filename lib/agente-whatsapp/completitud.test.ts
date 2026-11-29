import { describe, expect, it } from "vitest";
import type { EventoLlm } from "@/lib/llm/inferhub";
import { faltaOtroMensaje, leerVeredicto, rafagaDelCliente } from "./completitud";
import type { TurnoHistorial } from "./tipos";

const cliente = (contenido: string): TurnoHistorial => ({ rol: "cliente", contenido });
const agente = (contenido: string): TurnoHistorial => ({ rol: "agente", contenido });
const perfil = { clave: "k", modelo: "m", respaldo: [] };

const modelo = (respuesta: string) =>
  async function* (): AsyncGenerator<EventoLlm> {
    yield { tipo: "texto", delta: respuesta };
    yield { tipo: "fin", motivo: "fin" };
  };

describe("rafagaDelCliente", () => {
  it("toma los mensajes del cliente desde la última respuesta del negocio", () => {
    const { previo, mensajes } = rafagaDelCliente([cliente("hola"), agente("¿En qué le ayudo?"), cliente("acrílico"), cliente("3mm")]);
    expect(previo?.contenido).toBe("¿En qué le ayudo?");
    expect(mensajes.map((m) => m.contenido)).toEqual(["acrílico", "3mm"]);
  });

  it("sin respuestas previas, toda la conversación es la ráfaga", () => {
    const { previo, mensajes } = rafagaDelCliente([cliente("Buen día"), cliente("Policarbonato")]);
    expect(previo).toBeNull();
    expect(mensajes).toHaveLength(2);
  });
});

describe("leerVeredicto", () => {
  it("entiende el JSON aunque venga envuelto", () => {
    expect(leerVeredicto('{"falta": true}')).toBe(true);
    expect(leerVeredicto('```json\n{"falta": false}\n```')).toBe(false);
    expect(leerVeredicto('Claro: {"falta":true}.')).toBe(true);
  });

  it("ante lo ilegible, no espera", () => {
    expect(leerVeredicto("no sé")).toBe(false);
    expect(leerVeredicto("{falta: sí}")).toBe(false);
    expect(leerVeredicto('{"falta": "true"}')).toBe(false);
  });
});

describe("faltaOtroMensaje", () => {
  const historial = [cliente("Buen día"), cliente("Policarbonato sólido de 4mm")];

  it("devuelve lo que decide el modelo", async () => {
    expect(await faltaOtroMensaje(historial, { perfil, transmitir: modelo('{"falta": true}') })).toBe(true);
    expect(await faltaOtroMensaje(historial, { perfil, transmitir: modelo('{"falta": false}') })).toBe(false);
  });

  it("le enseña la ráfaga y la última respuesta del negocio", async () => {
    let visto = "";
    await faltaOtroMensaje([agente("¿Qué medida?"), cliente("1.22 x 2.44")], {
      perfil,
      transmitir: (p) => {
        visto = JSON.stringify(p.mensajes);
        return modelo('{"falta": false}')();
      },
    });
    expect(visto).toContain("¿Qué medida?");
    expect(visto).toContain("1.22 x 2.44");
  });

  it("si el modelo falla, no espera: responde", async () => {
    const roto = async function* (): AsyncGenerator<EventoLlm> {
      throw new Error("saturado");
    };
    expect(await faltaOtroMensaje(historial, { perfil, transmitir: roto })).toBe(false);
  });

  it("sin mensajes del cliente por contestar, no espera", async () => {
    expect(await faltaOtroMensaje([cliente("hola"), agente("Hola")], { perfil, transmitir: modelo('{"falta": true}') })).toBe(false);
  });
});
