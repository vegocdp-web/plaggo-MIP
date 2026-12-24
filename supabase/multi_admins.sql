-- ============================================================================
-- Plaggo MIP — Múltiples Administradores, Permisos Granulares y Planes
-- Categorías:
--   - Micro Empresa   : 2 administradores | 5 técnicos (default)
--   - Empresa Mediana : 4 administradores | 6 técnicos
--   - Empresa Grande  : Administradores ilimitados (999) | 12 técnicos
--
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% idempotente (seguro volver a ejecutarlo).
-- ============================================================================

-- 1. Plan tier y nuevos cupos por defecto en tenants (Micro Empresa: 2 admins / 5 técnicos)
alter table public.tenants
  add column if not exists plan_tier text not null default 'micro'
    check (plan_tier in ('micro', 'mediana', 'grande'));

alter table public.tenants
  alter column max_admins set default 2,
  alter column max_technicians set default 5;

-- Ajustar empresas base antiguas (1 admin / 7 técnicos) al nuevo plan Micro (2 admins / 5 técnicos)
update public.tenants
set max_admins = 2
where max_admins = 1;

update public.tenants
set max_technicians = 5
where max_technicians = 7 and plan_tier = 'micro';

-- 2. Jerarquía y permisos granulares en profiles
alter table public.profiles
  add column if not exists is_primary_admin boolean not null default false,
  add column if not exists role_title text not null default 'Administrador',
  add column if not exists admin_permissions jsonb not null default '{
    "fullAccess": true,
    "modules": ["dashboard","clients","quotes","workOrders","fieldReport","certificates","trends","inventory","billing","auditFolder","teamSettings","customization"],
    "actions": {
      "manageTechnicians": true,
      "deleteRecords": true,
      "manageBilling": true
    }
  }'::jsonb;

-- Garantizar que cada empresa existente tenga marcado a su Administrador Principal (el más antiguo)
with first_admins as (
  select distinct on (tenant_id) id
  from public.profiles
  where role = 'admin'
  order by tenant_id, created_at asc
)
update public.profiles p
set is_primary_admin = true,
    role_title = case when coalesce(p.role_title, '') = '' then 'Administrador Principal' else p.role_title end
from first_admins fa
where p.id = fa.id
  and not exists (
    select 1 from public.profiles p2
    where p2.tenant_id = p.tenant_id and p2.is_primary_admin = true
  );

-- 3. Tabla de invitaciones de administradores por empresa
create table if not exists public.tenant_admin_invites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  token text unique not null default replace(gen_random_uuid()::text, '-', ''),
  full_name text not null,
  email text not null,
  role_title text not null default 'Administrador',
  admin_permissions jsonb not null default '{
    "fullAccess": true,
    "modules": ["dashboard","clients","quotes","workOrders","fieldReport","certificates","trends","inventory","billing","auditFolder","teamSettings","customization"],
    "actions": {
      "manageTechnicians": true,
      "deleteRecords": true,
      "manageBilling": true
    }
  }'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);

create index if not exists idx_tenant_admin_invites_tenant
  on public.tenant_admin_invites (tenant_id, status, created_at desc);

alter table public.tenant_admin_invites enable row level security;

drop policy if exists "tenant_admin_invites_own_tenant" on public.tenant_admin_invites;
create policy "tenant_admin_invites_own_tenant"
  on public.tenant_admin_invites
  for all
  to authenticated
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

grant select, insert, update, delete on public.tenant_admin_invites to authenticated;

-- 4. Helper: verificar si el usuario actual es el Administrador Principal de su empresa
create or replace function public.is_primary_tenant_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and active = true
      and is_primary_admin = true
  );
$$;

-- 5. Actualizar bootstrap_tenant para marcar is_primary_admin = true y cupos Micro (2 / 5)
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
  v_trial_days integer := 15;
  v_inv public.tenant_admin_invites%rowtype;
