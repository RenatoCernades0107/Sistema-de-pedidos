alter table public.agente_pruebas_mensajes add column eliminado_en timestamptz;

create function public.eliminar_mensaje_asesor(p_conversacion uuid, p_mensaje uuid)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_mensaje public.agente_pruebas_mensajes%rowtype;
begin
  if not public.atiende_conversaciones() then return null; end if;
  select * into v_mensaje from public.agente_pruebas_mensajes
  where id = p_mensaje and prueba_id = p_conversacion and rol = 'asesor' and autor_id = auth.uid()
  for update;
  if not found then return null; end if;
  if v_mensaje.eliminado_en is null then
    -- Se conserva el wamid para que un eco atrasado de WhatsApp no restaure el mensaje.
    update public.agente_pruebas_mensajes
    set contenido = '', adjuntos = null, traza = null, eliminado_en = now()
    where id = p_mensaje;
  end if;
  return coalesce(v_mensaje.adjuntos, '[]'::jsonb);
end;
$$;
revoke all on function public.eliminar_mensaje_asesor(uuid, uuid) from public, anon;
grant execute on function public.eliminar_mensaje_asesor(uuid, uuid) to authenticated;

create function public.registrar_mensaje_asesor(p_conversacion uuid, p_texto text, p_wamid text, p_adjuntos jsonb, p_clave text default null)
returns setof public.agente_pruebas_mensajes
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.atiende_conversaciones() then raise exception 'Acceso denegado'; end if;
  return query
    insert into public.agente_pruebas_mensajes as m (prueba_id, rol, contenido, wamid, adjuntos, autor_id)
    values (p_conversacion, 'asesor', p_texto, p_wamid, p_adjuntos, auth.uid())
    on conflict (wamid) where wamid is not null do nothing
    returning m.*;
  if found then return; end if;
  -- Solo el servidor puede reclamar un eco que llegó antes que el registro del envío.
  perform public.exigir_clave_agente(p_clave);
  return query
    update public.agente_pruebas_mensajes m set autor_id = auth.uid(), contenido = p_texto, adjuntos = p_adjuntos
    where m.wamid = p_wamid and m.prueba_id = p_conversacion and m.rol = 'asesor'
      and m.autor_id is null and m.eliminado_en is null
    returning m.*;
end;
$$;
revoke all on function public.registrar_mensaje_asesor(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.registrar_mensaje_asesor(uuid, text, text, jsonb, text) to authenticated;

drop policy agente_pruebas_mensajes_alta on public.agente_pruebas_mensajes;
create policy agente_pruebas_mensajes_alta on public.agente_pruebas_mensajes
  for insert to authenticated with check (
    (rol <> 'asesor' and public.es_admin())
    or (rol = 'asesor' and autor_id = (select auth.uid()) and public.atiende_conversaciones())
  );

create or replace function public.wa_historial(p_clave text, p_conversacion uuid)
returns table (rol text, contenido text, adjuntos jsonb, creado_en timestamptz)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exigir_clave_agente(p_clave);
  return query
    select m.rol, m.contenido, m.adjuntos, m.creado_en
      from (select * from public.agente_pruebas_mensajes x
             where x.prueba_id = p_conversacion and x.eliminado_en is null
             order by x.creado_en desc limit 60) m
     order by m.creado_en;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('whatsapp_asesores', 'whatsapp_asesores', false, 26214400, array[
  'image/jpeg', 'image/png', 'application/pdf', 'text/plain', 'application/msword', 'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);

create policy whatsapp_asesores_subir on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'whatsapp_asesores' and (select public.atiende_conversaciones())
    and split_part(name, '/', 1) = (select auth.uid())::text
    and exists (select 1 from public.agente_pruebas where id::text = split_part(name, '/', 2) and canal = 'whatsapp')
  );

create policy whatsapp_asesores_lectura on storage.objects
  for select to authenticated
  using (
    bucket_id = 'whatsapp_asesores' and (select public.atiende_conversaciones()) and (
      split_part(name, '/', 1) = (select auth.uid())::text or exists (
        select 1 from public.agente_pruebas_mensajes m
        where m.rol = 'asesor' and m.eliminado_en is null
          and m.prueba_id::text = split_part(objects.name, '/', 2)
          and m.autor_id::text = split_part(objects.name, '/', 1)
          and m.adjuntos @> jsonb_build_array(jsonb_build_object('ruta', objects.name))
      )
    )
  );

create policy whatsapp_asesores_borrar on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'whatsapp_asesores' and (select public.atiende_conversaciones())
    and split_part(name, '/', 1) = (select auth.uid())::text
    and not exists (
      select 1 from public.agente_pruebas_mensajes m
      where m.rol = 'asesor' and m.eliminado_en is null
        and m.prueba_id::text = split_part(objects.name, '/', 2)
        and m.autor_id = (select auth.uid())
        and m.adjuntos @> jsonb_build_array(jsonb_build_object('ruta', objects.name))
    )
  );
