-- Un abono hecho sobre una pantalla desactualizada no entra.
--
-- El CHECK de `pedidos` solo frena lo que pasa del total. Si otra persona anotó un
-- abono parcial, repetirlo todavía cabe en el saldo y quedaba duplicado. La app
-- manda ahora cuánto veía pagado quien registra, y la base lo compara.

alter table public.pagos add column pagado_previo numeric(10, 2);

comment on column public.pagos.pagado_previo is
  'Lo que quien registró el abono veía como ya pagado. NULL si no se comprueba (abono inicial, cargas).';

-- El bloqueo de la fila del pedido pone en fila los abonos simultáneos: el segundo
-- espera a que el primero termine y compara contra el total ya actualizado.
create function public.exigir_saldo_vigente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pagado_ahora numeric(10, 2);
begin
  select p.monto_pagado into pagado_ahora
    from public.pedidos p
   where p.id = new.pedido_id
     for no key update;

  if new.pagado_previo is not null and new.pagado_previo is distinct from pagado_ahora then
    raise exception 'Los abonos de este pedido cambiaron mientras tanto. Revisa el saldo y vuelve a intentarlo.';
  end if;

  return new;
end $$;

revoke execute on function public.exigir_saldo_vigente() from public, anon, authenticated;

create trigger pagos_exigen_saldo_vigente
  before insert on public.pagos
  for each row execute function public.exigir_saldo_vigente();

-- Igual que antes, pero bloqueando el pedido antes de sumar: sin eso, dos cambios
-- simultáneos sumaban cada uno sin ver el del otro y `monto_pagado` quedaba corto.
-- La suma va en una sentencia posterior al bloqueo, que ya ve lo confirmado.
create or replace function public.recalcular_monto_pagado()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ids      uuid[] := '{}';
  afectado uuid;
begin
  -- En un trigger de INSERT no existe OLD, y en uno de DELETE no existe NEW:
  -- tocar el que no corresponde aborta la transacción.
  if tg_op in ('INSERT', 'UPDATE') then ids := ids || new.pedido_id; end if;
  if tg_op in ('UPDATE', 'DELETE') then ids := ids || old.pedido_id; end if;

  perform public.marcar_escritura_del_sistema(true);

  for afectado in select distinct x from unnest(ids) as t(x) order by x
  loop
    perform 1 from public.pedidos p where p.id = afectado for no key update;

    update public.pedidos p
    set monto_pagado = coalesce(
      (select sum(g.monto) from public.pagos g where g.pedido_id = afectado), 0
    )
    where p.id = afectado;
  end loop;

  perform public.marcar_escritura_del_sistema(false);
  return null;
end $$;
