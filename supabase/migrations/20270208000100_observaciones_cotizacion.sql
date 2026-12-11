-- Las observaciones de una cotización: texto para el cliente, que sale en el PDF.
--
-- No son las notas internas (`notas`), que se quedan en el sistema. Las
-- observaciones son parte de lo que se le ofrece al cliente (condiciones,
-- tiempos de entrega, aclaraciones), así que siguen las reglas de lo cotizado:
-- se cambian mientras es borrador y sin pedido, y una versión nueva las hereda.

alter table public.cotizaciones
  add column observaciones text
    check (observaciones is null or char_length(observaciones) <= 2000);

comment on column public.cotizaciones.observaciones is
  'Texto para el cliente: sale en el PDF de la cotización. Las notas internas son aparte (notas).';

grant update (observaciones) on public.cotizaciones to authenticated;

-- ── La regla: las observaciones son lo cotizado ─────────────────────────────

create or replace function public.cotizacion_guardar_estado()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- Las notas son internas (no salen en la cotización): se pueden tocar siempre.
  -- Las observaciones sí salen en el PDF: son parte de lo cotizado.
  if (new.canal, new.odoo_partner_id, new.cliente_nombre, new.cliente_documento,
      new.cliente_telefono, new.odoo_contacto_id, new.contacto_nombre,
      new.forma_pago, new.plazo_credito_dias, new.observaciones)
     is distinct from
     (old.canal, old.odoo_partner_id, old.cliente_nombre, old.cliente_documento,
      old.cliente_telefono, old.odoo_contacto_id, old.contacto_nombre,
      old.forma_pago, old.plazo_credito_dias, old.observaciones)
  then
    if old.estado <> 'borrador' or old.pedido_id is not null then
      raise exception 'COTIZACION_BLOQUEADA: una cotización enviada o con pedido no se edita; crea una versión nueva';
    end if;
  end if;

  if new.estado is distinct from old.estado then
    if old.estado = 'borrador' and new.estado = 'enviada' then
      if new.odoo_order_id is null or new.sincronizacion <> 'sincronizada' then
        raise exception 'COTIZACION_SIN_ODOO: primero tiene que estar creada en Odoo';
      end if;
      if new.error_edicion is not null then
        raise exception 'COTIZACION_DESACTUALIZADA: los últimos cambios todavía no están en Odoo';
      end if;
      new.enviada_en := coalesce(new.enviada_en, now());
    elsif old.estado = 'enviada' and new.estado = 'reemplazada' then
      null;
    else
      raise exception 'COTIZACION_ESTADO: de % no se puede pasar a %', old.estado, new.estado;
    end if;
  end if;

  return new;
end $$;

-- ── Una versión nueva hereda las observaciones ───────────────────────────────

create or replace function public.nueva_version_cotizacion(p_id uuid)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  c        public.cotizaciones%rowtype;
  nuevo_id uuid;
begin
  select * into c from public.cotizaciones where id = p_id for update;
  if not found then
    raise exception 'La cotización ya no existe';
  end if;
  if c.estado <> 'enviada' then
    raise exception 'VERSION_NO_APLICA: solo una cotización enviada tiene versión nueva';
  end if;
  if c.pedido_id is not null then
    raise exception 'VERSION_CON_PEDIDO: ya tiene pedido; no se cambia lo que se aprobó';
  end if;
  if exists (select 1 from public.cotizaciones where reemplaza_a = p_id) then
    raise exception 'VERSION_EXISTE: ya hay una versión nueva en curso';
  end if;

  insert into public.cotizaciones (
    canal, odoo_partner_id, cliente_nombre, cliente_documento, cliente_telefono,
    odoo_contacto_id, contacto_nombre, notas, almacen_despacho_id,
    forma_pago, plazo_credito_dias, observaciones,
    version, reemplaza_a, creado_por
  ) values (
    c.canal, c.odoo_partner_id, c.cliente_nombre, c.cliente_documento, c.cliente_telefono,
    c.odoo_contacto_id, c.contacto_nombre, c.notas, c.almacen_despacho_id,
    c.forma_pago, c.plazo_credito_dias, c.observaciones,
    c.version + 1, c.id, auth.uid()
  )
  returning id into nuevo_id;

  insert into public.cotizacion_productos (
    cotizacion_id, posicion, odoo_product_id, producto_nombre, producto_codigo,
    descripcion, cantidad, precio_unitario, tipo, corte, terminado, importe,
    diseno_version_id
  )
  select
    nuevo_id, posicion, odoo_product_id, producto_nombre, producto_codigo,
    descripcion, cantidad, precio_unitario, tipo, corte, terminado, importe,
    diseno_version_id
  from public.cotizacion_productos
  where cotizacion_id = p_id;

  return nuevo_id;
end $$;

-- ── El PDF del cliente las lleva ────────────────────────────────────────────

create or replace function public.cotizacion_publica(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', c.id,
    'canal', c.canal,
    'odoo_partner_id', c.odoo_partner_id,
    'cliente_nombre', c.cliente_nombre,
    'cliente_documento', c.cliente_documento,
    'cliente_telefono', null,
    'odoo_order_id', c.odoo_order_id,
    'odoo_order_name', c.odoo_order_name,
    'sincronizacion', c.sincronizacion,
    'error_sincronizacion', null,
    'monto_sin_impuestos', c.monto_sin_impuestos,
    'monto_impuestos', c.monto_impuestos,
    'monto_total', c.monto_total,
    'notas', null,
    'chat_agente_id', null,
    'creado_en', c.creado_en,
    'confirmada_en_odoo', c.confirmada_en_odoo,
    'error_confirmacion', null,
    'creador', null,
    'pedido', null,
    'forma_pago', c.forma_pago,
    'plazo_credito_dias', c.plazo_credito_dias,
    'observaciones', c.observaciones,
    -- Lo que Administración puso en /configuracion; 15 si nunca lo tocó. El
    -- mismo defecto que `VALIDEZ_POR_DEFECTO` en lib/cotizaciones-config.ts.
    'validez_dias', coalesce(
      (select case when jsonb_typeof(cfg.valor -> 'validezDias') = 'number'
                   then (cfg.valor ->> 'validezDias')::numeric::int end
         from public.configuracion cfg
        where cfg.clave = 'cotizaciones'),
      15
    ),
    'cuentas_bancarias', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cb.id,
        'en_pdf', cb.en_pdf,
        'banco', cb.banco,
        'tipo', cb.tipo,
        'moneda', cb.moneda,
        'numero', cb.numero,
        'cci', cb.cci
      ) order by cb.moneda, cb.banco, cb.creada_en)
      from public.cuentas_bancarias cb
      where cb.retirada_en is null
        and cb.vigente_desde <= now()
        and cb.vigente_desde <= c.creado_en
    ), '[]'::jsonb),
    'cotizacion_productos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'posicion', cp.posicion,
        'odoo_product_id', cp.odoo_product_id,
        'producto_nombre', cp.producto_nombre,
        'producto_codigo', cp.producto_codigo,
        'descripcion', cp.descripcion,
        'cantidad', cp.cantidad,
        'precio_unitario', cp.precio_unitario,
        'tipo', cp.tipo,
        'corte', cp.corte,
        'terminado', cp.terminado,
        'importe', cp.importe,
        'odoo_produccion_id', null
      ) order by cp.posicion)
      from public.cotizacion_productos cp
      where cp.cotizacion_id = c.id
    ), '[]'::jsonb)
  )
  from public.cotizaciones c
  where c.token_publico = p_token
$$;
