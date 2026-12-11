-- Accesorios en la tienda online: Administración elige uno por uno cuáles se
-- venden, igual que los grupos de plancha (`grupos_plancha.publicar_en_tienda`).
-- Los accesorios nuevos no se publican solos. Los que ya existen quedan
-- publicados para que la tienda no se vacíe al desplegar; se desmarcan en
-- Almacén → Accesorios.

alter table public.accesorios
  add column publicar_en_tienda boolean not null default false;

update public.accesorios set publicar_en_tienda = true where activo;

comment on column public.accesorios.publicar_en_tienda is
  'Se vende en la tienda online. Lo marca Administración en Almacén → Accesorios.';
