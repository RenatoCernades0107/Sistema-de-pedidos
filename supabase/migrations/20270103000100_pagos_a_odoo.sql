-- Los abonos llegan a Odoo como pagos de la factura.
--
-- Hasta ahora el abono se anotaba solo aquí: la factura que la app emite en
-- Odoo quedaba "No pagada" aunque el cliente hubiera pagado. Ahora cada abono
-- de un pedido con comprobante se registra en Odoo como pago de esa factura,
-- en el diario de lo que entró: Efectivo, o el banco de la cuenta donde se
-- depositó. El diario de un banco se reconoce por el número de la cuenta.
--
--   1. `pagos.cuenta_bancaria_id`: a qué cuenta de la empresa entró un abono
--      que no es en efectivo. `odoo_pago_id` / `error_odoo`: cómo le fue en Odoo.
--   2. `cuentas_bancarias.recibe_yape_plin`: la cuenta a la que va Yape / Plin
--      (una sola). Se cambia como `en_pdf`: solo Administración, sin contraseña.
--   3. `cuentas_para_cobro()`: las cuentas vigentes, para elegir dónde entró
--      un abono. Ventas también: registra el abono inicial del pedido.
--   4. `crear_pedido` con la cuenta del abono inicial.
--   5. `anotar_pago_en_odoo`: lo escribe el servidor después de hablar con Odoo.
--   6. `pagos_pedido` con la cuenta y el estado en Odoo.

-- ── 1. Los pagos ────────────────────────────────────────────────────────────

alter table public.pagos
  add column cuenta_bancaria_id uuid references public.cuentas_bancarias (id),
  add column odoo_pago_id integer,
  add column error_odoo text;

comment on column public.pagos.cuenta_bancaria_id is
  'La cuenta de la empresa donde entró el abono. Null en efectivo.';
comment on column public.pagos.odoo_pago_id is
  'El account.payment de Odoo que registra este abono contra la factura del pedido.';

-- ── 2. La cuenta de Yape / Plin ─────────────────────────────────────────────

alter table public.cuentas_bancarias add column recibe_yape_plin boolean not null default false;

create unique index cuentas_bancarias_una_yape_plin on public.cuentas_bancarias (recibe_yape_plin)
  where recibe_yape_plin and retirada_en is null;

