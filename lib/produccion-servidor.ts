/**
 * La producción de los cortes y los productos terminados, del lado del servidor:
 * crear sus órdenes al confirmar el pedido, guardar los sobrantes que el taller
 * confirma al terminar (y a qué almacén fue cada uno) y cerrar las órdenes con eso.
 *
 * Cada orden trabaja en el almacén donde se produce —el taller, o la tienda para
 * un corte manual que se hace allí— y deja lo producido en el almacén del que
 * sale la venta.
 *
 * Como el stock, lo pide quien mueve el pedido —que puede ser el taller— y pasa
 * por las funciones de ventanilla de la base (`lineas_de_pedido()`,
 * `anotar_produccion()`). Los sobrantes van a su tabla, que escriben los tres
 * roles.
 */

import { almacenDeLugar } from "./almacenes";
import { cargarAlmacenes, odooDeAlmacenId, odooDeLugar } from "./almacenes-servidor";
import { cargarConfigCortes, cargarGrupoPlancha } from "./cortes-servidor";
import { calcularCorte, desperdicioFisicoPct } from "./cortes/calcular";
import type { GrupoPlancha } from "./cortes/catalogo";
import {
  guardarCorte,
  guardarPlanchas,
  lugarDeCorte,
  planchasNuevas,
  sobrantesUsados,
  type CorteGuardado,
  type LugarCorte,
} from "./cortes/guardado";
import type { Json } from "./supabase-tipos";
import { mensajeDeError } from "./errores";
import { leerAlmacen } from "./odoo/almacenes";
import {
  cancelarProduccion,
  cerrarFabricacion,
  cerrarProduccion,
  crearFabricacion,
  crearProduccion,
  type DondeProducir,
  type SobranteReal,
  type SobrantesConsumidos,
} from "./odoo/produccion";
import { materialesADescontar, type TerminadoGuardado } from "./terminados/guardado";
import { almacenDeVenta, origenDe } from "./odoo/pedidos-venta";
import { crearLoteSobrante, productoSobrante } from "./odoo/sobrantes";
import type { PiezaDeEntrega } from "./odoo/entregas";
import { ErrorOdoo } from "./odoo/rpc";
import { planchasPorFormatoDe, type LineaDePedido } from "./pedido-lineas";
import {
  areaPiezasM2,
  contenedoresDe,
  esEstandar,
  materialOdoo,
  normalizarMedidas,
  notaDeLote,
  sobrantesDeCorte,
} from "./sobrantes";
import { sobrantesDisponibles } from "./sobrantes-servidor";
import { clienteServidor } from "./supabase-servidor";

type Resultado = { ok: true } | { ok: false; error: string };

const mensaje = (e: unknown, contexto: string) => {
  if (e instanceof ErrorOdoo) return e.message;
  console.error(`[produccion] ${contexto}`, e);
  return "Algo falló al hablar con Odoo.";
};

/** Si la línea es un corte con el piloto encendido (al cotizarse). */
export const conPiloto = (l: { corte: CorteGuardado | null }) => !!l.corte?.sobrantes;


/** Los lotes de Odoo de los sobrantes del almacén que usa un corte. */
async function lotesConsumidos(corte: Pick<CorteGuardado, "planchas">): Promise<number[]> {
  const codigos = sobrantesUsados(corte);
  if (codigos.length === 0) return [];
  const supabase = await clienteServidor();
  const { data, error } = await supabase.from("sobrantes").select("codigo, odoo_lot_id").in("codigo", codigos);
  if (error) throw new Error(`No se pudieron leer los sobrantes del corte: ${error.message}`);
  const sinLote = codigos.filter((c) => !data?.find((f) => f.codigo === c)?.odoo_lot_id);
  if (sinLote.length) throw new ErrorOdoo(`Los sobrantes ${sinLote.join(", ")} no tienen lote en Odoo.`);
  return codigos.map((c) => data!.find((f) => f.codigo === c)!.odoo_lot_id!);
}

async function retazoMinimo(): Promise<number> {
  const supabase = await clienteServidor();
  const { data } = await supabase.rpc("retazo_minimo");
  return Number(data ?? 30);
}

/**
 * Dónde trabaja la orden de una línea: consume del almacén donde se produce y
 * deja lo producido en el de la venta. Sin venta (no debería pasar), todo queda
 * donde se produce.
 */
