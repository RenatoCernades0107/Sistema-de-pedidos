-- Tienda online (tienda.plexiacril.com): qué planchas se publican y cuáles se
-- cortan con láser. Aditiva: columnas nuevas con defecto `false` y un valor más
-- en el canal de las cotizaciones. Nada cambia hasta que Administración marque
-- los grupos en Configuración → Catálogo de planchas.
--
-- `laser`: el material y espesor se pueden cortar en la máquina láser. El
--   cálculo de cortes del sistema no lo usa (quien cotiza ya sabe); lo usa la
--   tienda para no ofrecer, por ejemplo, PVC o policarbonato.
-- `publicar_en_tienda`: el grupo se muestra en la tienda online (venta de la
--   plancha entera y, si además es `laser`, corte a medida).

alter table public.grupos_plancha
  add column laser boolean not null default false,
  add column publicar_en_tienda boolean not null default false;

comment on column public.grupos_plancha.laser is
  'Se puede cortar con láser. La tienda online solo ofrece corte a medida en estos grupos.';
comment on column public.grupos_plancha.publicar_en_tienda is
  'Se muestra en la tienda online. Lo marca Administración en Configuración.';

-- Las cotizaciones y pedidos que lleguen de la tienda online.
alter type public.canal_cotizacion add value if not exists 'ecommerce';
