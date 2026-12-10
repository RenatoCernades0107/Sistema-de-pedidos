/**
 * Contactos del marketing por WhatsApp, del lado del servidor: listarlos,
 * guardarlos a mano e importarlos de Odoo (quien compró policarbonato).
 *
 * Usa la sesión de quien pide: la RLS de `marketing_contactos` es solo de
 * Administración (migración 20270112000100).
 */

import { telefonoWhatsApp } from "@/lib/compartir";
import { clientesQueCompraronPolicarbonato } from "@/lib/odoo/marketing";
import { ErrorOdoo } from "@/lib/odoo/rpc";
import { clienteServidor } from "@/lib/supabase-servidor";
import type { Database } from "@/lib/supabase-tipos";
import { normalizarCorreo } from "./contactos";
import type { ClienteOdooPc } from "./tipos";
import {
  SEGMENTOS,
  TIPOS_CONTACTO,
  type ContactoMarketing,
  type EstadoClasificacion,
  type FuenteClasificacion,
  type Segmento,
  type EntradaContactoManual,
  type OrigenContacto,
  type Resultado,
  type ResumenImportacion,
  type TipoContacto,
} from "./tipos";

type FilaContacto = Database["public"]["Tables"]["marketing_contactos"]["Row"];
type CambioContacto = Database["public"]["Tables"]["marketing_contactos"]["Update"];

// Un solo literal: Supabase deduce el tipo de la fila a partir de este texto.
export const COLUMNAS_CONTACTO =
  "id, nombre, empresa, telefono, origen, tipo, odoo_partner_id, ultima_compra_pc, unidades_pc, notas, no_contactar, created_at, updated_at, ruc, email, sitio_web, ciudad, facebook, instagram, tiktok, segmento, clasificacion_estado, clasificacion_resumen, clasificacion_confianza, clasificacion_fuentes, clasificacion_error, clasificado_en";
const COLUMNAS = COLUMNAS_CONTACTO;

const DUPLICADO = "23505";
const COLUMNAS_IMPORTACION = "id, telefono, odoo_partner_id, empresa, ruc, email, sitio_web, ciudad";

export function deContacto(f: FilaContacto): ContactoMarketing {
  return {
    id: f.id,
    nombre: f.nombre,
    empresa: f.empresa,
    telefono: f.telefono,
    origen: f.origen as OrigenContacto,
    tipo: f.tipo as TipoContacto,
    odooPartnerId: f.odoo_partner_id,
    ultimaCompraPc: f.ultima_compra_pc,
    unidadesPc: f.unidades_pc === null ? null : Number(f.unidades_pc),
    notas: f.notas,
    noContactar: f.no_contactar,
    creadoEn: f.created_at,
    ruc: f.ruc,
    email: f.email,
    sitioWeb: f.sitio_web,
    ciudad: f.ciudad,
    facebook: f.facebook,
    instagram: f.instagram,
    tiktok: f.tiktok,
    segmento: (SEGMENTOS as readonly string[]).includes(f.segmento ?? "") ? (f.segmento as Segmento) : null,
    clasificacionEstado: f.clasificacion_estado as EstadoClasificacion,
    clasificacionResumen: f.clasificacion_resumen,
    clasificacionConfianza: f.clasificacion_confianza === null ? null : Number(f.clasificacion_confianza),
    clasificacionFuentes: fuentesDe(f.clasificacion_fuentes),
    clasificacionError: f.clasificacion_error,
    clasificadoEn: f.clasificado_en,
  };
}

function fuentesDe(v: unknown): FuenteClasificacion[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    return typeof o.url === "string" ? [{ titulo: typeof o.titulo === "string" ? o.titulo : o.url, url: o.url }] : [];
  });
}

const limpio = (s: string | null | undefined): string | null => s?.replace(/\s+/g, " ").trim() || null;

export async function listarContactos(): Promise<ContactoMarketing[]> {
  const supabase = await clienteServidor();
  const { data, error } = await supabase
    .from("marketing_contactos")
    .select(COLUMNAS)
    .order("tipo")
    .order("nombre");
  if (error) throw new Error(`No se pudieron leer los contactos: ${error.message}`);
  return (data ?? []).map(deContacto);
}

