import { exigirAdmin } from "@/lib/sesion";
import { cargarCatalogoPlanchas, cargarConfigCortes } from "@/lib/cortes-servidor";
import { odooConfigurado } from "@/lib/odoo/rpc";
import { cargarCatalogoTerminados } from "@/lib/terminados-servidor";
import { CatalogoTerminados } from "@/components/configuracion/catalogo-terminados";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CatalogoPlanchas } from "@/components/configuracion/catalogo-planchas";
import { FormConfigCortes } from "@/components/configuracion/config-cortes";
import { FormConfigCotizaciones } from "@/components/configuracion/config-cotizaciones";
import { cargarConfigCotizaciones } from "@/lib/cotizaciones-servidor";
import { FormConfigListaPrecios } from "@/components/configuracion/config-lista-precios";
import { cargarConfigListaPrecios } from "@/lib/lista-precios-servidor";
import { cargarCategorias } from "@/lib/stock-servidor";
import { cargarCuentasBancarias } from "@/lib/cuentas-bancarias-servidor";
import { CuentasBancarias } from "@/components/configuracion/cuentas-bancarias";
import { PruebasCalculo } from "@/components/configuracion/pruebas-calculo";
import { cargarPruebasGuardadas } from "@/lib/pruebas-calculo/ejecutar-servidor";
import { cargarConfigEmpresa } from "@/lib/empresa-servidor";
import { FormModelos } from "@/components/configuracion/modelos";
import { cargarConfigModelos } from "@/lib/llm/modelos-servidor";
import { FormDatosEmpresa } from "@/components/configuracion/datos-empresa";
import { cargarDensidades } from "@/lib/densidades-servidor";

const PESTANAS = ["cortes", "planchas", "terminados", "cotizaciones", "lista-precios", "cuentas", "empresa", "modelos", "pruebas"] as const;

/**
 * Lo que Administración ajusta sin tocar código: cómo se calcula y se cobra un
 * corte, qué planchas existen, cuántos días vale una cotización y en qué
 * cuentas se deposita.
 *
 * No es un `Alcance` de `/pedidos`: aquí no se filtran pedidos. Se entra por el
 * menú de herramientas, y solo Administración la ve.
 */
export default async function Page({ searchParams }: PageProps<"/configuracion">) {
  await exigirAdmin();
  // `?tab=cuentas` es a donde lleva el aviso de una cuenta bancaria nueva.
  const { tab } = await searchParams;
  const inicial = PESTANAS.find((p) => p === tab) ?? "cortes";
  const [config, grupos, terminados, configCotizaciones, configLista, categorias, cuentas, planchasActivas, pruebas, empresa, modelos, densidades] =
    await Promise.all([
    cargarConfigCortes(),
    cargarCatalogoPlanchas(),
    cargarCatalogoTerminados(),
    cargarConfigCotizaciones(),
    cargarConfigListaPrecios(),
    cargarCategorias(),
    cargarCuentasBancarias(),
    cargarCatalogoPlanchas(true),
    cargarPruebasGuardadas(),
    cargarConfigEmpresa(),
    cargarConfigModelos(),
    cargarDensidades(),
  ]);
  const formatos = grupos.reduce((n, g) => n + g.formatos.length, 0);

  return (
    <div className="px-4 py-5 md:px-6 md:py-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight">Configuración</h1>
        <p className="text-muted-foreground mt-0.5 text-sm">
          Cómo se calcula un corte, con qué planchas, y qué productos terminados se fabrican. Lo que cambies vale para las cotizaciones y
          pedidos que se hagan desde ahora; los ya registrados conservan su cálculo.
        </p>
      </header>

      <Tabs defaultValue={inicial} className="max-w-5xl gap-4">
        <TabsList>
          <TabsTrigger value="cortes" className="px-3">
            Precios de corte
          </TabsTrigger>
          <TabsTrigger value="planchas" className="px-3">
            Planchas
            <span className="text-muted-foreground tnum text-xs">{formatos}</span>
          </TabsTrigger>
          <TabsTrigger value="terminados" className="px-3">
            Productos terminados
            <span className="text-muted-foreground tnum text-xs">{terminados.productos.length}</span>
          </TabsTrigger>
          <TabsTrigger value="cotizaciones" className="px-3">
            Cotizaciones
          </TabsTrigger>
          <TabsTrigger value="lista-precios" className="px-3">
            Lista de precios
          </TabsTrigger>
          <TabsTrigger value="cuentas" className="px-3">
            Cuentas bancarias
          </TabsTrigger>
          <TabsTrigger value="empresa" className="px-3">
            Empresa
          </TabsTrigger>
          <TabsTrigger value="modelos" className="px-3">
            Modelos de IA
          </TabsTrigger>
          <TabsTrigger value="pruebas" className="px-3">
            Pruebas de cálculo
          </TabsTrigger>
        </TabsList>
        <TabsContent value="cortes">
          <FormConfigCortes config={config} />
        </TabsContent>
        <TabsContent value="terminados">
          <CatalogoTerminados catalogo={terminados} />
        </TabsContent>
        <TabsContent value="cotizaciones">
          <FormConfigCotizaciones config={configCotizaciones} />
        </TabsContent>
        <TabsContent value="lista-precios">
          <FormConfigListaPrecios
            config={configLista}
            materiales={[...new Set(grupos.map((g) => g.material))]}
            categorias={categorias.map((c) => ({ id: c.id, nombre: c.nombre }))}
          />
        </TabsContent>
        <TabsContent value="cuentas">
          <CuentasBancarias cuentas={cuentas} />
        </TabsContent>
        <TabsContent value="empresa">
          <FormDatosEmpresa config={empresa} />
        </TabsContent>
        <TabsContent value="modelos">
          <FormModelos config={modelos} />
        </TabsContent>
        <TabsContent value="pruebas">
          <PruebasCalculo catalogo={terminados} grupos={planchasActivas} guardadas={pruebas} />
        </TabsContent>
        <TabsContent value="planchas">
          <CatalogoPlanchas grupos={grupos} odooConectado={odooConfigurado()} densidades={densidades} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
