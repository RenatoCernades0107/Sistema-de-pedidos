-- Rotación: el detalle de las ventas de cada mes.
--
-- El total de un mes no distingue 50 ventas de 1 unidad de una sola venta de 50
-- (un pedido mayorista). Para ver si un producto vive de salidas parejas o de una
-- grande, además del total se guarda cuántas salidas a clientes hubo y cuál fue la
-- mayor. Con eso la vista calcula frecuencia, mediana y concentración sin guardar
-- cada movimiento.
--
-- Los meses ya guardados quedan en 0: «se desconoce». Pulsando "Recargar 12 meses"
-- en Métricas > Productos se rehacen con el detalle.

alter table public.rotacion_mensual
  add column ventas_n integer not null default 0 check (ventas_n >= 0),
  add column ventas_max numeric(14, 4) not null default 0 check (ventas_max >= 0);

comment on column public.rotacion_mensual.ventas_n is
  'Salidas a clientes del mes (las devoluciones no cuentan). 0 en los meses guardados antes de existir esta columna.';
comment on column public.rotacion_mensual.ventas_max is
  'La mayor salida individual a clientes del mes.';
