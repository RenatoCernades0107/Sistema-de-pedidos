-- Verificación de la migración 20261229000100: agrupar los mensajes que el cliente
-- escribe partidos. Solo el último mensaje de la ráfaga reclama la respuesta, y una
-- respuesta que quedó vieja (llegó otro mensaje mientras el modelo pensaba) no se guarda.
--
--   npx supabase db query --linked -f supabase/tests/agente_whatsapp_agrupar.sql
--
-- Todo termina en ROLLBACK: no deja nada (ni la clave de prueba).

begin;

insert into public.secretos_app (nombre, valor) values ('agente_whatsapp', 'clave-de-prueba-sql-123')
on conflict (nombre) do update set valor = excluded.valor;

set local role anon;

do $$
declare
  r      record;
  conv   uuid;
  t1     uuid;
  t2     uuid;
  res    text;
  ok     boolean;
  n      integer;
begin
  select * into r from public.wa_recibir_mensaje(
    'clave-de-prueba-sql-123', 'PNID-AGR', '51999000222', 'Cliente', 'wamid.agr.1', 'cliente', 'Buen día', null, null, now());
  conv := r.conversacion_id;

  -- 1. Sin la clave, nada.
  begin
    perform public.wa_programar_respuesta('otra', conv, 40);
    raise exception 'FALLO: wa_programar_respuesta respondió sin la clave';
  exception when insufficient_privilege then null;
  end;

  -- 2. El primer mensaje programa dentro de 40 s: todavía no es la hora.
  t1 := public.wa_programar_respuesta('clave-de-prueba-sql-123', conv, 40);
  if t1 is null then raise exception 'FALLO: no devolvió token'; end if;
  res := public.wa_tomar_respuesta('clave-de-prueba-sql-123', conv, t1);
  if res <> 'espera' then raise exception 'FALLO: debía esperar y dio %', res; end if;

  -- 3. Llega otro mensaje: el token del primero queda obsoleto.
  t2 := public.wa_programar_respuesta('clave-de-prueba-sql-123', conv, 0);
  res := public.wa_tomar_respuesta('clave-de-prueba-sql-123', conv, t1);
  if res <> 'obsoleto' then raise exception 'FALLO: el token viejo debía ser obsoleto y dio %', res; end if;

  -- 4. El vigente reclama una vez; un segundo intento con el mismo token, mientras
  --    la respuesta está en curso, queda ocupado.
  res := public.wa_tomar_respuesta('clave-de-prueba-sql-123', conv, t2);
  if res <> 'ok' then raise exception 'FALLO: el token vigente debía reclamar y dio %', res; end if;
  res := public.wa_tomar_respuesta('clave-de-prueba-sql-123', conv, t2);
  if res <> 'ocupado' then raise exception 'FALLO: debía estar ocupado y dio %', res; end if;

  -- 5. Mientras el modelo pensaba llegó otro mensaje: la respuesta vieja no se guarda
  --    y el candado se suelta.
  perform public.wa_programar_respuesta('clave-de-prueba-sql-123', conv, 0);
  ok := public.wa_guardar_respuesta('clave-de-prueba-sql-123', conv, 'Hola', null, null, false, null, t2);
  if ok then raise exception 'FALLO: guardó una respuesta que ya quedó vieja'; end if;
  select count(*) into n from public.agente_pruebas_mensajes where prueba_id = conv and rol = 'agente';
  if n <> 0 then raise exception 'FALLO: quedó una respuesta del agente'; end if;

  -- 6. El último reclama y guarda: se limpia la espera y no se puede responder dos veces.
  t1 := public.wa_programar_respuesta('clave-de-prueba-sql-123', conv, 0);
  res := public.wa_tomar_respuesta('clave-de-prueba-sql-123', conv, t1);
  if res <> 'ok' then raise exception 'FALLO: el último debía reclamar y dio %', res; end if;
  ok := public.wa_guardar_respuesta('clave-de-prueba-sql-123', conv, 'Hola, ¿en qué le ayudo?', null, null, false, null, t1);
  if not ok then raise exception 'FALLO: no guardó la respuesta vigente'; end if;
  res := public.wa_tomar_respuesta('clave-de-prueba-sql-123', conv, t1);
  if res <> 'obsoleto' then raise exception 'FALLO: ya respondida, debía ser obsoleto y dio %', res; end if;

  -- 7. Si un asesor la tomó, no se programa ni se reclama.
  perform public.wa_recibir_mensaje(
    'clave-de-prueba-sql-123', 'PNID-AGR', '51999000222', null, 'wamid.agr.2', 'asesor', 'Yo la atiendo', null, null, now());
  if public.wa_programar_respuesta('clave-de-prueba-sql-123', conv, 0) is not null then
    raise exception 'FALLO: programó una respuesta en una conversación con asesor';
  end if;
end $$;

select 'agente_whatsapp_agrupar: OK' as resultado;

rollback;