async function dondeProducir(lugar: LugarCorte, orderId: number | null): Promise<DondeProducir> {
  const origen = await odooDeLugar(lugar);
  const warehouse = orderId ? await almacenDeVenta(orderId) : null;
  const destino = warehouse ? (await leerAlmacen(warehouse)).ubicacionId : origen.ubicacionId;
  return { ubicacionOrigen: origen.ubicacionId, ubicacionDestino: destino, tipoOperacion: origen.fabricacionId };
}

/**
 * Crea la orden de fabricación de un corte, si todavía no la tiene, y la anota
 * en su línea. El origen la identifica: repetir no duplica.
 */
async function asegurarProduccion(
  cotizacionId: string,
  orderId: number | null,
  l: { posicion: number; productoId: number; corte: CorteGuardado | null; produccionId: number | null },
): Promise<number> {
  // Si el corte mezcla formatos, cada formato con su plancha; el de la línea es el principal.
  const porFormato = planchasPorFormatoDe({ ...l, planchasUsadasPorFormato: null });
  if (l.produccionId) return l.produccionId;
  const corte = l.corte!;
  const grupo = await cargarGrupoPlancha(corte.grupoId);
  const material = grupo ? materialOdoo(grupo) : null;
  if (!material) throw new ErrorOdoo("El material del corte ya no tiene planchas en el catálogo.");

  const retazo = await retazoMinimo();
  const mo = await crearProduccion({
    origen: `${origenDe(cotizacionId)} #${l.posicion}`,
    material,
    areaM2: areaPiezasM2(corte.piezas),
    planchaId: l.productoId,
    planchas: porFormato
      ? (porFormato.find((f) => f.productoId === l.productoId)?.calculadas ?? 0)
      : planchasNuevas(corte),
    ...(porFormato && {
      otrasPlanchas: porFormato
        .filter((f) => f.productoId !== l.productoId)
        .map((f) => ({ productoId: f.productoId, cantidad: f.calculadas })),
    }),
    sobrantesPrevistos: sobrantesDeCorte(corte, retazo).map((s) => ({ areaM2: (s.largo * s.ancho) / 10000 })),
    consumidos: await lotesConsumidos(corte),
    donde: await dondeProducir(lugarDeCorte(corte), orderId),
  });

  const supabase = await clienteServidor();
  const { error } = await supabase.rpc("anotar_produccion", {
    p_cotizacion: cotizacionId,
    p_posicion: l.posicion,
    p_id: mo.id,
    p_nombre: mo.nombre,
  });
  if (error) throw new Error(`Se creó ${mo.nombre} en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(error)}`);
  return mo.id;
}

/* ── La reserva ────────────────────────────────────────────────────────────── */

/**
 * Al registrar el pedido, el acomodo de cada corte con piloto se rehace con los
 * sobrantes disponibles en ese momento —los que vio quien cotizó pueden ya no
 * estar— y esos quedan reservados para el pedido, en la misma transacción que
 * guarda el acomodo. Si otro pedido se lleva uno a la vez, se rehace sin él.
 *
 * El precio no cambia: es el de la cotización, salga de donde salga el material.
 */
