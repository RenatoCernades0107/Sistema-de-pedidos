/**
 * Guardar una cotización nueva: lo que comparten `crearCotizacion` y
 * `registrarPedido`, porque detrás de cada pedido hay una cotización.
 *
 * Aquí solo se guarda en la base. Ir a Odoo es el paso siguiente
 * (`sincronizarConOdoo`), y lo da quien llama: primero se guarda y después se va
 * a Odoo, para que un Odoo caído no le haga perder a nadie lo tecleado.
 */

import { prepararCorte } from "./cortes-servidor";
import { prepararTerminado } from "./terminados-servidor";
import { mensajeDeError } from "./errores";
import { formaPagoDe, type EdicionCotizacion, type NuevaCotizacion } from "./esquemas";
import { productosPorId } from "./odoo/catalogos";
import { contactosDeEmpresa, leerCliente } from "./odoo/clientes";
import { ErrorOdoo } from "./odoo/rpc";
import type { ClienteOdoo, ContactoOdoo } from "./odoo/tipos";
import { clienteServidor } from "./supabase-servidor";
import type { Json } from "./supabase-tipos";

export const mensajeOdoo = (e: unknown) =>
  e instanceof ErrorOdoo ? e.message : "No se pudo hablar con Odoo. Intenta de nuevo.";

export type CotizacionRegistrada =
  | { ok: true; id: string; cliente: ClienteOdoo }
  | { ok: false; error: string };

/**
 * Lo que va a la base: el cliente y el contacto como los tiene Odoo ahora, y las
 * líneas ya armadas (las nuevas, completas; las que se conservan, solo su posición).
 */
export type CotizacionPreparada =
  | {
      ok: true;
      cliente: ClienteOdoo;
      contacto: ContactoOdoo | null;
      lineas: object[];
    }
  | { ok: false; error: string };

/**
 * Del navegador llegan referencias: ids de Odoo, cantidades, precios y, de un
 * corte, el material y las piezas. El nombre del cliente y de cada producto, y
 * todo el cálculo de cada corte, se vuelven a leer o a hacer aquí.
 *
 * Lo comparten el alta y la edición de un borrador; solo la edición trae líneas
 * `conservar`, que no se tocan.
 */
export async function prepararCotizacion(
  v: NuevaCotizacion | EdicionCotizacion,
): Promise<CotizacionPreparada> {
  const fallo = (error: string) => ({ ok: false as const, error });

  const deProducto = v.lineas.filter(
    (l) => l.tipo !== "corte" && l.tipo !== "terminado" && l.tipo !== "conservar",
  ) as Extract<(typeof v.lineas)[number], { productoId: number }>[];
  let cliente: ClienteOdoo | null;
  let productos: Awaited<ReturnType<typeof productosPorId>>;
  let contactos: ContactoOdoo[] = [];
  try {
    [cliente, productos, contactos] = await Promise.all([
      leerCliente(v.clienteId),
      productosPorId(deProducto.map((l) => l.productoId)),
      // El contacto se comprueba contra la empresa: del navegador solo llega su id.
      v.contactoId ? contactosDeEmpresa(v.clienteId) : Promise.resolve([]),
    ]);
  } catch (e) {
    return fallo(mensajeOdoo(e));
  }
  if (!cliente) return fallo("Ese cliente ya no existe en Odoo. Búscalo de nuevo.");

  const contacto = v.contactoId ? (contactos.find((c) => c.id === v.contactoId) ?? null) : null;
  if (v.contactoId && !contacto) {
    return fallo("Ese contacto ya no es de la empresa en Odoo. Elige el contacto de nuevo.");
  }

  const lineas: object[] = [];
  for (const l of v.lineas) {
    if (l.tipo === "conservar") {
      lineas.push({ conservar: l.posicion });
      continue;
    }
    if (l.tipo === "corte") {
      // El corte se calcula aquí otra vez: su precio no llega del navegador.
      let corte: Awaited<ReturnType<typeof prepararCorte>>;
      try {
        corte = await prepararCorte(l);
      } catch (e) {
        return fallo(mensajeOdoo(e));
      }
      if (!corte.ok) return fallo(corte.error);
      lineas.push(corte.fila);
      continue;
    }
    if (l.tipo === "terminado") {
      // La ficha se arma aquí: nombres, extras, material estimado y precio sugerido.
      let terminado: Awaited<ReturnType<typeof prepararTerminado>>;
      try {
        terminado = await prepararTerminado(l);
      } catch (e) {
        return fallo(mensajeOdoo(e));
      }
      if (!terminado.ok) return fallo(terminado.error);
      lineas.push(terminado.fila);
      continue;
    }
    const p = productos.get(l.productoId);
    if (!p) return fallo("Uno de los productos ya no existe en Odoo. Quítalo y vuelve a buscarlo.");
    lineas.push({
      tipo: "producto" as const,
      odoo_product_id: p.id,
      producto_nombre: p.nombre,
      producto_codigo: p.codigo,
      descripcion: l.descripcion || null,
      cantidad: l.cantidad,
      precio_unitario: l.precioUnitario,
    });
  }

  return { ok: true, cliente, contacto, lineas };
}

