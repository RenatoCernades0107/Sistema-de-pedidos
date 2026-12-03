/**
 * Guardar desde un diálogo de edición abierto hace rato. Corren las Server
 * Actions de verdad contra una base de mentira en memoria: una persona abre el
 * formulario, otra cambia el pedido, y la primera guarda.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { editarDatos, editarEnvio } from "@/app/(app)/acciones";

type Fila = Record<string, unknown>;

const base = vi.hoisted(() => ({
  pedido: {} as Record<string, unknown>,
  envio: null as Record<string, unknown> | null,
  reloj: 0,
  /** Lo que otra persona guarda justo antes del siguiente UPDATE de `pedidos`. */
  antesDeEscribir: null as (() => void) | null,
}));

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/sesion", () => ({
  exigirSesion: async () => ({ id: "ana", rol: "administracion" }),
  exigirCrearPedido: async () => ({ id: "ana", rol: "administracion" }),
}));
vi.mock("@/lib/supabase-servidor", () => {
  /** Lo mínimo de PostgREST que usan las dos ediciones. */
  const from = (nombre: string) => {
    const filtros: [string, unknown][] = [];
    let cambios: Fila | null = null;
    const filas = (): Fila[] => {
      if (nombre === "pedidos") return [base.pedido];
      if (nombre === "envios_provincia") return base.envio ? [base.envio] : [];
      // Las vistas por rol: el pedido con las columnas de su envío.
      return [{ ...base.envio, ...base.pedido }];
    };
    const resolver = () => {
      if (cambios) {
        base.antesDeEscribir?.();
        base.antesDeEscribir = null;
      }
      const halladas = filas().filter((f) => filtros.every(([c, v]) => f[c] === v));
      if (cambios) halladas.forEach((f) => Object.assign(f, cambios, { actualizado_en: `t${++base.reloj}` }));
      return { data: halladas.map((f) => ({ ...f })), error: null };
    };
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), q),
      update: (c: Fila) => ((cambios = c), q),
      upsert: (fila: Fila) => {
        base.envio = { ...base.envio, ...fila };
        return Promise.resolve({ error: null });
      },
      maybeSingle: async () => ({ data: resolver().data[0] ?? null, error: null }),
      then: (ok: (r: unknown) => unknown) => ok(resolver()),
    };
    return q;
  };
  return { clienteServidor: async () => ({ from }) };
});

/** El pedido tal como estaba cuando se abrió el diálogo. */
const datosAlAbrir = {
  cliente: "Rosa Quispe",
  telefonoCliente: "999111222",
  tipos: ["CL"],
  producto: null,
  cantidad: 5,
  entrega: "tienda",
  direccion: null,
  detalle: "5 acrílico 3mm",
  observaciones: null,
  notasEntrega: null,
  plazoCredito: null,
};

const envioAlAbrir = {
  departamentoId: 13,
  provinciaId: 130,
  agencia: "Shalom Trujillo",
  personaQueRecoge: "Luis Díaz",
  tipoDocumento: "DNI" as const,
  numeroDocumento: "12345678",
  telefono: "988777666",
  montoFlete: 20,
  fletePagado: false,
  observacionesEnvio: null,
};

beforeEach(() => {
  base.reloj = 0;
  base.antesDeEscribir = null;
  base.pedido = {
    id: "p1",
    pedido_id: "p1",
    codigo: "P-0001",
    actualizado_en: "t0",
    estado: "pendiente",
    nombre_cliente: "Rosa Quispe",
    telefono_cliente: "999111222",
    tipos_pedido: ["CL"],
    tipo_producto_terminado: null,
    cantidad: 5,
    lugar_entrega: "tienda",
    direccion_entrega: null,
    detalle: "5 acrílico 3mm",
    observaciones: null,
    notas_entrega: null,
    plazo_credito_dias: null,
  };
  base.envio = {
    pedido_id: "p1",
    departamento_id: 13,
    provincia_id: 130,
    nombre_agencia: "Shalom Trujillo",
    nombre_persona_recoge: "Luis Díaz",
    tipo_documento: "DNI",
    numero_documento: "12345678",
    telefono_persona_recoge: "988777666",
    monto_flete: 20,
    flete_pagado: false,
    observaciones_envio: null,
  };
});

describe("editar los datos desde un formulario viejo", () => {
  it("no pisa lo que otra persona cambió mientras estaba abierto", async () => {
    const deOtro = {
      telefono_cliente: "911000000",
      cantidad: 8,
      detalle: "8 acrílico 5mm",
      observaciones: "Cliente pidió más",
      notas_entrega: "Lo lleva Juan",
    };
    Object.assign(base.pedido, deOtro, { actualizado_en: "t-otro" });

    // Quien tenía el diálogo abierto solo corrige el nombre.
    const r = await editarDatos("P-0001", { ...datosAlAbrir, cliente: "Rosa Quispe M." }, datosAlAbrir);

    expect(base.pedido).toMatchObject(deOtro);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("cambió");
  });

  it("guarda si nadie tocó los datos", async () => {
    const r = await editarDatos("P-0001", { ...datosAlAbrir, cliente: "Rosa Quispe M." }, datosAlAbrir);
    expect(r).toEqual({ ok: true });
    expect(base.pedido.nombre_cliente).toBe("Rosa Quispe M.");
  });

  it("guarda si lo que cambió no está en el formulario, como el estado o un abono", async () => {
    Object.assign(base.pedido, { estado: "en_proceso", monto_pagado: 50, actualizado_en: "t-otro" });
    const r = await editarDatos("P-0001", { ...datosAlAbrir, detalle: "otro" }, datosAlAbrir);
    expect(r).toEqual({ ok: true });
  });

  it("no pisa un cambio que entra entre la comprobación y la escritura", async () => {
    base.antesDeEscribir = () => Object.assign(base.pedido, { detalle: "de otro", actualizado_en: "t-otro" });
    const r = await editarDatos("P-0001", { ...datosAlAbrir, cliente: "Rosa Quispe M." }, datosAlAbrir);
    expect(r.ok).toBe(false);
    expect(base.pedido.detalle).toBe("de otro");
  });
});

describe("editar el envío desde un formulario viejo", () => {
  it("no pisa lo que otra persona cambió mientras estaba abierto", async () => {
    const deOtro = { nombre_agencia: "Marvisur", monto_flete: 35, flete_pagado: true };
    Object.assign(base.envio!, deOtro);

    const r = await editarEnvio("P-0001", { ...envioAlAbrir, telefono: "900000000" }, envioAlAbrir);

    expect(base.envio).toMatchObject(deOtro);
    expect(r.ok).toBe(false);
  });

  it("guarda si nadie tocó el envío, aunque el pedido sí haya cambiado", async () => {
    Object.assign(base.pedido, { detalle: "otro", actualizado_en: "t-otro" });
    const r = await editarEnvio("P-0001", { ...envioAlAbrir, telefono: "900000000" }, envioAlAbrir);
    expect(r).toEqual({ ok: true });
    expect(base.envio!.telefono_persona_recoge).toBe("900000000");
  });

  it("crea el envío de un pedido que aún no tenía", async () => {
    base.envio = null;
    const vacio = {
      ...envioAlAbrir,
      departamentoId: null,
      provinciaId: null,
      agencia: null,
      personaQueRecoge: null,
      numeroDocumento: null,
      telefono: null,
      montoFlete: 0,
    };
    const r = await editarEnvio("P-0001", envioAlAbrir, vacio);
    expect(r).toEqual({ ok: true });
  });
});