export async function reservarSobrantes(
  cotizacionId: string,
  lineas: { posicion: number; corte: CorteGuardado | null; terminado?: TerminadoGuardado | null }[],
  conservarCortes = false,
): Promise<Resultado> {
  const supabase = await clienteServidor();
  const config = await cargarConfigCortes();
  const almacenes = await cargarAlmacenes();

  for (const l of lineas.filter(conPiloto)) {
    const corte = l.corte!;
    if (conservarCortes) {
      const codigos = sobrantesUsados(corte);
      if (!codigos.length) continue;
      const { error } = await supabase.rpc("reservar_sobrantes_de_corte", {
        p_cotizacion: cotizacionId, p_posicion: l.posicion,
        p_corte: corte as unknown as Json, p_codigos: codigos,
      });
      if (error) return { ok: false, error: `No se reservaron los sobrantes de la nota: ${mensajeDeError(error)}` };
      continue;
    }
    // Un corte que mezcla formatos sale solo de planchas nuevas: su acomodo se
    // queda como se cotizó y no reserva sobrantes.
    if ((corte.formatos?.length ?? 0) > 1) continue;
    const grupo = await cargarGrupoPlancha(corte.grupoId);
    if (!grupo) continue;
    // Solo los sobrantes del almacén donde se corta.
    const almacen = almacenDeLugar(almacenes, lugarDeCorte(corte));

    const eleccion = corte.eleccion ?? null;
    for (let intento = 0; intento < 4; intento++) {
      // El último intento, sin sobrantes: planchas nuevas, que siempre se pueden.
      // Con un formato elegido a mano no se usan sobrantes; con un sobrante
      // elegido, solo ese (si otro pedido se lo llevó, lo que haya).
      let disponibles =
        intento < 3 && almacen && eleccion?.tipo !== "formato"
          ? contenedoresDe(await sobrantesDisponibles(grupo.id, almacen.id))
          : [];
      if (eleccion?.tipo === "sobrante") {
        const ese = disponibles.filter((s) => s.id === eleccion.codigo);
        if (ese.length) disponibles = ese;
      }
      const calculo = calcularCorte(
        { piezas: corte.piezas, espesorMm: corte.espesorMm, modalidad: corte.modalidad, rotable: corte.rotable },
        corte.formato,
        config,
        disponibles,
      );
      const nuevo: CorteGuardado = {
        ...corte,
        planchas: guardarCorte({ ...corte }, { ...calculo, formato: corte.formato }).planchas,
      };
      const codigos = sobrantesUsados(nuevo);

      const { error } = await supabase.rpc("reservar_sobrantes_de_corte", {
        p_cotizacion: cotizacionId,
        p_posicion: l.posicion,
        p_corte: nuevo as unknown as Json,
        p_codigos: codigos,
      });
      if (!error) break;
      if (!error.message.includes("SOBRANTE_OCUPADO")) {
        return { ok: false, error: `No se reservaron los sobrantes: ${mensajeDeError(error)}` };
      }
      // Otro pedido se llevó alguno a la vez: se vuelve a leer lo disponible.
    }
  }

  const avisos: string[] = [];
  for (const l of lineas) {
    const t = l.terminado;
    if (!t?.corte || sobrantesUsados(t.corte).length === 0) continue;
    const codigos = sobrantesUsados(t.corte);
    const reservar = (ficha: TerminadoGuardado, cuales: string[]) =>
      supabase.rpc("reservar_sobrantes_de_terminado", {
        p_cotizacion: cotizacionId,
        p_posicion: l.posicion,
        p_terminado: ficha as unknown as Json,
        p_codigos: cuales,
      });
    const { error } = await reservar(t, codigos);
    if (!error) continue;
    if (!error.message.includes("SOBRANTE_OCUPADO")) {
      return { ok: false, error: `No se reservó el sobrante de ${t.nombre}: ${mensajeDeError(error)}` };
    }
    // Otro pedido se lo llevó: el producto sale de planchas nuevas, al mismo precio.
    const calculo = calcularCorte(
      { piezas: t.corte.piezas, espesorMm: t.material?.espesorMm ?? 0, modalidad: "laser", rotable: t.corte.rotable },
      t.corte.formato,
      config,
    );
    const sinSobrante: TerminadoGuardado = {
      ...t,
      corte: {
        ...t.corte,
        planchas: guardarPlanchas(calculo.planchas),
        desperdicioPct: Math.round(desperdicioFisicoPct(calculo) * 10) / 10,
        eleccion: null,
      },
    };
    const otra = await reservar(sinSobrante, []);
    if (otra.error) return { ok: false, error: `No se guardó ${t.nombre}: ${mensajeDeError(otra.error)}` };
    avisos.push(`${codigos.join(", ")} ya no estaba libre: ${t.nombre} se hará con planchas nuevas`);
  }
  return avisos.length ? { ok: false, error: `${avisos.join(". ")}.` } : { ok: true };
}

export interface SobranteConfirmado {
  largo: number;
  ancho: number;
  ubicacion: string | null;
  /** A qué almacén se fue. */
  almacenId: string;
  /** En un producto terminado, de qué material es. En un corte, el del corte. */
  grupoId?: string | null;
}

