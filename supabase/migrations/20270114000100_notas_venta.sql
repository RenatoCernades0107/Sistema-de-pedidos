-- El tipo elegido en el alta es independiente del número de comprobante.
-- NULL conserva el comportamiento de los pedidos anteriores y otras integraciones.
alter table public.pedidos
  add column tipo_documento_venta text,
  add column destino_cobro_nota text,
  add constraint pedidos_tipo_documento_venta
    check (tipo_documento_venta in ('boleta_factura', 'nota_venta')),
  add constraint pedidos_destino_cobro_nota
    check (case when tipo_documento_venta = 'nota_venta'
                then destino_cobro_nota is not null and destino_cobro_nota in ('caja', 'zarela', 'clever')
                else destino_cobro_nota is null end),
  add constraint pedidos_limite_nota_venta
    check (tipo_documento_venta <> 'nota_venta' or monto_total <= 1000),
  add constraint pedidos_condiciones_nota_venta
    check (tipo_documento_venta <> 'nota_venta' or (
      not es_provincia and tipo_pago = 'contado' and plazo_credito_dias is null
      and orden_compra is null and numero_comprobante is null
    )),
  add constraint pedidos_comprobante_segun_tipo
    check (tipo_documento_venta <> 'boleta_factura' or numero_comprobante not like 'NV%');

grant select (tipo_documento_venta) on public.pedidos to authenticated;

-- Solo los modos de cobro de la nota pueden registrar su pago.
create function public.validar_pago_nota_venta()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  destino text;
  total numeric;
begin
  select destino_cobro_nota, monto_total into destino, total
    from public.pedidos where id = new.pedido_id for no key update;
  if destino is not null and (
    new.monto <> total
    or new.metodo <> case when destino = 'caja' then 'efectivo'::public.metodo_pago else 'yape_plin'::public.metodo_pago end
    or new.cuenta_bancaria_id is not null
  ) then
    raise exception 'El pago de la nota de venta debe coincidir con su total y su destino de cobro.';
  end if;
  return new;
end $$;

revoke execute on function public.validar_pago_nota_venta() from public, anon, authenticated;

create trigger pagos_validan_nota_venta
  before insert or update of monto, metodo, pedido_id, cuenta_bancaria_id on public.pagos
  for each row execute function public.validar_pago_nota_venta();

-- El pago se inserta después del pedido en la misma transacción. Comprueba el
-- saldo final, incluido al corregir el total o eliminar un pago.
create function public.exigir_nota_venta_pagada()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.pedidos
     where id = new.id and monto_total <> monto_pagado
  ) then
    raise exception 'La nota de venta se paga al contado.';
  end if;
  return null;
end $$;

revoke execute on function public.exigir_nota_venta_pagada() from public, anon, authenticated;

create constraint trigger pedidos_notas_venta_pagadas
  after insert or update of monto_total, monto_pagado on public.pedidos
  deferrable initially deferred
  for each row when (new.tipo_documento_venta = 'nota_venta')
  execute function public.exigir_nota_venta_pagada();

drop view if exists public.pedidos_ventas;
drop view if exists public.pedidos_admin;
drop view if exists public.pedidos_logistica;
drop view if exists public.pedidos_operaciones;

create view public.pedidos_operaciones as
select
  p.id, p.codigo, p.es_provincia, p.nombre_cliente,
  p.tipos_pedido, p.tipo_producto_terminado, p.cantidad,
  p.lugar_entrega, p.ubicacion_actual, p.estado, p.motivo,
  p.fecha_prometida, p.fecha_creacion, p.fecha_entrega, p.fecha_anulacion,
  p.detalle, p.observaciones, p.responsable_id,
  t.nombre  as responsable,
  d.nombre  as departamento,
  pr.nombre as provincia,
  (btrim(coalesce(p.numero_comprobante, '')) <> '') as tiene_comprobante,
  p.notas_entrega,
  di.nombre as distrito,
  p.tipo_documento_venta