/**
 * Crea (sin `id`, origen `manual`) o edita un contacto. El teléfono se acepta
 * como "+51 987 654 321", "987654321" o "51987654321"; vacío lo deja en null.
 */
export async function guardarContacto(e: EntradaContactoManual): Promise<Resultado<ContactoMarketing>> {
  const nombre = limpio(e.nombre);
  if (!nombre) return { ok: false, error: "Falta el nombre." };
  if (!TIPOS_CONTACTO.includes(e.tipo)) return { ok: false, error: "Tipo de contacto no válido." };

  let telefono: string | null | undefined = undefined;
  if (e.telefono !== undefined) {
    const crudo = limpio(e.telefono);
    if (!crudo) telefono = null;
    else {
      telefono = telefonoWhatsApp(crudo);
      if (!telefono) {
        return { ok: false, error: "Teléfono no válido: usa un celular de 9 dígitos o el número con +código de país." };
      }
    }
  }

  let email: string | null | undefined = undefined;
  if (e.email !== undefined) {
    const crudo = limpio(e.email);
    email = crudo ? normalizarCorreo(crudo) : null;
    if (crudo && !email) return { ok: false, error: "Correo no válido: revisa que tenga la forma nombre@dominio.com." };
  }

  const cambios: CambioContacto = {
    nombre,
    tipo: e.tipo,
    ...(e.empresa !== undefined ? { empresa: limpio(e.empresa) } : {}),
    ...(telefono !== undefined ? { telefono } : {}),
    ...(email !== undefined ? { email } : {}),
    ...(e.notas !== undefined ? { notas: e.notas?.trim() || null } : {}),
    ...(e.noContactar !== undefined ? { no_contactar: e.noContactar } : {}),
  };

  const supabase = await clienteServidor();
  const { data, error } = e.id
    ? await supabase.from("marketing_contactos").update(cambios).eq("id", e.id).select(COLUMNAS).maybeSingle()
    : await supabase
        .from("marketing_contactos")
        .insert({ ...cambios, nombre, tipo: e.tipo, origen: "manual" })
        .select(COLUMNAS)
        .single();

  if (error) {
    if (error.code === DUPLICADO) {
      return { ok: false, error: telefono ? "Ya hay otro contacto con ese teléfono." : "Ya hay un contacto con ese nombre y sin teléfono." };
    }
    return { ok: false, error: `No se pudo guardar el contacto: ${error.message}` };
  }
  if (!data) return { ok: false, error: "Ese contacto ya no existe." };
  return { ok: true, data: deContacto(data) };
}

/**
 * Trae de Odoo a quien compró policarbonato y lo guarda como `cliente_pc`:
 *   - si ya está (por `odoo_partner_id`), actualiza compra, unidades y completa
 *     empresa y teléfono si faltaban;
 *   - si no, pero su teléfono ya es de otro contacto (un prospecto cargado a
 *     mano), le pega el `odoo_partner_id` a ese contacto en vez de duplicarlo;
 *   - si no, lo crea con origen `odoo`.
 * Completa RUC, correo, web y ciudad solo donde faltan. Nunca toca `no_contactar`,
 * `notas` ni la clasificación.
 */