/**
 * Guarda los sobrantes que el taller dice que quedaron de una línea, antes de ir
 * a Odoo, para que no se pierda lo medido. Los de un intento anterior que no
 * llegaron a Odoo se dan de baja y se reemplazan.
 */
async function guardarSobrantesDeLinea(
  codigoPedido: string,
  posicion: number,
  origen: "corte" | "terminado",
  piezas: (SobranteConfirmado & { grupo: GrupoPlancha })[],
): Promise<Resultado> {
  const supabase = await clienteServidor();
  const [retazo, pedido, almacenes] = await Promise.all([
    retazoMinimo(),
    supabase.from("pedidos").select("id").eq("codigo", codigoPedido).maybeSingle(),
    cargarAlmacenes(),
  ]);
  if (!pedido.data) return { ok: false, error: "Ese pedido no existe." };

  for (const p of piezas) {
    const m = normalizarMedidas(p.largo, p.ancho);
    if (m.ancho < retazo) {
      return { ok: false, error: `Un sobrante de ${m.largo}×${m.ancho} es retazo (lado menor de ${retazo} cm): quítalo.` };
    }
    if (!almacenes.some((a) => a.id === p.almacenId && a.activo)) {
      return { ok: false, error: "Uno de los almacenes elegidos ya no está activo. Vuelve a elegirlo." };
    }
  }

  const { error: alLimpiar } = await supabase
    .from("sobrantes")
    .update({ estado: "baja" })
    .eq("pedido_id", pedido.data.id)
    .eq("linea_posicion", posicion)
    .eq("origen", origen)
    .neq("sincronizacion", "sincronizada");
  if (alLimpiar) return { ok: false, error: mensajeDeError(alLimpiar) };

  if (piezas.length === 0) return { ok: true };
  const { error } = await supabase.from("sobrantes").insert(
    piezas.map((p) => {
      const m = normalizarMedidas(p.largo, p.ancho);
      return {
        grupo_id: p.grupo.id,
        largo_cm: m.largo,
        ancho_cm: m.ancho,
        almacen_id: p.almacenId,
        ubicacion: p.ubicacion,
        estandar: esEstandar(m, p.grupo.formatos),
        origen,
        pedido_id: pedido.data!.id,
        linea_posicion: posicion,
      };
    }),
  );
  return error ? { ok: false, error: mensajeDeError(error) } : { ok: true };
}

/** Los sobrantes que el taller dice que guardó de un corte, al pasar a Listo. */
export async function guardarSobrantesDeCorte(
  codigoPedido: string,
  linea: LineaDePedido,
  piezas: SobranteConfirmado[],
): Promise<Resultado> {
  const corte = linea.corte;
  if (!corte || !conPiloto(linea)) return { ok: false, error: "Esa línea no es un corte con sobrantes." };
  const grupo = await cargarGrupoPlancha(corte.grupoId);
  if (!grupo) return { ok: false, error: "El material del corte ya no está en el catálogo." };
  return guardarSobrantesDeLinea(codigoPedido, linea.posicion, "corte", piezas.map((p) => ({ ...p, grupo })));
}

/** Los pedazos de plancha que quedaron de un producto terminado, al pasar a Listo. */
export async function guardarSobrantesDeTerminado(
  codigoPedido: string,
  linea: LineaDePedido,
  piezas: SobranteConfirmado[],
): Promise<Resultado> {
  if (!linea.terminado) return { ok: false, error: "Esa línea no es un producto terminado." };
  const conGrupo: (SobranteConfirmado & { grupo: GrupoPlancha })[] = [];
  for (const p of piezas) {
    const grupo = p.grupoId ? await cargarGrupoPlancha(p.grupoId) : null;
    if (!grupo) return { ok: false, error: "Elige el material de cada sobrante del producto terminado." };
    conGrupo.push({ ...p, grupo });
  }
  return guardarSobrantesDeLinea(codigoPedido, linea.posicion, "terminado", conGrupo);
}

/**
 * Los sobrantes guardados de una línea, como los lleva la orden de fabricación:
 * con su material y la ubicación de Odoo de su almacén.
 */
