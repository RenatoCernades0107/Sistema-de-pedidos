# Fase 1 — Análisis del sistema e integración de la tienda

Alcance de la tienda en esta etapa: **corte láser a medida** y **planchas enteras**.
Accesorios y productos terminados siguen ocultos (`tienda/lib/config/modulos.ts`).

Este documento es el resultado del análisis de solo lectura del sistema administrativo
(raíz del repo). No se modificó nada del sistema para escribirlo.

## 1. Lo que ya existe y se reutiliza tal cual

| Necesidad de la tienda | Ya existe en el sistema | Estado |
| --- | --- | --- |
| Catálogo de planchas (material, color, espesor, formatos) | `grupos_plancha` → `formatos_plancha` (Supabase), cada formato con `codigo_odoo`. `lib/cortes-servidor.ts: cargarCatalogoPlanchas()` | Completo |
| Precio de cada plancha | Odoo (`list_price` por `default_code`), con índice en memoria: `lib/odoo/catalogos.ts: productosPorCodigo()` | Completo |
| Cálculo de un corte (acomodo, fracción cobrada, tiempo láser, total) | `lib/cortes/calcular.ts: calcularCorte()` — **puro**, ya corre en navegador y servidor | Completo para rectángulos |
| Optimizador de guillotina | `lib/cortes/optimizador.ts` (ya copiado idéntico en la tienda) | Completo |
| Cobro por fracciones (1/16 … 3/4, recargos) | `lib/cortes/cobro.ts` + fracciones en Configuración | Completo |
| Tarifas de corte (tabla láser por espesor, costo por minuto, kerf, margen) | Tabla `configuracion` (clave `cortes`) + `lib/cortes/config.ts` con defectos seguros | Completo |
| Recalcular en el servidor y rechazar si cambió el precio | `prepararCorte()` en `lib/cortes-servidor.ts` | Completo (para cotizaciones internas) |
| Stock por almacén y libre (`free_qty`) | Odoo por almacén (`lib/almacenes-servidor.ts`, `lib/faltantes.ts`) | Completo |
| Sobrantes reutilizables en el acomodo | `sobrantes` + `reservar_sobrantes_de_corte()` | Piloto activo |
| Cotización → pedido, con orden en Odoo y reintentos | `cotizaciones` (con `canal`), `crear_cotizacion`, `registrarPedido`, `crear_pedido` | Completo |
| Comprobante (boleta/factura SUNAT) | `lib/odoo/facturas.ts` | Completo, emisión manual |
| Plano y DXF para RDWorks del corte | `lib/cortes/dxf.ts`, hoja de corte | Completo |
| Patrón de API servidor-a-servidor con clave | `APP_API_KEY` / `X-API-Key` (agente de cotizaciones) | Existe |

**Conclusión:** no hace falta reescribir ni duplicar la lógica de precios ni de cortes: la
tienda debe usar `calcularCorte()` y los precios de Odoo **a través del sistema**.

## 2. Lo que falta o hay que ampliar

| Hallazgo | Detalle | Propuesta |
| --- | --- | --- |
| **Formas no rectangulares** | `calcularCorte()` calcula el tiempo de láser con el perímetro del rectángulo (`tiempoLaser`). Un círculo o un anillo se cobraría como su caja. Ya existe `tiempoLaserPorPerimetro()` (lo usa el CAD). | Ampliar `PiezaPedida` con `perimetroMm?` e `inicios?` **opcionales**: si vienen, se usa el contorno real; si no, todo sigue igual. Cambio aditivo, con pruebas. |
| **Compatibilidad con láser por material** | No está modelada: la tabla del láser es por espesor, sin material (PVC o policarbonato no deberían ofrecerse). | Columna `laser boolean default false` en `grupos_plancha` (o una lista en Configuración). Aditiva. |
| **Qué se publica en la tienda** | No hay marca de "visible en la tienda" ni fotos/descripciones públicas. | Columna `publicar_en_tienda boolean default false` en `grupos_plancha` (y `formatos_plancha`). Aditiva; Administración la activa desde Configuración. |
| **Canal e-commerce** | `canal_cotizacion` = `tienda` \| `whatsapp`. | `alter type … add value 'ecommerce'`. Aditivo. |
| **Acceso sin sesión de personal** | Todo se lee con la sesión de quien entra y la RLS solo deja ver precios y catálogo a Administración. La tienda no tiene usuarios del sistema. | Rutas nuevas en el sistema que usan la clave de servicio **solo en el servidor**, devuelven únicamente datos públicos y exigen una clave propia de la tienda (ver §3). |
| **Clientes de la tienda** | Los clientes viven en Odoo (`res.partner`); no hay cuentas de cliente. | Fase 3: checkout como invitado → se busca/crea el `res.partner` por DNI/RUC (ya hay lógica de contactos). Cuentas de cliente, después. |
| **Pagos** | No hay pasarela. | Fase 5. Mientras tanto: transferencia/pago contra validación manual. |

