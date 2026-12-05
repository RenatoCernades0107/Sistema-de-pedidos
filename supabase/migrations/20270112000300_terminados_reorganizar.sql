-- Productos terminados: reorganización del catálogo.
--
--   Caja       Queda una sola: «Caja a medida» (CAJ-001), a la que se le pueden
--              quitar lados y bolear las esquinas libres (plantilla «caja»).
--              Las demás cajas se desactivan.
--   Bandeja    Categoría nueva (BAN). La caja organizadora compartimentada pasa
--              a ser «Bandeja» (BAN-001), con compartimentos (plantilla «bandeja»).
--   Ánfora     Quedan tres: el ánfora rectangular con ranura pasa a llamarse
--              «Buzón de sugerencias» (ANF-011); «Ánfora hexagonal de mesa»
--              (ANF-004) y la nueva «Ánfora hexagonal con parantes» (ANF-015),
--              las dos con la plantilla «anfora_hexagonal». Las demás se desactivan.
--   Exhibidor  Categoría nueva (EXH). El display escalonado pasa a ser
--              «Escalonado» (EXH-001). Los otros displays siguen como estaban
--              hasta revisarlos.
--
-- Lo que se quita se **desactiva** (`activo = false`): las cotizaciones y los
-- pedidos que lo citan siguen legibles y se puede reactivar desde /configuracion.

-- La etiqueta del pedido para las dos categorías nuevas (`lib/terminados/catalogo.ts`).
alter type public.producto_terminado add value if not exists 'bandejas';
alter type public.producto_terminado add value if not exists 'exhibidores';

-- ── Categorías ──────────────────────────────────────────────────────────────

insert into public.pt_tipos (codigo, nombre, orden, factor_fabricacion)
select 'BAN', 'Bandeja', 0, factor_fabricacion from public.pt_tipos where codigo = 'CAJ'
on conflict (codigo) do nothing;

insert into public.pt_tipos (codigo, nombre, orden, factor_fabricacion)
select 'EXH', 'Exhibidor', 0, factor_fabricacion from public.pt_tipos where codigo = 'DSP'
on conflict (codigo) do nothing;

update public.pt_tipos t
   set orden = o.orden
  from (values
    ('CAJ', 1), ('BAN', 2), ('ANF', 3), ('EXH', 4), ('DSP', 5), ('PAF', 6),
    ('ALZ', 7), ('TAR', 8), ('ATR', 9), ('LTR', 10), ('LET', 11)
  ) as o (codigo, orden)
 where t.codigo = o.codigo;

-- ── Copiar un producto con todo lo suyo ─────────────────────────────────────
-- Solo para esta migración: el producto (sin su miniatura, que es de su
-- modelo 3D) y sus medidas, espesores, colores, opciones, materiales y
-- segmentos. No hace nada si el destino ya existe.

create function pg_temp.pt_copiar_producto(p_origen text, p_destino text, p_tipo text, p_nombre text)
returns void
language plpgsql
as $$
begin
  if exists (select 1 from public.pt_productos where codigo = p_destino) then
    return;
  end if;
  insert into public.pt_productos (
    codigo, codigo_original, tipo, nombre, usos, a_medida, contacto_alimentario, imagen_url, notas,
    geometria, activo, plantilla_cad, parametros_cad
  )
  select p_destino, p.codigo, p_tipo, p_nombre, p.usos, p.a_medida, p.contacto_alimentario, p.imagen_url, p.notas,
         p.geometria, true, p.plantilla_cad, p.parametros_cad
    from public.pt_productos p
   where p.codigo = p_origen;

  insert into public.pt_medidas (
    producto, orden, medida_1_cm, medida_2_cm, medida_3_cm, diametro_cm, altura_cm, altura_max_cm, formato, estimado, nota
  )
  select p_destino, orden, medida_1_cm, medida_2_cm, medida_3_cm, diametro_cm, altura_cm, altura_max_cm, formato, estimado, nota
    from public.pt_medidas where producto = p_origen;

  insert into public.pt_espesores (producto, orden, espesor_min_mm, espesor_max_mm, aplicacion, material, estimado, nota)
  select p_destino, orden, espesor_min_mm, espesor_max_mm, aplicacion, material, estimado, nota
    from public.pt_espesores where producto = p_origen;

  insert into public.pt_producto_color (producto, color_id)
  select p_destino, color_id from public.pt_producto_color where producto = p_origen;

  insert into public.pt_producto_opcion (producto, opcion_id, opcional, detalle)
  select p_destino, opcion_id, opcional, detalle from public.pt_producto_opcion where producto = p_origen;

  insert into public.pt_producto_material (producto, material_id, componente, opcional, especificacion)
  select p_destino, material_id, componente, opcional, especificacion from public.pt_producto_material where producto = p_origen;

  insert into public.pt_producto_segmento (producto, segmento_id)
  select p_destino, segmento_id from public.pt_producto_segmento where producto = p_origen;
