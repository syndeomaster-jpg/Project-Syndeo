-- =====================================================================
-- Syndeo · Fase 1 · Intranet de clientes
-- Asesorías, clientes, usuarios con rol, códigos de activación,
-- facturas (compra / venta) y almacenamiento privado.
-- Toda la seguridad vive aquí: políticas por fila (RLS) + funciones.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Esquema interno (no expuesto por la API) para funciones auxiliares
create schema if not exists app;
grant usage on schema app to anon, authenticated;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------

create table public.asesorias (
  id                uuid primary key default gen_random_uuid(),
  nombre            text not null,
  cif               text,
  email_contacto    text,
  telefono_contacto text,
  creado_en         timestamptz not null default now()
);

create table public.clientes (
  id             uuid primary key default gen_random_uuid(),
  asesoria_id    uuid not null references public.asesorias(id) on delete restrict,
  usuario_id     uuid unique references auth.users(id) on delete set null,
  nombre         text not null check (length(trim(nombre)) > 1),
  nif            text not null,
  email          text not null,
  telefono       text,
  codigo_externo text,                       -- código del cliente en el programa contable
  activo         boolean not null default true,
  fecha_alta     timestamptz not null default now(),
  fecha_baja     timestamptz,
  unique (asesoria_id, nif)
);
create index clientes_asesoria_idx on public.clientes (asesoria_id);

create table public.perfiles (
  id                     uuid primary key references auth.users(id) on delete cascade,
  asesoria_id            uuid not null references public.asesorias(id) on delete restrict,
  rol                    text not null check (rol in ('cliente', 'admin')),
  cliente_id             uuid unique references public.clientes(id) on delete restrict,
  nombre                 text,
  activo                 boolean not null default true,
  privacidad_version     text not null,
  privacidad_aceptada_en timestamptz not null default now(),
  creado_en              timestamptz not null default now(),
  check ((rol = 'cliente') = (cliente_id is not null))
);
create index perfiles_asesoria_idx on public.perfiles (asesoria_id);

create table public.codigos_activacion (
  id          uuid primary key default gen_random_uuid(),
  asesoria_id uuid not null references public.asesorias(id) on delete cascade,
  cliente_id  uuid references public.clientes(id) on delete cascade,
  rol         text not null check (rol in ('cliente', 'admin')),
  codigo_hash text not null unique,
  caduca_en   timestamptz not null default now() + interval '30 days',
  usado_en    timestamptz,
  usado_por   uuid references auth.users(id) on delete set null,
  creado_en   timestamptz not null default now(),
  check ((rol = 'cliente') = (cliente_id is not null))
);
create index codigos_asesoria_idx on public.codigos_activacion (asesoria_id);
create index codigos_cliente_idx  on public.codigos_activacion (cliente_id);
create index codigos_usado_por_idx on public.codigos_activacion (usado_por);

create table public.documentos (
  id           uuid primary key default gen_random_uuid(),
  asesoria_id  uuid not null references public.asesorias(id) on delete restrict,
  cliente_id   uuid not null references public.clientes(id) on delete restrict,
  tipo         text not null check (tipo in ('compra', 'venta')),
  estado       text not null default 'subido' check (estado in ('subido', 'recogido', 'procesado')),
  num_paginas  int  not null default 1 check (num_paginas between 1 and 20),
  subido_por   uuid references auth.users(id) on delete set null,
  creado_en    timestamptz not null default now(),
  recogido_en  timestamptz
);
create index documentos_cliente_idx  on public.documentos (cliente_id, creado_en desc);
create index documentos_asesoria_idx on public.documentos (asesoria_id, estado, creado_en desc);
create index documentos_subido_por_idx on public.documentos (subido_por);

create table public.archivos (
  id              uuid primary key default gen_random_uuid(),
  documento_id    uuid not null references public.documentos(id) on delete cascade,
  asesoria_id     uuid not null references public.asesorias(id) on delete restrict,
  cliente_id      uuid not null references public.clientes(id) on delete restrict,
  ruta            text not null unique,      -- ruta en el bucket privado "facturas"
  nombre_original text,
  mime_type       text not null,
  tamano_bytes    bigint not null,
  hash_sha256     text not null,
  pagina          int  not null default 1,
  creado_en       timestamptz not null default now(),
  unique (cliente_id, hash_sha256)           -- el mismo fichero no se sube dos veces
);
create index archivos_documento_idx on public.archivos (documento_id);
create index archivos_asesoria_idx  on public.archivos (asesoria_id);