## 3. Arquitectura propuesta

```
 navegador ──► tienda (Vercel, Next)            sistema (Vercel, Next)               datos
              /api/precio, /api/pedidos  ──►   /api/tienda/v1/*   ──────────────►   Supabase (service role, solo servidor)
              (servicios/api/*.ts)              X-Tienda-Key (secreto compartido)    Odoo (ODOO_*)
              nunca ve la base ni Odoo          calcularCorte(), cobro, config       
```

- **El sistema es el backend de la tienda.** Las rutas `/api/tienda/v1/*` viven en la app
  administrativa porque ahí ya están la lógica, las credenciales de Supabase/Odoo y las pruebas.
  Son rutas **nuevas**: no cambian ninguna pantalla ni flujo existente.
- **Autenticación servidor-a-servidor**: cabecera `X-Tienda-Key` = `TIENDA_API_KEY` (variable
  propia en cada proyecto de Vercel, distinta por entorno). El navegador del cliente nunca la ve:
  llama a la API de la tienda, y esta al sistema.
- **Datos públicos únicamente**: las respuestas no incluyen costos, `standard_price`, márgenes,
  proveedores ni la configuración interna; solo precios de venta y el resultado del cálculo.
- **El servidor decide el precio**: la tienda puede mostrar una vista previa, pero el total que
  vale es el que devuelve `cotizar`, y al crear el pedido se recalcula otra vez (como
  `prepararCorte`).
- **Sin duplicar datos**: la tienda no guarda catálogo, precios ni stock; los pide al sistema
  (con caché corta, p. ej. 60 s, para el catálogo).

### Endpoints v1 (primer corte, solo lectura)

| Método | Ruta | Devuelve |
| --- | --- | --- |
| `GET` | `/api/tienda/v1/materiales` | Grupos publicados: material, color, espesor, `laser`, formatos (cm) con precio de venta y disponibilidad (sí/no/bajo pedido) |
| `POST` | `/api/tienda/v1/cortes/cotizar` | Para `{ grupoId, piezas: [{ ancho, alto, cantidad, perimetroMm?, inicios? }] }`: formato elegido, planchas con su acomodo y fracción cobrada, material, servicio, total, plazo. Con `calcularCorte()` |

Después (Fases 2–3): `POST /cortes/reservar-precio` (cotización válida N minutos),
`POST /cotizaciones` y `POST /pedidos` (canal `ecommerce`, idempotentes con
`claveIdempotencia`), `GET /pedidos/{codigo}` (seguimiento con token).

## 4. Cambios en la tienda

- `lib/servicios/api/` implementa las mismas interfaces que `mock/` llamando a `/api/tienda/v1`.
  Se elige con `TIENDA_FUENTE_DATOS=api`. La interfaz no cambia.
- El editor de corte láser pide el precio al servidor (con retardo corto al escribir) y dibuja el
  acomodo que devuelve el servidor. La lógica de demostración (`precios/simulado`,
  `laser/optimizacion.ts`) queda solo para el modo `mock`.
- Las formas mandan su perímetro real y sus inicios de corte; el acomodo sigue siendo por
  rectángulo envolvente (igual que hoy en el sistema).

## 5. Entornos

| Entorno | Tienda | Sistema | Datos |
| --- | --- | --- | --- |
| Desarrollo | `localhost:3100`, `TIENDA_FUENTE_DATOS=mock` o `api` | `localhost:3000` | Supabase local + Odoo de pruebas |
| Pruebas (preview) | Preview de `plexiacril-tienda` | Preview del sistema | **Por confirmar**: Supabase/Odoo de pruebas |
| Producción | `tienda.plexiacril.com` (Fase 5) | `sistema.plexiacril.com` | Producción |

## 6. Riesgos y cómo se cubren

