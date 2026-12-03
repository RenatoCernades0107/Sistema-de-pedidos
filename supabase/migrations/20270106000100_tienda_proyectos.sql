-- Tienda online: «Cotiza un proyecto». El cliente describe lo que necesita y
-- adjunta archivos (bocetos, DXF, PDF…). No crea cotización en Odoo: lo revisa
-- ventas, que recibe un correo y un aviso push.
--
-- Solo la escribe el servidor del sistema con la clave de servicio
-- (POST /api/tienda/v1/proyectos). Administración y ventas la leen.
-- Aditiva: no toca datos existentes.

alter type public.tipo_notificacion add value if not exists 'proyecto_tienda';

create table public.tienda_proyectos (
  id             uuid        primary key default gen_random_uuid(),
  clave          text        not null unique check (char_length(clave) between 8 and 80),
  codigo         text        not null unique,
  nombre         text        not null check (char_length(nombre) between 1 and 120),
  email          text        not null check (char_length(email) <= 200),
  telefono       text        not null check (char_length(telefono) <= 30),
  empresa        text        check (char_length(empresa) <= 200),
  documento      text        check (char_length(documento) <= 30),
  descripcion    text        not null check (char_length(descripcion) <= 3000),
  -- [{ nombre, ruta, tamano, tipo }] en el bucket privado tienda-proyectos.
  archivos       jsonb       not null default '[]'::jsonb,
  correo_enviado boolean     not null default false,
  atendido       boolean     not null default false,
  creado_en      timestamptz not null default now()
);

comment on table public.tienda_proyectos is
  'Solicitudes «Cotiza un proyecto» de la tienda online. Escribe solo service_role.';

alter table public.tienda_proyectos enable row level security;
revoke all on public.tienda_proyectos from anon, authenticated;
grant select on public.tienda_proyectos to authenticated;
-- Lo único que el personal cambia: marcarla como atendida.
grant update (atendido) on public.tienda_proyectos to authenticated;

create policy tienda_proyectos_lectura on public.tienda_proyectos
  for select to authenticated
  using (public.auth_rol() in ('administracion', 'ventas'));

create policy tienda_proyectos_atender on public.tienda_proyectos
  for update to authenticated
  using (public.auth_rol() in ('administracion', 'ventas'))
  with check (public.auth_rol() in ('administracion', 'ventas'));

create index tienda_proyectos_creado_idx on public.tienda_proyectos (creado_en desc);

insert into storage.buckets (id, name, public, file_size_limit)
values ('tienda-proyectos', 'tienda-proyectos', false, 10485760)
on conflict (id) do nothing;

create policy tienda_proyectos_archivos_lectura on storage.objects
  for select to authenticated
  using (bucket_id = 'tienda-proyectos' and public.auth_rol() in ('administracion', 'ventas'));
