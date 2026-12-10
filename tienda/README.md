# Tienda online Plexiacril — mockup (Fase 0)

App Next.js **independiente** del sistema administrativo (que vive en la raíz de este repo).
Comparte stack (Next 16, React 19, Tailwind 4, R3F/three, zod) para que, tras la aprobación, la
lógica pueda extraerse a paquetes compartidos sin reescribirla.

> **Todo es de demostración**: catálogo, precios, stock, pedidos, cotizaciones y pagos son
> simulados. No hay conexión con Supabase, Odoo ni el motor CAD; no se cobra ni se fabrica nada.

## Enfoque actual (por etapas)

Visible: **corte láser** (lista de piezas con varias figuras y medidas, archivo DXF/SVG/PDF vectorial,
proyecto especial), **planchas enteras** y **accesorios**. Los productos terminados
(configuradores 3D de cajas, ánforas, etc.) están **ocultos, no borrados**: se activan con
`NEXT_PUBLIC_TIENDA_TERMINADOS=1` (ver `lib/config/modulos.ts`), previstos para la última fase.

### Corte láser: formas con varias medidas

`/corte-laser/figuras`: el cliente elige el material y agrega **formas** (rectángulo, círculo…).
En cada forma escribe filas de **cantidad + medidas** (cm o mm, botones ±1, Enter agrega otra
fila), como el formulario de cortes del sistema. Esquinas redondeadas y perforaciones son
opcionales (casilla por forma). Lógica en `lib/laser/grupos.ts` (formas ↔ piezas) y
`lib/laser/lote.ts` (validación y precio).

**Optimizador:** se usa el MISMO optimizador de guillotina del sistema
(`lib/compartido/cortes/optimizador.ts`, copia idéntica vigilada por `sincronia.test.ts`).
Cada pieza ocupa su rectángulo envolvente; cada plancha se reempaqueta contra fracciones
(1/4, 1/2) y se cobra la primera en que caben, como `lib/cortes/cobro.ts`
(`lib/laser/optimizacion.ts`, con separación, fracciones y recargos de demostración). El
material del precio sale de ese acomodo; preparación una vez por lista; descuento por volumen.

## Levantarla

```bash
cd tienda
npm install
npm run dev      # http://localhost:3100
npm test         # lógica pura: motor, precios, DXF, backend simulado
npm run build
```

## Estructura

```
app/                      rutas (inicio, catálogo, configuradores, láser, carrito, checkout…)
  api/precio|pedidos|cotizaciones   "backend" simulado: valida y recalcula en el servidor
lib/
  dominio/tipos.ts        contrato de datos (Producto, Material, ConfiguracionGuardada, Pedido…)
  configurador/           motor genérico de plantillas paramétricas + plantillas
    plantillas/           caja-acrilico, anfora, porta-afiche, alzador, pieza-laser (+ geometrías)
  precios/simulado/       ⚠️ fórmulas DEMO, aisladas para sustituirlas por el motor real
  servicios/              interfaces (tipos.ts) + implementación mock/ + fábrica index.ts
  archivos/               análisis preliminar de DXF, SVG y PDF vectorial (en el navegador; PDF con pdf.js)
  carrito/                carrito e historial demo en localStorage
components/
  configurador/           panel de parámetros genérico (renderiza cualquier plantilla)
  visor-3d/               visor paramétrico por paneles (R3F) y extrusión de piezas láser
  visor-2d/               plano 2D a escala con cotas
```

## Decisiones clave

- **Plantillas paramétricas, no formularios por producto.** Una plantilla declara parámetros
  (número, opción, material, color, booleano, texto), límites dinámicos, dependencias
  (`visibleSi`, opciones que dependen de otros valores), restricciones (error / aviso /
  revisión) y su geometría. El mismo motor y el mismo panel sirven para todas las familias, y
  podrán montarse en el sistema administrativo para que ventas cotice.
- **Configuración como JSON versionado** (`ConfiguracionGuardada`: `schemaVersion`,
  `plantillaVersion`, `reglasPrecioVersion`, `unidades: "mm"`). Es lo que se guarda en el
  carrito/pedido y lo que recibirá el motor CAD (build123d) en el futuro.
- **El servidor es la autoridad del precio.** El navegador calcula para responder al instante;
  `/api/precio` y `/api/pedidos` revalidan con `validarEstricto` (sin corregir nada) y
  recalculan. Precios manipulados se reemplazan; configuraciones fuera de reglas se rechazan.
  Creación idempotente por `claveIdempotencia`.
- **Capa de servicios sustituible.** La UI solo usa `lib/servicios` (solo servidor). Para la
  Fase 1 se agrega `servicios/api/` y se cambia `TIENDA_FUENTE_DATOS=api`.
- **Seguridad del mockup.** Sin secretos ni credenciales. Los archivos del cliente no se suben:
  los SVG se reconstruyen copiando solo geometría antes de mostrarlos. Validación zod en
  servidor, límite de tamaño y de frecuencia (en memoria) en las APIs. `noindex` por metadata,
  `robots.txt` y cabecera `X-Robots-Tag`.

## Puntos de integración (Fase 1+, tras aprobación)

| Mockup | Sistema existente a evaluar |
| --- | --- |
| `servicios/mock/datos/materiales.ts` | catálogo `grupos_plancha` / planchas (Supabase), productos y stock en Odoo |
| `precios/simulado/*` | `lib/costeo.ts`, `lib/lista-precios*`, `lib/terminados/calcular.ts`, `lib/cad/costo.ts` |
| geometrías de plantillas | `lib/terminados/geometria.ts`, `armado.ts`, motor CAD (`cad/`) |
| `/api/pedidos`, `/api/cotizaciones` | pedidos y cotizaciones del sistema (canal `e-commerce`) |
| análisis DXF/SVG/PDF | `lib/cad/contornos*` y el motor CAD para validación real |

Antes de integrar se hará el análisis técnico detallado (estado real de cada módulo).

## Despliegue

Proyecto de Vercel propio con **Root Directory = `tienda`** (variables y despliegues
independientes del sistema administrativo). `vercel.json` omite builds cuando no cambia
`tienda/`. Variables: `TIENDA_FUENTE_DATOS=mock`, `NEXT_PUBLIC_DEMO=1`.
