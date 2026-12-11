-- Varios métodos de pago en un mismo cobro.
--
-- Un cliente puede pagar una parte en efectivo y otra por transferencia. Cada
-- método es un abono propio (`pagos`), con su cuenta y su operación: así se
-- registra en Odoo en su diario y sale en las observaciones de la factura.
--
--   1. `insertar_pagos`: inserta una lista de abonos, uno tras otro.
--   2. `crear_pedido` con `p_pagos_adicionales` (lo que se pagó con otros
--      métodos además del abono inicial).
--   3. `registrar_abonos`: varios abonos de una vez, todos o ninguno.

-- ── 1. Una lista de abonos ──────────────────────────────────────────────────
-- Cada elemento: {"monto": 10.5, "metodo": "transferencia",
-- "cuenta_bancaria_id": "…", "operacion": "123456"}. Van en sentencias
-- separadas: cada una ve el `monto_pagado` que dejó la anterior, y así el
-- control de saldo vigente (`pagado_previo`) se encadena.

create function public.insertar_pagos(
  p_pedido_id    uuid,
  p_pagos        jsonb,
  p_pagado_visto numeric
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  e       jsonb;
  v_monto  numeric;
  v_metodo public.metodo_pago;
  visto    numeric := p_pagado_visto;
begin
  if p_pagos is null then return; end if;
  if jsonb_typeof(p_pagos) <> 'array' then
    raise exception 'Los pagos no son válidos';
  end if;

  for e in select x from jsonb_array_elements(p_pagos) as t(x)
  loop
    v_monto  := (e ->> 'monto')::numeric;
    v_metodo := coalesce(e ->> 'metodo', 'efectivo')::public.metodo_pago;
    if v_monto is null or v_monto <= 0 then
      raise exception 'Cada pago tiene que ser mayor que cero';
    end if;

    insert into public.pagos (pedido_id, monto, metodo, registrado_por, cuenta_bancaria_id, operacion, pagado_previo)
    values (
      p_pedido_id, v_monto, v_metodo, auth.uid(),
      case when v_metodo <> 'efectivo' then nullif(e ->> 'cuenta_bancaria_id', '')::uuid end,
      case when v_metodo = 'transferencia' then nullif(btrim(e ->> 'operacion'), '') end,
      visto
    );

    if visto is not null then visto := visto + v_monto; end if;
  end loop;
end $$;

revoke execute on function public.insertar_pagos(uuid, jsonb, numeric) from public, anon;
grant execute on function public.insertar_pagos(uuid, jsonb, numeric) to authenticated;

-- ── 2. crear_pedido con los demás métodos ───────────────────────────────────
-- La de `20270116000100_notas_venta_pos.sql` más `p_pagos_adicionales`.

drop function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text, uuid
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
  p_pos_solicitud           uuid                      default null,
  p_pagos_adicionales       jsonb                     default null
)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  nuevo_id     uuid;
  nuevo_codigo text;
begin
  if p_pagos_adicionales is not null and jsonb_typeof(p_pagos_adicionales) <> 'array' then
    raise exception 'Los pagos no son válidos';
  end if;

  if p_tipo_documento_venta = 'nota_venta' and jsonb_array_length(coalesce(p_pagos_adicionales, '[]')) > 0 then
    raise exception 'La nota de venta se paga con un solo método.';
  end if;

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

  -- Los demás métodos con los que se pagó: un abono por cada uno.
  perform public.insertar_pagos(nuevo_id, p_pagos_adicionales, null);

  return nuevo_codigo;
end $$;

revoke execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text, uuid, jsonb
) from public, anon;
grant execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid, text, smallint, text, text, text, uuid, jsonb
) to authenticated;

-- ── 3. Varios abonos de una vez ─────────────────────────────────────────────
-- «Registrar abono» con más de un método: entran todos o ninguno, y el primero
-- se compara con lo que veía pagado quien registra.

create function public.registrar_abonos(
  p_pedido_id    uuid,
  p_pagado_visto numeric,
  p_pagos        jsonb
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if p_pagos is null or jsonb_typeof(p_pagos) <> 'array' or jsonb_array_length(p_pagos) = 0 then
    raise exception 'Falta al menos un pago';
  end if;
  perform public.insertar_pagos(p_pedido_id, p_pagos, p_pagado_visto);
end $$;

revoke execute on function public.registrar_abonos(uuid, numeric, jsonb) from public, anon;
grant execute on function public.registrar_abonos(uuid, numeric, jsonb) to authenticated;
