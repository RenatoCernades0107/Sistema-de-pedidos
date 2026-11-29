-- Agrupar los mensajes que el cliente escribe partidos ("Buen día" / "Policarbonato
-- de 4mm" / "El precio por favor"): el agente espera al siguiente cuando falta, y
-- nunca responde dos veces a la misma ráfaga.
--
-- "El último mensaje gana": cada mensaje nuevo del cliente programa la respuesta
-- (`wa_programar_respuesta`) y con eso invalida el token del anterior. Solo quien
-- tiene el token vigente puede reclamar la respuesta (`wa_tomar_respuesta`), y lo
-- hace una sola vez. Mientras el modelo piensa hay un candado; si llegó otro
-- mensaje en ese tiempo, la respuesta se descarta al guardar (el mensaje nuevo
-- tiene su propio ciclo).

alter table public.agente_pruebas
  add column responder_token    uuid,
  add column responder_en       timestamptz,
  add column pendiente_desde    timestamptz,
  add column respondiendo_desde timestamptz;

-- Para la red de seguridad: solo las que tienen una respuesta por dar.
create index agente_pruebas_responder_idx on public.agente_pruebas (responder_en) where responder_en is not null;

/* ── Programar ───────────────────────────────────────────────────────────────── */

-- Llega un mensaje nuevo del cliente: la respuesta toca dentro de `p_espera_seg`
-- (0 = ya). Si la ráfaga lleva más de `p_tope_seg` esperando, deja de esperar.
-- Devuelve el token: solo el último mensaje de la ráfaga conserva el suyo vigente.
create function public.wa_programar_respuesta(
  p_clave        text,
  p_conversacion uuid,
  p_espera_seg   integer,
  p_tope_seg     integer default 120
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token  uuid := gen_random_uuid();
  v_desde  timestamptz;
  v_espera integer := greatest(coalesce(p_espera_seg, 0), 0);
begin
  perform public.exigir_clave_agente(p_clave);

  select coalesce(pendiente_desde, now()) into v_desde
    from public.agente_pruebas
   where id = p_conversacion and canal = 'whatsapp' and estado = 'agente'
   for update;
  if not found then
    return null;
  end if;

  if now() - v_desde >= make_interval(secs => greatest(coalesce(p_tope_seg, 120), 0)) then
    v_espera := 0;
  end if;

  update public.agente_pruebas
     set responder_token = v_token,
         responder_en    = now() + make_interval(secs => v_espera),
         pendiente_desde = v_desde
   where id = p_conversacion;
  return v_token;
end $$;

/* ── Reclamar ────────────────────────────────────────────────────────────────── */

-- Quien tiene el token vigente y ya llegó la hora reclama la respuesta. Devuelve:
--   'ok'       → es suya: sigue (queda el candado puesto hasta guardar o liberar).
--                 `responder_en` se limpia al guardar la respuesta.
--   'espera'   → todavía no es la hora (el cron la volverá a mirar).
--   'obsoleto' → llegó otro mensaje, ya se respondió o la conversación ya no es del agente.
--   'ocupado'  → otra respuesta está en curso: reintentar en unos segundos.
create function public.wa_tomar_respuesta(p_clave text, p_conversacion uuid, p_token uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  perform public.exigir_clave_agente(p_clave);

  select estado, responder_token, responder_en, respondiendo_desde into r
    from public.agente_pruebas
   where id = p_conversacion and canal = 'whatsapp'
   for update;

  if not found or r.estado <> 'agente' or r.responder_token is distinct from p_token or r.responder_en is null then
    return 'obsoleto';
  end if;
  if r.responder_en > now() then
    return 'espera';
  end if;
  -- El candado caduca: si la función murió a mitad, no se queda trabado para siempre.
  if r.respondiendo_desde is not null and r.respondiendo_desde > now() - interval '3 minutes' then
    return 'ocupado';
  end if;

  -- `responder_en` se queda hasta que se guarda la respuesta: si la función muere
  -- a mitad, el candado caduca y la red de seguridad la encuentra todavía pendiente.
  update public.agente_pruebas set respondiendo_desde = now() where id = p_conversacion;
  return 'ok';
end $$;

-- Suelta el candado cuando algo falla antes de guardar (el modelo, la lectura).
create function public.wa_liberar_respuesta(p_clave text, p_conversacion uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exigir_clave_agente(p_clave);
  update public.agente_pruebas set respondiendo_desde = null
   where id = p_conversacion and canal = 'whatsapp';
end $$;

/* ── Guardar (reemplaza a la de 20261222000100) ──────────────────────────────── */

-- Además de que la conversación siga siendo del agente, la respuesta solo se guarda
-- si no llegó otro mensaje del cliente mientras el modelo pensaba (el token cambió).
-- Siempre suelta el candado.
drop function public.wa_guardar_respuesta(text, uuid, text, jsonb, jsonb, boolean, text);

create function public.wa_guardar_respuesta(
  p_clave        text,
  p_conversacion uuid,
  p_contenido    text,
  p_adjuntos     jsonb,
  p_traza        jsonb,
  p_derivado     boolean,
  p_motivo       text,
  p_token        uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado text;
  v_token  uuid;
begin
  perform public.exigir_clave_agente(p_clave);
  select estado, responder_token into v_estado, v_token
    from public.agente_pruebas where id = p_conversacion and canal = 'whatsapp' for update;

  update public.agente_pruebas set respondiendo_desde = null where id = p_conversacion;

  if v_estado is distinct from 'agente' then
    return false;
  end if;
  -- Llegó otro mensaje del cliente durante el modelo: esta respuesta ya quedó vieja.
  if p_token is not null and v_token is distinct from p_token then
    return false;
  end if;

  insert into public.agente_pruebas_mensajes (prueba_id, rol, contenido, adjuntos, traza, derivado, autor_id)
  values (p_conversacion, 'agente', coalesce(p_contenido, ''),
          case when jsonb_typeof(p_adjuntos) = 'array' and jsonb_array_length(p_adjuntos) > 0 then p_adjuntos end,
          case when jsonb_typeof(p_traza) = 'array' then p_traza end,
          coalesce(p_derivado, false), null);

  update public.agente_pruebas
     set actualizado_en = now(),
         responder_en    = null,
         pendiente_desde = null,
         estado          = case when p_derivado then 'necesita_atencion' else estado end,
         motivo_atencion = case when p_derivado then left(nullif(btrim(p_motivo), ''), 300) else motivo_atencion end,
         atencion_desde  = case when p_derivado then now() else atencion_desde end
   where id = p_conversacion;
  return true;
end $$;

/* ── Red de seguridad ────────────────────────────────────────────────────────── */

-- Las conversaciones del agente con una respuesta vencida hace más de 60 s (la
-- función que esperaba murió: un deploy, un timeout) y sin candado vigente.
create function public.wa_pendientes(p_clave text)
returns table (conversacion_id uuid, token uuid, phone_number_id text, telefono text, anuncio jsonb)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exigir_clave_agente(p_clave);
  return query
    select p.id, p.responder_token, p.phone_number_id, p.telefono, p.anuncio
      from public.agente_pruebas p
     where p.canal = 'whatsapp' and p.estado = 'agente'
       and p.responder_en is not null
       and p.responder_en < now() - interval '60 seconds'
       and (p.respondiendo_desde is null or p.respondiendo_desde < now() - interval '3 minutes')
     order by p.responder_en
     limit 20;
end $$;

/* ── Permisos ────────────────────────────────────────────────────────────────── */

revoke execute on function public.wa_programar_respuesta(text, uuid, integer, integer) from public;
revoke execute on function public.wa_tomar_respuesta(text, uuid, uuid) from public;
revoke execute on function public.wa_liberar_respuesta(text, uuid) from public;
revoke execute on function public.wa_guardar_respuesta(text, uuid, text, jsonb, jsonb, boolean, text, uuid) from public;
revoke execute on function public.wa_pendientes(text) from public;

grant execute on function public.wa_programar_respuesta(text, uuid, integer, integer) to anon, authenticated;
grant execute on function public.wa_tomar_respuesta(text, uuid, uuid) to anon, authenticated;
grant execute on function public.wa_liberar_respuesta(text, uuid) to anon, authenticated;
grant execute on function public.wa_guardar_respuesta(text, uuid, text, jsonb, jsonb, boolean, text, uuid) to anon, authenticated;
grant execute on function public.wa_pendientes(text) to anon, authenticated;

/* ── Cron: la red de seguridad ───────────────────────────────────────────────── */

-- Cada minuto avisa a la app para que conteste lo que quedó sin contestar. Igual
-- que `despachar_push`: la URL y el secreto viven en Vault, se cargan una sola vez
-- a mano (ver el README) y hasta entonces esto no hace nada.
--
--   select vault.create_secret('https://<dominio>/api/whatsapp/pendientes', 'url_whatsapp_pendientes');
--   select vault.create_secret('<el mismo valor de AGENTE_WA_SECRETO>',     'clave_whatsapp_pendientes');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function public.despachar_whatsapp_pendientes()
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_url   text;
  v_clave text;
begin
  select decrypted_secret into v_url   from vault.decrypted_secrets where name = 'url_whatsapp_pendientes';
  select decrypted_secret into v_clave from vault.decrypted_secrets where name = 'clave_whatsapp_pendientes';

  if v_url is null or v_clave is null then
    raise warning 'despachar_whatsapp_pendientes: faltan los secretos url_whatsapp_pendientes / clave_whatsapp_pendientes en Vault';
    return;
  end if;

  -- Sin nada vencido no se gasta una llamada HTTP.
  if not exists (
    select 1 from public.agente_pruebas p
     where p.canal = 'whatsapp' and p.estado = 'agente' and p.responder_en is not null
       and p.responder_en < now() - interval '60 seconds'
       and (p.respondiendo_desde is null or p.respondiendo_desde < now() - interval '3 minutes')
  ) then
    return;
  end if;

  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_clave),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end $$;

revoke execute on function public.despachar_whatsapp_pendientes() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('despachar-whatsapp-pendientes');
exception when others then null;
end $$;

select cron.schedule('despachar-whatsapp-pendientes', '* * * * *', 'select public.despachar_whatsapp_pendientes()');