-- Como `mostrar_cuenta_en_pdf`: `cuentas_bancarias_inmutables` no mira esta
-- columna, y elegirla no mueve dinero de nadie (el número no cambia).
create function public.cuenta_yape_plin(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo Administración maneja las cuentas bancarias.' using errcode = '42501';
  end if;

  update public.cuentas_bancarias set recibe_yape_plin = false where recibe_yape_plin;

  if p_id is not null then
    update public.cuentas_bancarias
       set recibe_yape_plin = true
     where id = p_id and retirada_en is null;
    if not found then
      raise exception 'Esa cuenta no existe o ya estaba retirada.' using errcode = 'P0002';
    end if;
  end if;
end;
$$;

revoke execute on function public.cuenta_yape_plin(uuid) from public, anon;
grant execute on function public.cuenta_yape_plin(uuid) to authenticated;

-- ── 3. Las cuentas para elegir dónde entró un abono ─────────────────────────

create function public.cuentas_para_cobro()
returns table (
  id               uuid,
  banco            text,
  tipo             text,
  moneda           text,
  numero           text,
  recibe_yape_plin boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select cb.id, cb.banco, cb.tipo, cb.moneda, cb.numero, cb.recibe_yape_plin
    from public.cuentas_bancarias cb
   where cb.retirada_en is null
     and cb.vigente_desde <= now()
     and public.auth_rol() in ('administracion', 'ventas')
   order by cb.moneda, cb.banco, cb.creada_en
$$;

revoke execute on function public.cuentas_para_cobro() from public, anon;
grant execute on function public.cuentas_para_cobro() to authenticated;

-- ── 4. crear_pedido con la cuenta del abono inicial ─────────────────────────
-- La de `20261128000100_notas_entrega_y_chat_pedido.sql` más `p_cuenta_bancaria_id`.

drop function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text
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
  p_cuenta_bancaria_id      uuid                      default null
)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  nuevo_id     uuid;
  nuevo_codigo text;
begin
  insert into public.pedidos (
    es_provincia, nombre_cliente, telefono_cliente, tipos_pedido,
    tipo_producto_terminado, cantidad, tipo_pago, plazo_credito_dias, monto_total,
    lugar_entrega, direccion_entrega, ubicacion_actual, fecha_prometida,
    detalle, observaciones, responsable_id, creado_por, notas_entrega
  ) values (
    p_es_provincia, p_nombre_cliente, p_telefono_cliente, p_tipos_pedido,
    p_tipo_producto_terminado, p_cantidad, p_tipo_pago, p_plazo_credito_dias,
    coalesce(p_monto_total, 0),
    p_lugar_entrega, p_direccion_entrega, coalesce(p_ubicacion_actual, 'taller'),
    p_fecha_prometida, coalesce(p_detalle, ''), p_observaciones, p_responsable_id,
    auth.uid(), nullif(btrim(p_notas_entrega), '')
  )
  returning id, codigo into nuevo_id, nuevo_codigo;

  if p_cotizacion_id is not null then
    update public.cotizaciones
       set pedido_id = nuevo_id
     where id = p_cotizacion_id
       and pedido_id is null;

    if not found then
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
      pedido_id, departamento_id, provincia_id, nombre_agencia,
      nombre_persona_recoge, tipo_documento, numero_documento,
      telefono_persona_recoge, monto_flete, flete_pagado, observaciones_envio
    ) values (
      nuevo_id, p_departamento_id, p_provincia_id, p_nombre_agencia,
      p_nombre_persona_recoge, coalesce(p_tipo_documento, 'DNI'), p_numero_documento,
      p_telefono_persona_recoge, coalesce(p_monto_flete, 0),
      coalesce(p_flete_pagado, false), p_observaciones_envio
    );
  end if;

  if coalesce(p_abono_inicial, 0) > 0 then
    insert into public.pagos (pedido_id, monto, metodo, registrado_por, cuenta_bancaria_id)
    values (
      nuevo_id, p_abono_inicial, coalesce(p_metodo_pago, 'efectivo'), auth.uid(),
      case when coalesce(p_metodo_pago, 'efectivo') <> 'efectivo' then p_cuenta_bancaria_id end
    );
  end if;

  return nuevo_codigo;
end $$;

revoke execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid
) from public, anon;
grant execute on function public.crear_pedido(
  boolean, text, public.tipo_pedido[], numeric, public.tipo_pago, public.lugar_entrega,
  date, text, public.producto_terminado, smallint, numeric, text, public.ubicacion,
  text, text, uuid, smallint, smallint, text, text, public.tipo_documento, text, text,
  numeric, boolean, text, numeric, public.metodo_pago, uuid, jsonb, text, uuid
) to authenticated;

-- ── 5. Anotar lo que dijo Odoo ──────────────────────────────────────────────

create function public.anotar_pago_en_odoo(
  p_pago_id      uuid,
  p_odoo_pago_id integer,
  p_error        text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo Administración registra pagos en Odoo.' using errcode = '42501';
  end if;

  update public.pagos
     set odoo_pago_id = coalesce(p_odoo_pago_id, odoo_pago_id),
         error_odoo   = case when p_odoo_pago_id is not null then null else nullif(btrim(p_error), '') end
   where id = p_pago_id;
end;
$$;

revoke execute on function public.anotar_pago_en_odoo(uuid, integer, text) from public, anon;
grant execute on function public.anotar_pago_en_odoo(uuid, integer, text) to authenticated;

-- ── 6. Los abonos, con su cuenta y su estado en Odoo ────────────────────────
-- Las columnas nuevas van al final: `create or replace view` no deja otra cosa.

create or replace view public.pagos_pedido as
select
  p.id,
  p.pedido_id,
  p.monto,
  p.metodo,
  p.fecha,
  u.nombre as usuario,
  p.cuenta_bancaria_id,
  case when cb.id is not null
       then cb.banco || ' · ' || case cb.moneda when 'PEN' then 'Soles' else 'Dólares' end || ' · ' || cb.numero
  end as cuenta,
  p.odoo_pago_id,
  p.error_odoo
from public.pagos p
left join public.usuarios u on u.id = p.registrado_por
left join public.cuentas_bancarias cb on cb.id = p.cuenta_bancaria_id
where public.auth_rol() in ('administracion', 'ventas');
