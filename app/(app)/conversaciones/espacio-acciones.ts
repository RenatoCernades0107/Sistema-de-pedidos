"use server";

import { z } from "zod";
import { esquemaContextoBorrador, esquemaMensajeBorrador, MAX_ENVIO_WHATSAPP, partesWhatsApp, textoReferenciaWhatsApp } from "@/lib/agente-whatsapp/espacio";
import { abrirBorradorWhatsApp, datosWhatsApp, esquemaEnvio, escribirDatosWhatsApp, quitarDatosWhatsApp, type EnvioWhatsApp } from "@/lib/agente-whatsapp/espacio-servidor";
import { catalogoParaDiseno, plantillasDelMotor } from "@/lib/cad/pagina-servidor";
import { obtenerDiseno, obtenerMaterialDiseno, obtenerMaterialesPorCopia } from "@/lib/cad/disenos-servidor";
import { prepararEnlaceDiseno } from "@/lib/cad/compartir-servidor";
import { partirReferencias, type Referencia } from "@/lib/chat/tipos";
import { describirLinea, mensajeSeguimiento, totalDe } from "@/lib/compartir";
import { motivoNoEnviable, referenciaDe, type Cotizacion } from "@/lib/cotizaciones";
import { cargarCotizacion, marcarEnviada } from "@/lib/cotizaciones-servidor";
import { cargarCatalogoPlanchas, cargarConfigCortes } from "@/lib/cortes-servidor";
import { ROLES } from "@/lib/dominio";
import { money } from "@/lib/formato";
import { leerCliente } from "@/lib/odoo/clientes";
import { odooConfigurado } from "@/lib/odoo/rpc";
import { exigirConversaciones } from "@/lib/sesion";
import { tokenSeguimiento } from "@/lib/compartir-servidor";
import { clienteServidor } from "@/lib/supabase-servidor";
import { cargarCatalogoTerminados } from "@/lib/terminados-servidor";
import { cargarCuentasCobro } from "@/lib/cuentas-bancarias-servidor";
import { responderComoAsesor } from "./acciones";
import { esquemaAdjuntosAsesor } from "@/lib/agente-whatsapp/adjuntos-asesor";

const fallo = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "No se pudo completar la acción." });
const idValido = z.uuid();
const esquemaAccion = z.enum(["pedido", "cotizacion", "diseno"]);

async function accesoWhatsApp(conversacionId: string) {
  const perfil = await exigirConversaciones();
  const supabase = await clienteServidor();
  const id = idValido.parse(conversacionId);
  const { data } = await supabase.from("agente_pruebas").select("id").eq("id", id).eq("canal", "whatsapp").maybeSingle();
  if (!data) throw new Error("La conversación de WhatsApp ya no está disponible.");
  return { supabase, perfil, id };
}

export async function cargarEspacioWhatsApp(conversacionId: string) {
  try {
    const { supabase, id, perfil } = await accesoWhatsApp(conversacionId);
    const { data, error } = await supabase.from("whatsapp_borradores").select("tipo, datos").eq("conversacion_id", id);
    if (error) throw new Error("No se pudo leer el espacio de trabajo.");
    const borradores = new Map((data ?? []).map((b) => [b.tipo, b.datos]));
    const contexto = esquemaContextoBorrador.safeParse(borradores.get("contexto")).data;
    const cliente = contexto?.cliente ?? (contexto ? await leerCliente(contexto.clienteId).catch(() => null) : null);
    const envio = esquemaEnvio.safeParse(borradores.get("envio")).data ?? null;
    return {
      ok: true as const, cliente,
      mensaje: esquemaMensajeBorrador.safeParse(borradores.get("mensaje")).data ?? null,
      borradores: [...borradores.keys()],
      envio: envio ? { pendientes: envio.partes.length + envio.archivos.length } : null,
      usuarioId: perfil.id,
    };
  } catch (e) {
    return fallo(e);
  }
}

