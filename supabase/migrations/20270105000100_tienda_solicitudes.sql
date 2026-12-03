-- Tienda online, Fase 2: lo que la tienda registra en el sistema.
--
-- Cada envío de la tienda (una cotización o un pedido) llega con una clave de
-- idempotencia. Si la misma clave vuelve (doble clic, reintento por red), se
-- responde con lo que ya se creó en vez de crear otra cotización u otro pedido.
--
-- Solo la usa el servidor del sistema con la clave de servicio (rutas
-- /api/tienda/v1/*). RLS activada y sin políticas: nadie más la lee ni la escribe.
-- Aditiva: no toca ninguna tabla existente.

create table public.tienda_solicitudes (
  clave         text        primary key check (char_length(clave) between 8 and 80),
  tipo          text        not null check (tipo in ('cotizacion', 'pedido')),
  -- Se anota antes de crear nada, y se completa al terminar. Una fila sin
  -- cotización es un envío que se está procesando o que falló a medias.
  cotizacion_id uuid        references public.cotizaciones (id) on delete set null,
  pedido_codigo text,
  creado_en     timestamptz not null default now()
);

comment on table public.tienda_solicitudes is
  'Envíos de la tienda online (clave de idempotencia → cotización/pedido creados). Solo service_role.';

alter table public.tienda_solicitudes enable row level security;
revoke all on public.tienda_solicitudes from anon, authenticated;

create index tienda_solicitudes_cotizacion_idx on public.tienda_solicitudes (cotizacion_id);
