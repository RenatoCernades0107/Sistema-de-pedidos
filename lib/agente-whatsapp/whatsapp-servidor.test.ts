import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventoWhatsapp } from "./webhook";
import type { RespuestaAgente } from "./tipos";

/* ── Lo de afuera, de mentira ── */

type Rpc = (nombre: string, args: Record<string, unknown>) => { data: unknown; error: null };
let rpc: Rpc;
const llamadas: { nombre: string; args: Record<string, unknown> }[] = [];
vi.mock("@/lib/supabase-servidor", () => ({
  clienteServidor: async () => ({
    rpc: async (nombre: string, args: Record<string, unknown>) => {
      llamadas.push({ nombre, args });
      return rpc(nombre, args);
    },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  }),
}));

const enviados: unknown[] = [];
let fallaEnvio = false;
vi.mock("./canal", () => ({
  clienteWhatsApp: () => ({ messages: { markRead: async () => ({}) } }),
  enviarRespuesta: async (_c: unknown, destino: unknown, mensajes: unknown) => {
    if (fallaEnvio) throw new Error("(#131047) Re-engagement message");
    enviados.push({ destino, mensajes });
  },
  anuncioDeReferral: () => null,
}));

let respuesta: RespuestaAgente;
const motor = vi.fn(async () => respuesta);
vi.mock("./motor", () => ({ responderMensaje: motor }));
vi.mock("./config", () => ({ agenteConfigurado: () => true, perfilDelAgente: () => ({ clave: "k", modelo: "m", respaldo: [] }) }));

const falta = vi.fn(async (): Promise<boolean> => false);
vi.mock("./completitud", () => ({
  faltaOtroMensaje: falta,
  esperaSegundos: () => 40,
  topeEsperaSegundos: () => 120,
}));

const { procesarEventos, procesarPendientes, pausas, limites } = await import("./whatsapp-servidor");

/** Las pausas no esperan de verdad; se anotan. */
const dormidas: number[] = [];
let alDormir: (ms: number) => Promise<void> = async () => {};
pausas.dormir = (ms) => {
  dormidas.push(ms);
  return alDormir(ms);
};

/** Lo que la base guarda del control de ráfagas: el token vigente y si hay una respuesta en curso. */
let tokenVigente: string | null;
let contadorTokens: number;
let reclamos: string[]; // lo que contestará wa_tomar_respuesta, antes de decidir por el token

const evento = (o: Partial<EventoWhatsapp> = {}): EventoWhatsapp => ({
  rol: "cliente",
  phoneNumberId: "PNID",
  telefono: "519",
  contacto: "Juan",
  wamid: "wamid.1",
  texto: "precio acrilico 3mm",
  adjuntos: [],
  anuncio: null,
  creadoEn: "2026-11-27T10:00:00Z",
  ...o,
});

/** La base: la conversación está en `estado`; el wamid `repetido` ya estaba. */
function base({ estado = "agente", repetido = "", puede = true } = {}) {
  rpc = (nombre, args) => {
    switch (nombre) {
      case "wa_programar_respuesta":
        tokenVigente = `tok-${++contadorTokens}`;
        return { data: tokenVigente, error: null };
      case "wa_tomar_respuesta":
        return { data: reclamos.shift() ?? (args.p_token === tokenVigente ? "ok" : "obsoleto"), error: null };
      case "wa_recibir_mensaje":
        return {
          data: [{ conversacion_id: "conv-1", estado, duplicado: args.p_wamid === repetido, anuncio: null }],
          error: null,
        };
      case "wa_historial":
        return { data: [{ rol: "cliente", contenido: "precio acrilico 3mm", adjuntos: null, creado_en: "x" }], error: null };
      case "wa_contexto":
        return { data: { empresa: {}, ajustes: {}, lista_precios: {}, cuentas: [], archivos: [] }, error: null };
      case "wa_guardar_respuesta":
        return { data: puede, error: null };
      default:
        return { data: null, error: null };
    }
  };
}

beforeEach(() => {
  llamadas.length = 0;
  enviados.length = 0;
  fallaEnvio = false;
  dormidas.length = 0;
  alDormir = async () => {};
  tokenVigente = null;
  contadorTokens = 0;
  reclamos = [];
  falta.mockReset();
  falta.mockResolvedValue(false);
  motor.mockClear();
  respuesta = { mensajes: [{ tipo: "texto", texto: "Está a S/ 180." }], traza: [], derivado: false };
});

const nombres = () => llamadas.map((l) => l.nombre);

