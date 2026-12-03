-- Verifica la migración 20270105000100 (envíos de la tienda online). Termina en
-- ROLLBACK: no deja nada en la base.
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/tienda_solicitudes.sql

begin;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.tienda_solicitudes'::regclass) then
    raise exception 'tienda_solicitudes debe tener RLS';
  end if;
  if has_table_privilege('authenticated', 'public.tienda_solicitudes', 'select')
     or has_table_privilege('anon', 'public.tienda_solicitudes', 'select') then
    raise exception 'tienda_solicitudes no debe ser legible por anon ni authenticated';
  end if;

  insert into public.tienda_solicitudes (clave, tipo) values ('clave-de-prueba-1', 'pedido');
  begin
    insert into public.tienda_solicitudes (clave, tipo) values ('clave-de-prueba-1', 'pedido');
    raise exception 'la misma clave no debe repetirse';
  exception when unique_violation then null;
  end;
  begin
    insert into public.tienda_solicitudes (clave, tipo) values ('clave-de-prueba-2', 'otro');
    raise exception 'tipo inválido aceptado';
  exception when check_violation then null;
  end;
end $$;

-- El rol de la app con sesión no la ve.
set local role authenticated;
do $$
begin
  perform 1 from public.tienda_solicitudes;
  raise exception 'authenticated no debería poder leer tienda_solicitudes';
exception when insufficient_privilege then null;
end $$;
reset role;

select 'tienda_solicitudes: OK';
rollback;
