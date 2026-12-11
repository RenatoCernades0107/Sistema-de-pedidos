# Pedidos Plexiacril — la app

Next.js 16 (App Router) sobre Supabase. El modelo de datos y los roles están en el
[`README.md` de la raíz](../README.md); el porqué de cada decisión, en [`plan.md`](../plan.md).
Esto es lo que hace falta para levantarla, probarla y desplegarla.

## Levantarla

```bash
npm install
npm run dev            # http://localhost:3000
```

Los servicios de diseños (`cad/`, necesitan [uv](https://docs.astral.sh/uv/); la primera vez, `cd cad && uv sync`),
cada uno en su terminal y con recarga al editar:

```bash
npm run motor          # motor CAD, http://localhost:8001
npm run sandbox        # sandbox de diseño libre, http://localhost:8002
```

Hace falta un `.env.local` con las variables de [`.env.example`](.env.example). Las dos de Supabase
son públicas a propósito: la clave publicable viaja al navegador y lo que protege los datos es la
RLS, no esconderla. Las de Odoo (`ODOO_URL`, `ODOO_DB`, `ODOO_USERNAME`, `ODOO_PASSWORD`) sí son
secretos de servidor: sin ellas la app funciona, pero `/cotizaciones` avisa de que falta conectar
Odoo y no deja buscar ni crear.

Para trabajar contra un Supabase local (necesita Docker) con la seed de prueba:

```bash
npx supabase start     # API en http://127.0.0.1:56321, Studio en http://127.0.0.1:56323
npx supabase db reset  # aplica las migraciones y carga supabase/seed.sql
```

`seed.sql` trae los tres usuarios de prueba (`ana`, `carla`, `miguel`; contraseña `plexi2026`) y 13
pedidos con el modelo actual: cada uno con su cotización y sus líneas (productos, cortes y productos
terminados), código `P{AAMM}-{NNN}` puesto por la base y fechas relativas a hoy, así que siempre hay
vencidos, de hoy y próximos. Se escribe a mano; los productos y clientes son los del Odoo de pruebas.

Los puertos son la serie 563xx (no la 543xx por defecto) para convivir con otros proyectos de
Supabase en la misma máquina. En `.env.local`, `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:56321` y
la clave publicable que imprime `supabase start`.

Usuarios de desarrollo (contraseña `plexi2026` en los tres): `ana` (administración), `carla`
(logística), `miguel` (operaciones). **Se entra con el usuario, no con el correo**: el correo es el
identificador interno de Supabase Auth y `email_de_usuario()` traduce uno en otro antes de
autenticar.

**La primera vez que entra una cuenta, la app la manda a `/cambiar-contrasena` y no la deja pasar de
ahí.** La marca (`usuarios.debe_cambiar_password`) se pone sola al crear la cuenta y solo la baja su
dueño, después de cambiarla; la migración que la introdujo marcó también a las tres de arriba. Los
tests la bajan al empezar y la vuelven a dejar como estaba al terminar (`e2e/preparar.ts`); para
trabajar en local sin pasar por esa pantalla, se baja a mano desde el panel de Supabase.

## Cuentas y recuperación de contraseña

Las cuentas las gestiona Administración desde **menú de usuario → Usuarios** (`/usuarios`): crear
(usuario, nombre, rol y, si se tiene, el correo), registrar o cambiar el correo de recuperación,
enviarle el correo de recuperación, ponerle una **contraseña temporal** y desactivar o reactivar la
cuenta. Desactivar no borra nada: los pedidos y el historial conservan al autor. Todo eso va por la
Edge Function `administrar-usuarios`, que es la única que tiene la clave de servicio; la app web no
la guarda.

- **Correo de recuperación.** Al crear la cuenta, Administración puede ponerlo y queda confirmado de
  una vez. Si no, **la persona no pasa de la pantalla de bienvenida** (`/cambiar-contrasena`) hasta
  cambiar la contraseña inicial y registrar su correo (le llega un enlace de confirmación). Con él,
  *¿Olvidaste tu contraseña?* en el login (`/olvide-contrasena`) le manda un enlace para elegir otra.
  El correo de la cuenta *es* el de recuperación: Supabase Auth solo escribe a esa dirección, y un
  trigger copia el cambio a `usuarios.email` / `usuarios.email_recuperacion`. Se sigue entrando con
  el usuario, nunca con el correo.
- **Sin correo, o si no llega:** Administración usa **Contraseña temporal**. Se muestra una sola vez,
  se cierran las sesiones de esa cuenta y la persona debe cambiarla al entrar.
- **El correo no se revela.** La traducción usuario → correo (`email_de_usuario`) exige una clave que
  solo conoce el servidor de Next (`LOGIN_SECRET`), así que quien tenga la clave anon pública no
  puede sacar el correo de nadie. Esa clave está en la tabla `secretos_app` (fila `login`).

Configuración (en local ya la hacen `supabase/config.toml` y `seed.sql`; en el proyecto alojado es a
mano):

- **`LOGIN_SECRET`** en el hosting, igual al valor de la fila `login` de `secretos_app`. Se inserta una
  vez en el SQL Editor, con un valor aleatorio de al menos 16 caracteres, y nunca va en una migración:

  ```sql
  insert into public.secretos_app (nombre, valor) values ('login', '<valor aleatorio>');
  ```

  En local no hace falta definirla: `npm run dev` usa `plexi-login-dev-secreto`, el valor que pone
  `seed.sql` (hay que haber aplicado las migraciones y la seed, `npx supabase db reset`). Con un
  Supabase alojado sí hay que definirla en `.env.local` con el valor de `secretos_app`. En producción
  es obligatoria: sin ella el login avisa de que no está configurado.
- **Registro público apagado** (Authentication → Providers → Email → *Allow new users to sign up*
  desactivado). Las cuentas las crea Administración con la Edge Function; con el registro abierto,
  cualquiera con la clave publicable podría crearse una. Aunque lo hicieran, desde
  `20261209000100` el rol del perfil sale solo de `app_metadata` y una cuenta sin rol nace
  desactivada. Hay que volver a desplegar la Edge Function, que ahora manda el rol ahí.
- **Política de contraseñas** (Authentication → Sign In / Providers → Email): mínimo 8 caracteres y
  *letters and digits*, igual que `supabase/config.toml`. Los topes `timebox` e `inactivity_timeout`
  de las sesiones solo existen en el plan Pro.
- **Bloqueo por intentos**: 5 contraseñas falladas en 15 minutos bloquean al usuario (20 a una IP). Lo
  guarda `intentos_login` (migración `20261209000200`) y no necesita configuración.
- **Edge Function**: `npx supabase functions deploy administrar-usuarios`.
- **SMTP propio** (Authentication → SMTP). El de prueba de Supabase solo manda a miembros del equipo
  y con un tope mínimo. En local, los correos se ven en Mailpit (`http://127.0.0.1:56324`).
- **Plantillas** *Reset password* y *Change email address* (Authentication → Email templates): el
  enlace debe ser el de `supabase/templates/recovery.html` y `email_change.html`
  (`{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=…`). Con la plantilla por
  defecto también funciona, pero solo si se abre en el mismo navegador donde se pidió.
- **Secure email change: desactivado.** Si no, Auth exige confirmar también desde el correo viejo,
  que puede ser interno (`@plexiacril.test`) y no recibe nada.
- **Redirect URLs**: añadir `https://<tu-dominio>/auth/confirmar`, y como *Site URL* el dominio de
  la app. Opcional: `NEXT_PUBLIC_SITE_URL` fija la dirección que se manda a Auth; sin ella se
  deduce de la petición.

Al desplegar esto, las cuentas que ya existen sin correo quedan en la pantalla de bienvenida hasta
registrarlo: pon primero el SMTP, y registra sus correos desde `/usuarios` o avísales. Los tests de
punta a punta les ponen un correo ficticio mientras corren y lo quitan al terminar (`e2e/preparar.ts`).

## Datos de prueba en Odoo y Supabase

`npm run seed:odoo` llena el **Odoo de pruebas** con productos (planchas, materiales, accesorios y
servicios), tres clientes `SEED …` y sus cotizaciones (`sale.order`), y escribe
`supabase/seeds/cotizaciones.sql` con las cotizaciones de ejemplo que apuntan a esos ids.

- **Productos**: del Excel `supabase/seeds/productos.xlsx`. **Cada hoja es una categoría y cada fila un
  producto**: *Planchas* (material, ancho, largo, espesor, variante, detalle, código, alerta, nota),
  *Accesorios* (material, medida, variante, detalle, código) y *Servicios* (nombre, código). Las
  columnas se reconocen por la cabecera y `-` cuenta como vacío. Sin columna de nombre, se arma con
  las demás; sin columna de precio, se estima (planchas por área × espesor, accesorios por material:
  `PRECIOS_ACCESORIOS` en `scripts/seed-odoo-datos.mjs`). Un código repetido (`ACC001`) da un
  producto por fila; por eso los productos se identifican por código + nombre. Avisa de los códigos
  del catálogo de cortes que falten en el Excel.
- Lee las `ODOO_*` de `.env.local` y **no hace nada sin `ODOO_SEED_OK=1`**: mira la base que imprime
  antes. Se puede repetir; actualiza por `default_code` en vez de duplicar.

```bash
npm run seed:odoo -- --dry-run
```

```bash
ODOO_SEED_OK=1 npm run seed:odoo -- --stock
```

`--stock` pone existencias (necesita el módulo Inventario). Después, Supabase: en local
`npx supabase db reset` carga `seed.sql` y luego `seeds/cotizaciones.sql`; en el proyecto alojado, se
pega `supabase/seeds/cotizaciones.sql` en el SQL Editor (va después de `seed.sql`, usa a Ana). El
archivo del repo salió del Odoo falso: regenéralo contra tu Odoo para que los ids coincidan.

## Probarla

```bash
npm run lint
npm test               # Vitest: búsqueda, líneas, esquemas y el cliente de Odoo contra un Odoo falso
npm run build
npm run e2e            # Playwright; levanta `next dev` solo si no lo encuentra
```

`npm test` no necesita red ni base: lo de Odoo corre contra `e2e/odoo-falso.mts`, un Odoo de mentira
en memoria que habla la misma JSON-RPC. Playwright levanta ese mismo Odoo falso en el puerto 8069 y
arranca `next dev` apuntando a él, así que **ninguna prueba crea clientes ni cotizaciones en el Odoo
de la empresa**. Si ya tienes un `next dev` abierto con el Odoo real, Playwright lo reutiliza: por
eso `e2e/cotizaciones.spec.ts` comprueba primero que la app habla con el falso y, si no, se detiene
sin crear nada. Ciérralo y vuelve a correr. Con `E2E_URL` (contra un despliegue) esas pruebas se
saltan.

Para correrlos contra un Supabase **local** sin tocar el `next dev` que tengas abierto —o desde un
worktree, donde el del puerto 3000 sirve otro código— está `playwright.local.config.ts`: levanta la
app en el 3100 y el Odoo falso en el 8169.

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:<api> NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<local> \
  npx playwright test -c playwright.local.config.ts
```

Los tests de punta a punta corren **contra la base real**, que es la única que hay. Cada prueba crea
sus propias filas con el cliente prefijado `E2E` y las borra al terminar; ninguna toca los pedidos
del seed. Las pruebas del esquema son SQL y van aparte: `supabase/tests/README.md`.

## Desplegarla en Vercel

1. Importar el repositorio en Vercel con **Root Directory = `web/`**. El resto lo detecta solo
   (Next.js, `npm run build`, salida en `.next`).
2. Cargar las variables de `.env.example` en *Settings → Environment Variables*, en los tres
   entornos (Production, Preview y Development). Las de Odoo y la del agente son secretos: van
   sin `NEXT_PUBLIC_`. `ODOO_PASSWORD` acepta la contraseña del usuario de Odoo o, mejor, una API
   key suya (*Preferencias → Seguridad de la cuenta → Nueva clave API*). Ese usuario tiene que
   poder crear cotizaciones y contactos.
3. En Supabase, *Authentication → URL Configuration*: poner el dominio de Vercel como **Site URL** y
   añadirlo a **Redirect URLs**. Sin esto la sesión se crea y se pierde al primer refresco.
4. Desplegar y entrar una vez con cada rol. Lo que conviene mirar: que `/` reparta a cada uno a su
   vista, que la lista traiga pedidos (si no, es la RLS o las variables) y que un cambio de estado
   sobreviva a una recarga.

Para correr los tests contra el despliegue en vez de contra `localhost`:

```bash
E2E_URL=https://<dominio>.vercel.app npm run e2e
```

## Cómo está armado

El recorrido de punta a punta (cotización → pedido → estados → almacén, con quién hace cada paso)
está en [`docs/flujo-app.svg`](docs/flujo-app.svg); se edita en [`docs/flujo-app.excalidraw`](docs/flujo-app.excalidraw)
(excalidraw.com → *Abrir*, o la extensión de VS Code).
El proceso de compras (nacional e importación, con sus costos) está en
[`docs/proceso-compras.svg`](docs/proceso-compras.svg); se edita en [`docs/proceso-compras.excalidraw`](docs/proceso-compras.excalidraw).

- **Compras** (`/compras`, Administración y Logística): pre-compra → confirmar (orden de compra en
  Odoo, sin recibir) → Almacén la recibe por partes con *Recibir compra*. El costeo no se hace aquí.
- **Costos y precios** (`/costos-precios`, Administración), en dos costeos y un factor:
  - **1er costo** — botón *Costear*: se busca la orden y se cargan sus gastos (flete, DAM, aduana,
    almacén, tráiler, mano de obra…). El reparto está en `lib/costeo.ts` (puro, con pruebas): la
    mercadería va directa por ítem y cada gasto se reparte por valor o por kilos según lo que lo
    genera; el IGV, el IPM y la percepción son crédito fiscal y no suben el costo. Cerrar el costeo
    deja el costo de cada plancha en `costos_historial`.
  - **2do costo** — pestaña *Gastos de operar*: los gastos administrativos, financieros, del almacén
    propio y de ventas y despacho de cada mes, sobre el costo de lo vendido ese mes (calculado con
    Odoo: lo que salió a clientes × su 1er costo, o escrito a mano). La tasa que vale junta los
    últimos N meses: 2do costo = 1er costo × (1 + tasa).
  - **Precio** = 2do costo × factor (general, por material o por plancha) + IGV. Los precios elegidos
    se aplican en Odoo y quedan en `cambios_precio`.
  - **Gráfico** (`lib/costos-grafico.ts`): costo y precio de una plancha, comparar el costo de
    varias (por plancha, kg o m²) y el margen en el tiempo, filtrando material → color → espesor →
    medida.
  - Migraciones `20261218000100` y `20261220000100`; prueba en `supabase/tests/compras_costos.sql`.
- **Procesos** (`/procesos`, todos los roles, solo lectura): la biblioteca de procesos y puestos, es
  decir el manual de procedimientos (MAPRO) y el de organización y funciones (MOF). Tiene el mapa de
  los 14 procesos, la ficha de cada uno (SIPOC, diagrama de carriles, procedimiento, RACI,
  indicadores, control de versiones), los puestos (Área × Nivel N1–N5), la matriz RACI global y una
  guía. Todo es dato tipado en `lib/biblioteca/`: el diagrama sale de los pasos y las funciones de
  un puesto salen del RACI. El texto libre (políticas, guía) va en Markdown en
  `contenido/procesos/`. `lib/biblioteca/validar.test.ts` comprueba las reglas: una sola A y al
  menos una R por actividad, que todo actor exista y que los códigos sean coherentes. Un puesto aquí
  no es un rol de la app: cada puesto *cita* su rol y no cambia ningún permiso.

- `app/(app)/` — las vistas por rol. El layout carga los pedidos una vez y las cuatro páginas
  filtran sobre el mismo conjunto; `acciones.ts` son las Server Actions, el único camino de
  escritura en la base. `adjuntos-acciones.ts` es el de los archivos: el binario sube del navegador
  a Storage —el cuerpo de una Server Action está limitado a 1 MB y la RLS del bucket ya decide quién
  escribe—, y por la acción pasa solo la fila que lo registra.
- `app/login/`, `app/cambiar-contrasena/`, `proxy.ts` — sesión. En Next 16 `middleware.ts` está
  deprecado: el refresco de la sesión y el desvío al login viven en `proxy.ts`. Quién puede pasar de
  ahí lo decide `exigirSesion()` en `lib/sesion.ts`, que es también la que obliga al cambio de
  contraseña inicial.
- `lib/dominio.ts` — el contrato de tipos y los permisos por rol que usa la UI. La seguridad de
  verdad está en Postgres; esto solo decide qué se pinta.
- `lib/pedidos-servidor.ts` — lee la vista que le toca al rol (`pedidos_admin` / `_logistica` /
  `_operaciones`) y arma el `Pedido` que espera la UI.
- `lib/esquemas.ts` — los Zod que comparten formulario y Server Action.
- `lib/adjuntos.ts` — tipos admitidos, tope de 10 MB y la ruta dentro del bucket. Las corren el
  navegador y el servidor; quien corta de verdad es el propio bucket
  (`20260901000500_adjuntos_limites.sql`).
- `components/ui/` — primitivas sobre Base UI. `campo.tsx` es el que enlaza etiqueta, control, ayuda
  y error; todo campo de formulario pasa por ahí.
- `supabase/migrations/` — la fuente de verdad del modelo. Una migración nueva se aplica con
  `npx supabase db push` y se verifica con su archivo de `supabase/tests/`.
- **Cotizaciones** (`app/(app)/cotizaciones/`): la lista, `nueva` y el detalle; el chat del
  asistente vive en `asistente/`. Cliente y productos son de Odoo: la tabla `cotizaciones` guarda la
  relación (N:1 con el cliente, N:N con los productos vía `cotizacion_productos`, 1:1 con la
  `sale.order`) y una foto de los nombres. Cada alta se guarda primero en Supabase y después se crea
  en Odoo; si Odoo falla, queda en `error` con el motivo y el detalle ofrece reintentar, que no
  duplica (la orden lleva la marca de la fila en *Documento origen*). Lo que crea el asistente se
  registra solo, después de responder al chat.
  Desde el detalle, **Crear pedido** abre `/pedidos/nuevo?cotizacion=<id>` con lo cotizado ya
  llenado y pide elegir si va para el **taller o la tienda** (`ubicacion_actual`). `crear_pedido`
  vincula la cotización en la misma transacción (`cotizaciones.pedido_id`, una sola vez) y después
  la `sale.order` se confirma en Odoo; si Odoo falla, el pedido queda igual y la cotización ofrece
  *Confirmar en Odoo*.
  **Borrador → enviada → reemplazada** (`cotizaciones.estado`): una cotización se **edita** mientras es
  borrador (`/cotizaciones/<id>/editar`: cliente, productos, notas; un corte o un producto terminado se
  conserva tal cual o se quita y se vuelve a agregar) y los cambios se llevan a la misma `sale.order`;
  si Odoo falla queda `error_edicion` y no se puede enviar ni sacar un pedido hasta reintentar.
  **Marcar como enviada** (o compartirla por WhatsApp, Gmail, enlace o PDF) la bloquea: lo cotizado ya
  no cambia, lo impide la base (`cotizacion_guardar_estado`), y una con pedido tampoco se edita. Para
  cambiarla, **Nueva versión** copia todo a un borrador v2 con su propia `sale.order`
  (`reemplaza_a`); al enviar la v2, la v1 queda *reemplazada* y se cancela en Odoo. «Aprobada» no es un
  estado: es tener pedido.
- `lib/odoo/` — el cliente de Odoo. `rpc.ts` es la única costura (JSON-RPC clásica, de la 14 a la
  19; para JSON-2 solo cambia ese archivo). `indice.ts` guarda clientes y productos en la memoria
  del servidor y los mantiene al día por `write_date`, para buscar al ritmo del teclado.
- `lib/busqueda-inteligente.ts` — el buscador: el código manda (`AC-003`, `ac 003` y `AC003` son lo
  mismo; un código exacto va primero y un lector de códigos de barras agrega con Enter), cada
  palabra en cualquier orden, sin tildes y con errores de tipeo, y desempata lo más cotizado.
- `lib/cortes/` — el cálculo de un corte ("10 piezas de 60×80 en acrílico de 3 mm"), puro: corre
  igual en el navegador y en el servidor. `optimizador.ts` acomoda las piezas en planchas con
  cortes de guillotina (prueba cuatro órdenes y se queda con el mejor); `cobro.ts` decide qué se
  cobra de cada plancha —el cuarto o la media donde las piezas *realmente* caben, con recargo, o
  la plancha entera— y deja el resto como sobrante; `laser.ts` y `manual.ts` son el servicio;
  `calcular.ts` lo junta y ordena los formatos de plancha por precio.
- **Configuración** (`app/(app)/configuracion/`, solo Administración): los precios de corte (tabla
  del láser, corte manual por espesor, recargo, grosor del corte) y el catálogo de planchas
  (`grupos_plancha` → `formatos_plancha`, cada formato con su código de Odoo). Los parámetros se
  guardan en `configuracion`; un valor que falte o no sirva cae a su defecto
  (`lib/cortes/config.ts`), así que una tabla mal escrita no deja a la tienda sin cotizar. El
  precio de la plancha no se guarda: sale de Odoo por el código.
- **Cortes en la cotización** (`components/cortes/`): junto al buscador de productos, *Corte a
  medida* abre el editor: material, tipo de corte y piezas. El cálculo corre en el navegador a cada
  tecla sobre todos los formatos de ese material (los precios vienen del índice de productos,
  `/api/cortes/precios`), se queda con los tres formatos más pequeños en los que caben todas las
  piezas (aunque desperdicien más: los grandes se guardan para las medidas grandes) y solo por esos
  pregunta el stock a Odoo, una vez (`/api/cortes/stock`); queda elegido el más pequeño con
  planchas suficientes. Al
  guardar, el servidor rehace el cálculo (`prepararCorte`) y, si el total ya no coincide con el
  que se mostró, lo rechaza. La línea guarda el cálculo entero en `cotizacion_productos.corte`
  (`lib/cortes/guardado.ts`): es lo que se cotizó, y de ahí sale el plano. A Odoo va como una
  línea de plancha por cada precio distinto ("2 completas", "1 media") más el servicio de corte.
- **Pedidos con productos de Odoo** (`components/nuevo-pedido-form.tsx`): un pedido se arma como
  una cotización —cliente, productos y cortes con los mismos buscadores y el mismo editor— más lo
  suyo (a dónde va, cuándo, cómo se paga). Detrás de cada pedido hay una cotización:
  `registrarPedido` la guarda (`lib/cotizaciones-registro.ts`), la crea en Odoo (de ahí el total
  con impuestos), registra el pedido enlazado y confirma la orden, que es lo que reserva el stock.
  Si Odoo falla, el pedido queda registrado igual y se reintenta desde la cotización. El taller ve
  las líneas sin precios por `lineas_de_pedido()` (migración `20261110000300`), y las planchas
  realmente usadas se anotan con `anotar_planchas_usadas()`.
- **El stock al terminar** (`lib/pedido-odoo-servidor.ts`, `lib/odoo/entregas.ts`): el detalle del
  pedido muestra sus productos y cortes con el plano de cada plancha (`components/lineas-pedido.tsx`).
  Al pasar a **Listo** se pregunta cuántas planchas se usaron en cada corte —llegan las calculadas— y
  se valida la entrega de la venta en Odoo con eso: es lo que baja el stock. Lo que no salió no deja
  entrega pendiente. Al **anular** un pedido que no terminó, la venta se cancela en Odoo y lo
  reservado queda libre; si el stock ya bajó, no se toca (la devolución se hace en Odoo). Si Odoo
  falla, el pedido se mueve igual y el detalle ofrece *Reintentar*. Supone la entrega en un paso
  (la configuración por defecto del almacén). Todo pasa por funciones de la base
  (`odoo_de_pedido()`, `anotar_stock_de_pedido()`, `anotar_anulacion_en_odoo()`, migración
  `20261111000100`) porque quien mueve el pedido puede ser el taller, que no lee `cotizaciones`.
- **El comprobante desde la app** (`lib/odoo/facturas.ts`, `components/emitir-comprobante.tsx`):
  Administración emite la factura o boleta en Odoo con *Emitir comprobante*, en el panel de pago del
  pedido, cuando quiera. Elige el tipo (sugerido por el RUC o DNI del cliente), el plazo de pago (el del
  pedido; se busca el `account.payment.term` de esos días y, si no hay, se pone el vencimiento a mano),
  la orden de compra, que va sola en la Referencia (`ref`: la columna «ORDEN COMPRA / PEDIDO» del PDF),
  y los abonos (método, banco, operación y monto), que van en las Notas (`narration`: las «Observaciones»).
  La factura se crea con el asistente de la venta (`sale.advance.payment.inv`), como el botón de
  Odoo, y se publica: la localización peruana la manda a SUNAT. El número que da Odoo queda como
  comprobante del pedido (`anotar_factura_de_pedido()`, migración `20270101000100`). Se puede
  repetir: una venta ya facturada devuelve su factura, y un borrador de un intento anterior se
  completa en vez de crear otro. Si Odoo falla, queda el motivo y el botón pasa a *Reintentar*. Si
  los productos se facturan por lo entregado, primero hay que pasar el pedido a Listo.
  `npm run odoo:facturacion` (solo lee) muestra los plazos, tipos de documento, diarios y campos de
  la factura de ese Odoo.
  - **Los abonos como pagos en Odoo** (`lib/odoo/pagos.ts`, `lib/pagos-odoo-servidor.ts`, migración
    `20270103000100`): al emitir el comprobante, y en cada abono posterior, la app registra cada abono
    como pago de la factura con el asistente *Registrar pago* (`account.payment.register`). El diario
    es el de lo que entró: *Efectivo*, o el banco de la cuenta donde se depositó, que se elige al
    registrar el abono (Yape / Plin sale con la cuenta marcada *Recibe Yape / Plin* en Configuración).
    El diario de un banco se reconoce por el número de la cuenta sin guiones, en su nombre o en su
    cuenta bancaria. El memo del pago lleva `[app <id>]`: reintentar no lo duplica. Nunca se paga de
    más: si la factura debe menos, se registra lo que debe. Lo que falla queda en el abono y el
    detalle ofrece *Registrar abonos en Odoo*. Estos cobros ya no pasan por el Punto de Venta: no salen en
    su cierre de caja.
- **La hoja de corte** (`/pedidos/<código>/hoja-de-corte`, `components/hoja-corte.tsx`): se abre desde
  *Productos y cortes* y se imprime en A4. Lleva los datos del pedido y sus indicaciones (sin la lista
  de productos que el detalle repite, `lib/hoja-corte.ts`), y por cada corte la lista de medidas
  numeradas y cada plancha a escala: de dónde sale (plancha nueva o sobrante), qué piezas lleva, el
  primer corte cuando se cobra una fracción y lo que vuelve al almacén. Tiene casillas para ir
  marcando y un hueco para las planchas usadas. No muestra precios a nadie. Al imprimir se esconde el
  menú de la app y el tema oscuro no aplica: `globals.css` solo lo activa en pantalla.
- **DXF para RDWorks** (`lib/cortes/dxf.ts`, botón en cada corte láser de la hoja de corte): descarga
  las planchas del corte en un solo DXF R12 en milímetros, solo con `LINE`, una al lado de la otra y
  separadas 50 mm. Se abre en RDWorks con *Archivo → Importar*. Cada capa tiene su color, que en
  RDWorks es su capa: **rojo** `CORTE` (los contornos; un borde que comparten dos piezas sale una
  sola vez y lo que cae sobre el canto no se corta), **verde** `GRABADO` (el número de la pieza con
  trazos, para marcar con poca potencia), **azul** `PRIMER_CORTE` (separa lo que se cobra del
  sobrante; va al final) y **gris** `PLANCHA` (el contorno de referencia, con la salida apagada). Los
  contornos se corren medio *grosor del corte láser* de Configuración hacia afuera, para que la pieza
  salga a su medida, sin pisar nunca a una vecina.
- **El almacén** (`/almacen`, los tres roles; migraciones `20261205000100` y `20261205000200`): el stock
  de cada plancha y cada accesorio en cada almacén, los sobrantes y los ingresos. Hay un **taller**
  (Católica: corta láser y fabrica los productos terminados), una **tienda** (Andahuaylas: algunos
  cortes manuales) y los **depósitos** que se quieran (Esmeraldas). Cada almacén es un
  `stock.warehouse` de Odoo que la app crea por su código corto (AND, CAT, ESM) la primera vez que
  hace falta (`lib/odoo/almacenes.ts`, `lib/almacenes-servidor.ts`); el stock de cada uno se lee de
  Odoo con `qty_available` en el contexto de su ubicación. Administración y Logística (`gestiona_stock()`
  en la base) **ingresan stock** —una compra es una orden de compra de Odoo (módulo Compras) con proveedor, guía o
  factura y costo, confirmada y recibida en el almacén (las anteriores a esto se vinculan con
  `npm run odoo:vincular-compras`); un ajuste es un inventario con lo contado— (`ingresos_stock`, guardados antes de ir
  a Odoo para reintentar si falla), **crean productos** —una plancha nueva sigue la serie `PL0001`; un
  accesorio, el prefijo de su categoría (`ACC055`, `PEG020`)— y administran los almacenes. Solo
  Administración **cambia precios** (el `list_price` de Odoo, y el de un sobrante en la app). El taller
  ve todo sin precios y sin poder cambiarlo. Las planchas se filtran por material, espesor, color y
  formato; los accesorios, por su categoría, que es de la app (`categorias_accesorio`, `accesorios`).
  Cada color tiene su propio código en Odoo: ya no hay códigos compartidos entre colores.
- **Transferencias y avisos de "mover stock"** (migración `20261205000300`): una **transferencia**
  pasa planchas, accesorios o sobrantes de un almacén a otro en dos pasos. Al **enviarla**
  (Administración y Logística) sale del origen a la ubicación *Tránsito Plexiacril* de Odoo, que no
  es de ningún almacén; al **recibirla** (cualquiera que vea el almacén: el taller recibe lo que le
  llega) entra al destino. Son dos transferencias internas de Odoo, que se buscan por su origen
  (`App Plexiacril TRF-00001 envío` / `recepción`) para que reintentar no duplique; un sobrante viaja
  como su lote y, mientras está en camino, queda `en_transito` y ningún corte lo reserva
  (`transferencias_stock`, `lib/transferencias-servidor.ts`). El **almacén de despacho** lo decide el
  stock: el taller si algo se produce allí; si no, el que tiene todo lo suelto (la tienda primero) o,
  si ninguno, el que más cubre; un depósito nunca despacha, y se puede cambiar en la cotización
  (`lib/faltantes.ts`). Al **registrar el pedido** se calcula qué le falta con el stock libre de Odoo
  (`free_qty`): las planchas de un corte donde se corta, el material de un producto terminado en el
  taller y lo suelto en el almacén de despacho. Lo que falta queda en `faltantes_stock` con el origen
  sugerido (el otro de taller y tienda, después los depósitos; si nadie tiene, "hay que comprar"), y
  `avisar_faltantes()` encola un aviso `mover_stock` para Administración y Logística. Se resuelve
  desde la pestaña **Por mover**, con la transferencia ya armada; al recibirla, el aviso queda
  resuelto. El pedido muestra lo que le falta, y la cotización, lo que faltaría con su despacho.
- **Bajas, conteos y casos** (migración `20261205000400`): nada de esto cambia el stock por sí solo.
  Logística (o Administración) **reporta una baja** —una plancha rota, un accesorio fallado, un
  sobrante perdido— y queda un **caso** pendiente (`casos_stock`, `CAS-00001`). Un **conteo físico**
  (`conteos_stock`, `CNT-00001`; pestaña Conteos) es de un almacén y de lo que se elija (planchas de un
  material, accesorios de una categoría, sus sobrantes) y es **ciego**: la lista no dice cuánto
  debería haber. Se guarda en varias vueltas y, al enviarlo, se compara con el stock de Odoo en ese
  almacén; cada diferencia (y cada sobrante que "no está") es otro caso. Se avisa a Administración
  (`avisar_casos()`, aviso `caso_stock`), que investiga y **cierra cada caso con una razón obligatoria**
  (`cerrar_caso()`, solo Administración): **aplicarlo** cambia Odoo —una baja es un desecho
  (`stock.scrap`), una diferencia es una transferencia interna desde o hacia la ubicación de ajustes,
  por la diferencia y no por lo contado, para no pisar lo que se movió desde el conteo—, las dos con
  el código del caso como origen para que reintentar no duplique; **descartarlo** deja el stock como
  está (apareció, se contó mal). Un sobrante dado de baja sale del almacén (`lib/casos-servidor.ts`,
  `lib/conteos-servidor.ts`).
- **Kárdex** (clic en el código de una plancha o accesorio; "Historia" en un sobrante; los tres roles):
  los movimientos hechos en Odoo (`stock.move.line`) en los almacenes de la app, con su nombre —compra,
  ajuste, transferencia, baja, ajuste de conteo, venta o producción de un pedido (con enlace), o lo
  que alguien hizo directo en Odoo— y el saldo calculado hacia atrás desde el stock de hoy
  (`lib/kardex.ts`, `lib/kardex-servidor.ts`).
- **Rotación de inventario** (`/metricas`, pestaña *Productos*; migración `20261230000100`): por cada
  plancha y accesorio del almacén, rotación anual, días de inventario, valor en stock (a `standard_price`),
  ABC, «sin movimiento» (con stock y 3 meses sin salir) y cuánto reponer. Odoo no se consulta al abrir la
  vista: `lib/rotacion-servidor.ts` guarda un resumen por producto y mes (`rotacion_mensual`: ventas netas
  de devoluciones, producción, bajas/ajustes, compras y el stock de cierre, rehecho hacia atrás desde el de
  hoy) y el stock/costo de hoy (`rotacion_productos`). Salida = todo lo que sacó stock de la empresa; las
  transferencias entre almacenes no cuentan. La primera vez trae 12 meses; después solo recalcula los últimos
  2, para recoger reembolsos tardíos. Lo refresca el cron diario `/api/cron/rotacion` (`vercel.json`; pide
  `CRON_SECRET` y `SUPABASE_SERVICE_ROLE_KEY`) o el botón *Actualizar desde Odoo* (con la sesión de
  Administración). La aritmética está en `lib/rotacion.ts`. Además del total, cada mes guarda cuántas salidas
  a clientes hubo y la mayor (migración `20261231000100`): con eso la vista muestra mediana y promedio mensual,
  concentración en una venta y una etiqueta de regularidad, y **Reponer** y **Días de inventario** usan la
  mediana para que una venta mayorista no los infle.
- **Sobrantes** (pestaña del almacén; `/sobrantes` lleva ahí): los pedazos de plancha que vuelven a
  un almacén. En Odoo cada uno es un lote del producto *Sobrante* de su material (`SOB-<código de la
  plancha más chica del grupo>`, almacenable y con lotes), con una unidad en stock **en la ubicación
  de su almacén** y su medida en `x_largo` / `x_ancho`. La app crea el producto y esos dos campos la
  primera vez (`lib/odoo/sobrantes.ts`; crear campos pide un usuario de Odoo con permiso de
  administración). La tabla `sobrantes` es su espejo (migración `20261112000100`, con `almacen_id` y
  `precio_venta` desde `20261205000100`): se busca por material, por almacén y por la medida que hace
  falta, quien gestiona el stock registra a mano los que ya están en un almacén, cambia la ubicación
  dentro de él (texto libre, va a la nota del lote) y se imprime la etiqueta con QR
  (`/sobrantes/<código>/etiqueta`, 80 × 50 mm). Su precio de venta es el que fija Administración o, si
  no, el costo de su parte de la plancha por el factor de Configuración (`config_almacen()`).
  *Sincronizar con Odoo* reconcilia la tabla con el stock de Odoo, que es el que manda
  (`lib/sobrantes-servidor.ts`), y ubica cada lote en el almacén donde está. Media o cuarta parte de un
  formato queda marcada como estándar. Con un lado menor que el retazo mínimo de la configuración no
  se registra.
- **Dónde se produce**: el láser y los productos terminados, en el taller; un corte manual, donde
  diga quien cotiza (por defecto, la tienda). El cálculo usa solo los sobrantes de ese almacén, y la
  orden de fabricación consume de él (`picking_type_id` de su almacén) y deja lo producido en el
  almacén de donde sale la venta (`warehouse_id` de la `sale.order`, que decide el stock: ver
  Transferencias; se guarda en `cotizaciones.almacen_despacho_id`). Al pasar a **Listo** se
  dice a qué almacén se fue cada sobrante, en los cortes y en los productos terminados; la orden lleva
  un subproducto por almacén de destino.
- **Los cortes con piloto en la venta** (`lineasParaOdoo` en `lib/cotizaciones-servidor.ts`,
  `lib/produccion-servidor.ts`): encendido para todos los materiales desde `20261205000100`, un corte
  se vende igual que sin piloto, con sus **planchas** (una línea por precio: entera, media, cuarto…) y
  el servicio, para poder facturarlo. Cada sobrante del almacén que usa va como una línea propia del
  producto *Pieza* de su material (`SOB-<código>`, en Odoo "PIEZA …", vendible y por lotes),
  cantidad 1 al precio que se cobró. Al registrar el pedido el acomodo se rehace con los sobrantes
  de ese momento; antes de confirmar, la venta de Odoo se pone al día con lo que de verdad se usa
  (lo cobrado de más o de menos lo absorbe el servicio: el total es el cotizado). Los cortes ya no
  tienen orden de fabricación. Al pasar a **Listo**, el diálogo propone los pedazos que vuelven al
  almacén (las zonas libres que no son retazo); el taller los mide, les pone ubicación, quita o
  agrega. Se guardan en `sobrantes` y entran a Odoo como un lote cada uno (con `x_largo` /
  `x_ancho`, en su almacén); después la entrega saca las planchas usadas y cada pieza del almacén con
  su lote exacto. Un sobrante nacido de un corte solo entra a Odoo al terminar su pedido:
  *Sincronizar* no lo crea por su cuenta. Los cortes cotizados antes con *Corte a medida*
  (`CAM-<código>`, en m²) conservan su orden de fabricación y se cierran como entonces
  (`lib/odoo/produccion.ts`, migración `20261112000200`).
- **El reuso de sobrantes** (piloto): el cálculo de un corte usa primero los sobrantes disponibles del
  material en el almacén donde se corta, del más chico al más grande y los estándar
  al final; el precio no cambia, es el de planchas nuevas. Al registrar el pedido, el acomodo se
  rehace con lo disponible en ese momento y esos sobrantes quedan reservados en la misma transacción
  (`reservar_sobrantes_de_corte()`, migración `20261112000300`; si otro pedido se lleva uno, se rehace
  sin él). La entrega de la venta los saca por lote; al terminar el pedido quedan consumidos y, si
  el pedido se anula, vuelven a estar disponibles. `pedido_id` dice de qué corte nació un sobrante;
  `reserva_pedido_id`, quién lo tiene reservado o lo consumió.
- **Segmentos de marketing** (`/marketing`, pestaña *Contactos*; migración `20270202000100`;
  `lib/marketing/clasificar*.ts`): el botón ✨ de un contacto (o *Analizar no clasificados*, de a 3
  mientras la pestaña siga abierta) propone su rubro entre segmentos fijos (`SEGMENTOS` en
  `lib/marketing/tipos.ts`). Con RUC, busca en Google por Serper (`SERPER_API_KEY`) su web y sus
  redes y lee hasta dos webs; las redes no se abren, basta lo que muestra Google. Si viene de Odoo
  suma lo que compró, que es lo único que hay para una persona natural. El modelo, con su propia
  clave de Inferhub (`MARKETING_INFERHUB_API_KEY`, para medir su consumo aparte), elige el
  segmento y solo puede devolver enlaces que salieron de lo leído. Queda *por revisar* hasta
  que una persona lo confirma en el diálogo, y una campaña con segmentos
  elegidos solo llega a contactos confirmados. La importación de Odoo trae RUC, correo, web y ciudad
  sin pisar lo que ya se editó.
- **Filtros y correos de contactos** (`lib/marketing/contactos.ts`): la lista se filtra por tipo,
  segmento, negocio (con RUC, RUC 20) o persona (sin RUC), por tener teléfono o correo, y puede ocultar
  a los «no contactar». *Exportar correos* baja en CSV los correos de lo filtrado (sin repetidos ni
  «no contactar») para una herramienta de correo. El correo de Odoo se limpia al importar (el primero
  válido, en minúsculas) y se puede editar a mano.

## Agente de WhatsApp: mensajes partidos

Cuando el cliente escribe en varios mensajes ("Buen día" / "Policarbonato de 4mm" / "El precio"), el agente decide con una llamada corta si le falta otro mensaje (`lib/agente-whatsapp/completitud.ts`). Si falta, espera `AGENTE_WA_ESPERA_SEGUNDOS` (40 por defecto) dentro de `after()`; si no, responde ya. Cada mensaje nuevo invalida la espera del anterior, así que una ráfaga se responde **una sola vez**.

Red de seguridad: si la función que esperaba se corta (deploy, timeout), un cron de la base (`despachar-whatsapp-pendientes`, cada minuto) llama a `/api/whatsapp/pendientes`. Hay que cargar **una sola vez** sus secretos en Vault (SQL editor de Supabase); hasta entonces el cron no hace nada y deja un warning:

```sql
select vault.create_secret('https://<tu-dominio>/api/whatsapp/pendientes', 'url_whatsapp_pendientes');
select vault.create_secret('<el mismo valor que AGENTE_WA_SECRETO>',        'clave_whatsapp_pendientes');
```

Tiempos máximos (`limites` en `lib/agente-whatsapp/whatsapp-servidor.ts`): si una respuesta se cuelga, la conversación pasa a "necesita atención" antes de que Vercel corte la función a los 300 s, y el log dice en qué paso fue (`[whatsapp] tiempo agotado al …`). Los errores de las pantallas "no se pudo mostrar" quedan en el log como `[vista]`.

Prueba SQL: `npx supabase db query --linked -f supabase/tests/agente_whatsapp_agrupar.sql`.
