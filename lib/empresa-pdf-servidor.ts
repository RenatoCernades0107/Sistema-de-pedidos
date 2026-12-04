/**
 * Los datos de la empresa para el encabezado de los PDF públicos. El enlace es
 * público (sin sesión, y el cliente no puede leer `configuracion`), así que se
 * leen con la clave de servicio, solo los campos que el PDF muestra. Si falla,
 * el PDF sale sin ellos.
 */

import { servicio } from "./tienda/servidor";
import { CLAVE_CONFIG_EMPRESA, leerConfigEmpresa } from "./empresa-config";

export async function datosEmpresaParaPdf() {
  try {
    const { data } = await servicio().from("configuracion").select("valor").eq("clave", CLAVE_CONFIG_EMPRESA).maybeSingle();
    const { razonSocial, ruc, direccion, distrito, telefono, celular } = leerConfigEmpresa(data?.valor ?? null);
    return { razonSocial, ruc, direccion, distrito, telefono, celular };
  } catch (e) {
    console.error("[cotizacion publica] empresa:", e);
    return undefined;
  }
}