export async function elegirClienteWhatsApp(conversacionId: string, clienteId: number) {
  try {
    const { id } = await accesoWhatsApp(conversacionId);
    const { clienteId: partner } = esquemaContextoBorrador.parse({ clienteId });
    const cliente = await leerCliente(partner);
    if (!cliente) throw new Error("El cliente de Odoo ya no está disponible.");
    await escribirDatosWhatsApp(id, "contexto", { clienteId: cliente.id, cliente });
    return { ok: true as const, cliente };
  } catch (e) {
    return fallo(e);
  }
}

export async function abrirFormularioWhatsApp(conversacionId: string, tipo: "pedido" | "cotizacion" | "diseno") {
  try {
    const { supabase, perfil, id } = await accesoWhatsApp(conversacionId);
    const accion = esquemaAccion.parse(tipo);
    if (accion !== "diseno" && !odooConfigurado()) throw new Error("Odoo no está configurado.");
    const permisos = ROLES[perfil.rol];
    if (accion === "diseno" ? !permisos.usarCad : !permisos.gestionarCotizaciones || (accion === "pedido" && !permisos.crearPedido)) {
      throw new Error("Tu rol no puede abrir este formulario.");
    }
    const [motor, planchas] = await Promise.all([plantillasDelMotor(), catalogoParaDiseno(permisos.verPrecios)]);
    const diseno = {
      plantillas: motor.plantillas,
      avisoMotor: motor.aviso,
      corte: { kerfMm: planchas.kerfMm, margenMm: planchas.margenMm, politica: planchas.politica },
      costos: planchas.costos,
    };
    if (accion === "diseno") {
      const creado = await supabase.rpc("abrir_diseno_whatsapp", { p_conversacion_id: id });
      if (creado.error || !creado.data) throw new Error("No se pudo abrir el diseño.");
      const disenoId = creado.data;
      const [actual, material, materiales] = await Promise.all([
        obtenerDiseno(disenoId), obtenerMaterialDiseno(disenoId), obtenerMaterialesPorCopia(disenoId),
      ]);
      if (!actual) throw new Error("El diseño no está disponible.");
      return {
        ok: true as const, tipo: "diseno" as const, diseno, actual, material, materiales, catalogo: planchas.grupos,
        usuario: { id: perfil.id, puedeAprobar: perfil.rol === "administracion" }, verCosto: permisos.verMontos,
      };
    }
    const registro = accion === "pedido"
      ? abrirBorradorWhatsApp(id, "pedido").then((borrador) => ({ tipo: "pedido" as const, borrador }))
      : abrirBorradorWhatsApp(id, "cotizacion").then((borrador) => ({ tipo: "cotizacion" as const, borrador }));
    const [catalogo, config, terminados, formulario, cuentasCobro] = await Promise.all([
      cargarCatalogoPlanchas(true), cargarConfigCortes(), cargarCatalogoTerminados(true),
      registro, cargarCuentasCobro().catch(() => []),
    ]);
    return { ok: true as const, catalogo, config, terminados, diseno, usuarioId: perfil.id, cuentasCobro, ...formulario };
  } catch (e) {
    return fallo(e);
  }
}

export async function finalizarDisenoWhatsApp(conversacionId: string) {
  try {
    const { id } = await accesoWhatsApp(conversacionId);
    const disenoId = z.object({ id: z.uuid() }).parse(await datosWhatsApp(id, "diseno")).id;
    const diseno = await obtenerDiseno(disenoId);
    if (!diseno?.version) throw new Error("Genera un modelo 3D antes de finalizar el diseño.");
    return { ok: true as const, id: disenoId, nombre: diseno.nombre, version: diseno.version };
  } catch (e) {
    return fallo(e);
  }
}

export async function descartarDisenoWhatsApp(conversacionId: string) {
  try {
    const { id, supabase } = await accesoWhatsApp(conversacionId);
    const { error } = await supabase.rpc("descartar_diseno_whatsapp", { p_conversacion_id: id });
    return !error;
  } catch {
    return false;
  }
}

function textoCotizacionWhatsApp(c: Cotizacion) {
  const items = c.lineas.flatMap((linea, i) => {
    const { titulo, detalle, cantidad } = describirLinea(linea);
    return [`${i + 1}. ${titulo} — ${cantidad}`, ...(detalle ? [detalle] : []), `Subtotal del ítem ${money(linea.importe)}`];
  });
  return [
    `Cotización ${referenciaDe(c)}`, "", ...items, "",
    ...(c.montoSinImpuestos === null ? [] : [`Subtotal ${money(c.montoSinImpuestos)}`]),
    ...(c.montoImpuestos === null ? [] : [`IGV ${money(c.montoImpuestos)}`]),
    `Total ${money(totalDe(c))}`,
  ].join("\n");
}

