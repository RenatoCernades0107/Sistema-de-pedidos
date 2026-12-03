/**
 * «Cotiza un proyecto» de la tienda online (POST /api/tienda/v1/proyectos).
 *
 * El cliente describe lo que necesita y adjunta archivos. No se crea nada en
 * Odoo: se guarda la solicitud (tabla `tienda_proyectos` + bucket privado
 * `tienda-proyectos`), se manda un correo al correo de contacto de
 * Configuración → Empresa (con los archivos adjuntos) y un aviso push a
 * Administración y Ventas. Si el correo o el push fallan, la solicitud queda
 * guardada igual y se ve en /cotizaciones/proyectos.
 */

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { CLAVE_CONFIG_EMPRESA, leerConfigEmpresa } from "../empresa-config";
import { servicio } from "./servidor";

export const EXTENSIONES_PROYECTO = ["jpg", "jpeg", "png", "webp", "pdf", "dxf", "svg", "ai"] as const;
export const MAX_ARCHIVOS_PROYECTO = 6;
/** Vercel corta los cuerpos en ~4,5 MB: entre todos los archivos, 4 MB. */
export const MAX_BYTES_PROYECTO = 4 * 1024 * 1024;
const BUCKET = "tienda-proyectos";

export const esquemaProyectoTienda = z.object({
  claveIdempotencia: z.string().min(8).max(80),
  nombre: z.string().trim().min(3).max(120),
  email: z.email().max(200),
  telefono: z.string().trim().regex(/^[+\d\s-]{7,20}$/),
  empresa: z.string().trim().max(200).optional(),
  documento: z.string().trim().max(30).optional(),
  descripcion: z.string().trim().min(10).max(3000),
});
export type ProyectoTienda = z.infer<typeof esquemaProyectoTienda>;

export const extensionDe = (nombre: string) => nombre.split(".").pop()?.toLowerCase() ?? "";