from public.pedidos p
left join public.trabajadores     t  on t.id  = p.responsable_id
left join public.envios_provincia e  on e.pedido_id = p.id
left join public.departamentos    d  on d.id  = e.departamento_id
left join public.provincias       pr on pr.id = e.provincia_id
left join public.distritos        di on di.id = e.distrito_id
where public.auth_rol() is not null;

create view public.pedidos_logistica as
select
  o.*,
  p.telefono_cliente, p.direccion_entrega, p.creado_por,
  e.nombre_agencia, e.nombre_persona_recoge, e.tipo_documento, e.numero_documento,
  e.telefono_persona_recoge, e.monto_flete, e.flete_pagado, e.observaciones_envio,
  e.departamento_id, e.provincia_id, e.distrito_id,
  p.orden_compra
from public.pedidos_operaciones o
join public.pedidos p on p.id = o.id
left join public.envios_provincia e on e.pedido_id = p.id
where public.auth_rol() in ('administracion', 'logistica');

create view public.pedidos_admin as
select
  l.*,
  p.tipo_pago, p.plazo_credito_dias, p.monto_total, p.monto_pagado, p.saldo, p.pagado,
  p.numero_comprobante, p.destino_cobro_nota
from public.pedidos_logistica l
join public.pedidos p on p.id = l.id
where public.es_admin();

create view public.pedidos_ventas as
select
  o.*,
  p.telefono_cliente, p.direccion_entrega, p.creado_por,
  e.nombre_agencia, e.nombre_persona_recoge, e.tipo_documento, e.numero_documento,
  e.telefono_persona_recoge, e.monto_flete, e.flete_pagado, e.observaciones_envio,
  e.departamento_id, e.provincia_id, e.distrito_id,
  p.orden_compra,
  p.tipo_pago, p.plazo_credito_dias, p.monto_total, p.monto_pagado, p.saldo, p.pagado,
  p.numero_comprobante, p.destino_cobro_nota
from public.pedidos_operaciones o
join public.pedidos p on p.id = o.id
left join public.envios_provincia e on e.pedido_id = p.id
where public.es_ventas();

grant select on public.pedidos_operaciones, public.pedidos_logistica, public.pedidos_admin,
  public.pedidos_ventas to authenticated;

drop function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text
);

create function public.crear_pedido(
  p_es_provincia            boolean,
  p_nombre_cliente          text,
  p_tipos_pedido            public.tipo_pedido[],
  p_cantidad                numeric,
  p_tipo_pago               public.tipo_pago,
  p_lugar_entrega           public.lugar_entrega,
  p_fecha_prometida         date,
  p_telefono_cliente        text                      default null,
  p_tipo_producto_terminado public.producto_terminado default null,
  p_plazo_credito_dias      smallint                  default null,
  p_monto_total             numeric                   default 0,
  p_direccion_entrega       text                      default null,
  p_ubicacion_actual        public.ubicacion          default 'taller',
  p_detalle                 text                      default '',
  p_observaciones           text                      default null,
  p_responsable_id          uuid                      default null,
  p_departamento_id         smallint                  default null,
  p_provincia_id            smallint                  default null,
  p_nombre_agencia          text                      default null,
  p_nombre_persona_recoge   text                      default null,
  p_tipo_documento          public.tipo_documento     default 'DNI',
  p_numero_documento        text                      default null,
  p_telefono_persona_recoge text                      default null,
  p_monto_flete             numeric                   default 0,
  p_flete_pagado            boolean                   default false,
  p_observaciones_envio     text                      default null,
  p_abono_inicial           numeric                   default 0,
  p_metodo_pago             public.metodo_pago        default 'efectivo',
  p_cotizacion_id           uuid                      default null,
  p_indicaciones_lineas     jsonb                     default null,
  p_notas_entrega           text                      default null,
  p_cuenta_bancaria_id      uuid                      default null,
  p_operacion_abono         text                      default null,
  p_distrito_id             smallint                  default null,
  p_orden_compra            text                      default null,
  p_tipo_documento_venta    text                      default null,
  p_destino_cobro_nota      text                      default null
)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  nuevo_id     uuid;
  nuevo_codigo text;
