create table public.whatsapp_borradores (
  conversacion_id uuid not null references public.agente_pruebas(id) on delete cascade,
  usuario_id uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  tipo text not null check (tipo in ('cliente', 'cotizacion', 'pedido', 'diseno', 'mensaje', 'contexto', 'envio')),
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  primary key (conversacion_id, usuario_id, tipo)
);

alter table public.whatsapp_borradores enable row level security;
grant select, insert, update, delete on public.whatsapp_borradores to authenticated;
create policy whatsapp_borradores_propios on public.whatsapp_borradores
  for all to authenticated
  using (usuario_id = (select auth.uid()) and (select public.atiende_conversaciones()))
  with check (
    usuario_id = (select auth.uid()) and (select public.atiende_conversaciones())
    and exists (select 1 from public.agente_pruebas p where p.id = conversacion_id and p.canal = 'whatsapp')
  );

alter table public.cad_disenos
  add column conversacion_id uuid references public.agente_pruebas(id) on delete set null;

create function public.abrir_diseno_whatsapp(p_conversacion_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_diseno uuid;
begin
  if not public.atiende_conversaciones() or not exists (
    select 1 from public.agente_pruebas where id = p_conversacion_id and canal = 'whatsapp'
  ) then
    raise exception 'Conversación no disponible';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text || ':' || p_conversacion_id::text, 0)
  );
  select d.id into v_diseno
  from public.whatsapp_borradores b
  join public.cad_disenos d on d.id::text = b.datos->>'id' and d.conversacion_id = b.conversacion_id and d.creado_por = auth.uid()
  where b.conversacion_id = p_conversacion_id and b.usuario_id = auth.uid() and b.tipo = 'diseno';

  if v_diseno is null then
    insert into public.cad_disenos (conversacion_id) values (p_conversacion_id) returning id into v_diseno;
    insert into public.whatsapp_borradores (conversacion_id, tipo, datos)
    values (p_conversacion_id, 'diseno', pg_catalog.jsonb_build_object('id', v_diseno))
    on conflict (conversacion_id, usuario_id, tipo) do update set datos = excluded.datos;
  end if;
  return v_diseno;
end;
$$;
revoke all on function public.abrir_diseno_whatsapp(uuid) from public, anon;
grant execute on function public.abrir_diseno_whatsapp(uuid) to authenticated;

create function public.descartar_diseno_whatsapp(p_conversacion_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.atiende_conversaciones() then
    raise exception 'Acceso denegado';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text || ':' || p_conversacion_id::text, 0)
  );
  delete from public.cad_disenos d
    using public.whatsapp_borradores b
    where b.conversacion_id = p_conversacion_id and b.usuario_id = auth.uid() and b.tipo = 'diseno'
      and d.id::text = b.datos->>'id' and d.conversacion_id = b.conversacion_id and d.creado_por = auth.uid();
  delete from public.whatsapp_borradores
    where conversacion_id = p_conversacion_id and usuario_id = auth.uid() and tipo = 'diseno';
end;
$$;
revoke all on function public.descartar_diseno_whatsapp(uuid) from public, anon;
grant execute on function public.descartar_diseno_whatsapp(uuid) to authenticated;

create table public.cad_enlaces_publicos (
  token uuid primary key default gen_random_uuid(),
  diseno_id uuid not null,
  version integer not null,
  nombre text not null check (length(nombre) between 1 and 300),
  modelo text not null check (length(modelo) between 16 and 20000000),
  creado_por uuid default auth.uid() references public.usuarios(id) on delete set null,
  unique (diseno_id, version),
  foreign key (diseno_id, version) references public.cad_diseno_versiones(diseno_id, version) on delete cascade
);
alter table public.cad_enlaces_publicos enable row level security;
revoke all on public.cad_enlaces_publicos from anon, authenticated;
grant select (token, diseno_id, version, nombre) on public.cad_enlaces_publicos to authenticated;
grant insert on public.cad_enlaces_publicos to authenticated;
create policy cad_enlaces_lectura on public.cad_enlaces_publicos for select to authenticated
  using ((select public.atiende_conversaciones()));
create policy cad_enlaces_crear on public.cad_enlaces_publicos for insert to authenticated
  with check (creado_por = (select auth.uid()) and (select public.atiende_conversaciones()));

create function public.modelo_diseno_publico(p_token uuid)
returns table (nombre text, modelo text)
language sql stable security definer
set search_path = ''
as $$
  select e.nombre, e.modelo from public.cad_enlaces_publicos e where e.token = p_token;
$$;
revoke all on function public.modelo_diseno_publico(uuid) from public;
grant execute on function public.modelo_diseno_publico(uuid) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('whatsapp_borradores', 'whatsapp_borradores', false, 10485760,
  array['application/pdf','image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

create policy whatsapp_borradores_archivos_propios on storage.objects
  for all to authenticated
  using (
    bucket_id = 'whatsapp_borradores' and (select public.atiende_conversaciones())
    and split_part(name, '/', 1) = (select auth.uid())::text
  )
  with check (
    bucket_id = 'whatsapp_borradores' and (select public.atiende_conversaciones())
    and split_part(name, '/', 1) = (select auth.uid())::text
    and exists (
      select 1 from public.agente_pruebas where id::text = split_part(name, '/', 2) and canal = 'whatsapp'
    )
  );
