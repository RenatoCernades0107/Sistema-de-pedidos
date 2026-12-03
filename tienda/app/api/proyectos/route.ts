import { PEDIDOS_REALES } from "@/lib/config/modulos";
import type { SolicitudCotizacion } from "@/lib/dominio/tipos";
import { ErrorApi, llamar } from "@/lib/servicios/api/cliente";
import { limitar } from "@/lib/servidor/peticion";

/**
 * «Cotiza un proyecto»: descripción + archivos. Se reenvía tal cual (multipart)
 * al sistema, que guarda la solicitud, manda el correo y avisa a ventas.
 * Vercel corta los cuerpos en ~4,5 MB: los archivos, 4 MB en total.
 */
const MAX_BYTES = 4.4 * 1024 * 1024;
const MAX_ARCHIVOS = 6;
const EXT = ["jpg", "jpeg", "png", "webp", "pdf", "dxf", "svg", "ai"];

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!PEDIDOS_REALES) return Response.json({ ok: false, error: "No disponible." }, { status: 404 });
  const limite = limitar(req, { grupo: "proyectos", max: 5 });
  if (limite) return limite;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES)
    return Response.json({ ok: false, error: "Los archivos pesan más de 4 MB en total." }, { status: 413 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ ok: false, error: "Formulario inválido." }, { status: 400 });
  }
  const archivos = form.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0);
  if (archivos.length > MAX_ARCHIVOS) return Response.json({ ok: false, error: `Máximo ${MAX_ARCHIVOS} archivos.` }, { status: 400 });
  if (archivos.some((a) => !EXT.includes(a.name.split(".").pop()?.toLowerCase() ?? "")))
    return Response.json({ ok: false, error: "Hay un archivo con un formato que no aceptamos." }, { status: 400 });
  let datos: { nombre?: string; email?: string; telefono?: string; empresa?: string; descripcion?: string };
  try {
    datos = JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return Response.json({ ok: false, error: "Revisa los datos del formulario." }, { status: 400 });
  }

  const envio = new FormData();
  envio.set("datos", JSON.stringify(datos));
  for (const a of archivos) envio.append("archivos", a, a.name);
  try {
    const r = await llamar<{ proyecto: { codigo: string } }>("/proyectos", { method: "POST", body: envio, tiempoMs: 45_000 });
    const ahora = new Date().toISOString();
    const dato: SolicitudCotizacion = {
      codigo: r.proyecto.codigo,
      canal: "e-commerce",
      demo: false,
      creadaEn: ahora,
      cliente: { nombre: datos.nombre ?? "", email: datos.email ?? "", telefono: datos.telefono ?? "", empresa: datos.empresa },
      descripcion: datos.descripcion ?? "",
      lineas: [],
      adjuntos: archivos.map((a) => ({ nombre: a.name, tamanoBytes: a.size, formato: "otro", referencia: r.proyecto.codigo })),
      estado: "solicitada",
      seguimiento: [{ estado: "solicitada", fecha: ahora, nota: "Proyecto recibido. Un asesor lo revisará y te escribirá." }],
    };
    return Response.json({ ok: true, dato }, { status: 201 });
  } catch (e) {
    console.error("[tienda] proyecto:", (e as Error).message);
    const error =
      e instanceof ErrorApi && e.status < 500 ? (e.status === 400 ? "Revisa los datos del formulario." : e.message) : "No pudimos enviar tu proyecto ahora. Intenta en unos minutos.";
    return Response.json({ ok: false, error }, { status: 422 });
  }
}
