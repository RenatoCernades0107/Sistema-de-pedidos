-- `20261217000100_planchas_usadas_por_formato` volvió a crear `lineas_de_pedido`
-- comparando con `es_admin()`, y Ventas dejó de recibir precios e importes: su
-- ticket de nota de venta salía en S/ 0.00. Se reescribe con `ve_precios()`,
-- igual que en `20261212000200_ventas_permisos`.
do $$
declare
  f record;
begin
  for f in
    select pg_get_functiondef(p.oid) as def
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('lineas_de_pedido', 'lineas_de_pedidos')
       and p.prosrc like '%public.es_admin()%'
  loop
    execute replace(f.def, 'public.es_admin()', 'public.ve_precios()');
  end loop;
end $$;