end;
$$;

-- ── Caja ────────────────────────────────────────────────────────────────────

update public.pt_productos
   set nombre = 'Caja a medida',
       a_medida = true,
       notas = 'Fabricación a medida: se le pueden quitar lados (frente, fondo, laterales), poner tapa '
               || 'y bolear las esquinas libres. Las medidas listadas son referenciales.'
 where codigo = 'CAJ-001';

update public.pt_productos
   set activo = false
 where tipo = 'CAJ' and codigo <> 'CAJ-001';

-- ── Bandeja ─────────────────────────────────────────────────────────────────

select pg_temp.pt_copiar_producto('CAJ-002', 'BAN-001', 'BAN', 'Bandeja');

-- La medida de referencia (20 × 15 × 5 cm) con dos separadores: tres compartimentos.
update public.pt_productos
   set geometria = 'caja_abierta',
       notas = 'Con compartimentos opcionales (separadores encastrados) y esquinas boleadas.',
       plantilla_cad = 'bandeja',
       parametros_cad = jsonb_build_object(
         'largo', 200, 'ancho', 150, 'alto', 50, 'espesor', 3, 'divisiones_largo', 2
       )
 where codigo = 'BAN-001';

-- ── Ánfora ──────────────────────────────────────────────────────────────────

update public.pt_productos
   set nombre = 'Buzón de sugerencias',
       usos = coalesce(usos, 'sugerencias, reclamos, votaciones')
 where codigo = 'ANF-011';

update public.pt_productos
   set nombre = 'Ánfora hexagonal de mesa',
       plantilla_cad = 'anfora_hexagonal',
       parametros_cad = jsonb_build_object('ancho', 250, 'alto', 250, 'espesor', 3)
 where codigo = 'ANF-004';

select pg_temp.pt_copiar_producto('ANF-004', 'ANF-015', 'ANF', 'Ánfora hexagonal con parantes');

-- De pie: las medidas son ancho × fondo × alto total, parantes incluidos.
delete from public.pt_medidas where producto = 'ANF-015';
insert into public.pt_medidas (producto, orden, medida_1_cm, medida_2_cm, medida_3_cm, estimado, nota) values
  ('ANF-015', 1, 35, 30, 100, true, 'ancho x fondo x alto total, con parantes'),
  ('ANF-015', 2, 40, 35, 110, true, 'ancho x fondo x alto total, con parantes'),
  ('ANF-015', 3, 46, 40, 120, true, 'ancho x fondo x alto total, con parantes');

update public.pt_productos
   set notas = 'De pie: el cuerpo hexagonal va sobre tres parantes y un pie.',
       parametros_cad = jsonb_build_object(
         'ancho', 300, 'alto', 1000, 'espesor', 3, 'con_parantes', true, 'alto_parantes', 600
       )
 where codigo = 'ANF-015';

update public.pt_productos
   set activo = false
 where tipo = 'ANF' and codigo not in ('ANF-004', 'ANF-011', 'ANF-015');

-- ── Exhibidor ───────────────────────────────────────────────────────────────

select pg_temp.pt_copiar_producto('DSP-002', 'EXH-001', 'EXH', 'Escalonado');

update public.pt_productos set activo = false where codigo = 'DSP-002';
