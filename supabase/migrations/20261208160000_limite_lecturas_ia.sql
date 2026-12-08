-- =====================================================================
-- Syndeo · Límite diario de lecturas con IA por cliente
-- Protege el gasto en IA frente a errores o abusos. Cada asesoría fija su límite.
-- =====================================================================

alter table public.asesorias
  add column limite_lecturas_dia int not null default 60 check (limite_lecturas_dia between 0 and 10000);

create table public.lecturas_ia (
  id          bigint generated always as identity primary key,
  asesoria_id uuid not null references public.asesorias(id) on delete cascade,
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  creado_en   timestamptz not null default now()
);
create index lecturas_ia_cliente_idx on public.lecturas_ia (cliente_id, creado_en desc);
create index lecturas_ia_asesoria_idx on public.lecturas_ia (asesoria_id, creado_en desc);

alter table public.lecturas_ia enable row level security;
create policy "admin ve las lecturas de su asesoria" on public.lecturas_ia
  for select to authenticated
  using ((select app.es_admin()) and asesoria_id = (select app.asesoria_id()));

-- Anota una lectura del cliente actual; falla con LIMITE_LECTURAS si ya llegó al tope de hoy.
-- Devuelve cuántas lecturas le quedan hoy.
create or replace function public.registrar_lectura_ia()
returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_cliente  uuid := app.cliente_id();
  v_asesoria uuid := app.asesoria_id();
  v_limite   int;
  v_hoy      int;
begin
  if v_cliente is null then raise exception 'NO_AUTORIZADO'; end if;
  select limite_lecturas_dia into v_limite from public.asesorias where id = v_asesoria;
  -- serializa las lecturas simultáneas del mismo cliente
  perform pg_advisory_xact_lock(hashtext(v_cliente::text));
  select count(*) into v_hoy from public.lecturas_ia
   where cliente_id = v_cliente
     and creado_en >= date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
  if v_hoy >= v_limite then raise exception 'LIMITE_LECTURAS'; end if;
  insert into public.lecturas_ia (asesoria_id, cliente_id) values (v_asesoria, v_cliente);
  return v_limite - v_hoy - 1;
end $$;
revoke all on function public.registrar_lectura_ia() from public, anon;
grant execute on function public.registrar_lectura_ia() to authenticated;
