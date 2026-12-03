-- Verificación de la migración 20270107000100 (número de operación por abono),
-- contra el proyecto real.
--
--   npx supabase db query --linked -f supabase/tests/operacion_por_abono.sql
--
-- Como `factura.sql`: no cambia de rol ni deja nada (termina en ROLLBACK).

begin;

-- ── 1. La columna del abono ─────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'pagos' and column_name = 'operacion'
  ) then
    raise exception 'FALLO: falta pagos.operacion';
  end if;
end $$;

-- ── 2. La vista de abonos la devuelve ───────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'pagos_pedido' and column_name = 'operacion'
  ) then
    raise exception 'FALLO: pagos_pedido no devuelve operacion';
  end if;
end $$;

-- ── 3. crear_pedido recibe la operación del abono inicial ───────────────────

do $$
begin
  if not exists (
    select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'crear_pedido'
       and 'p_operacion_abono' = any (p.proargnames)
  ) then
    raise exception 'FALLO: crear_pedido no tiene p_operacion_abono';
  end if;

  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'crear_pedido') <> 1 then
    raise exception 'FALLO: crear_pedido tiene más de una versión';
  end if;

  if has_function_privilege('anon', (
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'crear_pedido'
  ), 'execute') then
    raise exception 'FALLO: anon puede ejecutar crear_pedido';
  end if;
end $$;

-- ── 4. El texto del abono no pasa de 40 caracteres ──────────────────────────

do $$
begin
  if not exists (
    select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid
     where t.relname = 'pagos' and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%operacion%40%'
  ) then
    raise exception 'FALLO: falta el límite de 40 caracteres de pagos.operacion';
  end if;
end $$;

select 'OK: operacion_por_abono' as resultado;

rollback;
