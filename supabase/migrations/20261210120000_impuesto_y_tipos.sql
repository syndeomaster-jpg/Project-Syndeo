-- =====================================================================
-- Syndeo · Tipo de impuesto (IVA, IGIC o IPSI) y tipos aplicados (21 %, 10 %…)
-- Se muestran en la etiqueta del importe: «IVA 21 %», «IGIC 7 %».
-- El % de la retención se calcula a partir de la base y no se guarda.
-- =====================================================================

alter table public.datos_factura
  add column impuesto  text not null default 'IVA' check (impuesto in ('IVA', 'IGIC', 'IPSI')),
  add column tipos_iva numeric(5,2)[] check (tipos_iva is null or cardinality(tipos_iva) between 1 and 5);

CREATE OR REPLACE FUNCTION public.registrar_factura(p_documento_id uuid, p_tipo text, p_archivos jsonb, p_datos jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cliente  uuid := app.cliente_id();
  v_asesoria uuid := app.asesoria_id();
  v_prefijo  text;
  v_n        int  := jsonb_array_length(coalesce(p_archivos, '[]'::jsonb));
  v_paginas  int  := greatest(1, least(20, coalesce((p_datos ->> 'num_paginas')::int, 1)));
  v_a        jsonb;
  v_i        int  := 0;
  v_numero   text := nullif(trim(p_datos ->> 'numero'), '');
  v_nombre   text := nullif(trim(p_datos ->> 'contraparte_nombre'), '');
  v_nif      text := nullif(upper(regexp_replace(coalesce(p_datos ->> 'contraparte_nif', ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_fecha    date;
  v_origen   text := coalesce(p_datos ->> 'origen', 'manual');
  v_impuesto text := case upper(coalesce(p_datos ->> 'impuesto', '')) when 'IGIC' then 'IGIC' when 'IPSI' then 'IPSI' else 'IVA' end;
  v_tipos    numeric(5,2)[];
begin
  if v_cliente is null then raise exception 'NO_AUTORIZADO'; end if;
  if p_tipo not in ('compra', 'venta') then raise exception 'TIPO_NO_VALIDO'; end if;
  if v_n < 1 or v_n > 20 then raise exception 'NUM_ARCHIVOS_NO_VALIDO'; end if;
  if v_numero is null or v_nombre is null then raise exception 'DATOS_INCOMPLETOS'; end if;
  begin
    v_fecha := (p_datos ->> 'fecha')::date;
  exception when others then
    raise exception 'FECHA_NO_VALIDA';
  end;
  if v_fecha is null or v_fecha > current_date + 1 or v_fecha < date '2000-01-01' then
    raise exception 'FECHA_NO_VALIDA';
  end if;
  if app.importe(p_datos ->> 'total') is null then raise exception 'DATOS_INCOMPLETOS'; end if;
  if v_origen not in ('ia', 'ia_corregido', 'manual') then v_origen := 'manual'; end if;

  -- tipos aplicados: solo números entre 0 y 30, sin repetir, como mucho 5
  if jsonb_typeof(p_datos -> 'tipos_iva') = 'array' then
    select array_agg(t order by t desc) into v_tipos
    from (
      select distinct x::numeric(5,2) as t
      from jsonb_array_elements_text(p_datos -> 'tipos_iva') x
      where x ~ '^\d{1,2}(\.\d{1,2})?$' and x::numeric <= 30
      limit 5
    ) s;
  end if;

  v_prefijo := v_asesoria::text || '/' || v_cliente::text || '/' || p_documento_id::text || '/';

  if exists (
    select 1 from public.archivos a
    where a.cliente_id = v_cliente
      and a.hash_sha256 in (select x ->> 'hash_sha256' from jsonb_array_elements(p_archivos) x)
  ) or exists (
    select 1 from public.datos_factura d
    where d.cliente_id = v_cliente
      and upper(d.numero) = upper(v_numero)
      and upper(coalesce(d.contraparte_nif, '')) = coalesce(v_nif, '')
  ) then
    raise exception 'DUPLICADO';
  end if;

  insert into public.documentos (id, asesoria_id, cliente_id, tipo, num_paginas, subido_por)
  values (p_documento_id, v_asesoria, v_cliente, p_tipo, v_paginas, auth.uid());

  for v_a in select * from jsonb_array_elements(p_archivos) loop
    v_i := v_i + 1;
    if left(v_a ->> 'ruta', length(v_prefijo)) <> v_prefijo then
      raise exception 'RUTA_NO_VALIDA';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'facturas' and o.name = v_a ->> 'ruta'
    ) then
      raise exception 'FICHERO_NO_SUBIDO';
    end if;
    insert into public.archivos
      (documento_id, asesoria_id, cliente_id, ruta, nombre_original, mime_type, tamano_bytes, hash_sha256, pagina)
    values
      (p_documento_id, v_asesoria, v_cliente, v_a ->> 'ruta', v_a ->> 'nombre_original',
       v_a ->> 'mime_type', (v_a ->> 'tamano_bytes')::bigint, v_a ->> 'hash_sha256', v_i);
  end loop;

  insert into public.datos_factura
    (documento_id, asesoria_id, cliente_id, numero, fecha, contraparte_nombre, contraparte_nif,
     base_imponible, cuota_iva, retencion, total, impuesto, tipos_iva, origen, lectura_ia, confirmado_por)
  values
    (p_documento_id, v_asesoria, v_cliente, v_numero, v_fecha, v_nombre, v_nif,
     app.importe(p_datos ->> 'base_imponible'), app.importe(p_datos ->> 'cuota_iva'),
     app.importe(p_datos ->> 'retencion'), app.importe(p_datos ->> 'total'),
     v_impuesto, v_tipos,
     v_origen, case when jsonb_typeof(p_datos -> 'lectura_ia') = 'object' then p_datos -> 'lectura_ia' end,
     auth.uid());

  return p_documento_id;
end $function$;
revoke all on function public.registrar_factura(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.registrar_factura(uuid, text, jsonb, jsonb) to authenticated;
