-- Facturar desde la app.
--
-- Administración emite la factura o boleta del pedido en Odoo con un botón del
-- detalle: la app crea la factura desde la orden de venta, le pone el plazo de
-- pago, el banco y el número de operación, y la publica (la localización
-- peruana de Odoo la manda a SUNAT). Lo que vuelve se anota aquí:
--
--   1. En la cotización (que es la venta de Odoo): qué factura es, con qué banco
--      y operación se emitió, y por qué falló si falló.
--   2. `anotar_factura_de_pedido` lo escribe y, si el número de Odoo tiene la
--      forma de un comprobante (F001-00000123), lo pone en
--      `pedidos.numero_comprobante`. Ya no hay que copiarlo a mano.
--   3. `odoo_de_pedido` devuelve también la factura.
--
-- Va en `cotizaciones` y no en `pedidos` a propósito: es dato de la venta en
-- Odoo, como el stock o la anulación, y así las vistas de rol de `pedidos` no
-- cambian.

-- ── 1. La factura en la cotización ──────────────────────────────────────────

alter table public.cotizaciones
  -- El `account.move` que se emitió desde la app.
  add column odoo_factura_id integer,
  -- Su número en Odoo, tal cual (F001-00000123).
  add column odoo_factura_nombre text,
  -- Con qué banco y número de operación se emitió: lo que antes se escribía a
  -- mano en la factura de Odoo.
  add column factura_banco text,
  add column factura_operacion text,
  -- Por qué no se pudo emitir, hasta que alguien reintente.
  add column error_factura text;

-- ── 2. Anotar la factura ────────────────────────────────────────────────────
-- Solo Administración factura. El número de comprobante se escribe solo si
-- cumple el formato de siempre; si la serie de Odoo es otra, queda en la
-- cotización y el comprobante se sigue pudiendo escribir a mano.

create function public.anotar_factura_de_pedido(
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
  if not public.es_admin() then
    raise exception 'Solo Administración emite comprobantes';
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

revoke execute on function public.anotar_factura_de_pedido(text, integer, text, text, text, text) from public, anon;
grant execute on function public.anotar_factura_de_pedido(text, integer, text, text, text, text) to authenticated;

-- ── 3. odoo_de_pedido ───────────────────────────────────────────────────────
-- Cambia lo que devuelve, y eso no lo permite `create or replace`. El banco y
-- la operación solo para quien ve montos (Administración y Ventas).

drop function public.odoo_de_pedido(text);

create function public.odoo_de_pedido(p_codigo text)
returns table (
  cotizacion_id       uuid,
  odoo_order_id       integer,
  odoo_order_name     text,
  sincronizacion      public.sincronizacion_odoo,
  confirmada_en_odoo  boolean,
  stock_descontado    boolean,
  error_stock         text,
  anulada_en_odoo     boolean,
  error_anulacion     text,
  odoo_factura_id     integer,
  odoo_factura_nombre text,
  factura_banco       text,
  factura_operacion   text,
  error_factura       text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, c.odoo_order_id, c.odoo_order_name, c.sincronizacion,
         c.confirmada_en_odoo, c.stock_descontado, c.error_stock,
         c.anulada_en_odoo, c.error_anulacion,
         c.odoo_factura_id, c.odoo_factura_nombre,
         case when public.auth_rol() in ('administracion', 'ventas') then c.factura_banco end,
         case when public.auth_rol() in ('administracion', 'ventas') then c.factura_operacion end,
         case when public.auth_rol() in ('administracion', 'ventas') then c.error_factura end
  from public.pedidos p
  join public.cotizaciones c on c.pedido_id = p.id
  where p.codigo = p_codigo
    and public.auth_rol() is not null
$$;

revoke execute on function public.odoo_de_pedido(text) from public, anon;
grant execute on function public.odoo_de_pedido(text) to authenticated;
