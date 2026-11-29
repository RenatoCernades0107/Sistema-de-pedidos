-- ════════════════════════════════════════════════════════════════════════════
-- Asistente de diseños en segundo plano: ejecuciones, eventos y chat de proyecto
-- ════════════════════════════════════════════════════════════════════════════
--
-- Hasta ahora el turno del asistente corría dentro del POST que lo transmitía:
-- al cerrar la pestaña se cortaba. Ahora cada turno es una EJECUCIÓN guardada
-- (`cad_ejecuciones`) que corre en el servidor por tramos (cada tramo, una
-- llamada a una función; el siguiente lo lanza el anterior) y deja lo que va
-- haciendo en `cad_eventos_ejecucion`. El navegador solo mira esos eventos: si
-- se cierra y se vuelve a abrir, se pone al día y sigue mirando.
--
-- El agente usa la sesión de quien lo lanzó (no hay clave de servicio). Si esa
-- sesión está por vencer y no hay nadie mirando, la ejecución queda `pausada`
-- y la retoma el navegador, con su sesión fresca, la próxima vez que se abra.
--
-- Una ejecución puede ser de un diseño o de un proyecto (el agente que reparte
-- el trabajo entre los diseños del proyecto). El chat del proyecto se guarda en
-- `cad_mensajes`, como el de un diseño, con `proyecto_id`.

-- ── Ejecuciones ─────────────────────────────────────────────────────────────

create table public.cad_ejecuciones (
  id          uuid primary key default gen_random_uuid(),
  diseno_id   uuid references public.cad_disenos (id) on delete cascade,
  proyecto_id uuid references public.cad_proyectos (id) on delete cascade,
  -- La ejecución del agente del proyecto que encargó esta (si la encargó él).
  padre_id    uuid references public.cad_ejecuciones (id) on delete set null,

  estado text not null default 'corriendo'
    check (estado in ('corriendo', 'esperando_respuesta', 'pausada', 'completada', 'error', 'cancelada')),
  -- Cuántos tramos lleva. El que lanza el siguiente lo toma por su número:
  -- así dos lanzamientos del mismo tramo no corren a la vez.
  tramo  int not null default 0,
  vueltas int not null default 0,

  -- Lo necesario para retomar el turno: el mensaje de la persona, lo que el
  -- modelo pidió y lo que respondieron las herramientas (sin imágenes), el
  -- texto que va escrito… (`lib/cad/ejecucion.ts`, `ContextoEjecucion`).
  contexto jsonb not null default '{}'::jsonb,
  -- La pregunta que el asistente le hizo a la persona y espera respuesta.
  pregunta jsonb,
  -- La última actividad, para el panel del proyecto.
  resumen text,
  error   text,

  creado_por     uuid references public.usuarios (id) default auth.uid(),
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  -- Lo actualiza el tramo mientras trabaja: si se queda viejo, el tramo murió.
  latido_en      timestamptz not null default now(),

  check ((diseno_id is null) <> (proyecto_id is null))
);

-- Una sola ejecución viva por diseño y por proyecto: dos pestañas no chatean a la vez.
create unique index cad_ejecuciones_activa_diseno on public.cad_ejecuciones (diseno_id)
  where estado in ('corriendo', 'esperando_respuesta', 'pausada') and diseno_id is not null;
create unique index cad_ejecuciones_activa_proyecto on public.cad_ejecuciones (proyecto_id)
  where estado in ('corriendo', 'esperando_respuesta', 'pausada') and proyecto_id is not null;
create index cad_ejecuciones_diseno_idx on public.cad_ejecuciones (diseno_id, creado_en desc);
create index cad_ejecuciones_proyecto_idx on public.cad_ejecuciones (proyecto_id, creado_en desc);
create index cad_ejecuciones_padre_idx on public.cad_ejecuciones (padre_id);

create trigger cad_ejecuciones_actualizado
  before update on public.cad_ejecuciones
  for each row execute function public.tocar_actualizado_en();

alter table public.cad_ejecuciones enable row level security;

create policy cad_ejecuciones_lectura on public.cad_ejecuciones
  for select to authenticated using (public.auth_rol() is not null);
create policy cad_ejecuciones_crear on public.cad_ejecuciones
  for insert to authenticated
  with check (public.auth_rol() is not null and creado_por = auth.uid());
