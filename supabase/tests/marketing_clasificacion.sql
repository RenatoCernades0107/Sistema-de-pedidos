-- Verifica la migración 20270202000100: las columnas de clasificación de los
-- contactos de marketing y los segmentos de las campañas. No necesita la seed;
-- termina en ROLLBACK.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marketing_clasificacion.sql

begin;

do $$
declare
  c uuid;
begin
  insert into public.marketing_contactos (nombre, tipo, ruc)
  values ('Prueba clasificación', 'cliente_pc', '20123456789')
  returning id into c;

  if (select clasificacion_estado from public.marketing_contactos where id = c) <> 'sin_analizar' then
    raise exception 'un contacto nuevo debe nacer sin_analizar';
  end if;

  -- RUC con formato inválido.
  begin
    update public.marketing_contactos set ruc = '2012345' where id = c;
    raise exception 'debió rechazar un RUC de 7 dígitos';
  exception when check_violation then null;
  end;

  -- Segmento fuera de la lista.
  begin
    update public.marketing_contactos set segmento = 'panaderia' where id = c;
    raise exception 'debió rechazar un segmento que no está en la lista';
  exception when check_violation then null;
  end;

  -- Confirmado sin segmento.
  begin
    update public.marketing_contactos set clasificacion_estado = 'confirmado' where id = c;
    raise exception 'debió rechazar confirmar sin segmento';
  exception when check_violation then null;
  end;

  update public.marketing_contactos
     set segmento = 'publicidad_letreros', clasificacion_estado = 'confirmado', clasificacion_confianza = 0.8
   where id = c;

  -- Confianza fuera de 0..1.
  begin
    update public.marketing_contactos set clasificacion_confianza = 1.5 where id = c;
    raise exception 'debió rechazar una confianza mayor que 1';
  exception when check_violation then null;
  end;

  -- Segmentos de campaña: solo de la lista.
  begin
    insert into public.marketing_campanas (nombre, plantilla_id, segmentos)
    values ('x', gen_random_uuid(), array['panaderia']);
    raise exception 'debió rechazar un segmento de campaña que no está en la lista';
  exception when check_violation then null;
  end;

  raise notice 'marketing_clasificacion: OK';
end $$;

rollback;