async function cotizacionParaWhatsApp(id: string) {
  const c = await cargarCotizacion(idValido.parse(id));
  if (!c) throw new Error("La cotización ya no está disponible.");
  const motivo = c.estado === "borrador" ? motivoNoEnviable(c) : c.estado === "reemplazada" ? "La cotización fue reemplazada." : null;
  if (motivo) throw new Error(motivo);
  return { texto: textoCotizacionWhatsApp(c), c };
}

const iniciarEnvio = z.object({
  texto: z.string().trim().max(MAX_ENVIO_WHATSAPP),
  cotizaciones: z.array(z.uuid()).max(20).default([]),
  archivos: esquemaAdjuntosAsesor.default([]),
}).refine((v) => !!v.texto || v.archivos.length > 0, "Escribe un mensaje o adjunta un archivo.");

export async function crearEnvioWhatsApp(conversacionId: string, entrada: unknown) {
  try {
    const { id, supabase, perfil } = await accesoWhatsApp(conversacionId);
    const { texto, cotizaciones, archivos } = iniciarEnvio.parse(entrada);
    if (archivos.some((a) => !a.ruta.startsWith(`${perfil.id}/${id}/`))) {
      throw new Error("Uno de los archivos no pertenece a esta conversación.");
    }
    const versiones = await Promise.all([...new Set(cotizaciones)].map(cotizacionParaWhatsApp));
    if (versiones.some((c) => !texto.includes(c.texto))) {
      throw new Error("Una cotización cambió. Vuelve al chat para revisar el texto actualizado.");
    }
    const datos: EnvioWhatsApp = {
      partes: partesWhatsApp(texto),
      archivos,
      cotizaciones: versiones.filter((v) => v.c.estado === "borrador").map((v) => v.c.id),
      procesando: null,
    };
    const { error } = await supabase.from("whatsapp_borradores").insert({ conversacion_id: id, tipo: "envio", datos });
    if (error) throw new Error(error.code === "23505" ? "Ya hay un envío pendiente en esta conversación." : "No se pudo preparar el envío.");
    return { ok: true as const, pendientes: datos.partes.length + archivos.length };
  } catch (e) {
    return fallo(e);
  }
}

export async function enviarSiguienteWhatsApp(conversacionId: string) {
  try {
    const { id, supabase } = await accesoWhatsApp(conversacionId);
    const actual = esquemaEnvio.safeParse(await datosWhatsApp(id, "envio")).data;
    if (!actual) throw new Error("El envío pendiente ya no existe.");
    if (actual.procesando !== null) throw new Error("Ya se está enviando este mensaje. Revisa el historial antes de reintentar.");
    const candado = await supabase.from("whatsapp_borradores").update({ datos: { ...actual, procesando: Date.now() } })
      .eq("conversacion_id", id).eq("tipo", "envio").is("datos->>procesando", null).select("tipo").maybeSingle();
    if (!candado.data) throw new Error("Otro envío está en curso.");

    const [primera, ...partes] = actual.partes;
    const [archivo, ...restoArchivos] = actual.archivos;
    const archivos = primera ? actual.archivos : restoArchivos;
    const respuesta = primera
      ? await responderComoAsesor({ id, texto: primera })
      : archivo ? await responderComoAsesor({ id, archivo }) : null;
    if (respuesta && !respuesta.ok) {
      await escribirDatosWhatsApp(id, "envio", actual);
      return respuesta;
    }
    const avisos = respuesta?.aviso ? [respuesta.aviso] : [];
    const pendientes = partes.length + archivos.length;
    if (!pendientes) {
      for (const cotizacion of actual.cotizaciones) {
        try {
          const c = await cargarCotizacion(cotizacion);
          if (c?.estado === "enviada") continue;
          const r = await marcarEnviada(cotizacion);
          if (!r.ok) avisos.push("WhatsApp aceptó el mensaje, pero la cotización no se pudo marcar como enviada.");
          else if (r.anterior?.error) avisos.push("La cotización quedó enviada. Revisa la versión anterior en Odoo.");
        } catch {
          avisos.push("WhatsApp aceptó el mensaje, pero la cotización no se pudo marcar como enviada.");
        }
      }
      await quitarDatosWhatsApp(id, "mensaje");
      await quitarDatosWhatsApp(id, "envio");
    } else {
      await escribirDatosWhatsApp(id, "envio", { ...actual, partes, archivos });
    }
    return { ok: true as const, pendientes, mensaje: respuesta?.mensaje ?? null, avisos };
  } catch (e) {
    return fallo(e);
  }
}