-- La mueve quien la lanzó (sus tramos corren con su sesión). Detenerla o
-- contestarle puede cualquiera con acceso: va por `cad_detener_ejecucion` y
-- `cad_responder_ejecucion`, que no dependen de esta política.
create policy cad_ejecuciones_editar on public.cad_ejecuciones
  for update to authenticated
  using (public.auth_rol() is not null and (creado_por = auth.uid() or public.es_admin()))
  with check (public.auth_rol() is not null);

grant select, insert, update on public.cad_ejecuciones to authenticated;

-- ── Eventos ─────────────────────────────────────────────────────────────────

create table public.cad_eventos_ejecucion (
  id           bigserial primary key,
  ejecucion_id uuid not null references public.cad_ejecuciones (id) on delete cascade,
  -- Un `EventoChat` (components/disenos/chat-sse.ts), tal cual.
  evento       jsonb not null check (jsonb_typeof(evento) = 'object'),
  creado_en    timestamptz not null default now()
);

create index cad_eventos_ejecucion_idx on public.cad_eventos_ejecucion (ejecucion_id, id);

alter table public.cad_eventos_ejecucion enable row level security;

create policy cad_eventos_lectura on public.cad_eventos_ejecucion
  for select to authenticated using (public.auth_rol() is not null);
create policy cad_eventos_crear on public.cad_eventos_ejecucion
  for insert to authenticated with check (public.auth_rol() is not null);

grant select, insert on public.cad_eventos_ejecucion to authenticated;
grant usage on sequence public.cad_eventos_ejecucion_id_seq to authenticated;

-- ── Tomar un tramo ──────────────────────────────────────────────────────────
-- El tramo que va a correr "toma" la ejecución: sube `tramo` y la marca
-- corriendo. Lo consigue solo uno, y solo si:
--   · es el siguiente del que lo lanzó (`p_tramo` = el actual), o
--   · estaba pausada, o
--   · corría pero su latido es viejo (el tramo anterior murió).
-- Devuelve el número de tramo tomado, o null si no le toca.
create function public.cad_tomar_ejecucion(p_id uuid, p_tramo int, p_viejo_segundos int default 150)
returns int
language sql
security invoker
set search_path = ''
as $$
  update public.cad_ejecuciones
     set estado = 'corriendo', tramo = tramo + 1, latido_en = now(), error = null
   where id = p_id
     and (
       (estado = 'corriendo' and tramo = p_tramo)
       or estado = 'pausada'
       or (estado = 'corriendo' and latido_en < now() - make_interval(secs => p_viejo_segundos))
     )
  returning tramo;
$$;

grant execute on function public.cad_tomar_ejecucion(uuid, int, int) to authenticated;

-- ── Detener y contestar (cualquiera con acceso) ─────────────────────────────

create function public.cad_detener_ejecucion(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.auth_rol() is null then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.cad_ejecuciones
     set estado = 'cancelada', pregunta = null
   where id = p_id and estado in ('corriendo', 'esperando_respuesta', 'pausada');
  return found;
end;
$$;

grant execute on function public.cad_detener_ejecucion(uuid) to authenticated;

-- Guarda la respuesta a la pregunta y deja la ejecución lista para retomarse
-- (`pausada`): la toma el tramo que lance quien contestó.
create function public.cad_responder_ejecucion(p_id uuid, p_respuesta text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.auth_rol() is null then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  update public.cad_ejecuciones
     set estado = 'pausada',
         pregunta = null,
         contexto = jsonb_set(contexto, '{respuesta}', to_jsonb(left(p_respuesta, 4000)))
   where id = p_id and estado = 'esperando_respuesta';
  return found;
end;
$$;

grant execute on function public.cad_responder_ejecucion(uuid, text) to authenticated;

-- ── El chat del proyecto, en cad_mensajes ───────────────────────────────────

alter table public.cad_mensajes
  alter column diseno_id drop not null,
  add column proyecto_id uuid references public.cad_proyectos (id) on delete cascade,
  add constraint cad_mensajes_de_uno check ((diseno_id is null) <> (proyecto_id is null));

create index cad_mensajes_proyecto_idx on public.cad_mensajes (proyecto_id, creado_en)
  where proyecto_id is not null;

-- Los archivos del chat del proyecto van en la carpeta del proyecto.
drop policy cad_adjuntos_subida on storage.objects;
create policy cad_adjuntos_subida on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'cad_adjuntos'
    and public.auth_rol() is not null
    and (
      exists (select 1 from public.cad_disenos d where d.id = public.diseno_de_ruta_adjunto(name))
      or exists (select 1 from public.cad_proyectos p where p.id = public.diseno_de_ruta_adjunto(name))
    )
  );