-- ---------------------------------------------------------------------
-- Funciones auxiliares (quién soy)
-- ---------------------------------------------------------------------

create or replace function app.asesoria_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.asesoria_id from public.perfiles p
  where p.id = auth.uid() and p.activo
$$;

create or replace function app.es_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles p
    where p.id = auth.uid() and p.activo and p.rol = 'admin'
  )
$$;

create or replace function app.cliente_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.perfiles p
  join public.clientes c on c.id = p.cliente_id
  where p.id = auth.uid() and p.activo and c.activo
$$;

create or replace function app.normalizar_codigo(p text) returns text
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function app.hash_codigo(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(app.normalizar_codigo(p), 'sha256'), 'hex')
$$;

-- 8 caracteres sin ambiguos (sin 0/O, 1/I)
create or replace function app.generar_codigo() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alfabeto constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(8);
  r text := '';
begin
  for i in 0..7 loop
    r := r || substr(alfabeto, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return r;
end $$;

-- Crea un código de administrador para una asesoría (solo desde SQL / panel de Supabase)
create or replace function app.nuevo_codigo_admin(p_asesoria uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text := app.generar_codigo();
begin
  insert into public.codigos_activacion (asesoria_id, rol, codigo_hash)
  values (p_asesoria, 'admin', app.hash_codigo(v));
  return substr(v, 1, 4) || '-' || substr(v, 5, 4);
end $$;
revoke all on function app.nuevo_codigo_admin(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Activación: al crearse un usuario en auth se exige un código válido
-- ---------------------------------------------------------------------

create or replace function app.al_crear_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := new.raw_user_meta_data ->> 'codigo_activacion';
  v_priv   text := new.raw_user_meta_data ->> 'privacidad_version';
  v_row    public.codigos_activacion;
begin
  if v_codigo is null or length(app.normalizar_codigo(v_codigo)) <> 8 then
    raise exception 'CODIGO_REQUERIDO';
  end if;
  if v_priv is null then
    raise exception 'PRIVACIDAD_REQUERIDA';
  end if;

  select * into v_row from public.codigos_activacion
  where codigo_hash = app.hash_codigo(v_codigo)
    and usado_en is null and caduca_en > now()
  for update;
  if not found then
    raise exception 'CODIGO_NO_VALIDO';
  end if;

  if v_row.rol = 'cliente' and not exists (
    select 1 from public.clientes c
    where c.id = v_row.cliente_id and c.activo and c.usuario_id is null
  ) then
    raise exception 'CODIGO_NO_VALIDO';
  end if;

  update public.codigos_activacion
     set usado_en = now(), usado_por = new.id
   where id = v_row.id;

  insert into public.perfiles (id, asesoria_id, rol, cliente_id, nombre, privacidad_version)
  values (new.id, v_row.asesoria_id, v_row.rol, v_row.cliente_id,
          nullif(trim(new.raw_user_meta_data ->> 'nombre'), ''), v_priv);

  if v_row.rol = 'cliente' then
    update public.clientes set usuario_id = new.id where id = v_row.cliente_id;
    -- invalida cualquier otro código pendiente del mismo cliente
    update public.codigos_activacion set caduca_en = now()
     where cliente_id = v_row.cliente_id and usado_en is null;
  end if;

  return new;
end $$;

create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function app.al_crear_usuario();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------

alter table public.asesorias          enable row level security;
alter table public.clientes           enable row level security;
alter table public.perfiles           enable row level security;
alter table public.codigos_activacion enable row level security;  -- sin políticas: solo vía funciones
alter table public.documentos         enable row level security;
alter table public.archivos           enable row level security;

create policy "ver mi asesoria" on public.asesorias
  for select to authenticated using (id = (select app.asesoria_id()));
create policy "admin edita su asesoria" on public.asesorias
  for update to authenticated
  using (id = (select app.asesoria_id()) and (select app.es_admin()))
  with check (id = (select app.asesoria_id()));

create policy "ver clientes" on public.clientes
  for select to authenticated using (
    id = (select app.cliente_id())
    or ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()))
  );

create policy "ver perfiles" on public.perfiles
  for select to authenticated using (
    id = (select auth.uid())
    or ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()))
  );

