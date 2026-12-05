-- Tareco porta nombre (TAR-001): es el que lleva una hoja de papel adentro.
-- Cada cara termina en un canal en U hacia adentro (dos dobleces: repisa y
-- ceja) donde la hoja apoya y queda quieta. Ver `cad/motor/plantillas/tareco.py`.

update public.pt_productos
   set parametros_cad = parametros_cad || '{"con_canal": true, "con_base": false}'::jsonb,
       notas = coalesce(notas || ' ', '') || 'Con canal en U al pie de cada cara para sujetar la hoja de adentro.'
 where codigo = 'TAR-001'
   and plantilla_cad = 'tareco';