describe("procesarEventos", () => {
  it("guarda el mensaje, hace responder al agente y manda la respuesta por WhatsApp", async () => {
    base();
    await procesarEventos([evento()]);
    expect(nombres()).toEqual([
      "wa_recibir_mensaje",
      "wa_historial",
      "wa_programar_respuesta",
      "wa_tomar_respuesta",
      "wa_historial",
      "wa_contexto",
      "wa_guardar_respuesta",
    ]);
    expect(dormidas).toEqual([]);
    expect(enviados).toEqual([
      { destino: { phoneNumberId: "PNID", to: "519" }, mensajes: [{ tipo: "texto", texto: "Está a S/ 180." }] },
    ]);
  });

  it("si el agente deriva, guarda la nota y no le manda nada al cliente", async () => {
    base();
    respuesta = { mensajes: [], traza: [], derivado: true, motivoDerivacion: "cotizar corte" };
    await procesarEventos([evento()]);
    const guardar = llamadas.find((l) => l.nombre === "wa_guardar_respuesta");
    expect(guardar?.args).toMatchObject({ p_derivado: true, p_motivo: "cotizar corte" });
    expect(enviados).toEqual([]);
  });

  it("si la conversación la atiende un humano, ni siquiera llama al agente", async () => {
    base({ estado: "necesita_atencion" });
    await procesarEventos([evento()]);
    expect(motor).not.toHaveBeenCalled();
    expect(nombres()).toEqual(["wa_recibir_mensaje"]); // ni programa ni clasifica
  });

  it("un reintento de Kapso (wamid repetido) no se responde dos veces", async () => {
    base({ repetido: "wamid.1" });
    await procesarEventos([evento()]);
    expect(motor).not.toHaveBeenCalled();
  });

  it("si un asesor la tomó mientras el agente pensaba, no se manda", async () => {
    base({ puede: false });
    await procesarEventos([evento()]);
    expect(motor).toHaveBeenCalled();
    expect(enviados).toEqual([]);
  });

  it("si respondió el equipo desde el celular después del cliente, el agente no contesta", async () => {
    base();
    rpc = ((original) => (nombre: string, args: Record<string, unknown>) =>
      nombre === "wa_recibir_mensaje" && args.p_rol === "asesor"
        ? { data: [{ conversacion_id: "conv-1", estado: "asesor", duplicado: false, anuncio: null }], error: null }
        : original(nombre, args))(rpc);
    await procesarEventos([evento(), evento({ rol: "asesor", wamid: "wamid.2", creadoEn: "2026-11-27T10:01:00Z" })]);
    expect(motor).not.toHaveBeenCalled();
  });

  it("si WhatsApp no acepta el envío, la pasa a una persona", async () => {
    base();
    fallaEnvio = true;
    await procesarEventos([evento()]);
    const pedido = llamadas.find((l) => l.nombre === "wa_pedir_atencion");
    expect(String(pedido?.args.p_motivo)).toContain("no se pudo enviar por WhatsApp");
  });

  it("si el modelo falla, la pasa a una persona", async () => {
    base();
    motor.mockRejectedValueOnce(new Error("saturado"));
    await procesarEventos([evento()]);
    expect(nombres()).toContain("wa_pedir_atencion");
    expect(enviados).toEqual([]);
  });
});

describe("tiempos máximos", () => {
  const originales = { ...limites };
  afterEach(() => void Object.assign(limites, originales));

  it("si el modelo se cuelga, la pasa a una persona diciendo dónde, y no manda nada", async () => {
    base();
    limites.respuestaMs = 20;
    motor.mockImplementationOnce(() => new Promise<RespuestaAgente>(() => {}));
    await procesarEventos([evento()]);
    const pedido = llamadas.find((l) => l.nombre === "wa_pedir_atencion");
    expect(String(pedido?.args.p_motivo)).toContain("se colgó al pensar la respuesta");
    expect(nombres()).not.toContain("wa_guardar_respuesta");
    expect(enviados).toEqual([]);
  });

  it("si la respuesta llega después del corte, ya no se guarda ni se envía", async () => {
    base();
    limites.respuestaMs = 20;
    let soltar = () => {};
    motor.mockImplementationOnce(() => new Promise<RespuestaAgente>((r) => (soltar = () => r(respuesta))));
    await procesarEventos([evento()]);
    soltar();
    await new Promise((r) => setTimeout(r, 0));
    expect(nombres()).not.toContain("wa_guardar_respuesta");
    expect(enviados).toEqual([]);
  });

  it("si ya no queda tiempo del total, pide atención sin esperar al modelo", async () => {
    base();
    limites.totalMs = 0;
    motor.mockImplementationOnce(() => new Promise<RespuestaAgente>(() => {}));
    await procesarEventos([evento()]);
    expect(nombres()).toContain("wa_pedir_atencion");
    expect(enviados).toEqual([]);
  });
});