create policy "ver documentos" on public.documentos
  for select to authenticated using (
    cliente_id = (select app.cliente_id())
    or ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()))
  );
create policy "admin actualiza estado" on public.documentos
  for update to authenticated
  using ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()))
  with check (asesoria_id = (select app.asesoria_id()));

create policy "ver archivos" on public.archivos
  for select to authenticated using (
    cliente_id = (select app.cliente_id())
    or ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()))
  );

-- ---------------------------------------------------------------------
-- Funciones públicas (API)
-- ---------------------------------------------------------------------

-- Comprueba un código antes de crear la cuenta (pantalla "Activar")
create or replace function public.comprobar_codigo(p_codigo text)
returns table (rol text, asesoria text, nombre text, email text)
language sql stable security definer set search_path = '' as $$
  select ca.rol, a.nombre, coalesce(c.nombre, ''), coalesce(c.email, '')
  from public.codigos_activacion ca
  join public.asesorias a on a.id = ca.asesoria_id
  left join public.clientes c on c.id = ca.cliente_id
  where ca.codigo_hash = app.hash_codigo(p_codigo)
    and ca.usado_en is null and ca.caduca_en > now()
    and (ca.rol = 'admin' or (c.activo and c.usuario_id is null))
$$;
revoke all on function public.comprobar_codigo(text) from public;
grant execute on function public.comprobar_codigo(text) to anon, authenticated;

