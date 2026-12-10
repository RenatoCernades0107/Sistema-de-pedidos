-- Marketing por WhatsApp: liquidación de policarbonato PC011 (0,6 mm) / PC015 (0,8 mm).
--
-- Contactos (de Odoo o a mano), plantillas de Meta (vía Kapso), campañas y el
-- envío de cada campaña a cada contacto. Solo Administración (`es_admin()`).
--
-- El webhook de WhatsApp llega sin sesión y la app no tiene clave de servicio:
-- lo que necesita (estado de un envío, una respuesta o una baja) pasa por
-- funciones SECURITY DEFINER que exigen la clave del agente
-- (`exigir_clave_agente`, migración 20261222000100), igual que las `wa_*`.
-- Contrato en TypeScript: lib/marketing/tipos.ts.

/* ── Contactos ───────────────────────────────────────────────────────────────── */

create table public.marketing_contactos (
  id               uuid primary key default gen_random_uuid(),
  nombre           text not null check (length(btrim(nombre)) > 0),
  empresa          text,
  -- Solo dígitos con código de país (51…), como telefonoWhatsApp(). Null = falta.
  telefono         text unique check (telefono is null or telefono ~ '^[0-9]{8,15}$'),
  origen           text not null default 'manual' check (origen in ('odoo', 'manual')),
  tipo             text not null check (tipo in ('cliente_pc', 'prospecto_b2b', 'recicladora')),
  odoo_partner_id  integer unique,
  ultima_compra_pc date,
  unidades_pc      numeric,
  notas            text,
  no_contactar     boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create unique index marketing_contactos_nombre_sin_tel_idx
  on public.marketing_contactos (lower(nombre)) where telefono is null and odoo_partner_id is null;

create function public.tocar_marketing_contacto()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger marketing_contactos_actualizado
  before update on public.marketing_contactos
  for each row execute function public.tocar_marketing_contacto();

comment on table public.marketing_contactos is
  'Audiencia de las campañas de WhatsApp: clientes de policarbonato (Odoo), prospectos B2B y recicladoras.';

/* ── Plantillas ──────────────────────────────────────────────────────────────── */

create table public.marketing_plantillas (
  id                uuid primary key default gen_random_uuid(),
  -- Nombre en Meta: minúsculas, números y guion bajo.
  nombre            text not null unique check (nombre ~ '^[a-z0-9_]+$' and char_length(nombre) <= 512),
  idioma            text not null default 'es',
  cuerpo            text not null,
  pie               text,
  header_tipo       text not null default 'NONE' check (header_tipo in ('NONE', 'IMAGE', 'VIDEO')),
  -- Ruta en el bucket `marketing`.
  media_path        text,
  kapso_template_id text,
  estado            text not null default 'BORRADOR' check (estado in ('BORRADOR', 'PENDING', 'APPROVED', 'REJECTED')),
  motivo_rechazo    text,
  created_at        timestamptz not null default now()
);

/* ── Campañas ────────────────────────────────────────────────────────────────── */

create table public.marketing_campanas (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null check (length(btrim(nombre)) > 0),
  plantilla_id uuid not null references public.marketing_plantillas (id),
  audiencia   text[] not null default '{}'
    check (audiencia <@ array['cliente_pc', 'prospecto_b2b', 'recicladora']::text[]),
  estado      text not null default 'borrador' check (estado in ('borrador', 'enviando', 'terminada')),
  creada_por  uuid references public.usuarios (id) default auth.uid(),
  created_at  timestamptz not null default now()
);

/* ── Envíos ──────────────────────────────────────────────────────────────────── */

create table public.marketing_envios (
  id             uuid primary key default gen_random_uuid(),
  campana_id     uuid not null references public.marketing_campanas (id) on delete cascade,
  contacto_id    uuid not null references public.marketing_contactos (id),
  telefono       text not null,
  -- El id de WhatsApp del mensaje enviado: con él llegan los estados del webhook.
  wamid          text unique,
  estado         text not null default 'pendiente'
    check (estado in ('pendiente', 'enviado', 'entregado', 'leido', 'respondio', 'fallo')),
  error          text,
  created_at     timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (campana_id, contacto_id)
);

create index marketing_envios_telefono_idx on public.marketing_envios (telefono, actualizado_en);
create index marketing_envios_contacto_idx on public.marketing_envios (contacto_id);

/* ── RLS: solo Administración ────────────────────────────────────────────────── */

alter table public.marketing_contactos enable row level security;
alter table public.marketing_plantillas enable row level security;
alter table public.marketing_campanas enable row level security;
alter table public.marketing_envios enable row level security;

create policy marketing_contactos_admin on public.marketing_contactos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy marketing_plantillas_admin on public.marketing_plantillas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy marketing_campanas_admin on public.marketing_campanas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy marketing_envios_admin on public.marketing_envios
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

/* ── Archivos (cabecera de las plantillas: imagen o video) ───────────────────── */

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'marketing', 'marketing', false, 16777216,
  array['image/png', 'image/jpeg', 'video/mp4', 'video/3gpp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy marketing_lectura on storage.objects
  for select to authenticated
  using (bucket_id = 'marketing' and public.es_admin());

create policy marketing_subida on storage.objects
  for insert to authenticated
  with check (bucket_id = 'marketing' and public.es_admin());

create policy marketing_cambio on storage.objects
  for update to authenticated
  using (bucket_id = 'marketing' and public.es_admin())
  with check (bucket_id = 'marketing' and public.es_admin());

create policy marketing_borrado on storage.objects
  for delete to authenticated
  using (bucket_id = 'marketing' and public.es_admin());

/* ── Para el webhook (sin sesión, con la clave del agente) ───────────────────── */

-- El estado de un mensaje saliente (enviado / entregado / leido / fallo). Nunca
-- retrocede (RANGO_ESTADO_ENVIO de lib/marketing/tipos.ts). Devuelve true si el
-- wamid es de un envío de marketing (aunque el estado no haya avanzado).
create function public.marketing_registrar_estado(
  p_clave  text,
  p_wamid  text,
  p_estado text,
  p_error  text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id     uuid;
  v_actual text;
  v_rango  constant jsonb := '{"pendiente":0,"fallo":1,"enviado":2,"entregado":3,"leido":4,"respondio":5}';
begin
  perform public.exigir_clave_agente(p_clave);
  if p_estado is null or not (v_rango ? p_estado) then
    raise exception 'ESTADO_INVALIDO: %', p_estado;
  end if;
  if coalesce(btrim(p_wamid), '') = '' then
    return false;
  end if;

  select e.id, e.estado into v_id, v_actual
    from public.marketing_envios e
   where e.wamid = p_wamid
   for update;
  if v_id is null then
    return false;
  end if;

  if (v_rango ->> p_estado)::int > (v_rango ->> v_actual)::int then
    update public.marketing_envios
       set estado = p_estado,
           error = case when p_estado = 'fallo' then nullif(btrim(p_error), '') else error end,
           actualizado_en = now()
     where id = v_id;
  end if;
  return true;
end $$;

-- Un mensaje que llegó de un número. Si ese número recibió un envío de campaña en
-- los últimos 14 días, esos envíos pasan a `respondio` y devuelve true. Con
-- `p_baja` marca `no_contactar` en el contacto de ese número (haya campaña o no).
create function public.marketing_registrar_respuesta(
  p_clave    text,
  p_telefono text,
  p_baja     boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tel     text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_hubo    boolean;
begin
  perform public.exigir_clave_agente(p_clave);
  if v_tel = '' then
    return false;
  end if;

  if coalesce(p_baja, false) then
    update public.marketing_contactos
       set no_contactar = true
     where telefono = v_tel and not no_contactar;
  end if;

  select exists (
    select 1 from public.marketing_envios e
     where e.telefono = v_tel
       and e.estado <> 'pendiente'
       and e.actualizado_en >= now() - interval '14 days'
  ) into v_hubo;

  if v_hubo then
    update public.marketing_envios e
       set estado = 'respondio', actualizado_en = now()
     where e.telefono = v_tel
       and e.estado in ('enviado', 'entregado', 'leido')
       and e.actualizado_en >= now() - interval '14 days';
  end if;
  return v_hubo;
end $$;

revoke execute on function public.marketing_registrar_estado(text, text, text, text) from public;
revoke execute on function public.marketing_registrar_respuesta(text, text, boolean) from public;

-- Las llama el servidor sin sesión (anon). Sin la clave no hacen nada.
grant execute on function public.marketing_registrar_estado(text, text, text, text) to anon, authenticated;
grant execute on function public.marketing_registrar_respuesta(text, text, boolean) to anon, authenticated;

/* ── Contactos iniciales ─────────────────────────────────────────────────────── */

insert into public.marketing_contactos (nombre, empresa, telefono, origen, tipo, notas)
values
  ('Policenter', 'Policenter', '51961795363', 'manual', 'prospecto_b2b',
   'VES. Remate y conversión de láminas. Fijo (01) 622 4790'),
  ('INDPACK', 'INDPACK', '51987652931', 'manual', 'prospecto_b2b',
   'VES. Separadores embalaje. informes@indpackperu.com')
on conflict do nothing;

insert into public.marketing_contactos (nombre, empresa, telefono, origen, tipo, notas)
values
  ('DJPLAS', 'DJPLAS', null, 'manual', 'recicladora',
   'Compra y gestión de residuos industriales. djplassac.com'),
  ('Recyclean Perú', 'Recyclean Perú', null, 'manual', 'recicladora',
   'Recojo desde 400 kg Lima Sur/Centro. recycleanperu.com'),
  ('Minerales Andinos SAC', 'Minerales Andinos SAC', null, 'manual', 'recicladora',
   'Directorio menciona compra de PC; confirmar vigencia')
on conflict do nothing;