describe("mensajes partidos del cliente", () => {
  const programadas = () => llamadas.filter((l) => l.nombre === "wa_programar_respuesta").map((l) => l.args.p_espera_seg);

  it("si le falta otro mensaje, espera 40 s y después responde", async () => {
    base();
    falta.mockResolvedValue(true);
    await procesarEventos([evento({ texto: "Buen día" })]);
    expect(programadas()).toEqual([40]);
    expect(dormidas).toEqual([41000]);
    expect(motor).toHaveBeenCalledTimes(1);
    expect(enviados).toHaveLength(1);
  });

  it("si no le falta nada, responde de inmediato", async () => {
    base();
    await procesarEventos([evento({ texto: "¿Precio del acrílico de 3mm?" })]);
    expect(programadas()).toEqual([0]);
    expect(dormidas).toEqual([]);
    expect(enviados).toHaveLength(1);
  });

  it("tres mensajes seguidos (falta, falta, completo) se responden una sola vez", async () => {
    base();
    const sueltas: (() => void)[] = [];
    alDormir = () => new Promise<void>((r) => sueltas.push(r));

    falta.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const a = procesarEventos([evento({ wamid: "w1", texto: "Buen día" })]);
    await vi.waitFor(() => expect(sueltas).toHaveLength(1));
    const b = procesarEventos([evento({ wamid: "w2", texto: "Policarbonato sólido de 4mm" })]);
    await vi.waitFor(() => expect(sueltas).toHaveLength(2));
    // El tercero está completo: responde ya, sin esperar.
    await procesarEventos([evento({ wamid: "w3", texto: "El precio por favor" })]);
    expect(motor).toHaveBeenCalledTimes(1);

    // Cuando se cumplen las esperas de los dos primeros, ya no son los últimos: no responden.
    sueltas.forEach((s) => s());
    await Promise.all([a, b]);
    expect(motor).toHaveBeenCalledTimes(1);
    expect(enviados).toHaveLength(1);
  });

  it("si el mensaje que esperaba sigue siendo el último, responde él (y solo él)", async () => {
    base();
    falta.mockResolvedValue(true);
    const sueltas: (() => void)[] = [];
    alDormir = () => new Promise<void>((r) => sueltas.push(r));
    const a = procesarEventos([evento({ wamid: "w1", texto: "Buen día" })]);
    await vi.waitFor(() => expect(sueltas).toHaveLength(1));
    expect(motor).not.toHaveBeenCalled();
    sueltas[0]();
    await a;
    expect(motor).toHaveBeenCalledTimes(1);
  });

  it("si otra respuesta está en curso, reintenta hasta que se libere", async () => {
    base();
    reclamos = ["ocupado", "ocupado"];
    await procesarEventos([evento()]);
    expect(dormidas).toEqual([3000, 3000]);
    expect(motor).toHaveBeenCalledTimes(1);
  });

  it("si falla el control de ráfagas, responde igual en vez de dejar al cliente en visto", async () => {
    base();
    const original = rpc;
    rpc = (nombre, args) =>
      nombre === "wa_programar_respuesta" ? ({ data: null, error: { message: "no existe" } } as never) : original(nombre, args);
    await procesarEventos([evento()]);
    expect(motor).toHaveBeenCalledTimes(1);
  });

  it("al guardar le pasa el token con el que reclamó", async () => {
    base();
    await procesarEventos([evento()]);
    const guardar = llamadas.find((l) => l.nombre === "wa_guardar_respuesta");
    expect(guardar?.args.p_token).toBe("tok-1");
  });
});

describe("procesarPendientes (red de seguridad)", () => {
  it("responde lo vencido una sola vez y no toca lo que otra función ya reclamó", async () => {
    base();
    const original = rpc;
    rpc = (nombre, args) =>
      nombre === "wa_pendientes"
        ? {
            data: [
              { conversacion_id: "conv-1", token: "t1", phone_number_id: "PNID", telefono: "519", anuncio: null },
              { conversacion_id: "conv-2", token: "t2", phone_number_id: "PNID", telefono: "518", anuncio: null },
            ],
            error: null,
          }
        : nombre === "wa_tomar_respuesta"
          ? { data: args.p_conversacion === "conv-1" ? "ok" : "ocupado", error: null }
          : original(nombre, args);
    expect(await procesarPendientes()).toBe(1);
    expect(motor).toHaveBeenCalledTimes(1);
  });
});
