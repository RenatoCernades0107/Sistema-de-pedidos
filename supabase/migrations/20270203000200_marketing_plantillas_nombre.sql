-- La regla original del nombre usaba '^[a-z0-9_]{1,512}$', pero Postgres no
-- acepta repeticiones de más de 255: la expresión no compila y cualquier
-- inserción en marketing_plantillas falla con "invalid repetition count(s)".
-- Misma regla (minúsculas, números y guion bajo, hasta 512) escrita en dos partes.
alter table public.marketing_plantillas
  drop constraint if exists marketing_plantillas_nombre_check;

alter table public.marketing_plantillas
  add constraint marketing_plantillas_nombre_check
  check (nombre ~ '^[a-z0-9_]+$' and length(nombre) <= 512);
