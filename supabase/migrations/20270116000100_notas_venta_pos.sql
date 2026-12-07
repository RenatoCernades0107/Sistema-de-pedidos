-- UUID de la solicitud del formulario. También distingue las notas históricas
-- que ya fueron enviadas a Ventas de las nuevas que se cobran en Caja Andahuaylas.
alter table public.pedidos
  add column pos_solicitud uuid unique,
  add column odoo_pos_id integer unique,
  add column odoo_pos_referencia text,
  add column odoo_pos_error text,
  add constraint pedidos_pos_solo_nota
    check (pos_solicitud is null or tipo_documento_venta is not distinct from 'nota_venta');

grant select (pos_solicitud, odoo_pos_id, odoo_pos_referencia, odoo_pos_error) on public.pedidos to authenticated;

create function public.anotar_pos_de_pedido(
  p_codigo text, p_id integer default null, p_referencia text default null, p_error text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if (public.es_admin() or public.es_ventas()) is not true then
    raise exception 'Tu rol no registra notas de venta en caja.';
  end if;

  perform public.marcar_escritura_del_sistema(true);
  update public.pedidos
     set odoo_pos_id = coalesce(p_id, odoo_pos_id),
         odoo_pos_referencia = coalesce(p_referencia, odoo_pos_referencia),
         odoo_pos_error = case when p_id is null then p_error end
   where codigo = p_codigo and pos_solicitud is not null and odoo_pos_id is null;
  perform public.marcar_escritura_del_sistema(false);
end $$;

revoke execute on function public.anotar_pos_de_pedido(text, integer, text, text) from public, anon;
grant execute on function public.anotar_pos_de_pedido(text, integer, text, text) to authenticated;

drop function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text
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
  p_destino_cobro_nota      text                      default null,
  p_pos_solicitud           uuid                      default null
)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  nuevo_id     uuid;
  nuevo_codigo text;
begin
  if (p_tipo_documento_venta is not distinct from 'nota_venta') <> (p_pos_solicitud is not null) then
    raise exception 'Las notas de venta nuevas se registran en el Punto de Venta.';
  end if;

  if p_tipo_documento_venta = 'nota_venta'
     and p_abono_inicial is distinct from p_monto_total then
    raise exception 'La nota de venta se paga al contado.';
  end if;

  insert into public.pedidos (
    es_provincia, nombre_cliente, telefono_cliente, tipos_pedido,
    tipo_producto_terminado, cantidad, tipo_pago, plazo_credito_dias, monto_total,
    lugar_entrega, direccion_entrega, ubicacion_actual, fecha_prometida,
    detalle, observaciones, responsable_id, creado_por, notas_entrega, orden_compra,
    tipo_documento_venta, destino_cobro_nota, pos_solicitud
  ) values (
    p_es_provincia, p_nombre_cliente, p_telefono_cliente, p_tipos_pedido,
    p_tipo_producto_terminado, p_cantidad, p_tipo_pago, p_plazo_credito_dias,
    coalesce(p_monto_total, 0),
    p_lugar_entrega, p_direccion_entrega, coalesce(p_ubicacion_actual, 'taller'),
    p_fecha_prometida, coalesce(p_detalle, ''), p_observaciones, p_responsable_id,
    auth.uid(), nullif(btrim(p_notas_entrega), ''), nullif(btrim(p_orden_compra), ''),
    p_tipo_documento_venta, p_destino_cobro_nota, p_pos_solicitud
  )
  returning id, codigo into nuevo_id, nuevo_codigo;

  if p_cotizacion_id is not null then
    update public.cotizaciones
       set pedido_id = nuevo_id
     where id = p_cotizacion_id
       and pedido_id is null
       and (p_tipo_documento_venta is distinct from 'nota_venta' or (
         (monto_total is null or monto_total = p_monto_total)
         and not confirmada_en_odoo and error_edicion is null and estado <> 'reemplazada'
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
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text, uuid
) from public, anon;
grant execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text, uuid
) to authenticated;