begin
  if v_uid is null then
    raise exception 'Usuario no autenticado';
  end if;

  select tenant_id into v_existing_tenant from public.profiles where id = v_uid limit 1;
  if v_existing_tenant is not null then
    return jsonb_build_object('tenant_id', v_existing_tenant, 'created', false);
  end if;

  select email into v_email from auth.users where id = v_uid;

  -- Si este correo tiene una invitación pendiente de administrador, unirlo a esa empresa en lugar de crear una nueva
  select * into v_inv
  from public.tenant_admin_invites
  where lower(email) = lower(coalesce(v_email, ''))
    and status = 'pending'
  order by created_at desc
  limit 1;

  if v_inv.id is not null then
    insert into public.profiles (
      id, tenant_id, role, is_primary_admin, role_title, admin_permissions, full_name, email, active
    )
    values (
      v_uid,
      v_inv.tenant_id,
      'admin',
      false,
      v_inv.role_title,
      v_inv.admin_permissions,
      v_inv.full_name,
      coalesce(v_email, v_inv.email),
      true
    );

    update public.tenant_admin_invites
    set status = 'accepted', accepted_at = now()
    where id = v_inv.id;

    return jsonb_build_object('tenant_id', v_inv.tenant_id, 'created', false, 'invited', true);
  end if;

  select coalesce(default_trial_days, 15)
  into v_trial_days
  from public.platform_settings
  where id = 1;

  insert into public.tenants (
    name,
    region_code,
    plan_tier,
    plan_name,
    max_admins,
    max_technicians,
    trial_ends_at,
    company_config
  )
  values (
    coalesce(nullif(trim(p_company_name), ''), 'Mi Empresa MIP'),
    coalesce(nullif(trim(p_region_code), ''), 'MX'),
    'micro',
    'Micro Empresa (Prueba 15 días)',
    2,
    5,
    now() + make_interval(days => greatest(1, v_trial_days)),
    jsonb_build_object(
      'name', coalesce(nullif(trim(p_company_name), ''), 'Mi Empresa MIP'),
      'countryCode', coalesce(nullif(trim(p_region_code), ''), 'MX'),
      'email', coalesce(v_email, ''),
      'phone', coalesce(p_phone, '')
    )
  )
  returning id into v_tenant_id;

  insert into public.profiles (
    id,
    tenant_id,
    role,
    is_primary_admin,
    role_title,
    full_name,
    email,
    phone,
    active
  )
  values (
    v_uid,
    v_tenant_id,
    'admin',
    true,
    'Administrador Principal',
    coalesce(nullif(trim(p_full_name), ''), 'Administrador'),
    coalesce(v_email, ''),
    coalesce(p_phone, ''),
    true
  );

  return jsonb_build_object('tenant_id', v_tenant_id, 'created', true);
end;
$$;

-- 6. Listar administradores e invitaciones de la empresa actual
create or replace function public.list_tenant_admins()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tid uuid := public.current_tenant_id();
  v_tenant public.tenants%rowtype;
  v_is_primary boolean := public.is_primary_tenant_admin();
  v_admins jsonb;
  v_invites jsonb;
begin
  if v_tid is null then
    return jsonb_build_object('ok', false, 'error', 'Sesión sin empresa asociada.');
  end if;

  select * into v_tenant from public.tenants where id = v_tid;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'name', p.full_name,
    'email', coalesce(p.email, ''),
    'phone', coalesce(p.phone, ''),
    'roleTitle', coalesce(nullif(p.role_title, ''), case when p.is_primary_admin then 'Administrador Principal' else 'Administrador' end),
    'isPrimary', coalesce(p.is_primary_admin, false),
    'isSuperAdmin', coalesce(p.is_super_admin, false),
    'status', case when p.active then 'Activo' else 'Inactivo' end,
    'permissions', coalesce(p.admin_permissions, '{"fullAccess":true}'::jsonb),
    'createdAt', p.created_at
  ) order by p.is_primary_admin desc, p.created_at asc), '[]'::jsonb)
  into v_admins
  from public.profiles p
  where p.tenant_id = v_tid and p.role = 'admin';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'token', i.token,
    'name', i.full_name,
    'email', i.email,
    'roleTitle', i.role_title,
    'permissions', i.admin_permissions,
    'status', i.status,
    'createdAt', i.created_at
  ) order by i.created_at desc), '[]'::jsonb)
  into v_invites
  from public.tenant_admin_invites i
  where i.tenant_id = v_tid and i.status = 'pending';

  return jsonb_build_object(
    'ok', true,
    'isPrimaryAdmin', v_is_primary,
    'planTier', coalesce(v_tenant.plan_tier, 'micro'),
    'maxAdmins', coalesce(v_tenant.max_admins, 2),
    'maxTechnicians', coalesce(v_tenant.max_technicians, 5),
    'admins', v_admins,
    'invites', v_invites
  );
end;
$$;

