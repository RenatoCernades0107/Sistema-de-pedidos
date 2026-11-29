-- Los modelos de IA de cada asistente se eligen en /configuracion (fila
-- `modelos_llm` de `configuracion`). El webhook de WhatsApp no tiene sesión y
-- lee todo por `wa_contexto`, así que esa función también devuelve los modelos.
-- (Misma función que la de 20261222000100, más la línea `modelos`; los permisos
-- de `create or replace` se conservan.)

create or replace function public.wa_contexto(p_clave text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exigir_clave_agente(p_clave);
  return jsonb_build_object(
    'empresa',       (select valor from public.configuracion where clave = 'empresa'),
    'ajustes',       (select valor from public.configuracion where clave = 'agente_whatsapp'),
    'modelos',       (select valor from public.configuracion where clave = 'modelos_llm'),
    'lista_precios', (select valor from public.configuracion where clave = 'lista_precios'),
    'cuentas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'banco', c.banco, 'tipo', c.tipo, 'moneda', c.moneda, 'numero', c.numero, 'cci', c.cci)
             order by c.vigente_desde)
        from public.cuentas_bancarias c
       where c.retirada_en is null and c.vigente_desde <= now() and c.en_pdf), '[]'::jsonb),
    'archivos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'nombre', d.nombre, 'tipo', d.tipo, 'mime', d.mime,
               'descripcion', d.descripcion, 'ruta', d.ruta)
             order by d.creado_en desc)
        from public.agente_documentos d
       where d.estado = 'listo' and d.enviable), '[]'::jsonb)
  );
end $$;
