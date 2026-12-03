/**
 * La configuración de cortes y el catálogo de planchas, del lado del servidor.
 *
 * Como el resto de la app, se lee con la sesión de quien pide: la RLS es la que
 * dice que solo Administración ve precios de corte y catálogo.
 */

import { cache } from "react";
import { clienteServidor } from "./supabase-servidor";
import { calcularConSobrante, calcularCorte, calcularMezcla, type CalculoCorte, type PiezaPedida } from "./cortes/calcular";
import { colorDe, type FormatoPlancha, type GrupoPlancha } from "./cortes/catalogo";
import { leerConfigCortes, type ConfigCortes } from "./cortes/config";
import { conPrecioFinal, precioMinimoCorte } from "./cortes/precio";
import { guardarCorte, lugarDeCorte, resumenPiezas, tituloCorte, type CorteGuardado } from "./cortes/guardado";
import type { NuevaLineaCorte } from "./esquemas";
import { esRectanguloSimple, piezaDeForma, problemaForma } from "./cortes/figuras";
import { productosPorCodigo } from "./odoo/catalogos";
import { almacenDeLugar } from "./almacenes";
import { cargarAlmacenes } from "./almacenes-servidor";
import { contenedoresDe } from "./sobrantes";
import { sobrantesDisponibles } from "./sobrantes-servidor";

export const CLAVE_CONFIG_CORTES = "cortes";

/** Lo guardado, completado con los defectos. Si no hay nada guardado, los defectos. */
export const cargarConfigCortes = cache(async (): Promise<ConfigCortes> => {
  const supabase = await clienteServidor();
  const { data } = await supabase
    .from("configuracion")
    .select("valor")
    .eq("clave", CLAVE_CONFIG_CORTES)
    .maybeSingle();
  return leerConfigCortes(data?.valor ?? null);
});

export interface FilaGrupo {
  id: string;
  material: string;
  variante: string;
  detalle: string;
  espesor_mm: number;
  rotable: boolean;
  sobrantes_activo: boolean;
  /** Ausentes si la base aún no tiene la migración de la tienda online. */
  laser?: boolean;
  publicar_en_tienda?: boolean;
  formatos_plancha: {
    id: string;
    codigo_odoo: string;
    ancho_cm: number;
    largo_cm: number;
    por_verificar: boolean;
    nota: string | null;
    activo: boolean;
  }[];
}

const deFormato = (f: FilaGrupo["formatos_plancha"][number]): FormatoPlancha => ({
  id: f.id,
  codigo: f.codigo_odoo,
  anchoCm: Number(f.ancho_cm),
  largoCm: Number(f.largo_cm),
  porVerificar: f.por_verificar,
  nota: f.nota,
  activo: f.activo,
});

export const deGrupo = (g: FilaGrupo): GrupoPlancha => ({
  id: g.id,
  material: g.material,
  variante: g.variante,
  detalle: g.detalle,
  espesorMm: Number(g.espesor_mm),
  rotable: g.rotable,
  sobrantesActivo: g.sobrantes_activo,
  laser: g.laser === true,
  publicarEnTienda: g.publicar_en_tienda === true,
  formatos: (g.formatos_plancha ?? [])
    .map(deFormato)
    .sort((a, b) => a.anchoCm * a.largoCm - b.anchoCm * b.largoCm || a.codigo.localeCompare(b.codigo)),
});

const COLUMNAS = `
  id, material, variante, detalle, espesor_mm, rotable, sobrantes_activo, laser, publicar_en_tienda,
  formatos_plancha ( id, codigo_odoo, ancho_cm, largo_cm, por_verificar, nota, activo )
`;

/** Sin las columnas de la tienda online: para una base a la que aún no llegó la migración `20270104000100`. */
const COLUMNAS_SIN_TIENDA = `
  id, material, variante, detalle, espesor_mm, rotable, sobrantes_activo,
  formatos_plancha ( id, codigo_odoo, ancho_cm, largo_cm, por_verificar, nota, activo )
`;