| Riesgo | Mitigación |
| --- | --- |
| Exponer precios/costos internos | Respuestas con lista blanca de campos; prueba que falla si aparece un campo no permitido |
| Abuso de la API (scraping, carga) | Clave servidor-a-servidor + límite de frecuencia en la tienda y en el sistema; tope de piezas (`MAX_PIEZAS`) |
| Romper el sistema actual | Solo rutas y columnas nuevas; `perimetroMm` opcional con pruebas de que los cálculos existentes no cambian (`npm test` del sistema) |
| Odoo lento o caído | Índice en memoria que ya existe; la tienda muestra "precio no disponible, solicita cotización" en vez de inventar uno |
| Precio desactualizado entre ver y pagar | Recalcular al crear el pedido y avisar si cambió (mismo criterio que `prepararCorte`) |

## 7. Plan de la Fase 1 por pasos

Decisiones del propietario (dic. 2026): los entornos de prueba leen **producción en solo
lectura**; las migraciones se prueban **primero fuera de producción** (Supabase local con
todas las migraciones y la semilla) y se aplican en producción con su aprobación; la
disponibilidad se calcula con el stock libre de **tienda + taller**.

| Paso | Estado |
| --- | --- |
| 1. `perimetroMm?`/`inicios?` en `PiezaPedida` (`lib/cortes/laser.ts`) + pruebas | ✅ Hecho. Los cálculos existentes no cambian. |
| 2. Migración `20270103000100_tienda_online.sql` (`laser`, `publicar_en_tienda`, canal `ecommerce`) + casillas en Configuración → Catálogo de planchas + `supabase/tests/tienda.sql` | ✅ Hecho y probado en Supabase local. **Pendiente: aplicar en producción** (con aprobación). Si el código llega antes que la migración, el catálogo se lee como antes. |
| 3. `GET /api/tienda/v1/materiales` y `POST /api/tienda/v1/cortes/cotizar` (`lib/tienda/`), con `X-Tienda-Key`, lista blanca (`publico.ts` + pruebas) y solo lectura | ✅ Hecho y probado con Supabase local + Odoo falso. |
| 4. Tienda: `servicios/api/` + editor de corte con precio y acomodo del servidor | ✅ Hecho y probado de punta a punta en local (sistema con Supabase local + Odoo falso, tienda con `TIENDA_FUENTE_DATOS=api`). Ver abajo. |
| 5. Variables por entorno en Vercel y verificación de punta a punta | Requiere: migración en producción, `TIENDA_API_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en el proyecto del sistema; `TIENDA_API_URL`/`TIENDA_API_KEY` en el de la tienda |

### Paso 4 en detalle (tienda)

- `lib/servicios/api/`: `contrato.ts` (copia del contrato público), `cliente.ts` (llamada con
  `X-Tienda-Key`, solo servidor, tiempo límite), `adaptar.ts` (grupos del sistema → `Material`,
  colores, espesores, formatos y variantes; recuerda el grupo de cada combinación) e `index.ts`.
- Catálogo con caché de 60 s. Si el sistema no responde, el catálogo sale vacío y la cotización
  dice "No pudimos calcular el precio ahora": nunca se inventa un precio.
- `POST /api/laser/cotizar` (tienda) → `POST /api/tienda/v1/cortes/cotizar` (sistema). El editor
  pide el precio con 450 ms de retardo, cancela el pedido anterior y no deja agregar al carrito
  hasta tener el precio de lo que está en pantalla. El resumen muestra Material (con la fracción
  cobrada) y Corte láser; el acomodo dibujado es el del sistema.
- "Sube tu diseño" usa la misma cotización (caja envolvente + contorno real del archivo), siempre
  sujeta a revisión.
- Carrito y checkout revalidan con el sistema (`preciosApi`). Pedidos y cotizaciones siguen siendo
  de demostración: **no se crea nada en el sistema**.
- Stock: la tienda ya no muestra cantidades, solo "En stock", "Últimas planchas" o "Confirmamos el
  stock al procesar tu pedido".

### Para probar en local

```bash
npx supabase start && npx supabase migration up --local   # base de pruebas
node e2e/odoo-falso.mts                                    # Odoo falso en :8069
# .env.local del sistema: Supabase local, ODOO_* del Odoo falso, SUPABASE_SERVICE_ROLE_KEY local, TIENDA_API_KEY=...
npm run dev
curl -H "X-Tienda-Key: ..." localhost:3000/api/tienda/v1/materiales
cd tienda && TIENDA_FUENTE_DATOS=api TIENDA_API_URL=http://localhost:3000 TIENDA_API_KEY=... npx next dev -p 3100
```

Cada paso se entrega por separado y no cambia lo que ve el personal en el sistema (salvo las
dos casillas nuevas en Configuración).
