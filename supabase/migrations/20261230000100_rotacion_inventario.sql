-- Rotación de inventario: el histórico de movimientos de cada plancha y accesorio.
--
-- Odoo es el que manda, pero preguntarle meses de movimientos cada vez que se abre
-- Métricas > Productos sería lento y, sobre todo, innecesario: lo que pasó en un mes
-- cerrado casi no cambia (solo una devolución o un reembolso tardío lo mueve). Así que
-- se guarda aquí un resumen por producto y mes, y un sincronizador (cron diario o el
-- botón "Actualizar") lo rehace desde Odoo: todo el historial la primera vez, después
-- solo los últimos meses.
--
--   rotacion_productos  lo de hoy de cada producto: stock, costo y nombre.
--   rotacion_mensual    lo que pasó cada mes, en cantidades, ya neteado:
--     ventas      salió a clientes menos lo que devolvieron
--     produccion  salió a fabricación menos lo que volvió o se fabricó
--     ajustes     bajas, mermas y ajustes de inventario (negativos si sobró)
--     compras     entró de proveedores menos lo devuelto
--     stock_fin   lo que había al cerrar el mes, reconstruido hacia atrás desde el
--                 stock de hoy (compras - ventas - produccion - ajustes = lo que cambió)
--
-- Solo Administración lo lee y lo escribe: es de /metricas. El cron entra con la
-- clave de servicio, que se salta la RLS.

create table public.rotacion_productos (
  -- La referencia interna en Odoo (`default_code`).
  codigo text primary key,
  odoo_producto_id integer not null,
  nombre text not null,
  tipo text not null check (tipo in ('plancha', 'accesorio')),
  unidad text,
  -- `standard_price` de Odoo. Null si ese Odoo no lo trae.
  costo numeric(14, 4),
  -- En las ubicaciones internas de todos los almacenes, a `actualizado_en`.
  stock_actual numeric(14, 4) not null default 0,
  actualizado_en timestamptz not null default now()
);

comment on table public.rotacion_productos is
  'Planchas y accesorios para la vista Métricas > Productos: su stock y costo de la última sincronización con Odoo.';

create table public.rotacion_mensual (
  codigo text not null references public.rotacion_productos (codigo) on delete cascade,
  -- Primer día del mes en Lima.
  mes date not null check (extract(day from mes) = 1),
  ventas numeric(14, 4) not null default 0,
  produccion numeric(14, 4) not null default 0,
  ajustes numeric(14, 4) not null default 0,
  compras numeric(14, 4) not null default 0,
  stock_fin numeric(14, 4) not null default 0,
  calculado_en timestamptz not null default now(),
  primary key (codigo, mes)
);

comment on table public.rotacion_mensual is
  'Movimientos de Odoo por producto y mes (neteados), para medir la rotación sin consultar a Odoo a demanda.';

create index rotacion_mensual_mes on public.rotacion_mensual (mes);

alter table public.rotacion_productos enable row level security;
alter table public.rotacion_mensual enable row level security;

create policy rotacion_productos_admin on public.rotacion_productos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy rotacion_mensual_admin on public.rotacion_mensual
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

revoke all on public.rotacion_productos, public.rotacion_mensual from anon, authenticated;
grant select, insert, update, delete on public.rotacion_productos, public.rotacion_mensual to authenticated;
