-- Verificación de la migración 20270108000100 (abono sobre saldo vigente),
-- contra el proyecto real.
--
--   npx supabase db query --linked -f supabase/tests/abono_saldo_vigente.sql
--
-- No cambia de rol ni deja nada (termina en ROLLBACK).

begin;

do $$
declare
  pedido uuid;
  total  numeric;
begin
  insert into public.pedidos (es_provincia, nombre_cliente, tipos_pedido, cantidad, tipo_pago,
                              monto_total, lugar_entrega, fecha_prometida)
  values (false, 'Prueba saldo vigente', array['CL']::public.tipo_pedido[], 1, 'a_cuenta', 100, 'tienda', current_date + 3)
  returning id into pedido;

  -- 1. Con lo pagado que de verdad hay, entra.
  insert into public.pagos (pedido_id, monto, metodo, pagado_previo) values (pedido, 30, 'efectivo', 0);

  -- 2. El mismo abono desde una pantalla vieja (veía 0 pagado): cabe en el saldo, pero no entra.
  begin
    insert into public.pagos (pedido_id, monto, metodo, pagado_previo) values (pedido, 30, 'efectivo', 0);
    raise exception 'FALLO: entró un abono hecho sobre un saldo viejo';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like 'Los abonos de este pedido cambiaron%' then
      raise exception 'FALLO: se rechazó por otra razón: %', sqlerrm;
    end if;
  end;

  -- 3. Sin `pagado_previo` (abono inicial, cargas) no se comprueba.
  insert into public.pagos (pedido_id, monto, metodo) values (pedido, 20, 'efectivo');

  -- 4. El sobrepago sigue rechazado aunque el saldo esté al día.
  begin
    insert into public.pagos (pedido_id, monto, metodo, pagado_previo) values (pedido, 60, 'efectivo', 50);
    raise exception 'FALLO: entró un sobrepago';
  exception when others then
    if sqlerrm like 'FALLO:%' then raise; end if;
    if sqlerrm not like '%pedidos_check3%' then
      raise exception 'FALLO: el sobrepago se rechazó por otra razón: %', sqlerrm;
    end if;
  end;

  select monto_pagado into total from public.pedidos where id = pedido;
  if total <> 50 then
    raise exception 'FALLO: monto_pagado debería ser 50 y es %', total;
  end if;
end $$;

select 'OK abono_saldo_vigente' as resultado;

rollback;
