-- Verifica las migraciones 20270203000100 y 20270203000200: pasos de la secuencia, un envío por
-- paso y el embudo (etapa y motivo de pérdida). No necesita la seed; termina en
-- ROLLBACK.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marketing_seguimiento.sql

begin;

-- Regla del nombre de la plantilla (migración 20270203000200).
do $$
begin
  begin
    insert into public.marketing_plantillas (nombre, cuerpo) values ('Con Mayus', 'x');
    raise exception 'FALLO: aceptó un nombre con mayúsculas';
  exception when check_violation then null;
  end;
  begin
    insert into public.marketing_plantillas (nombre, cuerpo) values (repeat('a', 513), 'x');
    raise exception 'FALLO: aceptó un nombre de 513 caracteres';
  exception when check_violation then null;
  end;
  insert into public.marketing_plantillas (nombre, cuerpo) values (repeat('a', 512), 'x');
end $$;

do $$
declare
  pl uuid;
  ca uuid;
  co uuid;
begin
  insert into public.marketing_plantillas (nombre, cuerpo, estado)
  values ('prueba_seguimiento', 'Hola {{nombre}}', 'APPROVED')
  returning id into pl;
  insert into public.marketing_campanas (nombre, plantilla_id, audiencia, estado)
  values ('Prueba seguimiento', pl, array['prospecto_b2b'], 'terminada')
  returning id into ca;
  insert into public.marketing_contactos (nombre, tipo, telefono)
  values ('Prueba seguimiento', 'prospecto_b2b', '51999000111')
  returning id into co;

  -- Pasos: del 2 al 6, de 1 a 60 días.
  insert into public.marketing_campana_pasos (campana_id, paso, plantilla_id, dias_espera)
  values (ca, 2, pl, 4), (ca, 3, pl, 6);
  begin
    insert into public.marketing_campana_pasos values (ca, 1, pl, 3);
    raise exception 'debió rechazar un recordatorio en el paso 1';
  exception when check_violation then null;
  end;
  begin
    insert into public.marketing_campana_pasos values (ca, 4, pl, 0);
    raise exception 'debió rechazar 0 días de espera';
  exception when check_violation then null;
  end;

  -- Envíos: uno por campaña, contacto y paso.
  insert into public.marketing_envios (campana_id, contacto_id, telefono, estado, enviado_en)
  values (ca, co, '51999000111', 'entregado', now() - interval '5 days');
  if (select paso from public.marketing_envios where campana_id = ca and contacto_id = co) <> 1 then
    raise exception 'un envío sin paso debe ser el paso 1';
  end if;
  insert into public.marketing_envios (campana_id, contacto_id, telefono, paso, estado)
  values (ca, co, '51999000111', 2, 'pendiente');
  begin
    insert into public.marketing_envios (campana_id, contacto_id, telefono, paso)
    values (ca, co, '51999000111', 2);
    raise exception 'debió rechazar dos envíos del mismo paso';
  exception when unique_violation then null;
  end;
  begin
    insert into public.marketing_envios (campana_id, contacto_id, telefono, paso)
    values (ca, co, '51999000111', 7);
    raise exception 'debió rechazar el paso 7';
  exception when check_violation then null;
  end;

  -- Embudo: perdido exige motivo y solo perdido lo lleva.
  begin
    insert into public.marketing_seguimientos (campana_id, contacto_id, etapa) values (ca, co, 'perdido');
    raise exception 'debió rechazar perdido sin motivo';
  exception when check_violation then null;
  end;
  begin
    insert into public.marketing_seguimientos (campana_id, contacto_id, etapa, motivo_perdida)
    values (ca, co, 'cotizado', 'precio');
    raise exception 'debió rechazar un motivo fuera de perdido';
  exception when check_violation then null;
  end;
  begin
    insert into public.marketing_seguimientos (campana_id, contacto_id, etapa) values (ca, co, 'vendido');
    raise exception 'debió rechazar una etapa fuera de la lista';
  exception when check_violation then null;
  end;
  insert into public.marketing_seguimientos (campana_id, contacto_id, etapa, motivo_perdida, nota)
  values (ca, co, 'perdido', 'precio', 'Pidió precio de 0,6 mm');
  update public.marketing_seguimientos set etapa = 'cotizado', motivo_perdida = null
   where campana_id = ca and contacto_id = co;

  -- Borrar la campaña se lleva sus pasos, envíos y seguimiento.
  delete from public.marketing_campanas where id = ca;
  if exists (select 1 from public.marketing_campana_pasos where campana_id = ca)
     or exists (select 1 from public.marketing_envios where campana_id = ca)
     or exists (select 1 from public.marketing_seguimientos where campana_id = ca) then
    raise exception 'al borrar la campaña deben irse sus pasos, envíos y seguimiento';
  end if;

  raise notice 'marketing_seguimiento: OK';
end $$;

rollback;
