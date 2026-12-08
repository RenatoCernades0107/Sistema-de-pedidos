import { cargarConfigCortes } from "@/lib/cortes-servidor";
import { cargarCatalogoTerminados } from "@/lib/terminados-servidor";
import { PreciosDelCatalogo } from "@/components/configuracion/catalogo-terminados";
import { FormConfigCortes } from "@/components/configuracion/config-cortes";
import { exigirCostos } from "@/lib/sesion";
import { cargarCompras } from "@/lib/compras-servidor";
import { cargarCostosYPrecios } from "@/lib/costos-servidor";
import { hoy } from "@/lib/fecha";
import { PantallaCostos } from "@/components/costos/pantalla-costos";

/**
 * Costos y precios: el 1er costo de cada plancha (costeando sus compras), el
 * 2do costo (más los gastos de operar del mes), el precio por factor y cómo han
 * variado en el tiempo. Solo Administración.
 */
export default async function Page({ searchParams }: PageProps<"/costos-precios">) {
  await exigirCostos();
  const [datos, compras, cortes, catalogo, { tab }] = await Promise.all([
    cargarCostosYPrecios(), cargarCompras(), cargarConfigCortes(), cargarCatalogoTerminados(), searchParams,
  ]);
  return (
    <PantallaCostos
      key={typeof tab === "string" ? tab : ""}
      inicial={tab === "cortes" || tab === "terminados" ? tab : "ordenes"}
      preciosCortes={<FormConfigCortes config={cortes} />}
      preciosTerminados={<PreciosDelCatalogo config={catalogo.config} tipos={catalogo.tipos} opciones={catalogo.opciones} />}
      laser={cortes.laser}
      datos={datos}
      compras={compras.filter((c) => ["recibida_parcial", "recibida", "liquidada"].includes(c.estado))}
      hoy={hoy()}
    />
  );
}