async function sobrantesParaOdoo(
  pedidoId: string,
  posicion: number,
  origen: "corte" | "terminado",
): Promise<{ filas: { id: string; codigo: string }[]; reales: SobranteReal[] }> {
  const supabase = await clienteServidor();
  const { data: filas, error } = await supabase
    .from("sobrantes")
    .select("id, codigo, grupo_id, largo_cm, ancho_cm, ubicacion, almacen_id")
    .eq("pedido_id", pedidoId)
    .eq("linea_posicion", posicion)
    .eq("origen", origen)
    .neq("estado", "baja");
  if (error) throw new Error(mensajeDeError(error));

  const reales: SobranteReal[] = [];
  for (const f of filas ?? []) {
    const grupo = await cargarGrupoPlancha(f.grupo_id);
    const material = grupo ? materialOdoo(grupo) : null;
    if (!material) throw new ErrorOdoo(`El material del sobrante ${f.codigo} ya no tiene planchas en el catálogo.`);
    reales.push({
      nombre: f.codigo,
      largo: Number(f.largo_cm),
      ancho: Number(f.ancho_cm),
      nota: notaDeLote({ ubicacion: f.ubicacion }),
      ubicacionId: (await odooDeAlmacenId(f.almacen_id)).ubicacionId,
      material,
    });
  }
  return { filas: filas ?? [], reales };
}

/** Anota en la tabla el lote de Odoo de cada sobrante que entró por una orden. */
async function anotarLotes(filas: { id: string; codigo: string }[], lotes: Map<string, number>) {
  const supabase = await clienteServidor();
  for (const f of filas) {
    await supabase
      .from("sobrantes")
      .update({ odoo_lot_id: lotes.get(f.codigo) ?? null, sincronizacion: "sincronizada", error_sincronizacion: null })
      .eq("id", f.id);
  }
}

/**
 * Lleva a Odoo lo que dejaron los cortes con piloto de un pedido terminado: un
 * lote por cada sobrante que el taller guardó. Se puede repetir: lo ya cerrado
 * no se toca, y un lote que ya existe se reutiliza.
 *
 * Los cortes ya no se fabrican: la venta lleva las planchas y las piezas del
 * almacén que usa, y la entrega las descuenta. Solo los cortes que ya tenían
 * orden de fabricación (cotizados antes de este cambio) la cierran como antes:
 * consume las planchas usadas y crea los lotes de los sobrantes.
 */
export async function cerrarCortesDePedido(
  codigoPedido: string,
  cotizacionId: string,
  orderId: number | null,
  lineas: LineaDePedido[],
): Promise<Resultado> {
  const pendientes = lineas.filter((l) => conPiloto(l) && !l.produccionCerrada);
  if (pendientes.length === 0) return { ok: true };

  const supabase = await clienteServidor();
  const { data: pedido } = await supabase.from("pedidos").select("id").eq("codigo", codigoPedido).maybeSingle();
  if (!pedido) return { ok: false, error: "Ese pedido no existe." };

  for (const l of pendientes) {
    if (!l.produccionId) {
      try {
        const { filas, reales } = await sobrantesParaOdoo(pedido.id, l.posicion, "corte");
        const lotes = new Map<string, number>();
        for (const r of reales) {
          lotes.set(
            r.nombre,
            await crearLoteSobrante({
              material: r.material!,
              nombre: r.nombre,
              largo: r.largo,
              ancho: r.ancho,
              nota: r.nota,
              ubicacionId: r.ubicacionId,
            }),
          );
        }
        await anotarLotes(filas, lotes);
        // Las piezas del almacén que usó el corte salen con la entrega de la venta.
        await supabase.rpc("soltar_sobrantes_de_pedido", {
          p_codigo: codigoPedido,
          p_consumir: true,
          p_posicion: l.posicion,
        });
        const { error: alAnotar } = await supabase.rpc("anotar_produccion", {
          p_cotizacion: cotizacionId,
          p_posicion: l.posicion,
          p_cerrada: true,
        });
        if (alAnotar) return { ok: false, error: `Los sobrantes entraron a Odoo, pero no se pudo anotar aquí: ${mensajeDeError(alAnotar)}` };
      } catch (e) {
        return { ok: false, error: `No entraron a Odoo los sobrantes del corte: ${mensaje(e, "sobrantes")}` };
      }
      continue;
    }
    try {
      const moId = await asegurarProduccion(cotizacionId, orderId, l);
      const grupo = await cargarGrupoPlancha(l.corte!.grupoId);
      const material = grupo ? materialOdoo(grupo) : null;
      if (!material) throw new ErrorOdoo("El material del corte ya no tiene planchas en el catálogo.");

      const { filas, reales } = await sobrantesParaOdoo(pedido.id, l.posicion, "corte");
      const porFormato = planchasPorFormatoDe(l);
      const lotes = await cerrarProduccion(moId, {
        material,
        consumidos: await lotesConsumidos(l.corte!),
        planchas: l.planchasUsadas ?? planchasNuevas(l.corte!),
        // Si mezcla formatos, lo usado de cada uno va a su producto.
        ...(porFormato && { planchasPorProducto: Object.fromEntries(porFormato.map((f) => [f.productoId, f.usadas])) }),
        sobrantes: reales,
      });
      await anotarLotes(filas, lotes);
      // Los sobrantes del almacén que usó el corte ya no están.
      await supabase.rpc("soltar_sobrantes_de_pedido", {
        p_codigo: codigoPedido,
        p_consumir: true,
        p_posicion: l.posicion,
      });
      const { error: alAnotar } = await supabase.rpc("anotar_produccion", {
        p_cotizacion: cotizacionId,
        p_posicion: l.posicion,
        p_cerrada: true,
      });
      if (alAnotar) return { ok: false, error: `La orden se cerró en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(alAnotar)}` };
    } catch (e) {
      return { ok: false, error: `No se cerró la orden de fabricación: ${mensaje(e, "cerrar")}` };
    }
  }
  return { ok: true };
}

