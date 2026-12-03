/**
 * Los datos de la empresa que Administración ajusta en `/configuracion` (pestaña
 * "Empresa"): dónde está la tienda, cómo llegar y cuándo atiende. Vive en la
 * fila `empresa` de la tabla `configuracion`; si no existe, todo va vacío.
 *
 * Los lee el agente de WhatsApp para contestar "¿dónde están?" y el PDF de la
 * cotización (razón social, RUC, dirección y teléfonos).
 */

import { z } from "zod";

export const CLAVE_CONFIG_EMPRESA = "empresa";

const texto = (max: number, nombre: string) =>
  z
    .string()
    .trim()
    .max(max, `${nombre} no puede pasar de ${max} caracteres`);

export const esquemaConfigEmpresa = z.object({
  razonSocial: texto(160, "La razón social"),
  ruc: texto(11, "El RUC").refine((v) => v === "" || /^\d{11}$/.test(v), "El RUC tiene 11 dígitos"),
  direccion: texto(200, "La dirección"),
  referencia: texto(200, "La referencia"),
  distrito: texto(120, "El distrito"),
  mapsUrl: z
    .string()
    .trim()
    .max(500, "El enlace del mapa es demasiado largo")
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "El enlace del mapa tiene que empezar con https://"),
  horario: texto(300, "El horario"),
  telefono: texto(60, "El teléfono"),
  // Varios celulares, separados por coma o diagonal: "999 999 999, 988 888 888".
  celular: texto(120, "Los celulares").refine(
    (v) => v === "" || v.split(/[,/;]/).every((n) => /^\s*\+?[\d\s-]{7,20}\s*$/.test(n)),
    "Los celulares solo llevan números; si son varios, sepáralos con coma",
  ),
  whatsapp: texto(30, "El WhatsApp").refine((v) => v === "" || /^\+?[\d\s-]{7,20}$/.test(v), "El WhatsApp solo lleva números (con +51 si quieres)"),
  email: texto(160, "El correo").refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Ese correo no es válido"),
});

export type ConfigEmpresa = z.infer<typeof esquemaConfigEmpresa>;

export const CONFIG_EMPRESA_VACIA: ConfigEmpresa = {
  razonSocial: "",
  ruc: "",
  direccion: "",
  referencia: "",
  distrito: "",
  mapsUrl: "",
  horario: "",
  telefono: "",
  celular: "",
  whatsapp: "",
  email: "",
};

/** Lo guardado, campo por campo; lo que falte o no se entienda queda vacío. */
export function leerConfigEmpresa(json: unknown): ConfigEmpresa {
  const fuente = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const salida = { ...CONFIG_EMPRESA_VACIA };
  for (const clave of Object.keys(CONFIG_EMPRESA_VACIA) as (keyof ConfigEmpresa)[]) {
    const r = esquemaConfigEmpresa.shape[clave].safeParse(fuente[clave]);
    if (r.success) salida[clave] = r.data;
  }
  return salida;
}
