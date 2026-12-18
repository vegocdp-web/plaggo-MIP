-- ============================================================================
-- Plaggo MIP — Esquema Inicial Supabase (Fase 1: Base de Datos + Auth + RLS,
--                                          Fase 2: Storage en la Nube)
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Empresas (Multi-tenant)
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  region_code text not null default 'MX',
  company_config jsonb not null default '{}'::jsonb,
  plan_status text not null default 'trial' check (plan_status in ('trial', 'active', 'suspended')),
  trial_ends_at timestamptz not null default (now() + interval '5 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Perfiles de usuarios (Admins y Técnicos enlazados a Supabase Auth)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  role text not null check (role in ('admin', 'technician')),
  full_name text not null,
  email text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Función auxiliar para obtener el tenant_id del usuario autenticado sin recursión RLS
create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select tenant_id from public.profiles where id = auth.uid() limit 1;
$$;

-- Función RPC para crear la empresa y perfil Admin al registrarse por primera vez
create or replace function public.bootstrap_tenant(
  p_company_name text,
  p_region_code text default 'MX',
  p_full_name text default 'Administrador',
  p_phone text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_existing_tenant uuid;
  v_tenant_id uuid;
begin
  if v_uid is null then
    raise exception 'Usuario no autenticado';
  end if;

  select tenant_id into v_existing_tenant from public.profiles where id = v_uid limit 1;
  if v_existing_tenant is not null then
    return jsonb_build_object('tenant_id', v_existing_tenant, 'already_exists', true);
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into public.tenants (name, region_code, company_config, plan_status, trial_ends_at)
  values (
    coalesce(nullif(trim(p_company_name), ''), 'Mi Empresa MIP'),
    coalesce(nullif(trim(p_region_code), ''), 'MX'),
    jsonb_build_object('name', coalesce(nullif(trim(p_company_name), ''), 'Mi Empresa MIP'), 'email', coalesce(v_email, ''), 'phone', coalesce(p_phone, '')),
    'trial',
    now() + interval '5 days'
  )
  returning id into v_tenant_id;

  insert into public.profiles (id, tenant_id, role, full_name, email, phone, active)
  values (
    v_uid,
    v_tenant_id,
    'admin',
    coalesce(nullif(trim(p_full_name), ''), 'Administrador'),
    coalesce(v_email, ''),
    coalesce(p_phone, ''),
    true
  );

  return jsonb_build_object('tenant_id', v_tenant_id, 'already_exists', false);
end;
$$;

grant execute on function public.current_tenant_id() to authenticated;
grant execute on function public.bootstrap_tenant(text, text, text, text) to authenticated;

-- 3. Estado operativo por empresa (sincronización en tiempo real Oficina <-> Campo)
--    Cada módulo guarda su colección en JSONB indexado por empresa y registro
create table if not exists public.tenant_records (
  id text not null,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  collection text not null check (collection in (
    'clients', 'quotes', 'workOrders', 'serviceReports', 'certificates',
    'inventory', 'inventoryMovements', 'invoices', 'auditDocuments',
    'archivedDocuments', 'serviceCatalog', 'labCatalogCustom'
  )),
  data jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, collection, id)
);

create index if not exists idx_tenant_records_lookup
  on public.tenant_records (tenant_id, collection, updated_at desc);

-- ============================================================================
-- Seguridad Row Level Security (RLS): cada empresa SOLO ve sus propios datos
-- ============================================================================
alter table public.tenants enable row level security;
alter table public.profiles enable row level security;
alter table public.tenant_records enable row level security;

drop policy if exists "tenants_select_own" on public.tenants;
create policy "tenants_select_own" on public.tenants
  for select using (id = public.current_tenant_id());

drop policy if exists "tenants_update_own_admin" on public.tenants;
create policy "tenants_update_own_admin" on public.tenants
  for update using (
    id = public.current_tenant_id()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "profiles_select_same_tenant" on public.profiles;
create policy "profiles_select_same_tenant" on public.profiles
  for select using (tenant_id = public.current_tenant_id());

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update using (id = auth.uid());

drop policy if exists "records_all_same_tenant" on public.tenant_records;
create policy "records_all_same_tenant" on public.tenant_records
  for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

-- ============================================================================
-- Fase 2: Bucket privado en Supabase Storage para logos, firmas, fotos y PDFs
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('plaggo-files', 'plaggo-files', false)
on conflict (id) do nothing;

drop policy if exists "plaggo_files_tenant_read" on storage.objects;
create policy "plaggo_files_tenant_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'plaggo-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
  );

drop policy if exists "plaggo_files_tenant_write" on storage.objects;
create policy "plaggo_files_tenant_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'plaggo-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
  );

drop policy if exists "plaggo_files_tenant_delete" on storage.objects;
create policy "plaggo_files_tenant_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'plaggo-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
  );