begin
  if p_tipo_documento_venta = 'nota_venta'
     and p_abono_inicial is distinct from p_monto_total then
    raise exception 'La nota de venta se paga al contado.';
  end if;

  insert into public.pedidos (
    es_provincia, nombre_cliente, telefono_cliente, tipos_pedido,
    tipo_producto_terminado, cantidad, tipo_pago, plazo_credito_dias, monto_total,
    lugar_entrega, direccion_entrega, ubicacion_actual, fecha_prometida,
    detalle, observaciones, responsable_id, creado_por, notas_entrega, orden_compra,
    tipo_documento_venta, destino_cobro_nota
  ) values (
    p_es_provincia, p_nombre_cliente, p_telefono_cliente, p_tipos_pedido,
    p_tipo_producto_terminado, p_cantidad, p_tipo_pago, p_plazo_credito_dias,
    coalesce(p_monto_total, 0),
    p_lugar_entrega, p_direccion_entrega, coalesce(p_ubicacion_actual, 'taller'),
    p_fecha_prometida, coalesce(p_detalle, ''), p_observaciones, p_responsable_id,
    auth.uid(), nullif(btrim(p_notas_entrega), ''), nullif(btrim(p_orden_compra), ''),
    p_tipo_documento_venta, p_destino_cobro_nota
  )
  returning id, codigo into nuevo_id, nuevo_codigo;

  if p_cotizacion_id is not null then
    update public.cotizaciones
       set pedido_id = nuevo_id
     where id = p_cotizacion_id
       and pedido_id is null
       and (p_tipo_documento_venta is distinct from 'nota_venta' or (
         monto_total = p_monto_total and sincronizacion = 'sincronizada'
         and error_edicion is null and estado <> 'reemplazada'
       ));

    if not found then
      if p_tipo_documento_venta = 'nota_venta' then
        raise exception 'La cotización cambió o ya tiene un pedido. Vuelve a abrirla para revisar el total.';
      end if;
      raise exception 'Esa cotización ya tiene un pedido';
    end if;

    if p_indicaciones_lineas is not null then
      if jsonb_typeof(p_indicaciones_lineas) <> 'array' then
        raise exception 'Las indicaciones por línea no son válidas';
      end if;

      update public.cotizacion_productos cp
         set indicaciones = nullif(btrim(i.texto), '')
        from (
          select (e ->> 'posicion')::smallint as posicion, e ->> 'texto' as texto
            from jsonb_array_elements(p_indicaciones_lineas) as e
        ) i
       where cp.cotizacion_id = p_cotizacion_id
         and cp.posicion = i.posicion;
    end if;
  end if;

  if p_es_provincia then
    if p_departamento_id is null then
      raise exception 'Un pedido a provincia necesita su departamento';
    end if;

    insert into public.envios_provincia (
      pedido_id, departamento_id, provincia_id, distrito_id, nombre_agencia,
      nombre_persona_recoge, tipo_documento, numero_documento,
      telefono_persona_recoge, monto_flete, flete_pagado, observaciones_envio
    ) values (
      nuevo_id, p_departamento_id, p_provincia_id, p_distrito_id, p_nombre_agencia,
      p_nombre_persona_recoge, coalesce(p_tipo_documento, 'DNI'), p_numero_documento,
      p_telefono_persona_recoge, coalesce(p_monto_flete, 0),
      coalesce(p_flete_pagado, false), p_observaciones_envio
    );
  end if;

  if coalesce(p_abono_inicial, 0) > 0 then
    insert into public.pagos (pedido_id, monto, metodo, registrado_por, cuenta_bancaria_id, operacion)
    values (
      nuevo_id, p_abono_inicial, coalesce(p_metodo_pago, 'efectivo'), auth.uid(),
      case when coalesce(p_metodo_pago, 'efectivo') <> 'efectivo' then p_cuenta_bancaria_id end,
      case when coalesce(p_metodo_pago, 'efectivo') = 'transferencia' then nullif(btrim(p_operacion_abono), '') end
    );
  end if;

  return nuevo_codigo;
end $$;

revoke execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text
) from public, anon;
grant execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text
) to authenticated;