-- Alta de cliente (admin): devuelve el código en claro una sola vez
create or replace function public.crear_cliente(
  p_nombre text, p_nif text, p_email text, p_telefono text default null
) returns table (cliente_id uuid, codigo text, caduca_en timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_asesoria uuid := app.asesoria_id();
  v_nif   text := upper(regexp_replace(coalesce(p_nif, ''), '[^A-Za-z0-9]', '', 'g'));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id    uuid;
  v_cod   text := app.generar_codigo();
  v_cad   timestamptz := now() + interval '30 days';
begin
  if not app.es_admin() then raise exception 'NO_AUTORIZADO'; end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'NOMBRE_REQUERIDO'; end if;
  if length(v_nif) <> 9 then raise exception 'NIF_NO_VALIDO'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'EMAIL_NO_VALIDO'; end if;
  if exists (select 1 from public.clientes where asesoria_id = v_asesoria and nif = v_nif) then
    raise exception 'NIF_DUPLICADO';
  end if;

  insert into public.clientes (asesoria_id, nombre, nif, email, telefono)
  values (v_asesoria, trim(p_nombre), v_nif, v_email, nullif(trim(coalesce(p_telefono, '')), ''))
  returning id into v_id;

  insert into public.codigos_activacion (asesoria_id, cliente_id, rol, codigo_hash, caduca_en)
  values (v_asesoria, v_id, 'cliente', app.hash_codigo(v_cod), v_cad);

  return query select v_id, substr(v_cod, 1, 4) || '-' || substr(v_cod, 5, 4), v_cad;
end $$;
revoke all on function public.crear_cliente(text, text, text, text) from public, anon;
grant execute on function public.crear_cliente(text, text, text, text) to authenticated;

-- Nuevo código para un cliente que aún no ha activado su cuenta (admin)
create or replace function public.regenerar_codigo(p_cliente_id uuid)
returns table (codigo text, caduca_en timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_asesoria uuid := app.asesoria_id();
  v_cod text := app.generar_codigo();
  v_cad timestamptz := now() + interval '30 days';
begin
  if not app.es_admin() then raise exception 'NO_AUTORIZADO'; end if;
  if not exists (
    select 1 from public.clientes c
    where c.id = p_cliente_id and c.asesoria_id = v_asesoria and c.activo and c.usuario_id is null
  ) then
    raise exception 'CLIENTE_NO_PENDIENTE';
  end if;

  update public.codigos_activacion set caduca_en = now()
   where cliente_id = p_cliente_id and usado_en is null;

  insert into public.codigos_activacion (asesoria_id, cliente_id, rol, codigo_hash, caduca_en)
  values (v_asesoria, p_cliente_id, 'cliente', app.hash_codigo(v_cod), v_cad);

  return query select substr(v_cod, 1, 4) || '-' || substr(v_cod, 5, 4), v_cad;
end $$;
revoke all on function public.regenerar_codigo(uuid) from public, anon;
grant execute on function public.regenerar_codigo(uuid) to authenticated;

-- Baja de cliente (admin): bloquea el acceso al instante, conserva los documentos
create or replace function public.dar_de_baja(p_cliente_id uuid)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_asesoria uuid := app.asesoria_id();
begin
  if not app.es_admin() then raise exception 'NO_AUTORIZADO'; end if;
  update public.clientes set activo = false, fecha_baja = now()
   where id = p_cliente_id and asesoria_id = v_asesoria and activo;
  if not found then raise exception 'CLIENTE_NO_ENCONTRADO'; end if;
  update public.perfiles set activo = false where cliente_id = p_cliente_id;
  update public.codigos_activacion set caduca_en = now()
   where cliente_id = p_cliente_id and usado_en is null;
end $$;
revoke all on function public.dar_de_baja(uuid) from public, anon;
grant execute on function public.dar_de_baja(uuid) to authenticated;

-- ¿Alguno de estos ficheros ya lo había subido este cliente?
create or replace function public.facturas_duplicadas(p_hashes text[])
returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(a.hash_sha256), '{}')
  from public.archivos a
  where a.cliente_id = app.cliente_id() and a.hash_sha256 = any (p_hashes)
$$;
revoke all on function public.facturas_duplicadas(text[]) from public, anon;
grant execute on function public.facturas_duplicadas(text[]) to authenticated;

-- Registra una factura cuyos ficheros ya se subieron al bucket (cliente)
-- p_archivos: [{ruta, mime_type, tamano_bytes, hash_sha256, nombre_original}]
create or replace function public.registrar_factura(
  p_documento_id uuid, p_tipo text, p_archivos jsonb
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cliente  uuid := app.cliente_id();
  v_asesoria uuid := app.asesoria_id();
  v_prefijo  text;
  v_n        int  := jsonb_array_length(coalesce(p_archivos, '[]'::jsonb));
  v_a        jsonb;
  v_i        int  := 0;
begin
  if v_cliente is null then raise exception 'NO_AUTORIZADO'; end if;
  if p_tipo not in ('compra', 'venta') then raise exception 'TIPO_NO_VALIDO'; end if;
  if v_n < 1 or v_n > 20 then raise exception 'NUM_PAGINAS_NO_VALIDO'; end if;

  v_prefijo := v_asesoria::text || '/' || v_cliente::text || '/' || p_documento_id::text || '/';

  if exists (
    select 1 from public.archivos a
    where a.cliente_id = v_cliente
      and a.hash_sha256 in (select x ->> 'hash_sha256' from jsonb_array_elements(p_archivos) x)
  ) then
    raise exception 'DUPLICADO';
  end if;

  insert into public.documentos (id, asesoria_id, cliente_id, tipo, num_paginas, subido_por)
  values (p_documento_id, v_asesoria, v_cliente, p_tipo, v_n, auth.uid());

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

  return p_documento_id;
end $$;
revoke all on function public.registrar_factura(uuid, text, jsonb) from public, anon;
grant execute on function public.registrar_factura(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Almacenamiento: bucket privado "facturas"
-- Ruta: {asesoria_id}/{cliente_id}/{documento_id}/{pagina}.{ext}
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('facturas', 'facturas', false, 15728640,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

create policy "cliente sube a su carpeta" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'facturas'
    and (storage.foldername(name))[1] = (select app.asesoria_id())::text
    and (storage.foldername(name))[2] = (select app.cliente_id())::text
  );

create policy "ver facturas propias o de mi asesoria" on storage.objects
  for select to authenticated using (
    bucket_id = 'facturas'
    and (storage.foldername(name))[1] = (select app.asesoria_id())::text
    and (
      (storage.foldername(name))[2] = (select app.cliente_id())::text
      or (select app.es_admin())
    )
  );

-- El cliente solo puede borrar ficheros huérfanos (subida a medias)
create policy "cliente limpia subidas a medias" on storage.objects
  for delete to authenticated using (
    bucket_id = 'facturas'
    and (storage.foldername(name))[1] = (select app.asesoria_id())::text
    and (storage.foldername(name))[2] = (select app.cliente_id())::text
    and not exists (select 1 from public.archivos a where a.ruta = name)
  );