/** Columna inexistente (Postgres 42703): la migración de la tienda online todavía no está aplicada. */
const faltaColumna = (e: { code?: string } | null) => e?.code === "42703";

/**
 * Lee grupos con las columnas de la tienda online y, si la base aún no las tiene,
 * como antes (con `laser` y `publicar_en_tienda` en false). Así el sistema sigue
 * cotizando aunque el código llegue a producción antes que la migración.
 */
async function leerGrupos<T>(consulta: (columnas: string) => PromiseLike<{ data: T; error: { code?: string; message: string } | null }>) {
  const r = await consulta(COLUMNAS);
  return faltaColumna(r.error) ? consulta(COLUMNAS_SIN_TIENDA) : r;
}

/**
 * Todos los grupos con sus formatos, ordenados como se leen: material, color,
 * espesor. `soloActivos` quita los formatos dados de baja y los grupos que se
 * quedan sin ninguno: es lo que ve quien cotiza.
 */
export const cargarCatalogoPlanchas = cache(async (soloActivos = false): Promise<GrupoPlancha[]> => {
  const supabase = await clienteServidor();
  const { data, error } = await leerGrupos((columnas) =>
    supabase.from("grupos_plancha").select(columnas).order("material").order("variante").order("detalle").order("espesor_mm"),
  );
  if (error) throw new Error(`No se pudo leer el catálogo de planchas: ${error.message}`);

  const grupos = ((data ?? []) as unknown as FilaGrupo[]).map(deGrupo);
  if (!soloActivos) return grupos;
  return grupos
    .map((g) => ({ ...g, formatos: g.formatos.filter((f) => f.activo) }))
    .filter((g) => g.formatos.length > 0);
});

export async function cargarGrupoPlancha(id: string): Promise<GrupoPlancha | null> {
  const supabase = await clienteServidor();
  const { data, error } = await leerGrupos((columnas) => supabase.from("grupos_plancha").select(columnas).eq("id", id).maybeSingle());
  if (error) throw new Error(`No se pudo leer el grupo de planchas: ${error.message}`);
  return data ? deGrupo(data as unknown as FilaGrupo) : null;
}

/* ── Un corte, calculado por el servidor ───────────────────────────────────── */

/** La línea de corte lista para `crear_cotizacion`, en las columnas de la tabla. */
export interface FilaDeCorte {
  tipo: "corte";
  odoo_product_id: number;
  producto_nombre: string;
  producto_codigo: string | null;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  importe: number;
  corte: CorteGuardado;
}

const redondear2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Lo que cuesta cada formato de un grupo según Odoo, por su código. Del índice
 * en memoria si ya está cargado: es lo que deja calcular mientras se escribe.
 */
export async function preciosDeGrupo(grupo: GrupoPlancha) {
  const productos = await productosPorCodigo(grupo.formatos.map((f) => f.codigo));
  return new Map(
    grupo.formatos
      .filter((f) => productos.has(f.codigo))
      .map((f) => {
        const p = productos.get(f.codigo)!;
        return [f.codigo, { productoId: p.id, precio: p.precio, nombre: p.nombre }];
      }),
  );
}

/**
 * Rehace el cálculo de un corte que llega del navegador. De allá vienen el
 * material, las piezas y el formato elegido; el precio de la plancha lo dice
 * Odoo y el del corte la configuración, leídos aquí.
 *
 * Si el total no coincide con el que vio quien cotiza —cambió un precio
 * mientras armaba el pedido—, no se guarda: se le pide que lo revise.
 */