export async function cancelarEnvioWhatsApp(conversacionId: string) {
  try {
    const { id, supabase } = await accesoWhatsApp(conversacionId);
    const actual = esquemaEnvio.safeParse(await datosWhatsApp(id, "envio")).data;
    if (!actual) return { ok: true as const, archivos: null };
    const bloqueo = actual.procesando;
    if (bloqueo !== null && Date.now() - bloqueo < 120_000) {
      throw new Error("Hay un envío en curso. Revisa el historial antes de descartarlo.");
    }
    const consulta = supabase.from("whatsapp_borradores").delete().eq("conversacion_id", id).eq("tipo", "envio");
    const { data } = await (bloqueo === null ? consulta.is("datos->>procesando", null) : consulta.eq("datos->>procesando", String(bloqueo)))
      .select("tipo").maybeSingle();
    if (!data) throw new Error("El envío acaba de cambiar. Revisa el historial.");
    const borrador = esquemaMensajeBorrador.safeParse(await datosWhatsApp(id, "mensaje")).data;
    if (borrador) await escribirDatosWhatsApp(id, "mensaje", { ...borrador, archivos: actual.archivos });
    return { ok: true as const, archivos: actual.archivos };
  } catch (e) {
    return fallo(e);
  }
}

export async function prepararMensajeWhatsApp(conversacionId: string, entrada: unknown, origen: string) {
  try {
    const { supabase } = await accesoWhatsApp(conversacionId);
    const borrador = esquemaMensajeBorrador.parse(entrada);
    const url = z.url({ protocol: /^https?$/ }).parse(origen);
    const base = new URL(url).origin;
    const cotizaciones: { id: string; texto: string }[] = [];
    const preparar = async (r: Referencia): Promise<string> => {
      if (r.tipo === "pedido" && r.datos?.seguimiento === true) {
        const [{ data: pedidos }, token] = await Promise.all([
          supabase.rpc("buscar_pedidos_chat", { p_q: r.id }),
          tokenSeguimiento(r.id),
        ]);
        const pedido = pedidos?.find((p) => p.codigo === r.id);
        if (!pedido || !token) throw new Error("El pedido no tiene un enlace de seguimiento disponible.");
        return mensajeSeguimiento(pedido.nombre_cliente, r.id, new URL(`/seguimiento/${token}`, base).href);
      }
      if (r.tipo === "diseno") {
        const enlace = await prepararEnlaceDiseno(r.id, Number(r.datos?.version));
        return [enlace.nombre, new URL(`/ver-diseno/${enlace.token}`, base).href].join("\n");
      }
      if (r.tipo === "cotizacion") {
        const { texto, c } = await cotizacionParaWhatsApp(r.id);
        cotizaciones.push({ id: c.id, texto });
        return `\n${texto}\n`;
      }
      const texto = textoReferenciaWhatsApp(r);
      if (!texto) throw new Error("Quita la referencia y elige un resultado del buscador.");
      return texto;
    };
    const partes = await Promise.all(partirReferencias(borrador.texto, borrador.referencias).map(
      (trozo) => typeof trozo === "string" ? trozo : preparar(trozo),
    ));
    const texto = partes.join("").trim();
    if (!texto || texto.length > MAX_ENVIO_WHATSAPP) throw new Error("El mensaje está vacío o es demasiado largo.");
    return { ok: true as const, texto, cotizaciones };
  } catch (e) {
    return fallo(e);
  }
}
