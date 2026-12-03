-- La cuenta donde entra lo pagado con tarjeta (una sola), como la de Yape / Plin.
-- Sale elegida al registrar un abono con tarjeta; Administración la cambia en
-- Configuración, sin contraseña (no cambia ningún número ni a dónde pagan los clientes).

alter table public.cuentas_bancarias add column recibe_tarjeta boolean not null default false;

create unique index cuentas_bancarias_una_tarjeta on public.cuentas_bancarias (recibe_tarjeta)
  where recibe_tarjeta and retirada_en is null;

create function public.cuenta_tarjeta(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo Administración maneja las cuentas bancarias.' using errcode = '42501';
  end if;

  update public.cuentas_bancarias set recibe_tarjeta = false where recibe_tarjeta;

  if p_id is not null then
    update public.cuentas_bancarias
       set recibe_tarjeta = true
     where id = p_id and retirada_en is null;
    if not found then
      raise exception 'Esa cuenta no existe o ya estaba retirada.' using errcode = 'P0002';
    end if;
  end if;
end;
$$;

revoke execute on function public.cuenta_tarjeta(uuid) from public, anon;
grant execute on function public.cuenta_tarjeta(uuid) to authenticated;

-- `cuentas_para_cobro` con la columna nueva (cambia el tipo que devuelve: se recrea).
drop function public.cuentas_para_cobro();

create function public.cuentas_para_cobro()
returns table (
  id               uuid,
  banco            text,
  tipo             text,
  moneda           text,
  numero           text,
  recibe_yape_plin boolean,
  recibe_tarjeta   boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select cb.id, cb.banco, cb.tipo, cb.moneda, cb.numero, cb.recibe_yape_plin, cb.recibe_tarjeta
    from public.cuentas_bancarias cb
   where cb.retirada_en is null
     and cb.vigente_desde <= now()
     and public.auth_rol() in ('administracion', 'ventas')
   order by cb.moneda, cb.banco, cb.creada_en
$$;

revoke execute on function public.cuentas_para_cobro() from public, anon;
grant execute on function public.cuentas_para_cobro() to authenticated;
