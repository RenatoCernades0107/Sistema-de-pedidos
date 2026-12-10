/*
 * El CHECK de marketing_plantillas.nombre usaba '^[a-z0-9_]{1,512}$', pero
 * PostgreSQL no admite contadores de repetición mayores a 255 en sus regex:
 * cada INSERT fallaba con "invalid regular expression: invalid repetition count(s)".
 * Se separa el formato (regex sin contador) del largo máximo (512, límite de Meta).
 */
alter table public.marketing_plantillas
  drop constraint if exists marketing_plantillas_nombre_check;

alter table public.marketing_plantillas
  add constraint marketing_plantillas_nombre_check
  check (nombre ~ '^[a-z0-9_]+$' and char_length(nombre) <= 512);
