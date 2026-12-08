-- Cada guardado conserva los insumos, precios y tarifas con que se calculó.
create table public.costeos_taller (
  id uuid primary key default gen_random_uuid(),
  creado_en timestamptz not null default now(),
  ficha jsonb not null check (jsonb_typeof(ficha) = 'object' and ficha ? 'tipo' and ficha->>'tipo' in ('laser', 'lote'))
);
create index costeos_taller_fecha on public.costeos_taller (creado_en desc);
alter table public.costeos_taller enable row level security;
create policy costes_admin on public.costeos_taller for all to authenticated
using (public.es_admin()) with check (public.es_admin());
revoke all on public.costeos_taller from anon, authenticated;
grant select, insert on public.costeos_taller to authenticated;
