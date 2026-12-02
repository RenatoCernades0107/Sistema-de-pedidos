-- El abono inicial no se podía registrar: "permission denied for table pedidos".
--
-- `pagos_alta_ventas` (de `20261212000200_ventas_permisos.sql`) comprueba que el
-- pedido lo creó quien registra el pago leyendo `pedidos.creado_por` en una
-- subconsulta. Esa subconsulta corre con los permisos de quien inserta, y
-- `authenticated` no tiene SELECT sobre `creado_por` (el GRANT de `pedidos` es por
-- columnas). Postgres revisa los permisos de todas las políticas que aplican, no
-- solo de la que pasa, así que el INSERT en `pagos` fallaba para todo rol, también
-- Administración. Como `crear_pedido` inserta el abono en la misma transacción,
-- cualquier pedido al contado o a cuenta se caía entero.
--
-- La comprobación pasa a una función SECURITY DEFINER que solo responde sí o no,
-- sin abrir `creado_por` a los demás roles.

create function public.pedido_creado_por_mi(p_pedido_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.pedidos p
     where p.id = p_pedido_id and p.creado_por = auth.uid()
  )
$$;

revoke execute on function public.pedido_creado_por_mi(uuid) from public, anon;
grant execute on function public.pedido_creado_por_mi(uuid) to authenticated;

drop policy pagos_alta_ventas on public.pagos;
create policy pagos_alta_ventas on public.pagos
  for insert to authenticated
  with check (
    public.es_ventas()
    and registrado_por = auth.uid()
    and public.pedido_creado_por_mi(pedido_id)
  );