/**
 * Las piezas del almacén (sobrantes) que venden los cortes de un pedido, con su
 * producto y su lote en Odoo: salen con la entrega de la venta. Los cortes con
 * orden de fabricación (los de antes) las consumen en la orden, no aquí.
 */
export async function piezasDeEntrega(lineas: LineaDePedido[]): Promise<PiezaDeEntrega[]> {
  const salida: PiezaDeEntrega[] = [];
  for (const l of lineas) {
    if (!l.corte || l.produccionId || sobrantesUsados(l.corte).length === 0) continue;
    const grupo = await cargarGrupoPlancha(l.corte.grupoId);
    const material = grupo ? materialOdoo(grupo) : null;
    if (!material) throw new ErrorOdoo("El material del corte ya no tiene planchas en el catálogo.");
    const productoId = await productoSobrante(material);
    for (const loteId of await lotesConsumidos(l.corte)) salida.push({ productoId, loteId });
  }
  return salida;
}

/** Cancela las órdenes abiertas de un pedido anulado: las planchas que reservaban quedan libres. */
export async function cancelarCortesDePedido(lineas: LineaDePedido[]): Promise<Resultado> {
  for (const l of lineas.filter((x) => conPiloto(x) && x.produccionId && !x.produccionCerrada)) {
    try {
      await cancelarProduccion(l.produccionId!);
    } catch (e) {
      return { ok: false, error: mensaje(e, "cancelar") };
    }
  }
  return { ok: true };
}

/* ── Productos terminados ──────────────────────────────────────────────────── */

type LineaTerminado = {
  posicion: number;
  productoId: number;
  cantidad: number;
  terminado: TerminadoGuardado | null;
  produccionId?: number | null;
};

/** Los sobrantes del almacén que eligió un producto terminado, con sus lotes. `null`: ninguno. */
async function sobrantesDeTerminado(t: TerminadoGuardado): Promise<SobrantesConsumidos | null> {
  if (!t.corte || sobrantesUsados(t.corte).length === 0 || !t.material) return null;
  const grupo = await cargarGrupoPlancha(t.material.grupoId);
  const material = grupo ? materialOdoo(grupo) : null;
  if (!material) throw new ErrorOdoo("El material del producto terminado ya no tiene planchas en el catálogo.");
  return { material, lotes: await lotesConsumidos(t.corte) };
}

/**
 * La orden de fabricación de un producto terminado, si todavía no la tiene. Nace
 * con los materiales estimados: al confirmarse, Odoo los reserva.
 */
