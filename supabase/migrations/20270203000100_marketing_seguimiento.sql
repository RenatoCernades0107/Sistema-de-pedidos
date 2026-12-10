-- Seguimiento de las campañas de marketing: secuencia de mensajes y embudo.
--
--   · Secuencia: además del mensaje inicial (la plantilla de la campaña, paso 1),
--     una campaña puede tener recordatorios (paso 2, 3…), cada uno con su
--     plantilla y los días de espera desde el paso anterior. Solo lo recibe quien
--     no respondió ni avanzó en el embudo. La regla de 7 días entre campañas no
--     los frena: solo mira los envíos de OTRAS campañas.
--   · Envíos: ahora uno por campaña, contacto y paso; `enviado_en` marca cuándo
--     salió (de ahí se cuentan los días de espera del paso siguiente).
--   · Embudo: la etapa que una persona le pone a un contacto dentro de una
--     campaña (calificado, cotizado, ganado, perdido…) y el motivo si se perdió.
--     Las etapas automáticas (por contactar, contactado, respondió) salen de los
--     envíos; ver `etapaEfectiva` en lib/marketing/seguimiento.ts.
--
-- Contrato en TypeScript: ETAPAS_EMBUDO y MOTIVOS_PERDIDA en lib/marketing/tipos.ts.
-- RLS: solo Administración, como el resto de marketing.

/* ── Pasos de la secuencia ───────────────────────────────────────────────────── */

create table public.marketing_campana_pasos (
  campana_id   uuid not null references public.marketing_campanas (id) on delete cascade,
  -- El paso 1 es la plantilla de la campaña; aquí van los recordatorios.
  paso         integer not null check (paso between 2 and 6),
  plantilla_id uuid not null references public.marketing_plantillas (id),
  -- Días desde que salió el paso anterior.
  dias_espera  integer not null check (dias_espera between 1 and 60),
  primary key (campana_id, paso)
);

/* ── Envíos: uno por paso ────────────────────────────────────────────────────── */

alter table public.marketing_envios
  add column paso       integer not null default 1 check (paso between 1 and 6),
  add column enviado_en timestamptz;

-- Hasta ahora se mandaban justo después de encolarse.
update public.marketing_envios
   set enviado_en = created_at
 where estado not in ('pendiente', 'fallo');

alter table public.marketing_envios
  drop constraint marketing_envios_campana_id_contacto_id_key,
  add constraint marketing_envios_campana_contacto_paso_key unique (campana_id, contacto_id, paso);

/* ── Embudo ──────────────────────────────────────────────────────────────────── */

create table public.marketing_seguimientos (
  campana_id     uuid not null references public.marketing_campanas (id) on delete cascade,
  contacto_id    uuid not null references public.marketing_contactos (id) on delete cascade,
  etapa          text not null check (etapa in (
    'por_contactar', 'contactado', 'respondio', 'calificado', 'cotizado', 'ganado', 'perdido')),
  motivo_perdida text check (motivo_perdida is null or motivo_perdida in (
    'precio', 'no_aplica', 'acabado_calidad', 'tiene_proveedor', 'plazo', 'sin_respuesta', 'pidio_baja', 'otro')),
  nota           text check (nota is null or length(nota) <= 2000),
  actualizado_por uuid references public.usuarios (id) default auth.uid(),
  actualizado_en timestamptz not null default now(),
  primary key (campana_id, contacto_id),
  -- Perdido siempre con motivo; las demás etapas, sin.
  constraint marketing_seguimientos_motivo
    check ((etapa = 'perdido') = (motivo_perdida is not null))
);

create index marketing_seguimientos_contacto_idx on public.marketing_seguimientos (contacto_id);

/* ── RLS: solo Administración ────────────────────────────────────────────────── */

alter table public.marketing_campana_pasos enable row level security;
alter table public.marketing_seguimientos enable row level security;

create policy marketing_campana_pasos_admin on public.marketing_campana_pasos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create policy marketing_seguimientos_admin on public.marketing_seguimientos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
