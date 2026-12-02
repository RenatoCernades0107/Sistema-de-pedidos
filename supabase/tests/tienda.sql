-- Verifica la migración 20270102000100 (tienda online). No necesita las cuentas
-- del seed y termina en ROLLBACK: no deja nada en la base.
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/tienda.sql

begin;

do $$
declare
  v_id uuid;
begin
  -- Columnas nuevas, no nulas, con defecto false.
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'grupos_plancha'
         and column_name in ('laser', 'publicar_en_tienda')
         and is_nullable = 'NO' and column_default = 'false') <> 2 then
    raise exception 'grupos_plancha.laser / publicar_en_tienda: deben existir, NOT NULL y con defecto false';
  end if;

  -- Un grupo nuevo nace sin láser y sin publicar.
  insert into public.grupos_plancha (material, espesor_mm) values ('Prueba tienda', 3)
  returning id into v_id;
  if exists (select 1 from public.grupos_plancha where id = v_id and (laser or publicar_en_tienda)) then
    raise exception 'un grupo nuevo no debería quedar con láser ni publicado';
  end if;

  -- Ningún grupo existente cambió: todos quedan en false hasta que Administración los marque.
  if exists (select 1 from public.grupos_plancha where laser or publicar_en_tienda) then
    raise exception 'la migración no debe marcar grupos existentes';
  end if;

  -- El canal de la tienda online.
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                  where t.typname = 'canal_cotizacion' and e.enumlabel = 'ecommerce') then
    raise exception 'canal_cotizacion debe tener el valor ecommerce';
  end if;

  -- La RLS no cambió: anon sigue sin ver el catálogo.
  if has_table_privilege('anon', 'public.grupos_plancha', 'select') then
    raise exception 'anon no debe poder leer grupos_plancha';
  end if;

  raise notice 'tienda.sql: OK';
end $$;

rollback;
