import { z } from "zod";
import { deParametros } from "@/lib/cad/disenos-servidor";
import { contornosDeDiseno, obtenerVersionLibreNumero } from "@/lib/cad/libre-servidor";
import { generarDiseno } from "@/lib/cad/motor";
import { ejecutarCodigo } from "@/lib/cad/sandbox";
import { PLANTILLA_LIBRE } from "@/lib/cad/tipos";
import { clienteServidor } from "@/lib/supabase-servidor";

export async function prepararEnlaceDiseno(disenoId: string, numero: number) {
  if (!z.uuid().safeParse(disenoId).success || !Number.isInteger(numero) || numero < 1) {
    throw new Error("El diseño todavía no tiene un modelo guardado.");
  }
  const supabase = await clienteServidor();
  const { data: diseno } = await supabase.from("cad_disenos").select("nombre").eq("id", disenoId).maybeSingle();
  if (!diseno) throw new Error("El diseño ya no está disponible.");
  const enlace = () => supabase.from("cad_enlaces_publicos").select("token, nombre")
    .eq("diseno_id", disenoId).eq("version", numero).maybeSingle();
  const previo = await enlace();
  if (previo.data) return previo.data;

  const { data: version } = await supabase.from("cad_diseno_versiones").select("plantilla, parametros")
    .eq("diseno_id", disenoId).eq("version", numero).maybeSingle();
  if (!version) throw new Error("La versión del diseño ya no está disponible.");

  const resultado = version.plantilla === PLANTILLA_LIBRE
    ? await (async () => {
        const libre = await obtenerVersionLibreNumero(disenoId, numero);
        if (!libre) throw new Error("No se encontró el modelo personalizado.");
        return ejecutarCodigo(libre.codigo, await contornosDeDiseno(disenoId));
      })()
    : await generarDiseno(version.plantilla, deParametros(version.parametros));
  if (!resultado.glb_base64 || resultado.glb_base64.length > 20_000_000) {
    throw new Error("El modelo 3D no se pudo preparar para compartir.");
  }

  const { data, error } = await supabase.from("cad_enlaces_publicos").insert({
    diseno_id: disenoId, version: numero, nombre: diseno.nombre.slice(0, 300), modelo: resultado.glb_base64,
  }).select("token, nombre").single();
  if (data) return data;
  if (error?.code === "23505") {
    const existente = await enlace();
    if (existente.data) return existente.data;
  }
  throw new Error("No se pudo guardar el enlace 3D.");
}
