-- Ventas emite la factura o boleta (en Odoo) y la guía de remisión de un pedido,
-- como Administración. Ver `emitirComprobantes` y `emitirGuias` en `lib/dominio.ts`.

-- ── Factura: anotar lo que devolvió Odoo ────────────────────────────────────

create or replace function public.anotar_factura_de_pedido(
  p_codigo     text,
  p_factura_id integer,
  p_nombre     text,
  p_banco      text default null,
  p_operacion  text default null,
  p_error      text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_comprobante text := substring(coalesce(p_nombre, '') from '((?:[FB]|NV)[0-9]{3}-[0-9]{1,8})');
begin
  if not (public.es_admin() or public.es_ventas()) then
    raise exception 'Tu rol no emite comprobantes';
  end if;

  update public.cotizaciones c
     set odoo_factura_id     = coalesce(p_factura_id, c.odoo_factura_id),
         odoo_factura_nombre = coalesce(nullif(btrim(p_nombre), ''), c.odoo_factura_nombre),
         factura_banco       = coalesce(nullif(btrim(p_banco), ''), c.factura_banco),
         factura_operacion   = coalesce(nullif(btrim(p_operacion), ''), c.factura_operacion),
         error_factura       = case when p_factura_id is not null then null else nullif(btrim(p_error), '') end
    from public.pedidos p
   where c.pedido_id = p.id
     and p.codigo = p_codigo;

  if p_factura_id is not null and v_comprobante is not null then
    update public.pedidos
       set numero_comprobante = v_comprobante
     where codigo = p_codigo
       and numero_comprobante is distinct from v_comprobante;
  end if;
end $$;

-- ── Los abonos que ya tenía pasan a Odoo como pagos de la factura ───────────
-- Al facturar se leen los abonos del pedido y la cuenta donde entró cada uno.

create or replace function public.anotar_pago_en_odoo(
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
  if not (public.es_admin() or public.es_ventas()) then
    raise exception 'Tu rol no registra pagos en Odoo.' using errcode = '42501';
  end if;

  update public.pagos
     set odoo_pago_id = coalesce(p_odoo_pago_id, odoo_pago_id),
         error_odoo   = case when p_odoo_pago_id is not null then null else nullif(btrim(p_error), '') end
   where id = p_pago_id;
end;
$$;

create policy pagos_ventas_lee on public.pagos
  for select to authenticated using (public.es_ventas());

create policy cuentas_bancarias_ventas_lee on public.cuentas_bancarias
  for select to authenticated using (public.es_ventas());

-- ── Guía de remisión y transportistas ───────────────────────────────────────

drop policy guias_escritura on public.guias_remision;
create policy guias_escritura on public.guias_remision
  for insert to authenticated
  with check (public.auth_rol() in ('administracion', 'logistica', 'ventas'));

drop policy guias_actualizacion on public.guias_remision;
create policy guias_actualizacion on public.guias_remision
  for update to authenticated
  using (public.auth_rol() in ('administracion', 'logistica', 'ventas'))
  with check (public.auth_rol() in ('administracion', 'logistica', 'ventas'));

drop policy transportistas_escritura on public.transportistas;
create policy transportistas_escritura on public.transportistas
  for insert to authenticated
  with check (public.auth_rol() in ('administracion', 'logistica', 'ventas'));

drop policy transportistas_actualizacion on public.transportistas;
create policy transportistas_actualizacion on public.transportistas
  for update to authenticated
  using (public.auth_rol() in ('administracion', 'logistica', 'ventas'))
  with check (public.auth_rol() in ('administracion', 'logistica', 'ventas'));
