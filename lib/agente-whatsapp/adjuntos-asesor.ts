import { z } from "zod";

export const BUCKET_ADJUNTOS_ASESOR = "whatsapp_asesores";
export const MAX_ADJUNTOS_ASESOR = 10;

const IMAGENES = ["image/jpeg", "image/png"] as const;
const DOCUMENTOS = [
  "application/pdf", "text/plain", "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
] as const;
const MIMES = [...IMAGENES, ...DOCUMENTOS] as const;
const EXTENSIONES = [".jpg", ".jpeg", ".png", ".pdf", ".txt", ".doc", ".xls", ".ppt", ".docx", ".xlsx", ".pptx"];
export const ACEPTA_ADJUNTOS_ASESOR = [...MIMES, ...EXTENSIONES].join(",");
const MB = 1024 * 1024;
export const esFotoWhatsApp = (mime: string) => (IMAGENES as readonly string[]).includes(mime);

const formatoPorExtension = new Map(EXTENSIONES.map((e, i) => [e, MIMES[Math.max(0, i - 1)]]));

export function datosArchivoWhatsApp(archivo: Pick<File, "name" | "size" | "type">) {
  const sufijo = /\.[^.]+$/.exec(archivo.name.toLowerCase())?.[0] ?? "";
  const tipo = archivo.type.toLowerCase();
  const mime = !tipo || tipo === "application/octet-stream" ? formatoPorExtension.get(sufijo) : tipo;
  const permitido = z.enum(MIMES).safeParse(mime);
  if (!permitido.success) return { ok: false as const, error: "Elige una foto JPG o PNG, un PDF, un TXT o un documento de Office." };
  const limite = esFotoWhatsApp(permitido.data) ? 5 : 25;
  if (!archivo.size || archivo.size > limite * MB) {
    return { ok: false as const, error: archivo.size ? `El archivo supera los ${limite} MB.` : "El archivo está vacío." };
  }
  return { ok: true as const, mime: permitido.data, tamano: archivo.size };
}

export const esquemaAdjuntoAsesor = z.object({
  ruta: z.string().refine((ruta) => {
    const segmentos = ruta.split("/");
    return segmentos.length === 3 && segmentos.every((s) => z.uuid().safeParse(s).success);
  }),
  nombre: z.string().trim().min(1).max(200).regex(/^[^\x00-\x1f\x7f/\\]+$/),
  mime: z.enum(MIMES),
  tamano: z.number().int().positive(),
}).refine((a) => a.tamano <= (esFotoWhatsApp(a.mime) ? 5 : 25) * MB);

export type AdjuntoAsesor = z.infer<typeof esquemaAdjuntoAsesor>;

export const esquemaAdjuntosAsesor = z.array(esquemaAdjuntoAsesor).max(MAX_ADJUNTOS_ASESOR)
  .refine((archivos) => new Set(archivos.map((a) => a.ruta)).size === archivos.length);

export function leerAdjuntosAsesor(datos: unknown): AdjuntoAsesor[] {
  return esquemaAdjuntosAsesor.safeParse(datos).data ?? [];
}
