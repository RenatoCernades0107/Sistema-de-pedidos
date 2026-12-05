/**
 * Los diálogos de edición mandan todos sus campos: guardar desde uno abierto hace
 * rato repondría los valores viejos sobre lo que otra persona cambió. Por eso
 * viaja también la foto de lo que se veía al abrirlo, y se compara con lo vigente.
 *
 * Se comparan los campos y no `pedidos.actualizado_en`: esa marca se mueve con un
 * cambio de estado o un abono, que la edición no pisa, y no se mueve con el envío,
 * que vive en `envios_provincia`.
 */

import { z } from "zod";
import type { Pedido } from "./dominio";

const texto = z.string().nullable();
const numero = z.number().nullable();

export const esquemaFotoDatos = z.object({
  cliente: z.string(),
  telefonoCliente: texto,
  tipos: z.array(z.string()),
  producto: texto,
  cantidad: z.number(),
  entrega: z.string(),
  direccion: texto,
  detalle: z.string(),
  observaciones: texto,
  notasEntrega: texto,
  // Opcional: un diálogo abierto antes de que existiera la orden de compra no la manda.
  ordenCompra: texto.optional(),
  plazoCredito: numero,
});

export const esquemaFotoEnvio = z.object({
  departamentoId: numero,
  provinciaId: numero,
  // Con `default`: un diálogo abierto antes de que existiera el distrito no lo manda.
  distritoId: numero.default(null),
  agencia: texto,
  personaQueRecoge: texto,
  tipoDocumento: z.string(),
  numeroDocumento: texto,
  telefono: texto,
  montoFlete: z.number(),
  fletePagado: z.boolean(),
  observacionesEnvio: texto,
});

export type FotoDatos = z.infer<typeof esquemaFotoDatos>;
export type FotoEnvio = z.infer<typeof esquemaFotoEnvio>;

export function fotoDeDatos(p: Pick<Pedido, keyof FotoDatos>): FotoDatos {
  return {
    cliente: p.cliente,
    telefonoCliente: p.telefonoCliente,
    tipos: p.tipos,
    producto: p.producto,
    cantidad: p.cantidad,
    entrega: p.entrega,
    direccion: p.direccion ?? null,
    detalle: p.detalle,
    observaciones: p.observaciones ?? null,
    notasEntrega: p.notasEntrega ?? null,
    ordenCompra: p.ordenCompra ?? null,
    plazoCredito: p.plazoCredito,
  };
}

export function fotoDeEnvio(p: Pick<Pedido, "envio">): FotoEnvio {
  return {
    departamentoId: p.envio?.departamentoId ?? null,
    provinciaId: p.envio?.provinciaId ?? null,
    distritoId: p.envio?.distritoId ?? null,
    agencia: p.envio?.agencia ?? null,
    personaQueRecoge: p.envio?.personaQueRecoge ?? null,
    tipoDocumento: p.envio?.tipoDocumento ?? "DNI",
    numeroDocumento: p.envio?.numeroDocumento ?? null,
    telefono: p.envio?.telefono ?? null,
    montoFlete: p.envio?.montoFlete ?? 0,
    fletePagado: p.envio?.fletePagado ?? false,
    observacionesEnvio: p.envio?.observacionesEnvio ?? null,
  };
}

const NOMBRES: Record<keyof FotoDatos | keyof FotoEnvio, string> = {
  cliente: "Cliente",
  telefonoCliente: "Teléfono del cliente",
  tipos: "Tipo de pedido",
  producto: "Producto",
  cantidad: "Cantidad",
  entrega: "Lugar de entrega",
  direccion: "Dirección de entrega",
  detalle: "Detalle",
  observaciones: "Observaciones",
  notasEntrega: "Notas de la entrega",
  ordenCompra: "Orden de compra",
  plazoCredito: "Plazo del crédito",
  departamentoId: "Departamento",
  provinciaId: "Provincia",
  distritoId: "Distrito",
  agencia: "Agencia",
  personaQueRecoge: "Persona que recoge",
  tipoDocumento: "Tipo de documento",
  numeroDocumento: "Número de documento",
  telefono: "Teléfono",
  montoFlete: "Monto del flete",
  fletePagado: "Estado del flete",
  observacionesEnvio: "Observaciones del envío",
};

/** Vacío y nulo son lo mismo en pantalla, y el orden de los tipos no dice nada. */
const comparable = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v === "" ? null : v);

/** Los nombres, como se leen en el formulario, de lo que difiere entre dos fotos. */
export function camposCambiados<T extends FotoDatos | FotoEnvio>(antes: T, ahora: T): string[] {
  return (Object.keys(antes) as (keyof T & keyof typeof NOMBRES)[])
    .filter((c) => comparable(antes[c]) !== comparable(ahora[c]))
    .map((c) => NOMBRES[c]);
}

export function avisoDeCambioAjeno(campos: string[]): string {
  const cuales = campos.length > 0 ? ` (${campos.join(", ")})` : "";
  return `El pedido cambió mientras lo editabas${cuales}. No se guardó nada: revisa los datos actuales y vuelve a intentarlo.`;
}
