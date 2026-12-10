import { after } from "next/server";
import { notFound, redirect } from "next/navigation";
import { exigirCrearPedido } from "@/lib/sesion";
import { ROLES } from "@/lib/dominio";
import { cargarCotizacion } from "@/lib/cotizaciones-servidor";
import { referenciaDe, sumaLineas } from "@/lib/cotizaciones";
import { cargarCatalogoPlanchas, cargarConfigCortes } from "@/lib/cortes-servidor";
import { calentarCatalogos } from "@/lib/odoo/catalogos";
import { odooConfigurado } from "@/lib/odoo/rpc";
import { AvisoOdoo } from "@/components/cotizaciones/aviso-odoo";
import { cargarCatalogoTerminados } from "@/lib/terminados-servidor";
import { catalogoParaDiseno, plantillasDelMotor } from "@/lib/cad/pagina-servidor";
import { NuevoPedidoForm, type DesdeCotizacion } from "@/components/nuevo-pedido-form";
import { abrirBorrador } from "@/lib/borradores-servidor";
import { AvisoBorradorVencido } from "@/components/borradores/aviso-borrador";
import { cargarCuentasCobro } from "@/lib/cuentas-bancarias-servidor";

/**
 * `/pedidos/nuevo` y, con `?cotizacion=<id>`, el mismo formulario con lo
 * cotizado ya puesto. El vínculo lo vuelve a comprobar `crear_pedido` al
 * registrar; esto solo evita abrir un formulario que no podría guardarse.
 */
export default async function Page({ searchParams }: PageProps<"/pedidos/nuevo">) {
  const perfil = await exigirCrearPedido();
  const { cotizacion: idCotizacion, borrador: idBorrador } = await searchParams;

  // Los pedidos se arman con el cliente y los productos de Odoo.
  if (!ROLES[perfil.rol].gestionarCotizaciones || !odooConfigurado()) {
    return (
      <div className="px-4 py-5 md:px-6 md:py-6">
        <h1 className="mb-4 text-xl font-semibold tracking-tight">Nuevo pedido</h1>
        <AvisoOdoo className="max-w-3xl" />
      </div>
    );
  }

  // Retomar un borrador: el formulario arranca como quedó.
  const borrador = typeof idBorrador === "string" ? await abrirBorrador(idBorrador, "pedido") : null;

  let desde: DesdeCotizacion | undefined;
  if (typeof idCotizacion === "string") {
    const c = await cargarCotizacion(idCotizacion);
    if (!c) notFound();
    // Una cotización da un solo pedido: si ya lo tiene, se va a él.
    if (c.pedido) redirect(`/pedidos/${c.pedido.codigo}`);
    // Sin orden en Odoo no hay nada que confirmar: primero hay que reintentar.
    if (c.sincronizacion !== "sincronizada") redirect(`/cotizaciones/${c.id}`);
    // Reemplazada, o con cambios que Odoo no tiene: el pedido saldría de lo equivocado.
    if (c.estado === "reemplazada" || c.errorEdicion) redirect(`/cotizaciones/${c.id}`);

    desde = {
      id: c.id,
      referencia: referenciaDe(c),
      cliente: { nombre: c.cliente.nombre, documento: c.cliente.documento, telefono: c.cliente.telefono },
      lineas: c.lineas,
      total: c.montoTotal ?? sumaLineas(c.lineas),
      totalEnOdoo: c.montoTotal !== null,
      plazoCredito: c.formaPago === "credito" ? c.plazoCreditoDias : null,
    };
  }

  // Mientras la página llega al navegador, el servidor va cargando los catálogos
  // de Odoo: así la primera búsqueda no espera la carga entera.
  after(() => calentarCatalogos());
  // Los productos terminados se diseñan con el motor CAD, como en /disenos.
  const [catalogo, config, terminados, { plantillas, aviso }, planchas, cuentasCobro] = await Promise.all([
    cargarCatalogoPlanchas(true),
    cargarConfigCortes(),
    cargarCatalogoTerminados(true),
    plantillasDelMotor(),
    catalogoParaDiseno(ROLES[perfil.rol].verPrecios),
    cargarCuentasCobro().catch((e) => {
      console.error("[pedidos] cuentas", e);
      return [];
    }),
  ]);

  return (
    <>
    {typeof idBorrador === "string" && !borrador && <AvisoBorradorVencido />}
    <NuevoPedidoForm
      key={borrador?.id ?? "nuevo"}
      // Un borrador de otro pedido (otra cotización) no se mezcla con este.
      borrador={borrador && borrador.cotizacionId === (desde?.id ?? null) ? borrador : null}
      catalogo={catalogo}
      config={config}
      terminados={terminados}
      diseno={{
        plantillas,
        avisoMotor: aviso,
        corte: { kerfMm: planchas.kerfMm, margenMm: planchas.margenMm, politica: planchas.politica },
        costos: planchas.costos,
      }}
      desdeCotizacion={desde}
      cuentasCobro={cuentasCobro}
    />
    </>
  );
}