async function asegurarFabricacion(cotizacionId: string, orderId: number | null, l: LineaTerminado): Promise<number> {
  if (l.produccionId) return l.produccionId;
  const mo = await crearFabricacion({
    origen: `${origenDe(cotizacionId)} #${l.posicion}`,
    productoId: l.productoId,
    cantidad: l.cantidad,
    componentes: materialesADescontar(l.terminado!, null),
    sobrantes: (await sobrantesDeTerminado(l.terminado!)) ?? undefined,
    // Los productos terminados se fabrican siempre en el taller.
    donde: await dondeProducir("taller", orderId),
  });

  const supabase = await clienteServidor();
  const { error } = await supabase.rpc("anotar_produccion", {
    p_cotizacion: cotizacionId,
    p_posicion: l.posicion,
    p_id: mo.id,
    p_nombre: mo.nombre,
  });
  if (error) throw new Error(`Se creó ${mo.nombre} en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(error)}`);
  return mo.id;
}

/**
 * Las órdenes de los productos terminados que pidieron reservar su material.
 * Corre después de confirmar la venta. Los que no lo pidieron no tienen orden
 * hasta que el pedido se termina.
 */
export async function reservarTerminados(
  cotizacionId: string,
  orderId: number,
  lineas: LineaTerminado[],
): Promise<Resultado> {
  for (const l of lineas.filter((x) => x.terminado?.reservar)) {
    try {
      await asegurarFabricacion(cotizacionId, orderId, l);
    } catch (e) {
      return { ok: false, error: `No se reservó el material de ${l.terminado!.nombre}: ${mensaje(e, "reservar terminado")}` };
    }
  }
  return { ok: true };
}

/**
 * Cierra en Odoo las órdenes de los productos terminados de un pedido que pasó
 * a Listo: consume lo que logística anotó que se usó (o, si no anotó, lo
 * estimado), devuelve como sobrantes los pedazos de plancha que quedaron, cada
 * uno a su almacén, y deja el producto terminado en el almacén de la venta, de
 * donde lo saca la entrega. Se puede repetir: lo ya cerrado no se toca.
 */
export async function cerrarTerminadosDePedido(
  codigoPedido: string,
  cotizacionId: string,
  orderId: number | null,
  lineas: LineaDePedido[],
): Promise<Resultado> {
  const pendientes = lineas.filter((x) => x.terminado && !x.produccionCerrada);
  if (pendientes.length === 0) return { ok: true };
  const supabase = await clienteServidor();
  const { data: pedido } = await supabase.from("pedidos").select("id").eq("codigo", codigoPedido).maybeSingle();
  if (!pedido) return { ok: false, error: "Ese pedido no existe." };

  for (const l of pendientes) {
    try {
      const moId = await asegurarFabricacion(cotizacionId, orderId, l);
      const { filas, reales } = await sobrantesParaOdoo(pedido.id, l.posicion, "terminado");
      const consumidos = await sobrantesDeTerminado(l.terminado!);
      const lotes = await cerrarFabricacion(
        moId,
        materialesADescontar(l.terminado!, l.materialesUsados),
        reales,
        consumidos,
      );
      await anotarLotes(filas, lotes);
      // El sobrante del almacén que usó ya no está.
      if (consumidos) {
        await supabase.rpc("soltar_sobrantes_de_pedido", {
          p_codigo: codigoPedido,
          p_consumir: true,
          p_posicion: l.posicion,
        });
      }

      const { error } = await supabase.rpc("anotar_produccion", {
        p_cotizacion: cotizacionId,
        p_posicion: l.posicion,
        p_cerrada: true,
      });
      if (error) return { ok: false, error: `La orden se cerró en Odoo, pero no se pudo anotar aquí: ${mensajeDeError(error)}` };
    } catch (e) {
      return { ok: false, error: `No se fabricó ${l.terminado!.nombre} en Odoo: ${mensaje(e, "cerrar terminado")}` };
    }
  }
  return { ok: true };
}

/** Cancela las órdenes abiertas de los productos terminados de un pedido anulado: suelta lo reservado. */
export async function cancelarTerminadosDePedido(lineas: LineaDePedido[]): Promise<Resultado> {
  for (const l of lineas.filter((x) => x.terminado && x.produccionId && !x.produccionCerrada)) {
    try {
      await cancelarProduccion(l.produccionId!);
    } catch (e) {
      return { ok: false, error: mensaje(e, "cancelar terminado") };
    }
  }
  return { ok: true };
}