/** Los datos del cliente que se guardan con la cotización (una foto de Odoo). */
const datosDeCliente = (cliente: ClienteOdoo, contacto: ContactoOdoo | null) => ({
  p_odoo_partner_id: cliente.id,
  p_cliente_nombre: cliente.nombre,
  p_cliente_documento: cliente.documento ?? undefined,
  // Se llama a quien atiende; si no tiene teléfono, al de la empresa.
  p_cliente_telefono: contacto?.telefono ?? cliente.telefono ?? undefined,
  p_odoo_contacto_id: contacto?.id,
  p_contacto_nombre: contacto?.nombre,
});

export async function registrarCotizacion(v: NuevaCotizacion): Promise<CotizacionRegistrada> {
  const pago = formaPagoDe(v);
  if (!pago) return { ok: false, error: "Elige el plazo del crédito." };
  const p = await prepararCotizacion(v);
  if (!p.ok) return p;

  const supabase = await clienteServidor();
  const { data: id, error } = await supabase.rpc("crear_cotizacion", {
    p_canal: v.canal,
    ...datosDeCliente(p.cliente, p.contacto),
    p_lineas: p.lineas as unknown as Json,
    p_notas: v.notas ?? undefined,
  });
  if (error || !id) return { ok: false, error: mensajeDeError(error) };

  // Al contado y sin observaciones es lo que pone la base: solo se escribe lo que se salga de ahí.
  const observaciones = v.observaciones || null;
  if (pago.forma_pago === "credito" || observaciones) {
    const { error: errorPago } = await supabase
      .from("cotizaciones")
      .update({ ...(pago.forma_pago === "credito" ? pago : {}), observaciones })
      .eq("id", id);
    if (errorPago) {
      return { ok: false, error: `Se guardó la cotización, pero no la forma de pago ni las observaciones: ${mensajeDeError(errorPago)}` };
    }
  }

  return { ok: true, id, cliente: p.cliente };
}

/**
 * Guarda los cambios de un borrador: cliente, líneas, notas y observaciones, en una sola
 * transacción. La base rechaza la edición si ya no es borrador o tiene pedido.
 */
export async function guardarEdicionCotizacion(
  id: string,
  v: EdicionCotizacion,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const pago = formaPagoDe(v);
  if (!pago) return { ok: false, error: "Elige el plazo del crédito." };
  const p = await prepararCotizacion(v);
  if (!p.ok) return p;

  const supabase = await clienteServidor();
  // Primero la forma de pago y las observaciones: si la base no deja editarlas, no se toca nada más.
  const { error: errorPago } = await supabase
    .from("cotizaciones")
    .update({ ...pago, observaciones: v.observaciones || null })
    .eq("id", id);
  if (errorPago) return { ok: false, error: mensajeDeError(errorPago) };

  const { error } = await supabase.rpc("actualizar_cotizacion", {
    p_id: id,
    p_canal: v.canal,
    ...datosDeCliente(p.cliente, p.contacto),
    p_lineas: p.lineas as unknown as Json,
    p_notas: v.notas ?? undefined,
  });
  if (error) return { ok: false, error: mensajeDeError(error) };
  return { ok: true };
}
