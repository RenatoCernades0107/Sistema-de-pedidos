-- El peso de la guía de remisión y los datos del transportista.
--
--   1. `densidades_material`: g/cm³ de cada material del catálogo de planchas. El
--      peso bruto de la guía es espesor × ancho × largo × densidad. Administración
--      la ajusta en /configuracion (Planchas).
--   2. `guias_remision.transporte`: con qué transportista, conductor y vehículo
--      salió la guía. La siguiente guía lo propone de nuevo.

-- ── 1. Densidades ───────────────────────────────────────────────────────────

create table public.densidades_material (
  -- Como en `grupos_plancha.material`: "Acrílico ECO".
  material        text primary key check (btrim(material) <> ''),
  densidad_g_cm3  numeric(6, 3) not null check (densidad_g_cm3 > 0 and densidad_g_cm3 < 25),
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references public.usuarios (id) default auth.uid()
);

comment on table public.densidades_material is
  'Densidad (g/cm³) de cada material de plancha: para el peso bruto de la guía de remisión.';

create trigger densidades_material_actualizado_en
  before update on public.densidades_material
  for each row execute function public.tocar_actualizado_en();

alter table public.densidades_material enable row level security;

create policy densidades_lectura on public.densidades_material
  for select to authenticated using (public.auth_rol() is not null);

create policy densidades_admin on public.densidades_material
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

revoke all on public.densidades_material from anon;
grant select, insert, update, delete on public.densidades_material to authenticated;

-- Valores de referencia por tipo de material; se corrigen desde /configuracion.
insert into public.densidades_material (material, densidad_g_cm3)
select distinct g.material,
  case
    when g.material ilike '%superficie s%lida%' then 1.70
    when g.material ilike '%policarbonato%'     then 1.20
    when g.material ilike '%petg%'              then 1.27
    when g.material ilike '%pvc%'               then 0.55
    when g.material ilike '%mdf%'               then 0.75
    else 1.19 -- acrílico (PMMA)
  end
from public.grupos_plancha g
on conflict (material) do nothing;

-- ── 2. El transporte de la guía ─────────────────────────────────────────────

alter table public.guias_remision
  add column transporte jsonb
    check (transporte is null or jsonb_typeof(transporte) = 'object');

comment on column public.guias_remision.transporte is
  'Modo, transportista (RUC, razón social, MTC), conductor (documento, nombres, licencia) y placa con que se emitió.';
