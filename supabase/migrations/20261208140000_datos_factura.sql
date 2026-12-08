-- =====================================================================
-- Syndeo · Datos de cada factura, confirmados por el cliente
-- Una fila por documento. Importes en numeric(14,2): nunca coma flotante.
-- La factura se guarda como un PDF (las fotos, una por página).
-- =====================================================================

create table public.datos_factura (
  documento_id       uuid primary key references public.documentos(id) on delete cascade,
  asesoria_id        uuid not null references public.asesorias(id) on delete restrict,
  cliente_id         uuid not null references public.clientes(id) on delete restrict,
  numero             text not null check (length(trim(numero)) > 0),
  fecha              date not null,
  contraparte_nombre text not null check (length(trim(contraparte_nombre)) > 0),  -- proveedor (compra) o cliente (venta)
  contraparte_nif    text,
  base_imponible     numeric(14,2),
  cuota_iva          numeric(14,2),
  retencion          numeric(14,2),
  total              numeric(14,2) not null,
  -- ¿cuadran base + IVA − retención con el total? (margen de 2 céntimos por redondeos)
  cuadra             boolean generated always as (
                       base_imponible is null
                       or abs(base_imponible + coalesce(cuota_iva, 0) - coalesce(retencion, 0) - total) <= 0.02
                     ) stored,
  origen             text not null check (origen in ('ia', 'ia_corregido', 'manual')),
  lectura_ia         jsonb,                      -- lo que leyó la IA, para auditoría
  confirmado_por     uuid references auth.users(id) on delete set null,
  confirmado_en      timestamptz not null default now()
);
create index datos_factura_cliente_idx  on public.datos_factura (cliente_id, fecha desc);
create index datos_factura_asesoria_idx on public.datos_factura (asesoria_id, fecha desc);
create index datos_factura_dup_idx      on public.datos_factura (cliente_id, upper(numero), upper(coalesce(contraparte_nif, '')));
create index datos_factura_confirmado_por_idx on public.datos_factura (confirmado_por);

alter table public.datos_factura enable row level security;

create policy "ver datos de factura" on public.datos_factura
  for select to authenticated using (
    cliente_id = (select app.cliente_id())
    or ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()))
  );

-- Convierte un importe recibido como texto ("1234.56") en numeric; null si viene vacío
create or replace function app.importe(p text) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or trim(p) = '' then return null; end if;
  if trim(p) !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'IMPORTE_NO_VALIDO'; end if;
  return trim(p)::numeric(14,2);
end $$;

-- ¿Ya existe una factura de este cliente con ese número y esa contraparte?
create or replace function public.factura_repetida(p_numero text, p_nif text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.datos_factura d
    where d.cliente_id = app.cliente_id()
      and upper(d.numero) = upper(trim(p_numero))
      and upper(coalesce(d.contraparte_nif, '')) = upper(coalesce(nullif(trim(p_nif), ''), ''))
  )
$$;
revoke all on function public.factura_repetida(text, text) from public, anon;
grant execute on function public.factura_repetida(text, text) to authenticated;

-- registrar_factura ahora recibe también los datos confirmados
-- (la versión de 3 argumentos se retira en la migración siguiente, tras desplegar la app)

create or replace function public.registrar_factura(
  p_documento_id uuid, p_tipo text, p_archivos jsonb, p_datos jsonb
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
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
     base_imponible, cuota_iva, retencion, total, origen, lectura_ia, confirmado_por)
  values
    (p_documento_id, v_asesoria, v_cliente, v_numero, v_fecha, v_nombre, v_nif,
     app.importe(p_datos ->> 'base_imponible'), app.importe(p_datos ->> 'cuota_iva'),
     app.importe(p_datos ->> 'retencion'), app.importe(p_datos ->> 'total'),
     v_origen, case when jsonb_typeof(p_datos -> 'lectura_ia') = 'object' then p_datos -> 'lectura_ia' end,
     auth.uid());

  return p_documento_id;
end $$;
revoke all on function public.registrar_factura(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.registrar_factura(uuid, text, jsonb, jsonb) to authenticated;
