-- Archivos de diseño (PDF o DXF) de las piezas de corte a medida.
--
-- En el editor de corte se puede cargar un dibujo: su contorno pasa a ser una
-- pieza (figura "archivo", lib/cortes/figuras.ts) y el original queda aquí para
-- que el taller lo descargue desde la hoja de corte. Lo sube el navegador
-- directo a Storage, en una carpeta propia (`<uuid>/<nombre>`): todavía no hay
-- cotización ni pedido cuando se carga. La línea de corte guarda la ruta dentro
-- de su jsonb (`piezas[].forma.dibujo.ruta`).
--
-- Mismos permisos que el resto del corte: cualquiera con rol.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cortes_archivos', 'cortes_archivos', false, 20971520,
  array[
    'application/pdf',
    'application/dxf',
    'application/x-dxf',
    'image/vnd.dxf',
    'image/x-dxf',
    'application/octet-stream',
    'text/plain'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy cortes_archivos_lectura on storage.objects
  for select to authenticated
  using (bucket_id = 'cortes_archivos' and public.auth_rol() is not null);

create policy cortes_archivos_subida on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cortes_archivos' and public.auth_rol() is not null);
