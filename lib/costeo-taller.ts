import { z } from "zod";

const monto = z.number().min(0).max(1e9);
const positivo = monto.positive();
const nombre = z.string().trim().min(1).max(160);

export const esquemaLaser = z.object({
  tipo: z.literal("laser"),
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  minutosVendidos: positivo,
  ingreso: monto,
  minutosOperario: monto,
  costoLaboral: positivo,
  horasProductivas: positivo,
  kwh: monto,
  precioKwh: positivo,
  mantenimiento: monto,
  consumibles: monto,
  desgaste: monto,
});
export type Laser = z.infer<typeof esquemaLaser>;

const insumo = z.object({
  nombre,
  cantidad: positivo,
  precio: positivo,
});
export const esquemaLote = z
  .object({
    tipo: z.literal("lote"),
    nombre,
    detalle: z.string().max(1000),
    unidades: positivo.int(),
    planchas: z.array(insumo).min(1).max(100),
    accesorios: z.array(insumo).max(100),
    minutosLaser: monto,
    tarifaLaser: monto,
    costoMinLaser: monto.nullable(),
    costoMateriales: monto.nullable(),
    preparacion: monto,
    doblado: monto,
    pegado: monto,
    montaje: monto,
    tarifaOperario: monto,
    encendido: monto,
    tarifaDoblador: monto,
    ml: monto,
    costoMl: monto,
    otros: monto,
    factor: z.number().min(2).max(3),
    igv: monto.max(100),
  })
  .superRefine((v, ctx) => {
    for (const [uso, tarifa, mensaje] of [
      [v.preparacion + v.doblado + v.pegado + v.montaje, v.tarifaOperario, "Falta el costo por hora del operario."],
      [v.encendido, v.tarifaDoblador, "Falta el costo por hora del doblador."],
      [v.ml, v.costoMl, "Falta el costo por ml de pegamento."],
    ] as const) {
      if (uso > 0 && tarifa === 0) ctx.addIssue({ code: "custom", message: mensaje });
    }
  });
export type Lote = z.infer<typeof esquemaLote>;
export const esquemaFicha = z.discriminatedUnion("tipo", [esquemaLaser, esquemaLote]);
export type Ficha = z.infer<typeof esquemaFicha>;

export function costearLaser(v: Laser) {
  const manoObra = (v.minutosOperario / 60) * (v.costoLaboral / v.horasProductivas);
  const energia = v.kwh * v.precioKwh;
  const total = manoObra + energia + v.mantenimiento + v.consumibles + v.desgaste;
  const porMinuto = total / v.minutosVendidos;
  const ventaMinuto = v.ingreso / v.minutosVendidos;
  return { manoObra, energia, total, porMinuto, ventaMinuto, diferencia: ventaMinuto - porMinuto };
}

export function costearLote(v: Lote) {
  const planchas = v.planchas.reduce((s, p) => s + p.precio * p.cantidad, 0);
  const accesorios = v.accesorios.reduce((s, p) => s + p.precio * p.cantidad * v.unidades, 0);
  const laser = v.minutosLaser * v.tarifaLaser;
  const minutosPersona = v.preparacion + (v.doblado + v.pegado + v.montaje) * v.unidades;
  const manoObra = (minutosPersona * v.tarifaOperario) / 60;
  const doblador = (v.encendido / 60) * v.tarifaDoblador;
  const adhesivo = v.ml * v.unidades * v.costoMl;
  const transformacion = manoObra + doblador + adhesivo + v.otros;
  const neto = planchas + accesorios + laser + transformacion * v.factor;
  const total = Math.round((neto * (1 + v.igv / 100) + Number.EPSILON) * 100) / 100;
  const costo =
    v.costoMateriales === null || (v.minutosLaser > 0 && v.costoMinLaser === null)
      ? null
      : v.costoMateriales + v.minutosLaser * (v.costoMinLaser ?? 0) + transformacion;
  return {
    planchas,
    accesorios,
    laser,
    manoObra,
    doblador,
    adhesivo,
    transformacion,
    neto,
    total,
    unitario: total / v.unidades,
    costo,
  };
}

/** Mantiene el precio del minuto de corte al aplicar el IGV del lote al final. */
export function tarifaLaserNeta(laser: { costoPorMinuto: number; igvPct: number }, igvLote: number) {
  return laser.costoPorMinuto * (1 + laser.igvPct / 100) / (1 + igvLote / 100);
}
