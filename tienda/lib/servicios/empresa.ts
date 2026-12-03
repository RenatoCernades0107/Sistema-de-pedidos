import "server-only";

/**
 * Datos de contacto de la empresa. Con la fuente `api` salen de Configuración →
 * Empresa del sistema (cache de 5 min); en modo demo, datos ficticios.
 */

import { llamar } from "./api/cliente";
import { fuenteDatos } from "./index";

export interface DatosEmpresa {
  direccion: string;
  referencia: string;
  distrito: string;
  mapsUrl: string;
  horario: string;
  telefono: string;
  whatsapp: string;
  email: string;
}

const DEMO: DatosEmpresa = {
  direccion: "Dirección de demostración",
  referencia: "",
  distrito: "Lima",
  mapsUrl: "",
  horario: "Lun a vie 9:00–18:00 · sáb 9:00–13:00",
  telefono: "(01) 000 0000 · demo",
  whatsapp: "+51 900 000 000",
  email: "ventas@example.com",
};

export async function datosEmpresa(): Promise<{ datos: DatosEmpresa; demo: boolean }> {
  if (fuenteDatos() !== "api") return { datos: DEMO, demo: true };
  try {
    const { empresa } = await llamar<{ empresa: DatosEmpresa }>("/empresa", { revalidar: 300 });
    return { datos: empresa, demo: false };
  } catch (e) {
    console.error("[tienda] datos de la empresa:", (e as Error).message);
    return { datos: { ...DEMO, direccion: "", telefono: "", whatsapp: "", email: "" }, demo: false };
  }
}

/** "+51 999 262 626" → "https://wa.me/51999262626". Sin código de país, se asume Perú. */
export function enlaceWhatsapp(numero: string, texto?: string) {
  let d = numero.replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 9) d = `51${d}`;
  return `https://wa.me/${d}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
}