export async function prepararCorte(
  linea: NuevaLineaCorte,
): Promise<{ ok: true; fila: FilaDeCorte } | { ok: false; error: string }> {
  const fallo = (error: string) => ({ ok: false as const, error });

  const [grupo, config] = await Promise.all([cargarGrupoPlancha(linea.grupoId), cargarConfigCortes()]);
  if (!grupo) return fallo("Ese material ya no está en el catálogo de planchas. Vuelve a elegirlo.");

  const formato = grupo.formatos.find((f) => f.codigo === linea.formatoCodigo && f.activo);
  if (!formato) return fallo(`El formato ${linea.formatoCodigo} ya no está disponible para ese material.`);
  if (linea.formatosPermitidos?.length && !linea.formatosPermitidos.includes(formato.codigo)) {
    return fallo(`El formato ${formato.codigo} no está entre los formatos marcados para este corte.`);
  }

  const codigoServicio = config.servicios[linea.modalidad];
  const productos = await productosPorCodigo([formato.codigo, codigoServicio]);
  const plancha = productos.get(formato.codigo);
  if (!plancha) return fallo(`La plancha ${formato.codigo} no existe en Odoo. Revisa el código en Configuración.`);
  const servicio = productos.get(codigoServicio);
  if (!servicio) {
    return fallo(`El servicio de corte ${codigoServicio} no existe en Odoo. Revisa el código en Configuración.`);
  }

  // El acomodo usa primero los sobrantes del almacén donde se corta. El precio no cambia.
  const lugar = lugarDeCorte(linea);
  const almacen = almacenDeLugar(await cargarAlmacenes(), lugar);
  const delAlmacen = grupo.sobrantesActivo && almacen ? contenedoresDe(await sobrantesDisponibles(grupo.id, almacen.id)) : [];
  // Una pieza con forma se rehace aquí: su caja, su contorno y sus inicios salen de la figura, no del navegador.
  const piezas: PiezaPedida[] = [];
  for (const [i, p] of linea.piezas.entries()) {
    if (!p.forma) {
      piezas.push(p);
      continue;
    }
    if (linea.modalidad !== "laser" && !esRectanguloSimple(p.forma)) {
      return fallo("Las piezas que no son rectángulos solo se cortan con láser.");
    }
    const problema = problemaForma(p.forma, grupo.espesorMm);
    if (problema) return fallo(`Pieza ${i + 1}: ${problema}`);
    piezas.push(piezaDeForma(p.forma, p.cantidad));
  }
  const eleccion = linea.eleccion ?? null;
  // Las piezas movidas a mano valen solo sobre planchas nuevas del formato elegido.
  const fijas = linea.fijas?.piezas.length ? linea.fijas : null;
  if (fijas && (eleccion?.tipo !== "formato" || eleccion.codigo !== formato.codigo || fijas.formato !== formato.codigo || linea.mezclaDesde)) {
    return fallo("Las piezas movidas a mano solo valen con un formato de plancha elegido. Abre el corte de nuevo.");
  }
  const entrada = {
    piezas,
    espesorMm: grupo.espesorMm,
    modalidad: linea.modalidad,
    rotable: grupo.rotable,
    ...(fijas ? { fijas } : {}),
  };
  const formatoCorte = { codigo: formato.codigo, ancho: formato.anchoCm, alto: formato.largoCm, precio: plancha.precio };
  let calculo: CalculoCorte;
  /** Con una mezcla, el producto de Odoo de cada formato del material. */
  let productosMezcla: Map<string, { productoId: number; nombre: string }> | null = null;
  if (linea.mezclaDesde) {
    // La sugerencia mezcla formatos: se rehace igual que en la pantalla, desde
    // el mismo formato y con todos los del material que Odoo vende.
    if (eleccion) return fallo("Una mezcla de formatos es una sugerencia: no va con una plancha elegida a mano.");
    const precios = await preciosDeGrupo(grupo);
    // Solo los formatos que quien cotiza dejó usar, igual que en la pantalla.
    const permitidos = linea.formatosPermitidos?.length ? new Set(linea.formatosPermitidos) : null;
    const todos = grupo.formatos
      .filter((f) => f.activo && precios.has(f.codigo) && (!permitidos || permitidos.has(f.codigo)))
      .map((f) => ({ codigo: f.codigo, ancho: f.anchoCm, alto: f.largoCm, precio: precios.get(f.codigo)!.precio }));
    const base = todos.find((f) => f.codigo === linea.mezclaDesde);
    if (!base) return fallo(`El formato ${linea.mezclaDesde} ya no está disponible para ese material.`);
    const mezcla = calcularMezcla(entrada, base, todos, config);
    if (!mezcla) {
      return fallo("La combinación de formatos ya no sale igual (cambió un precio o el catálogo). Abre el corte de nuevo.");
    }
    calculo = mezcla;
    productosMezcla = precios;
  } else if (eleccion?.tipo === "formato") {
    // Elegido a mano: solo planchas nuevas de ese formato.
    calculo = calcularCorte(entrada, formatoCorte, config);
  } else if (eleccion?.tipo === "sobrante") {
    const sobrante = delAlmacen.find((s) => s.id === eleccion.codigo);
    if (!sobrante) {
      return fallo(`El sobrante ${eleccion.codigo} ya no está disponible. Abre el corte y elige otra plancha.`);
    }
    calculo = calcularConSobrante(entrada, formatoCorte, config, sobrante);
  } else {
    calculo = calcularCorte(entrada, formatoCorte, config, delAlmacen);
  }
  if (calculo.problema) return fallo(calculo.problema);
  if (Math.abs(calculo.total - linea.totalMostrado) > 0.01) {
    return fallo(
      `El precio del corte cambió mientras lo armabas (ahora es S/ ${calculo.total.toFixed(2)}). ` +
        "Ábrelo de nuevo para revisarlo.",
    );
  }

  // El precio a mano: sube sin tope, baja hasta el descuento máximo de la configuración.
  if (linea.precioFinal != null) {
    const minimo = precioMinimoCorte(calculo.total, config.cobro.descuentoMaxPct);
    if (linea.precioFinal < minimo - 0.001) {
      return fallo(
        `El precio del corte no puede ser menor que S/ ${minimo.toFixed(2)} ` +
          `(${config.cobro.descuentoMaxPct} % menos que el calculado).`,
      );
    }
    calculo = conPrecioFinal(calculo, linea.precioFinal);
  }

  const corte = guardarCorte(
    {
      grupoId: grupo.id,
      material: grupo.material,
      color: colorDe(grupo),
      espesorMm: grupo.espesorMm,
      modalidad: linea.modalidad,
      lugar,
      rotable: grupo.rotable,
      piezas,
      servicio: { productoId: servicio.id, codigo: codigoServicio, nombre: servicio.nombre },
      sobrantes: grupo.sobrantesActivo,
      eleccion,
      formatosPermitidos: linea.formatosPermitidos ?? null,
      fijas,
    },
    calculo,
  );

  if (productosMezcla) {
    corte.formatos = (corte.formatos ?? []).map((f) => {
      const p = productosMezcla.get(f.codigo);
      return { ...f, productoId: p?.productoId, nombre: p?.nombre };
    });
  }
  // La línea lleva el producto de la plancha principal (con una mezcla, puede no ser el que se pidió).
  const principal =
    corte.formato.codigo === plancha.codigo
      ? plancha
      : (await productosPorCodigo([corte.formato.codigo])).get(corte.formato.codigo);
  if (!principal) return fallo(`La plancha ${corte.formato.codigo} no existe en Odoo.`);

  return {
    ok: true,
    fila: {
      tipo: "corte",
      odoo_product_id: principal.id,
      producto_nombre: principal.nombre,
      producto_codigo: principal.codigo,
      descripcion: `${tituloCorte(corte)}: ${resumenPiezas(corte.piezas)}`,
      cantidad: corte.planchas.length,
      // Referencial: lo que vale es el importe de la línea.
      precio_unitario: redondear2(corte.montoMaterial / corte.planchas.length),
      importe: corte.total,
      corte,
    },
  };
}
