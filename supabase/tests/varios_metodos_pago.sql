-- Verificación de la migración 20270208000200 (varios métodos de pago en un
-- mismo cobro), contra el proyecto real.
--
--   npx supabase db query --linked -f supabase/tests/varios_metodos_pago.sql
--
-- No cambia de rol ni deja nada (termina en ROLLBACK).

begin;

do $$
declare
  pedido uuid;
  total  numeric;
  filas  int;
begin
  insert into public.pedidos (es_provincia, nombre_cliente, tipos_pedido, cantidad, tipo_pago,
                              monto_total, lugar_entrega, fecha_prometida)
  values (false, 'Prueba varios métodos', array['CL']::public.tipo_pedido[], 1, 'a_cuenta', 358, 'tienda', current_date + 3)
  returning id into pedido;

  -- 1. Dos métodos de una vez: un abono por cada uno, con su operación solo en la transferencia.
  perform public.registrar_abonos(pedido, 0, jsonb_build_array(
    jsonb_build_object('monto', 200, 'metodo', 'efectivo', 'operacion', 'no va'),
    jsonb_build_object('monto', 100, 'metodo', 'transferencia', 'operacion', ' 04759085 ')
  ));
  select monto_pagado into total from public.pedidos where id = pedido;
  if total <> 300 then
    raise exception 'FALLO: monto_pagado debería ser 300 y es %', total;
  end if;
  select count(*) into filas from public.pagos
   where pedido_id = pedido
     and ((metodo = 'efectivo' and operacion is null) or (metodo = 'transferencia' and operacion = '04759085'));
  if filas <> 2 then
    raise exception 'FALLO: los abonos no quedaron como se esperaba (% de 2)', filas;
  end if;

  -- 2. Sobre un saldo viejo no entra ninguno.
  begin
    perform public.registrar_abonos(pedido, 0, jsonb_build_array(jsonb_build_object('monto', 10, 'metodo', 'efectivo')));
    raise exception 'FALLO: entraron abonos hechos sobre un saldo viejo';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like 'Los abonos de este pedido cambiaron%' then
      raise exception 'FALLO: se rechazó por otra razón: %', sqlerrm;
    end if;
  end;

  -- 3. Si el segundo pasa el total, tampoco queda el primero: todos o ninguno.
  begin
    perform public.registrar_abonos(pedido, 300, jsonb_build_array(
      jsonb_build_object('monto', 50, 'metodo', 'efectivo'),
      jsonb_build_object('monto', 50, 'metodo', 'efectivo')
    ));
    raise exception 'FALLO: entró un sobrepago';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
  select monto_pagado into total from public.pedidos where id = pedido;
  if total <> 300 then
    raise exception 'FALLO: tras el rechazo monto_pagado debería seguir en 300 y es %', total;
  end if;

  -- 4. Un monto en cero no entra.
  begin
    perform public.registrar_abonos(pedido, 300, jsonb_build_array(jsonb_build_object('monto', 0, 'metodo', 'efectivo')));
    raise exception 'FALLO: entró un abono en cero';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
  end;
end $$;

-- 5. crear_pedido con los demás métodos además del abono inicial.
do $$
declare
  nuevo  text;
  total  numeric;
  filas  int;
begin
  nuevo := public.crear_pedido(
    p_es_provincia      => false,
    p_nombre_cliente    => 'Prueba varios métodos al registrar',
    p_tipos_pedido      => array['CL']::public.tipo_pedido[],
    p_cantidad          => 1,
    p_tipo_pago         => 'contado',
    p_lugar_entrega     => 'tienda',
    p_fecha_prometida   => current_date + 3,
    p_monto_total       => 358,
    p_abono_inicial     => 200,
    p_metodo_pago       => 'efectivo',
    p_pagos_adicionales => jsonb_build_array(
      jsonb_build_object('monto', 158, 'metodo', 'transferencia', 'operacion', '04759085')
    )
  );
  select p.monto_pagado, (select count(*) from public.pagos g where g.pedido_id = p.id)
    into total, filas
    from public.pedidos p where p.codigo = nuevo;
  if total <> 358 or filas <> 2 then
    raise exception 'FALLO: el alta con dos métodos dejó % pagado en % abonos', total, filas;
  end if;
end $$;

select 'OK varios_metodos_pago' as resultado;

rollback;
