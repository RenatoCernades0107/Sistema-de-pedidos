-- Verificación de la migración 20270101000100 (facturar desde la app), contra
-- el proyecto real.
--
--   npx supabase db query --linked -f supabase/tests/factura.sql
--
-- Como `comprobante.sql`: no cambia de rol ni deja nada (termina en ROLLBACK).
-- Comprueba el esquema y que solo Administración pueda anotar una factura. Lo
-- que hace la función con un pedido de verdad (escribir el comprobante desde el
-- número de Odoo) se probó con una base local; aquí no hay sesión de
-- Administración con la que llamarla.

begin;

-- ── 1. Las columnas de la factura en la cotización ──────────────────────────

do $$
declare
  faltan text;
begin
  select string_agg(c, ', ')
    into faltan
    from unnest(array['odoo_factura_id', 'odoo_factura_nombre', 'factura_banco', 'factura_operacion', 'error_factura']) as c
   where not exists (
     select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'cotizaciones' and column_name = c
   );

  if faltan is not null then
    raise exception 'FALLO: faltan en cotizaciones: %', faltan;
  end if;
end $$;

-- ── 2. odoo_de_pedido devuelve la factura ──────────────────────────────────

do $$
declare
  faltan text;
begin
  select string_agg(c, ', ')
    into faltan
    from unnest(array['odoo_factura_id', 'odoo_factura_nombre', 'factura_banco', 'factura_operacion', 'error_factura']) as c
   where not exists (
     select 1
       from pg_proc p, unnest(p.proargnames) as a
      where p.proname = 'odoo_de_pedido' and p.pronamespace = 'public'::regnamespace and a = c
   );

  if faltan is not null then
    raise exception 'FALLO: odoo_de_pedido no devuelve: %', faltan;
  end if;
end $$;

-- ── 3. anotar_factura_de_pedido: ventanilla de Administración ──────────────

do $$
begin
  if not exists (
    select 1 from pg_proc
     where proname = 'anotar_factura_de_pedido' and pronamespace = 'public'::regnamespace and prosecdef
  ) then
    raise exception 'FALLO: anotar_factura_de_pedido no existe o no es SECURITY DEFINER';
  end if;

  if has_function_privilege('anon', 'public.anotar_factura_de_pedido(text, integer, text, text, text, text)', 'execute') then
    raise exception 'FALLO: anon puede anotar facturas';
  end if;

  -- Sin sesión de Administración, rechaza.
  begin
    perform public.anotar_factura_de_pedido('NO-EXISTE', 1, 'F001-00000001');
    raise exception 'FALLO: se pudo anotar una factura sin ser Administración';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

select 'Verificación de la factura: todo en orden.' as resultado;

rollback;