-- 7. Crear invitación de administrador (solo Administrador Principal)
create or replace function public.create_admin_invite(
  p_full_name text,
  p_email text,
  p_role_title text default 'Administrador',
  p_permissions jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tid uuid := public.current_tenant_id();
  v_tenant public.tenants%rowtype;
  v_active_count integer := 0;
  v_pending_count integer := 0;
  v_is_unlimited boolean := false;
  v_email_clean text := lower(trim(coalesce(p_email, '')));
  v_inv public.tenant_admin_invites%rowtype;
begin
  if not public.is_primary_tenant_admin() then
    return jsonb_build_object('ok', false, 'error', 'Solo el Administrador Principal puede invitar administradores.');
  end if;

  if length(trim(coalesce(p_full_name, ''))) < 2 or v_email_clean = '' then
    return jsonb_build_object('ok', false, 'error', 'Captura nombre y correo electrónico válidos.');
  end if;

  select * into v_tenant from public.tenants where id = v_tid;
  v_is_unlimited := coalesce(v_tenant.plan_tier, 'micro') = 'grande' or coalesce(v_tenant.max_admins, 2) >= 999;

  select count(*) into v_active_count
  from public.profiles
  where tenant_id = v_tid and role = 'admin' and active = true;

  select count(*) into v_pending_count
  from public.tenant_admin_invites
  where tenant_id = v_tid and status = 'pending';

  if not v_is_unlimited and (v_active_count + v_pending_count) >= coalesce(v_tenant.max_admins, 2) then
    return jsonb_build_object(
      'ok', false,
      'reason', 'ADMIN_LIMIT_REACHED',
      'error', format('Tu plan actual incluye hasta %s administrador(es) activos/invitados. Sube de categoría para agregar más.', coalesce(v_tenant.max_admins, 2))
    );
  end if;

  -- Si ya existe invitación pendiente para ese correo en esta empresa, actualizarla
  update public.tenant_admin_invites
  set full_name = trim(p_full_name),
      role_title = coalesce(nullif(trim(p_role_title), ''), 'Administrador'),
      admin_permissions = coalesce(p_permissions, admin_permissions),
      invited_by = auth.uid(),
      created_at = now()
  where tenant_id = v_tid and lower(email) = v_email_clean and status = 'pending'
  returning * into v_inv;

  if v_inv.id is null then
    insert into public.tenant_admin_invites (
      tenant_id, full_name, email, role_title, admin_permissions, invited_by
    )
    values (
      v_tid,
      trim(p_full_name),
      v_email_clean,
      coalesce(nullif(trim(p_role_title), ''), 'Administrador'),
      coalesce(p_permissions, '{"fullAccess":true,"modules":["dashboard","clients","quotes","workOrders","fieldReport","certificates","trends","inventory","billing","auditFolder","teamSettings","customization"],"actions":{"manageTechnicians":true,"deleteRecords":true,"manageBilling":true}}'::jsonb),
      auth.uid()
    )
    returning * into v_inv;
  end if;

  return jsonb_build_object(
    'ok', true,
    'invite', jsonb_build_object(
      'id', v_inv.id,
      'token', v_inv.token,
      'name', v_inv.full_name,
      'email', v_inv.email,
      'roleTitle', v_inv.role_title,
      'permissions', v_inv.admin_permissions,
      'status', v_inv.status,
      'createdAt', v_inv.created_at
    )
  );
end;
$$;

-- 8. Revocar invitación pendiente (solo Administrador Principal)
create or replace function public.revoke_admin_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_primary_tenant_admin() then
    return jsonb_build_object('ok', false, 'error', 'Solo el Administrador Principal puede revocar invitaciones.');
  end if;

  update public.tenant_admin_invites
  set status = 'revoked'
  where id = p_invite_id
    and tenant_id = public.current_tenant_id()
    and status = 'pending';

  return jsonb_build_object('ok', true);
end;
$$;

-- 9. Editar permisos o activar/suspender un administrador secundario (solo Principal)
create or replace function public.update_tenant_admin(
  p_profile_id uuid,
  p_role_title text default null,
  p_permissions jsonb default null,
  p_active boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tid uuid := public.current_tenant_id();
  v_target public.profiles%rowtype;
  v_tenant public.tenants%rowtype;
  v_active_count integer := 0;
  v_is_unlimited boolean := false;
begin
  if not public.is_primary_tenant_admin() then
    return jsonb_build_object('ok', false, 'error', 'Solo el Administrador Principal puede modificar administradores.');
  end if;

  select * into v_target
  from public.profiles
  where id = p_profile_id and tenant_id = v_tid and role = 'admin';

  if v_target.id is null then
    return jsonb_build_object('ok', false, 'error', 'Administrador no encontrado en tu empresa.');
  end if;

  if v_target.is_primary_admin then
    return jsonb_build_object('ok', false, 'error', 'No se puede suspender ni restringir al Administrador Principal.');
  end if;

  if p_active = true and v_target.active = false then
    select * into v_tenant from public.tenants where id = v_tid;
    v_is_unlimited := coalesce(v_tenant.plan_tier, 'micro') = 'grande' or coalesce(v_tenant.max_admins, 2) >= 999;
    select count(*) into v_active_count
    from public.profiles
    where tenant_id = v_tid and role = 'admin' and active = true;

    if not v_is_unlimited and v_active_count >= coalesce(v_tenant.max_admins, 2) then
      return jsonb_build_object('ok', false, 'reason', 'ADMIN_LIMIT_REACHED', 'error', 'Ya alcanzaste el límite de administradores activos de tu plan.');
    end if;
  end if;

  update public.profiles
  set role_title = coalesce(nullif(trim(p_role_title), ''), role_title),
      admin_permissions = coalesce(p_permissions, admin_permissions),
      active = coalesce(p_active, active)
  where id = p_profile_id and tenant_id = v_tid;

  return jsonb_build_object('ok', true);
end;
$$;

-- 10. Consultar invitación pública por token (para mostrar pantalla de bienvenida #invite=...)
create or replace function public.get_admin_invite_public(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.tenant_admin_invites%rowtype;
  v_company text;
begin
  select * into v_inv
  from public.tenant_admin_invites
  where token = trim(coalesce(p_token, ''))
  limit 1;

  if v_inv.id is null then
    return jsonb_build_object('ok', false, 'error', 'Invitación no encontrada o inválida.');
  end if;

  select name into v_company from public.tenants where id = v_inv.tenant_id;

  return jsonb_build_object(
    'ok', true,
    'status', v_inv.status,
    'companyName', coalesce(v_company, 'Empresa MIP'),
    'fullName', v_inv.full_name,
    'email', v_inv.email,
    'roleTitle', v_inv.role_title
  );
end;
$$;

-- 11. Aceptar invitación de administrador tras crear cuenta o iniciar sesión
create or replace function public.accept_admin_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.tenant_admin_invites%rowtype;
  v_existing public.profiles%rowtype;
  v_user_email text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Debes iniciar sesión o crear tu cuenta primero.');
  end if;

  select * into v_inv
  from public.tenant_admin_invites
  where token = trim(coalesce(p_token, '')) and status = 'pending'
  limit 1;

  if v_inv.id is null then
    return jsonb_build_object('ok', false, 'error', 'Esta invitación ya fue utilizada o fue revocada.');
  end if;

  select * into v_existing from public.profiles where id = v_uid limit 1;
  if v_existing.id is not null and v_existing.tenant_id <> v_inv.tenant_id then
    return jsonb_build_object('ok', false, 'error', 'Este correo ya pertenece a otra empresa en Plaggo MIP. Usa un correo nuevo.');
  end if;

  select email into v_user_email from auth.users where id = v_uid;

  insert into public.profiles (
    id, tenant_id, role, is_primary_admin, role_title, admin_permissions, full_name, email, active
  )
  values (
    v_uid,
    v_inv.tenant_id,
    'admin',
    false,
    v_inv.role_title,
    v_inv.admin_permissions,
    v_inv.full_name,
    coalesce(nullif(v_user_email, ''), v_inv.email),
    true
  )
  on conflict (id) do update
  set role = 'admin',
      role_title = excluded.role_title,
      admin_permissions = excluded.admin_permissions,
      full_name = excluded.full_name,
      active = true;

  update public.tenant_admin_invites
  set status = 'accepted', accepted_at = now()
  where id = v_inv.id;

  return jsonb_build_object('ok', true, 'tenantId', v_inv.tenant_id);
end;
$$;

grant execute on function public.is_primary_tenant_admin() to authenticated;
grant execute on function public.list_tenant_admins() to authenticated;
grant execute on function public.create_admin_invite(text, text, text, jsonb) to authenticated;
grant execute on function public.revoke_admin_invite(uuid) to authenticated;
grant execute on function public.update_tenant_admin(uuid, text, jsonb, boolean) to authenticated;
grant execute on function public.get_admin_invite_public(text) to anon, authenticated;
grant execute on function public.accept_admin_invite(text) to authenticated;

-- 12. Sincronización automática de plan_tier al actualizar cupos/plan desde Súper Admin
create or replace function public.sync_tenant_plan_tier()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.max_admins, 2) >= 999 or coalesce(new.max_technicians, 5) >= 12 or coalesce(new.plan_name, '') ilike '%grande%' then
    new.plan_tier := 'grande';
  elsif coalesce(new.max_admins, 2) >= 4 or coalesce(new.max_technicians, 5) >= 6 or coalesce(new.plan_name, '') ilike '%mediana%' then
    new.plan_tier := 'mediana';
  else
    new.plan_tier := 'micro';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_tenant_plan_tier on public.tenants;
create trigger trg_sync_tenant_plan_tier
  before insert or update of plan_name, max_admins, max_technicians
  on public.tenants
  for each row
  execute function public.sync_tenant_plan_tier();

select 'multi_admins_y_planes_listo' as resultado;
