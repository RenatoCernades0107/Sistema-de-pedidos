-- Clasificación de los contactos de marketing por rubro (segmento), con IA.
--
-- Por cada contacto con RUC se busca en Google (Serper) su web y sus redes, se lee
-- la web y un modelo propone a qué se dedica y en qué segmento va; sin RUC
-- (persona natural) se propone por lo que compró en Odoo. Lo propuesto queda
-- `sugerido` hasta que una persona lo revisa y lo `confirma`.
-- Las campañas pueden dirigirse a uno o varios segmentos (solo confirmados).
-- Contrato en TypeScript: SEGMENTOS y ESTADOS_CLASIFICACION en lib/marketing/tipos.ts.
-- La RLS no cambia: las dos tablas siguen siendo solo de Administración.

alter table public.marketing_contactos
  add column ruc                      text check (ruc is null or ruc ~ '^[0-9]{11}$'),
  add column email                    text,
  add column sitio_web                text,
  add column ciudad                   text,
  add column facebook                 text,
  add column instagram                text,
  add column tiktok                   text,
  add column segmento                 text check (segmento is null or segmento in (
    'publicidad_letreros', 'imprenta_encuadernacion', 'embalaje_industria',
    'construccion_arquitectura', 'exhibicion_retail', 'revendedor',
    'taller_fabricacion', 'otro')),
  add column clasificacion_estado     text not null default 'sin_analizar'
    check (clasificacion_estado in ('sin_analizar', 'sugerido', 'confirmado', 'error')),
  add column clasificacion_resumen    text,
  add column clasificacion_confianza  numeric check (clasificacion_confianza is null
    or clasificacion_confianza between 0 and 1),
  -- [{ "titulo", "url" }] de lo que se leyó para proponer.
  add column clasificacion_fuentes    jsonb not null default '[]'::jsonb,
  add column clasificacion_error      text,
  add column clasificado_en           timestamptz,
  -- Confirmado sin segmento no tiene sentido.
  add constraint marketing_contactos_confirmado_con_segmento
    check (clasificacion_estado <> 'confirmado' or segmento is not null);

create index marketing_contactos_segmento_idx
  on public.marketing_contactos (segmento) where clasificacion_estado = 'confirmado';

-- Vacío = sin filtro de segmento (como hasta ahora).
alter table public.marketing_campanas
  add column segmentos text[] not null default '{}'
    check (segmentos <@ array[
      'publicidad_letreros', 'imprenta_encuadernacion', 'embalaje_industria',
      'construccion_arquitectura', 'exhibicion_retail', 'revendedor',
      'taller_fabricacion', 'otro']::text[]);
