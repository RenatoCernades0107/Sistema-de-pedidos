-- 1. Ventas mueve el estado de los pedidos de tienda (se entregan en tienda o
--    están en tienda). Ver `moverEstado` en `lib/dominio.ts`.
-- 2. Una nota de venta, venta rápida, puede pasar de Registrado a Entregado.
--    Ver `transicionesValidas` en `lib/dominio.ts`.

-- ── Transiciones: ahora dependen también del tipo de documento ─────────────

create function public.transiciones_validas(
  desde                public.estado_pedido,
  es_provincia         boolean,
  tipo_documento_venta text
)
returns public.estado_pedido[]
language sql
immutable
as $$
  select case
    when desde = 'registrado' and tipo_documento_venta = 'nota_venta'
      then array['en_proceso', 'entregado', 'anulado']::public.estado_pedido[]
    else public.transiciones_validas(desde, es_provincia)
  end
$$;

create or replace function public.validar_cambio_de_estado()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado then
    if not (new.estado = any (public.transiciones_validas(old.estado, old.es_provincia, old.tipo_documento_venta))) then
      raise exception 'Transición inválida en %: % → %', old.codigo, old.estado, new.estado;
    end if;
  end if;

  new.fecha_entrega   := case when new.estado = 'entregado' then coalesce(new.fecha_entrega, current_date) end;
  new.fecha_anulacion := case when new.estado = 'anulado'   then coalesce(new.fecha_anulacion, current_date) end;

  return new;
end $$;

-- ── Qué puede escribir cada rol: Ventas, el estado de los de tienda ────────

create or replace function public.validar_escritura_por_rol()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  rol_actual public.rol := public.auth_rol();
  derivadas text[] := array['actualizado_en', 'fecha_entrega', 'fecha_anulacion', 'saldo', 'pagado'];
  permitidas text[];
  cambiadas  text[];
  columna    text;
  anterior   jsonb := to_jsonb(old);
  nuevo      jsonb := to_jsonb(new);
begin
  if rol_actual is null or rol_actual = 'administracion' or public.escritura_del_sistema() then
    return new;
  end if;

  permitidas := case
    when rol_actual = 'logistica'   then array['estado', 'motivo', 'ubicacion_actual', 'responsable_id']
    when rol_actual = 'operaciones' then array['estado', 'motivo']
    when rol_actual = 'ventas' and (old.lugar_entrega = 'tienda' or old.ubicacion_actual = 'tienda')
                                    then array['estado', 'motivo']
    else array[]::text[]
  end || derivadas;

  cambiadas := '{}';
  foreach columna in array array(select jsonb_object_keys(nuevo)) loop
    if (anterior -> columna) is distinct from (nuevo -> columna)
       and not (columna = any (permitidas)) then
      cambiadas := cambiadas || columna;
    end if;
  end loop;

  if cardinality(cambiadas) > 0 then
    raise exception 'El rol % no puede modificar: %', rol_actual, array_to_string(cambiadas, ', ');
  end if;

  return new;
end $$;
