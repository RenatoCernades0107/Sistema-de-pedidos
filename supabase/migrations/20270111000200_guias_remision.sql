-- La guía de remisión electrónica de un pedido a provincia.
--
-- La guía vive en Odoo (la entrega de la venta, pestaña «Personalización
-- Peruana») y la emite la app (`lib/odoo/guias.ts`). Aquí queda lo último que se
-- supo de ella, para mostrarla en el pedido sin preguntarle a Odoo cada vez que
-- alguien lo abre, y con qué datos se emitió.

create table public.guias_remision (
  pedido_id       uuid primary key references public.pedidos (id) on delete cascade,
  odoo_picking_id integer,
  -- "A2/OUT/00369".
  entrega         text,
  -- "T001-00002504", cuando ya se generó.
  numero          text,
  estado          text not null default 'sin_guia'
    check (estado in ('sin_guia', 'pendiente', 'aceptada', 'rechazada', 'desconocido')),
  -- Como lo dice Odoo: "Aceptado".
  estado_texto    text,
  respuesta       text,
  -- El último error al emitirla o consultarla (Odoo o SUNAT).
  error           text,
  peso_bruto      numeric(10, 2) check (peso_bruto is null or peso_bruto >= 0),
  fecha_traslado  date,
  emitida_por     uuid references public.usuarios (id) default auth.uid(),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

comment on table public.guias_remision is
  'La guía de remisión electrónica de un pedido a provincia: lo último que dijo Odoo/SUNAT.';

create function public.tocar_guia_remision()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.actualizado_en := now();
  return new;
end $$;

create trigger guias_remision_actualizado
  before update on public.guias_remision
  for each row execute function public.tocar_guia_remision();

alter table public.guias_remision enable row level security;

-- La ven quienes ven los datos del envío; la emiten Administración y Logística.
create policy guias_lectura on public.guias_remision
  for select to authenticated
  using (public.auth_rol() in ('administracion', 'logistica', 'ventas'));

create policy guias_escritura on public.guias_remision
  for insert to authenticated
  with check (public.auth_rol() in ('administracion', 'logistica'));

create policy guias_actualizacion on public.guias_remision
  for update to authenticated
  using (public.auth_rol() in ('administracion', 'logistica'))
  with check (public.auth_rol() in ('administracion', 'logistica'));

revoke all on public.guias_remision from anon;
grant select, insert, update on public.guias_remision to authenticated;
