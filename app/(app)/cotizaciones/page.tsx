import { exigirCotizaciones } from "@/lib/sesion";
import { ROLES } from "@/lib/dominio";
import { cargarCotizaciones } from "@/lib/cotizaciones-servidor";
import { odooConfigurado } from "@/lib/odoo/rpc";
import { ListaCotizaciones } from "@/components/cotizaciones/lista-cotizaciones";
import { ListaBorradores } from "@/components/borradores/lista-borradores";
import { cargarBorradores } from "@/lib/borradores-servidor";
import { clienteServidor } from "@/lib/supabase-servidor";

/**
 * Las cotizaciones del sistema. Las que se registran aquí y las que crea el
 * asistente (`/cotizaciones/asistente`) terminan en la misma lista: las dos
 * tienen su `sale.order` en Odoo.
 */
export default async function Page() {
  const perfil = await exigirCotizaciones();
  const veProyectos = perfil.rol === "administracion" || perfil.rol === "ventas";
  const [cotizaciones, borradores, proyectosTienda] = await Promise.all([
    cargarCotizaciones(),
    cargarBorradores("cotizacion"),
    veProyectos ? contarProyectosTienda() : undefined,
  ]);
  return (
    <ListaCotizaciones
      cotizaciones={cotizaciones}
      puedeAsistente={ROLES[perfil.rol].usarAgenteCotizacion}
      proyectosTienda={proyectosTienda}
      odooListo={odooConfigurado()}
      borradores={<ListaBorradores borradores={borradores} nombre="cotización" />}
    />
  );
}

/** Proyectos de la tienda sin atender (si la tabla aún no existe, 0). */
async function contarProyectosTienda(): Promise<number> {
  const supabase = await clienteServidor();
  const { count } = await supabase.from("tienda_proyectos").select("id", { count: "exact", head: true }).eq("atendido", false);
  return count ?? 0;
}