const escapar = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function nuevoCodigo() {
  const d = new Date();
  const f = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `PRY-${f}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

type Resultado = { ok: true; codigo: string } | { ok: false; status: number; error: string };

export async function registrarProyecto(datos: ProyectoTienda, archivos: File[]): Promise<Resultado> {
  if (archivos.length > MAX_ARCHIVOS_PROYECTO) return { ok: false, status: 400, error: `Máximo ${MAX_ARCHIVOS_PROYECTO} archivos.` };
  if (archivos.reduce((s, a) => s + a.size, 0) > MAX_BYTES_PROYECTO) return { ok: false, status: 413, error: "Los archivos pesan más de 4 MB en total." };
  const malo = archivos.find((a) => !(EXTENSIONES_PROYECTO as readonly string[]).includes(extensionDe(a.name)));
  if (malo) return { ok: false, status: 400, error: `Formato no admitido: ${malo.name}` };

  const db = servicio();
  const previo = await db.from("tienda_proyectos").select("codigo").eq("clave", datos.claveIdempotencia).maybeSingle();
  if (previo.data) return { ok: true, codigo: previo.data.codigo };

  const codigo = nuevoCodigo();
  const guardados: { nombre: string; ruta: string; tamano: number; tipo: string }[] = [];
  for (const [i, a] of archivos.entries()) {
    const nombre = a.name.replace(/[^\w.\- ]+/g, "_").slice(-120) || `archivo-${i + 1}`;
    const ruta = `${codigo}/${i + 1}-${nombre}`;
    const { error } = await db.storage.from(BUCKET).upload(ruta, a, { contentType: a.type || "application/octet-stream", upsert: true });
    if (error) {
      console.error("[tienda] subir archivo de proyecto:", error.message);
      return { ok: false, status: 502, error: "No pudimos guardar tus archivos. Intenta en unos minutos." };
    }
    guardados.push({ nombre: a.name.slice(0, 200), ruta, tamano: a.size, tipo: a.type });
  }

  const ins = await db
    .from("tienda_proyectos")
    .insert({
      clave: datos.claveIdempotencia,
      codigo,
      nombre: datos.nombre,
      email: datos.email,
      telefono: datos.telefono,
      empresa: datos.empresa || null,
      documento: datos.documento || null,
      descripcion: datos.descripcion,
      archivos: guardados,
    })
    .select("id")
    .single();
  if (ins.error) {
    // Doble envío simultáneo con la misma clave: el otro ya la guardó.
    if (ins.error.code === "23505") {
      const otro = await db.from("tienda_proyectos").select("codigo").eq("clave", datos.claveIdempotencia).maybeSingle();
      if (otro.data) return { ok: true, codigo: otro.data.codigo };
    }
    console.error("[tienda] guardar proyecto:", ins.error.message);
    return { ok: false, status: 502, error: "No pudimos registrar tu solicitud ahora. Intenta en unos minutos." };
  }

  // Avisos: nunca hacen fallar la solicitud, que ya quedó guardada.
  await Promise.allSettled([
    avisarPush(codigo, datos),
    enviarCorreo(codigo, datos, archivos).then(async (ok) => {
      if (ok) await db.from("tienda_proyectos").update({ correo_enviado: true }).eq("id", ins.data.id);
    }),
  ]);
  return { ok: true, codigo };
}

async function avisarPush(codigo: string, d: ProyectoTienda) {
  const db = servicio();
  const { data: usuarios } = await db.from("usuarios").select("id").eq("activo", true).in("rol", ["administracion", "ventas"]);
  if (!usuarios?.length) return;
  const { error } = await db.from("notificaciones").insert(
    usuarios.map((u) => ({
      destinatario_id: u.id,
      tipo: "proyecto_tienda" as const,
      titulo: `Proyecto desde la tienda: ${d.nombre}`,
      cuerpo: d.descripcion.slice(0, 160),
      url: `/cotizaciones/proyectos?codigo=${codigo}`,
    })),
  );
  if (error) return console.error("[tienda] aviso push de proyecto:", error.message);
  // Si esto falla, el cron del minuto (despachar_push) lo manda igual.
  const r = await db.functions.invoke("enviar-push", { body: {} });
  if (r.error) console.error("[tienda] enviar-push:", r.error.message);
}

/** Correo por Resend (RESEND_API_KEY). Sin clave o sin correo de contacto, no se manda. */
async function enviarCorreo(codigo: string, d: ProyectoTienda, archivos: File[]): Promise<boolean> {
  const clave = process.env.RESEND_API_KEY?.trim();
  if (!clave) {
    console.warn("[tienda] proyecto sin correo: falta RESEND_API_KEY.");
    return false;
  }
  const { data } = await servicio().from("configuracion").select("valor").eq("clave", CLAVE_CONFIG_EMPRESA).maybeSingle();
  const para = leerConfigEmpresa(data?.valor ?? null).email;
  if (!para) {
    console.warn("[tienda] proyecto sin correo: falta el correo de contacto en Configuración → Empresa.");
    return false;
  }
  const remitente = process.env.TIENDA_CORREO_REMITENTE?.trim() || "Tienda Plexiacril <onboarding@resend.dev>";
  const sistema = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://sistema.plexiacril.com").replace(/\/+$/, "");
  const fila = (k: string, v?: string) => (v ? `<tr><td style="padding:4px 12px 4px 0;color:#666">${k}</td><td>${escapar(v)}</td></tr>` : "");
  const html = `
    <h2 style="margin:0 0 12px">Nuevo proyecto ${codigo}</h2>
    <table style="font:14px sans-serif">${fila("Nombre", d.nombre)}${fila("Empresa", d.empresa)}${fila("Documento", d.documento)}${fila("Correo", d.email)}${fila("Teléfono", d.telefono)}</table>
    <p style="font:14px sans-serif;white-space:pre-wrap;border-left:3px solid #1f15c4;padding-left:12px">${escapar(d.descripcion)}</p>
    <p style="font:14px sans-serif">${archivos.length ? `${archivos.length} archivo(s) adjunto(s).` : "Sin archivos."} También está en <a href="${sistema}/cotizaciones/proyectos?codigo=${codigo}">el sistema</a>.</p>`;
  try {
    const r = await fetch(`${process.env.RESEND_API_URL?.trim() || "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        from: remitente,
        to: [para],
        reply_to: d.email,
        subject: `Proyecto desde la tienda: ${d.nombre} (${codigo})`,
        html,
        attachments: await Promise.all(
          archivos.map(async (a) => ({ filename: a.name, content: Buffer.from(await a.arrayBuffer()).toString("base64") })),
        ),
      }),
    });
    if (!r.ok) console.error("[tienda] correo de proyecto:", r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) {
    console.error("[tienda] correo de proyecto:", (e as Error).message);
    return false;
  }
}