export async function importarContactosOdoo(): Promise<Resultado<ResumenImportacion>> {
  let clientes;
  try {
    clientes = await clientesQueCompraronPolicarbonato();
  } catch (e) {
    return { ok: false, error: e instanceof ErrorOdoo ? e.message : "No se pudo leer Odoo." };
  }

  const supabase = await clienteServidor();
  const { data: existentes, error } = await supabase
    .from("marketing_contactos")
    .select(COLUMNAS_IMPORTACION);
  if (error) return { ok: false, error: `No se pudieron leer los contactos: ${error.message}` };

  type Existente = {
    id: string;
    telefono: string | null;
    odoo_partner_id: number | null;
    empresa: string | null;
    ruc: string | null;
    email: string | null;
    sitio_web: string | null;
    ciudad: string | null;
  };
  /** RUC, correo, web y ciudad de Odoo, solo donde el contacto no tiene (no pisa lo editado). */
  const datosQueFaltan = (previo: Existente, c: ClienteOdooPc): CambioContacto => ({
    ...(!previo.ruc && c.ruc ? { ruc: c.ruc } : {}),
    ...(!previo.email && c.email ? { email: c.email } : {}),
    ...(!previo.sitio_web && c.sitioWeb ? { sitio_web: c.sitioWeb } : {}),
    ...(!previo.ciudad && c.ciudad ? { ciudad: c.ciudad } : {}),
  });
  const porPartner = new Map<number, Existente>();
  const porTelefono = new Map<string, Existente>();
  for (const f of existentes ?? []) {
    if (f.odoo_partner_id !== null) porPartner.set(f.odoo_partner_id, f);
    if (f.telefono) porTelefono.set(f.telefono, f);
  }

  const resumen: ResumenImportacion = {
    encontrados: clientes.length,
    conTelefono: clientes.filter((c) => c.telefono).length,
    conCorreo: clientes.filter((c) => c.email).length,
    nuevos: 0,
    actualizados: 0,
  };

  for (const c of clientes) {
    const compra = { ultima_compra_pc: c.ultimaCompra, unidades_pc: c.unidades };
    const telefonoLibre = c.telefono && !porTelefono.has(c.telefono) ? c.telefono : null;
    const previo = porPartner.get(c.partnerId);

    if (previo) {
      const cambios: CambioContacto = { ...compra, tipo: "cliente_pc", ...datosQueFaltan(previo, c) };
      if (!previo.empresa && c.empresa) cambios.empresa = c.empresa;
      if (!previo.telefono && telefonoLibre) cambios.telefono = telefonoLibre;
      const { error: e } = await supabase.from("marketing_contactos").update(cambios).eq("id", previo.id);
      if (e) {
        if (e.code === DUPLICADO) continue;
        return { ok: false, error: `No se pudo actualizar ${c.nombre}: ${e.message}` };
      }
      if (cambios.telefono) {
        previo.telefono = cambios.telefono;
        porTelefono.set(cambios.telefono, previo);
      }
      resumen.actualizados++;
      continue;
    }

    const mismoTelefono = c.telefono ? porTelefono.get(c.telefono) : undefined;
    if (mismoTelefono && mismoTelefono.odoo_partner_id === null) {
      const cambios: CambioContacto = {
        ...compra,
        tipo: "cliente_pc",
        odoo_partner_id: c.partnerId,
        ...datosQueFaltan(mismoTelefono, c),
      };
      if (!mismoTelefono.empresa && c.empresa) cambios.empresa = c.empresa;
      const { error: e } = await supabase.from("marketing_contactos").update(cambios).eq("id", mismoTelefono.id);
      if (e) {
        if (e.code === DUPLICADO) continue;
        return { ok: false, error: `No se pudo actualizar ${c.nombre}: ${e.message}` };
      }
      mismoTelefono.odoo_partner_id = c.partnerId;
      porPartner.set(c.partnerId, mismoTelefono);
      resumen.actualizados++;
      continue;
    }

    const { data: nuevo, error: e } = await supabase
      .from("marketing_contactos")
      .insert({
        nombre: c.nombre,
        empresa: c.empresa,
        telefono: telefonoLibre,
        origen: "odoo",
        tipo: "cliente_pc",
        odoo_partner_id: c.partnerId,
        ruc: c.ruc,
        email: c.email,
        sitio_web: c.sitioWeb,
        ciudad: c.ciudad,
        ...compra,
      })
      .select(COLUMNAS_IMPORTACION)
      .single();
    if (e) {
      if (e.code === DUPLICADO) continue;
      return { ok: false, error: `No se pudo guardar ${c.nombre}: ${e.message}` };
    }
    porPartner.set(c.partnerId, nuevo);
    if (nuevo.telefono) porTelefono.set(nuevo.telefono, nuevo);
    resumen.nuevos++;
  }

  return { ok: true, data: resumen };
}
