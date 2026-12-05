-- Los transportistas de las guías de remisión (transporte público).
--
-- No hay una consulta pública que dé el registro MTC a partir del RUC, así que
-- se escribe la primera vez y se guarda aquí: la guía siguiente con ese RUC lo
-- trae solo (razón social y N° de registro MTC).

create table public.transportistas (
  ruc            text primary key check (ruc ~ '^\d{11}$'),
  razon_social   text not null check (btrim(razon_social) <> ''),
  registro_mtc   text check (registro_mtc is null or btrim(registro_mtc) <> ''),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references public.usuarios (id) default auth.uid()
);

comment on table public.transportistas is
  'Transportistas de las guías de remisión por RUC, con su N° de registro MTC: se guardan la primera vez que se escriben.';

create trigger transportistas_actualizado_en
  before update on public.transportistas
  for each row execute function public.tocar_actualizado_en();

alter table public.transportistas enable row level security;

create policy transportistas_lectura on public.transportistas
  for select to authenticated
  using (public.auth_rol() in ('administracion', 'logistica', 'ventas'));

create policy transportistas_escritura on public.transportistas
  for insert to authenticated
  with check (public.auth_rol() in ('administracion', 'logistica'));

create policy transportistas_actualizacion on public.transportistas
  for update to authenticated
  using (public.auth_rol() in ('administracion', 'logistica'))
  with check (public.auth_rol() in ('administracion', 'logistica'));

revoke all on public.transportistas from anon;
grant select, insert, update on public.transportistas to authenticated;

-- Los de las guías que ya salieron.
insert into public.transportistas (ruc, razon_social, registro_mtc)
select distinct on (t -> 'transportista' ->> 'ruc')
  t -> 'transportista' ->> 'ruc',
  t -> 'transportista' ->> 'razonSocial',
  nullif(btrim(t -> 'transportista' ->> 'registroMtc'), '')
from (select transporte as t, actualizado_en from public.guias_remision where transporte is not null) g
where t -> 'transportista' ->> 'ruc' ~ '^\d{11}$'
  and btrim(coalesce(t -> 'transportista' ->> 'razonSocial', '')) <> ''
order by t -> 'transportista' ->> 'ruc', g.actualizado_en desc
on conflict (ruc) do nothing;
