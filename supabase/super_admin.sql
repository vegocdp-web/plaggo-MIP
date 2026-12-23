-- ============================================================================
-- Plaggo MIP — Panel Súper Admin, Suscripciones Mensuales y Control Global
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% seguro volver a ejecutarlo (idempotente).
-- ============================================================================

-- 1. Columnas de Súper Admin en profiles
alter table public.profiles
  add column if not exists is_super_admin boolean not null default false;

-- 2. Columnas de suscripción, precios, cupo y control en tenants
alter table public.tenants
  add column if not exists subscription_ends_at timestamptz,
  add column if not exists plan_name text not null default 'Prueba 15 días',
  add column if not exists monthly_price numeric(12,2) not null default 0,
  add column if not exists currency_code text not null default 'MXN',
  add column if not exists max_admins integer not null default 1,
  add column if not exists max_technicians integer not null default 7,
  add column if not exists admin_notes text not null default '',
  add column if not exists last_payment_at timestamptz,
  add column if not exists suspended_reason text not null default '';

alter table public.tenants
  alter column max_technicians set default 7;

-- 3. Configuración global de la plataforma (una sola fila id = 1)
create table if not exists public.platform_settings (
  id integer primary key default 1 check (id = 1),
  allow_public_signups boolean not null default true,
  default_trial_days integer not null default 15 check (default_trial_days >= 1 and default_trial_days <= 365),
  default_monthly_price numeric(12,2) not null default 499,
  default_currency text not null default 'MXN',
  support_whatsapp text not null default '522297721891',
  support_email text not null default 'vegocdp@gmail.com',
  payment_link_url text not null default '',
  payment_instructions text not null default '',
  global_announcement text not null default '',
  maintenance_mode boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id)
values (1)
on conflict (id) do nothing;

-- 4. Historial de pagos de suscripciones (solo Súper Admin)
create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  amount numeric(12,2) not null default 0,
  currency_code text not null default 'MXN',
  payment_method text not null default 'Transferencia SPEI',
  reference text not null default '',
  days_added integer not null default 30,
  notes text not null default '',
  paid_at timestamptz not null default now(),
  recorded_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_subscription_payments_tenant
  on public.subscription_payments (tenant_id, paid_at desc);

-- 4b. Comprobantes de pago subidos por clientes desde plaggo.app
create table if not exists public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  submitted_by uuid references auth.users(id) on delete set null,
  submitter_name text not null default '',
  submitter_email text not null default '',
  amount numeric(12,2) not null default 0,
  currency_code text not null default 'MXN',
  payment_method text not null default 'Transferencia SPEI',
  reference text not null default '',
  notes text not null default '',
  file_path text not null default '',
  file_name text not null default '',
  file_mime text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_notes text not null default '',
  days_added integer not null default 30,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_payment_proofs_lookup
  on public.payment_proofs (status, created_at desc);

-- 5. Permisos base de tablas
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.tenants, public.profiles, public.tenant_records to authenticated;
grant select, insert on public.payment_proofs to authenticated;
grant select on public.platform_settings to anon, authenticated;

alter table public.platform_settings enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.payment_proofs enable row level security;

-- 6. Funciones auxiliares de seguridad
create or replace function public.is_super_admin()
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
      and is_super_admin = true
      and active = true
  );
$$;

create or replace function public.is_tenant_access_allowed(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_super_admin()
    or exists (
      select 1
      from public.tenants t
      join public.profiles p on p.tenant_id = t.id and p.id = auth.uid()
      where t.id = p_tenant_id
        and p.active = true
        and not coalesce((select maintenance_mode from public.platform_settings where id = 1), false)
        and (
          (t.plan_status = 'active' and (t.subscription_ends_at is null or t.subscription_ends_at > now()))
          or (t.plan_status = 'trial' and t.trial_ends_at > now())
        )
    );
$$;

-- 7. Triggers de protección para que ningún cliente pueda alterar su propia suscripción ni hacerse Súper Admin
create or replace function public.guard_tenant_subscription_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_super_admin() then
    new.plan_status := old.plan_status;
    new.trial_ends_at := old.trial_ends_at;
    new.subscription_ends_at := old.subscription_ends_at;
    new.plan_name := old.plan_name;
    new.monthly_price := old.monthly_price;
    new.currency_code := old.currency_code;
    new.max_admins := old.max_admins;
    new.max_technicians := old.max_technicians;
    new.admin_notes := old.admin_notes;
    new.last_payment_at := old.last_payment_at;
    new.suspended_reason := old.suspended_reason;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_tenant_subscription on public.tenants;
create trigger trg_guard_tenant_subscription
  before update on public.tenants
  for each row
  execute function public.guard_tenant_subscription_columns();

create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_super_admin() then
    new.is_super_admin := old.is_super_admin;
    new.tenant_id := old.tenant_id;
    new.role := old.role;
    new.active := old.active;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_privileged on public.profiles;
create trigger trg_guard_profile_privileged
  before update on public.profiles
  for each row
  execute function public.guard_profile_privileged_columns();

-- 8. Políticas RLS actualizadas
drop policy if exists "platform_settings_read_all" on public.platform_settings;
create policy "platform_settings_read_all" on public.platform_settings
  for select using (true);

drop policy if exists "platform_settings_super_admin_write" on public.platform_settings;
create policy "platform_settings_super_admin_write" on public.platform_settings
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists "subscription_payments_super_admin_all" on public.subscription_payments;
create policy "subscription_payments_super_admin_all" on public.subscription_payments
  for all using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists "payment_proofs_select_own_or_sa" on public.payment_proofs;
create policy "payment_proofs_select_own_or_sa" on public.payment_proofs
  for select using (
    tenant_id = public.current_tenant_id()
    or public.is_super_admin()
  );

drop policy if exists "payment_proofs_insert_own" on public.payment_proofs;
create policy "payment_proofs_insert_own" on public.payment_proofs
  for insert with check (
    tenant_id = public.current_tenant_id()
  );

drop policy if exists "payment_proofs_super_admin_update" on public.payment_proofs;
create policy "payment_proofs_super_admin_update" on public.payment_proofs
  for update using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists "payment_proofs_super_admin_delete" on public.payment_proofs;
create policy "payment_proofs_super_admin_delete" on public.payment_proofs
  for delete using (public.is_super_admin());

drop policy if exists "plaggo_files_super_admin_read" on storage.objects;
create policy "plaggo_files_super_admin_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'plaggo-files'
    and (storage.foldername(name))[2] = 'payment-proofs'
    and public.is_super_admin()
  );

drop policy if exists "records_all_same_tenant" on public.tenant_records;
create policy "records_all_same_tenant" on public.tenant_records
  for all
  using (
    tenant_id = public.current_tenant_id()
    and public.is_tenant_access_allowed(tenant_id)
  )
  with check (
    tenant_id = public.current_tenant_id()
    and public.is_tenant_access_allowed(tenant_id)
  );

-- 9. Actualizar bootstrap_tenant para respetar configuración global (días de prueba y registros abiertos/cerrados)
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
  v_allow_signups boolean := true;
  v_trial_days integer := 15;
  v_default_price numeric(12,2) := 499;
  v_default_currency text := 'MXN';
begin
  if v_uid is null then
    raise exception 'Usuario no autenticado';
  end if;

  select tenant_id into v_existing_tenant from public.profiles where id = v_uid limit 1;
  if v_existing_tenant is not null then
    return jsonb_build_object('tenant_id', v_existing_tenant, 'already_exists', true);
  end if;

  select
    coalesce(allow_public_signups, true),
    coalesce(default_trial_days, 15),
    coalesce(default_monthly_price, 499),
    coalesce(default_currency, 'MXN')
  into v_allow_signups, v_trial_days, v_default_price, v_default_currency
  from public.platform_settings
  where id = 1;

  if not v_allow_signups then
    raise exception 'El registro público de nuevas empresas está temporalmente pausado. Contacta al administrador de Plaggo MIP.';
  end if;

  select email into v_email from auth.users where id = v_uid;

  insert into public.tenants (
    name, region_code, company_config, plan_status, trial_ends_at,
    plan_name, monthly_price, currency_code, max_admins, max_technicians
  )
  values (
    coalesce(nullif(trim(p_company_name), ''), 'Mi Empresa MIP'),
    coalesce(nullif(trim(p_region_code), ''), 'MX'),
    jsonb_build_object(
      'name', coalesce(nullif(trim(p_company_name), ''), 'Mi Empresa MIP'),
      'email', coalesce(v_email, ''),
      'phone', coalesce(p_phone, '')
    ),
    'trial',
    now() + make_interval(days => greatest(1, v_trial_days)),
    'Prueba ' || greatest(1, v_trial_days) || ' días',
    v_default_price,
    v_default_currency,
    1,
    7
  )
  returning id into v_tenant_id;

  insert into public.profiles (id, tenant_id, role, full_name, email, phone, active, is_super_admin)
  values (
    v_uid,
    v_tenant_id,
    'admin',
    coalesce(nullif(trim(p_full_name), ''), 'Administrador'),
    coalesce(v_email, ''),
    coalesce(p_phone, ''),
    true,
    false
  );

  return jsonb_build_object('tenant_id', v_tenant_id, 'already_exists', false);
end;
$$;

-- 10. RPC pública para leer configuración global (login, aviso global, modo mantenimiento y datos de pago)
create or replace function public.get_public_platform_settings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'allow_public_signups', ps.allow_public_signups,
        'default_trial_days', ps.default_trial_days,
        'default_monthly_price', ps.default_monthly_price,
        'default_currency', ps.default_currency,
        'support_whatsapp', ps.support_whatsapp,
        'support_email', ps.support_email,
        'payment_link_url', ps.payment_link_url,
        'payment_instructions', ps.payment_instructions,
        'global_announcement', ps.global_announcement,
        'maintenance_mode', ps.maintenance_mode,
        'updated_at', ps.updated_at
      )
      from public.platform_settings ps
      where ps.id = 1
    ),
    '{}'::jsonb
  );
$$;

-- 11. RPC principal del Panel Súper Admin (resumen completo de empresas, usuarios, uso y pagos)
create or replace function public.super_admin_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings jsonb;
  v_tenants jsonb;
  v_payments jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  select to_jsonb(ps) into v_settings
  from public.platform_settings ps
  where ps.id = 1;

  select coalesce(jsonb_agg(row_data order by created_at desc), '[]'::jsonb)
  into v_tenants
  from (
    select
      t.created_at,
      jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'region_code', t.region_code,
        'plan_status', t.plan_status,
        'plan_name', t.plan_name,
        'trial_ends_at', t.trial_ends_at,
        'subscription_ends_at', t.subscription_ends_at,
        'monthly_price', t.monthly_price,
        'currency_code', t.currency_code,
        'max_admins', coalesce(t.max_admins, 1),
        'max_technicians', t.max_technicians,
        'admin_notes', t.admin_notes,
        'suspended_reason', t.suspended_reason,
        'last_payment_at', t.last_payment_at,
        'created_at', t.created_at,
        'updated_at', t.updated_at,
        'company_email', coalesce(t.company_config->>'email', ''),
        'company_phone', coalesce(t.company_config->>'phone', ''),
        'profiles', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', p.id,
            'full_name', p.full_name,
            'email', p.email,
            'phone', p.phone,
            'role', p.role,
            'active', p.active,
            'is_super_admin', p.is_super_admin,
            'created_at', p.created_at
          ) order by p.created_at asc)
          from public.profiles p
          where p.tenant_id = t.id
        ), '[]'::jsonb),
        'stats', jsonb_build_object(
          'clients', (select count(*) from public.tenant_records r where r.tenant_id = t.id and r.collection = 'clients'),
          'quotes', (select count(*) from public.tenant_records r where r.tenant_id = t.id and r.collection = 'quotes'),
          'workOrders', (select count(*) from public.tenant_records r where r.tenant_id = t.id and r.collection = 'workOrders'),
          'certificates', (select count(*) from public.tenant_records r where r.tenant_id = t.id and r.collection = 'certificates'),
          'invoices', (select count(*) from public.tenant_records r where r.tenant_id = t.id and r.collection = 'invoices'),
          'totalRecords', (select count(*) from public.tenant_records r where r.tenant_id = t.id)
        ),
        'total_paid', coalesce((
          select sum(sp.amount) from public.subscription_payments sp where sp.tenant_id = t.id
        ), 0),
        'payments_count', (
          select count(*) from public.subscription_payments sp where sp.tenant_id = t.id
        )
      ) as row_data
    from public.tenants t
  ) sub;

  select coalesce(jsonb_agg(pay_row order by paid_at desc), '[]'::jsonb)
  into v_payments
  from (
    select
      sp.paid_at,
      jsonb_build_object(
        'id', sp.id,
        'tenant_id', sp.tenant_id,
        'tenant_name', coalesce(t.name, 'Empresa eliminada'),
        'amount', sp.amount,
        'currency_code', sp.currency_code,
        'payment_method', sp.payment_method,
        'reference', sp.reference,
        'days_added', sp.days_added,
        'notes', sp.notes,
        'paid_at', sp.paid_at
      ) as pay_row
    from public.subscription_payments sp
    left join public.tenants t on t.id = sp.tenant_id
    order by sp.paid_at desc
    limit 200
  ) sub_p;

  return jsonb_build_object(
    'settings', coalesce(v_settings, '{}'::jsonb),
    'tenants', v_tenants,
    'payments', v_payments,
    'proofs', coalesce((
      select jsonb_agg(proof_row order by (status = 'pending') desc, created_at desc)
      from (
        select
          pp.status,
          pp.created_at,
          jsonb_build_object(
            'id', pp.id,
            'tenant_id', pp.tenant_id,
            'tenant_name', coalesce(t.name, 'Empresa'),
            'tenant_plan_status', coalesce(t.plan_status, 'trial'),
            'submitter_name', pp.submitter_name,
            'submitter_email', pp.submitter_email,
            'amount', pp.amount,
            'currency_code', pp.currency_code,
            'payment_method', pp.payment_method,
            'reference', pp.reference,
            'notes', pp.notes,
            'file_path', pp.file_path,
            'file_name', pp.file_name,
            'file_mime', pp.file_mime,
            'status', pp.status,
            'review_notes', pp.review_notes,
            'days_added', pp.days_added,
            'created_at', pp.created_at,
            'reviewed_at', pp.reviewed_at
          ) as proof_row
        from public.payment_proofs pp
        left join public.tenants t on t.id = pp.tenant_id
        order by (pp.status = 'pending') desc, pp.created_at desc
        limit 150
      ) sub_pr
    ), '[]'::jsonb),
    'server_time', now()
  );
end;
$$;

-- 12. RPC para editar todos los datos de suscripción de una empresa
create or replace function public.super_admin_update_tenant(
  p_tenant_id uuid,
  p_plan_status text,
  p_plan_name text default null,
  p_trial_ends_at timestamptz default null,
  p_subscription_ends_at timestamptz default null,
  p_clear_subscription_end boolean default false,
  p_monthly_price numeric default null,
  p_currency_code text default null,
  p_max_technicians integer default null,
  p_admin_notes text default null,
  p_suspended_reason text default null,
  p_max_admins integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  if p_plan_status not in ('trial', 'active', 'suspended') then
    raise exception 'Estado inválido: usa trial, active o suspended';
  end if;

  if p_tenant_id = public.current_tenant_id() and p_plan_status = 'suspended' then
    raise exception 'No puedes suspender tu propia empresa de Súper Admin.';
  end if;

  update public.tenants
  set
    plan_status = p_plan_status,
    plan_name = coalesce(nullif(trim(p_plan_name), ''), plan_name),
    trial_ends_at = coalesce(p_trial_ends_at, trial_ends_at),
    subscription_ends_at = case
      when p_clear_subscription_end then null
      when p_subscription_ends_at is not null then p_subscription_ends_at
      else subscription_ends_at
    end,
    monthly_price = coalesce(p_monthly_price, monthly_price),
    currency_code = coalesce(nullif(trim(p_currency_code), ''), currency_code),
    max_admins = greatest(1, coalesce(p_max_admins, max_admins)),
    max_technicians = greatest(1, coalesce(p_max_technicians, max_technicians)),
    admin_notes = coalesce(p_admin_notes, admin_notes),
    suspended_reason = coalesce(p_suspended_reason, suspended_reason),
    updated_at = now()
  where id = p_tenant_id;

  return jsonb_build_object('ok', true, 'tenant_id', p_tenant_id);
end;
$$;

-- 13. RPC para registrar pago y renovar suscripción automáticamente
create or replace function public.super_admin_record_payment(
  p_tenant_id uuid,
  p_amount numeric,
  p_currency_code text default 'MXN',
  p_payment_method text default 'Transferencia SPEI',
  p_reference text default '',
  p_days_added integer default 30,
  p_notes text default '',
  p_plan_name text default 'Mensual'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cur_sub timestamptz;
  v_new_sub timestamptz;
  v_payment_id uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  select subscription_ends_at into v_cur_sub
  from public.tenants
  where id = p_tenant_id;

  if not found then
    raise exception 'Empresa no encontrada';
  end if;

  if coalesce(p_days_added, 30) <= 0 then
    v_new_sub := null;
  else
    v_new_sub := greatest(now(), coalesce(v_cur_sub, now())) + make_interval(days => p_days_added);
  end if;

  insert into public.subscription_payments (
    tenant_id, amount, currency_code, payment_method, reference, days_added, notes, paid_at, recorded_by
  )
  values (
    p_tenant_id,
    greatest(0, coalesce(p_amount, 0)),
    coalesce(nullif(trim(p_currency_code), ''), 'MXN'),
    coalesce(nullif(trim(p_payment_method), ''), 'Transferencia SPEI'),
    coalesce(trim(p_reference), ''),
    coalesce(p_days_added, 30),
    coalesce(trim(p_notes), ''),
    now(),
    auth.uid()
  )
  returning id into v_payment_id;

  update public.tenants
  set
    plan_status = 'active',
    plan_name = coalesce(nullif(trim(p_plan_name), ''), case when coalesce(p_days_added, 30) <= 0 then 'Vitalicio / Indefinido' else 'Mensual' end),
    subscription_ends_at = v_new_sub,
    monthly_price = case when coalesce(p_amount, 0) > 0 and coalesce(p_days_added, 30) between 25 and 35 then p_amount else monthly_price end,
    currency_code = coalesce(nullif(trim(p_currency_code), ''), currency_code),
    last_payment_at = now(),
    suspended_reason = '',
    updated_at = now()
  where id = p_tenant_id;

  return jsonb_build_object(
    'ok', true,
    'payment_id', v_payment_id,
    'subscription_ends_at', v_new_sub
  );
end;
$$;

-- 14. RPC de acciones rápidas (extender días, suspender, reactivar, vitalicio)
create or replace function public.super_admin_quick_action(
  p_tenant_id uuid,
  p_action text,
  p_days integer default 30,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant public.tenants%rowtype;
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  select * into v_tenant from public.tenants where id = p_tenant_id;
  if not found then
    raise exception 'Empresa no encontrada';
  end if;

  if p_action = 'suspend' then
    if p_tenant_id = public.current_tenant_id() then
      raise exception 'No puedes suspender tu propia empresa de Súper Admin.';
    end if;
    update public.tenants
    set plan_status = 'suspended',
        suspended_reason = coalesce(nullif(trim(p_reason), ''), 'Acceso suspendido por falta de pago o decisión administrativa.'),
        updated_at = now()
    where id = p_tenant_id;

  elsif p_action = 'reactivate' then
    update public.tenants
    set plan_status = 'active',
        suspended_reason = '',
        subscription_ends_at = case
          when subscription_ends_at is not null and subscription_ends_at <= now()
            then now() + make_interval(days => greatest(1, coalesce(p_days, 30)))
          else subscription_ends_at
        end,
        updated_at = now()
    where id = p_tenant_id;

  elsif p_action = 'add_sub_days' then
    update public.tenants
    set plan_status = 'active',
        plan_name = case when plan_name ilike 'Prueba%' then 'Mensual' else plan_name end,
        suspended_reason = '',
        subscription_ends_at = greatest(now(), coalesce(subscription_ends_at, now())) + make_interval(days => greatest(1, coalesce(p_days, 30))),
        updated_at = now()
    where id = p_tenant_id;

  elsif p_action = 'add_trial_days' then
    update public.tenants
    set plan_status = 'trial',
        suspended_reason = '',
        trial_ends_at = greatest(now(), coalesce(trial_ends_at, now())) + make_interval(days => greatest(1, coalesce(p_days, 5))),
        updated_at = now()
    where id = p_tenant_id;

  elsif p_action = 'set_lifetime' then
    update public.tenants
    set plan_status = 'active',
        plan_name = 'Vitalicio / Indefinido',
        subscription_ends_at = null,
        suspended_reason = '',
        updated_at = now()
    where id = p_tenant_id;

  else
    raise exception 'Acción no reconocida: %', p_action;
  end if;

  return jsonb_build_object('ok', true, 'tenant_id', p_tenant_id, 'action', p_action);
end;
$$;

-- 15. RPC para activar o desactivar un usuario individual
create or replace function public.super_admin_toggle_user(
  p_profile_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  if p_profile_id = auth.uid() and not p_active then
    raise exception 'No puedes desactivar tu propio usuario Súper Admin.';
  end if;

  update public.profiles
  set active = p_active
  where id = p_profile_id;

  return jsonb_build_object('ok', true, 'profile_id', p_profile_id, 'active', p_active);
end;
$$;

-- 16. RPC para eliminar una empresa (pruebas, cuentas spam o bajas definitivas)
create or replace function public.super_admin_delete_tenant(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_ids uuid[];
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  if p_tenant_id = public.current_tenant_id() then
    raise exception 'No puedes eliminar tu propia empresa de Súper Admin.';
  end if;

  select array_agg(id) into v_user_ids
  from public.profiles
  where tenant_id = p_tenant_id;

  delete from public.tenants where id = p_tenant_id;

  -- Intentar liberar también los correos en auth.users si el rol tiene permisos
  if v_user_ids is not null then
    begin
      delete from auth.users where id = any(v_user_ids);
    exception when others then
      null;
    end;
  end if;

  return jsonb_build_object('ok', true, 'deleted_tenant_id', p_tenant_id);
end;
$$;

-- 17. RPC para actualizar configuración global de toda la plataforma
create or replace function public.super_admin_update_settings(
  p_allow_public_signups boolean,
  p_default_trial_days integer,
  p_default_monthly_price numeric,
  p_default_currency text,
  p_support_whatsapp text,
  p_support_email text,
  p_payment_link_url text,
  p_payment_instructions text,
  p_global_announcement text,
  p_maintenance_mode boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  update public.platform_settings
  set
    allow_public_signups = coalesce(p_allow_public_signups, true),
    default_trial_days = greatest(1, least(365, coalesce(p_default_trial_days, 15))),
    default_monthly_price = greatest(0, coalesce(p_default_monthly_price, 499)),
    default_currency = coalesce(nullif(trim(p_default_currency), ''), 'MXN'),
    support_whatsapp = coalesce(trim(p_support_whatsapp), ''),
    support_email = coalesce(trim(p_support_email), ''),
    payment_link_url = coalesce(trim(p_payment_link_url), ''),
    payment_instructions = coalesce(trim(p_payment_instructions), ''),
    global_announcement = coalesce(trim(p_global_announcement), ''),
    maintenance_mode = coalesce(p_maintenance_mode, false),
    updated_at = now()
  where id = 1;

  return public.get_public_platform_settings();
end;
$$;

-- 17b. RPC para que un cliente suba su comprobante de pago (incluso si su cuenta ya venció)
create or replace function public.submit_payment_proof(
  p_amount numeric,
  p_currency_code text default 'MXN',
  p_payment_method text default 'Transferencia SPEI',
  p_reference text default '',
  p_notes text default '',
  p_file_path text default '',
  p_file_name text default '',
  p_file_mime text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tenant_id uuid;
  v_tenant_name text;
  v_name text;
  v_email text;
  v_proof_id uuid;
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión para enviar un comprobante.';
  end if;

  select p.tenant_id, p.full_name, coalesce(p.email, u.email, ''), t.name
  into v_tenant_id, v_name, v_email, v_tenant_name
  from public.profiles p
  join public.tenants t on t.id = p.tenant_id
  left join auth.users u on u.id = p.id
  where p.id = v_uid
  limit 1;

  if v_tenant_id is null then
    raise exception 'No se encontró la empresa asociada a tu usuario.';
  end if;

  insert into public.payment_proofs (
    tenant_id, submitted_by, submitter_name, submitter_email,
    amount, currency_code, payment_method, reference, notes,
    file_path, file_name, file_mime, status
  )
  values (
    v_tenant_id,
    v_uid,
    coalesce(v_name, 'Usuario'),
    coalesce(v_email, ''),
    greatest(0, coalesce(p_amount, 0)),
    coalesce(nullif(trim(p_currency_code), ''), 'MXN'),
    coalesce(nullif(trim(p_payment_method), ''), 'Transferencia SPEI'),
    coalesce(trim(p_reference), ''),
    coalesce(trim(p_notes), ''),
    coalesce(trim(p_file_path), ''),
    coalesce(trim(p_file_name), ''),
    coalesce(trim(p_file_mime), ''),
    'pending'
  )
  returning id into v_proof_id;

  return jsonb_build_object(
    'ok', true,
    'proof_id', v_proof_id,
    'tenant_id', v_tenant_id,
    'tenant_name', v_tenant_name,
    'submitter_name', v_name,
    'submitter_email', v_email
  );
end;
$$;

-- 17c. RPC para que el cliente consulte sus últimos comprobantes enviados
create or replace function public.get_my_payment_proofs()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select jsonb_agg(jsonb_build_object(
        'id', pp.id,
        'amount', pp.amount,
        'currency_code', pp.currency_code,
        'payment_method', pp.payment_method,
        'reference', pp.reference,
        'file_name', pp.file_name,
        'status', pp.status,
        'review_notes', pp.review_notes,
        'days_added', pp.days_added,
        'created_at', pp.created_at,
        'reviewed_at', pp.reviewed_at
      ) order by pp.created_at desc)
      from (
        select *
        from public.payment_proofs
        where tenant_id = public.current_tenant_id()
        order by created_at desc
        limit 10
      ) pp
    ),
    '[]'::jsonb
  );
$$;

-- 17d. RPC para que el Súper Admin apruebe o rechace un comprobante
create or replace function public.super_admin_review_payment_proof(
  p_proof_id uuid,
  p_decision text,
  p_days_added integer default 30,
  p_amount numeric default null,
  p_review_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_proof public.payment_proofs%rowtype;
  v_final_amount numeric;
  v_pay_res jsonb;
begin
  if not public.is_super_admin() then
    raise exception 'Acceso denegado: solo Súper Admin';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decisión inválida: usa approved o rejected';
  end if;

  select * into v_proof from public.payment_proofs where id = p_proof_id;
  if not found then
    raise exception 'Comprobante no encontrado';
  end if;

  if v_proof.status <> 'pending' then
    raise exception 'Este comprobante ya fue revisado anteriormente.';
  end if;

  if p_decision = 'rejected' then
    update public.payment_proofs
    set status = 'rejected',
        review_notes = coalesce(trim(p_review_notes), ''),
        reviewed_at = now(),
        reviewed_by = auth.uid()
    where id = p_proof_id;

    return jsonb_build_object('ok', true, 'decision', 'rejected', 'proof_id', p_proof_id);
  end if;

  v_final_amount := greatest(0, coalesce(p_amount, v_proof.amount, 0));

  v_pay_res := public.super_admin_record_payment(
    v_proof.tenant_id,
    v_final_amount,
    v_proof.currency_code,
    v_proof.payment_method,
    v_proof.reference,
    coalesce(p_days_added, 30),
    coalesce(nullif(trim(p_review_notes), ''), 'Comprobante aprobado (' || coalesce(nullif(v_proof.file_name, ''), 'sin archivo') || ')'),
    case when coalesce(p_days_added, 30) <= 0 then 'Vitalicio / Indefinido' else 'Mensual' end
  );

  update public.payment_proofs
  set status = 'approved',
      amount = v_final_amount,
      days_added = coalesce(p_days_added, 30),
      review_notes = coalesce(trim(p_review_notes), ''),
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = p_proof_id;

  return jsonb_build_object(
    'ok', true,
    'decision', 'approved',
    'proof_id', p_proof_id,
    'payment', v_pay_res
  );
end;
$$;

-- 18. Permisos de ejecución de todas las funciones RPC
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.is_tenant_access_allowed(uuid) to authenticated;
grant execute on function public.bootstrap_tenant(text, text, text, text) to authenticated;
grant execute on function public.get_public_platform_settings() to anon, authenticated;
grant execute on function public.super_admin_dashboard() to authenticated;
grant execute on function public.super_admin_update_tenant(uuid, text, text, timestamptz, timestamptz, boolean, numeric, text, integer, text, text, integer) to authenticated;
grant execute on function public.super_admin_record_payment(uuid, numeric, text, text, text, integer, text, text) to authenticated;
grant execute on function public.super_admin_quick_action(uuid, text, integer, text) to authenticated;
grant execute on function public.super_admin_toggle_user(uuid, boolean) to authenticated;
grant execute on function public.super_admin_delete_tenant(uuid) to authenticated;
grant execute on function public.super_admin_update_settings(boolean, integer, numeric, text, text, text, text, text, text, boolean) to authenticated;
grant execute on function public.submit_payment_proof(numeric, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.get_my_payment_proofs() to authenticated;
grant execute on function public.super_admin_review_payment_proof(uuid, text, integer, numeric, text) to authenticated;

-- 19. Promover automáticamente al dueño de Plaggo MIP (Vego CDP / vegocdp@gmail.com) como Súper Admin
update public.profiles
set is_super_admin = true
where lower(coalesce(email, '')) = 'vegocdp@gmail.com'
   or tenant_id in (
     select id from public.tenants where lower(name) like '%vego%'
   );

-- Respaldo: si aún no quedó nadie marcado como Súper Admin, promover al primer admin registrado
update public.profiles
set is_super_admin = true
where id = (
  select p.id
  from public.profiles p
  where p.role = 'admin'
  order by p.created_at asc
  limit 1
)
and not exists (select 1 from public.profiles where is_super_admin = true);

-- Asegurar acceso vitalicio (sin fecha de expiración) a la empresa del Súper Admin
update public.tenants
set plan_status = 'active',
    plan_name = 'Dueño / Vitalicio',
    subscription_ends_at = null
where id in (select tenant_id from public.profiles where is_super_admin = true);

-- Ajustar cupo estándar (1 admin + 7 técnicos = 8 usuarios) en empresas cliente con el cupo anterior (10)
update public.tenants
set max_admins = 1,
    max_technicians = 7
where max_technicians = 10
  and id not in (select tenant_id from public.profiles where is_super_admin = true);

-- Verificación final (te mostrará quién quedó como Súper Admin)
select
  p.full_name as usuario,
  p.email as correo,
  p.is_super_admin as es_super_admin,
  t.name as empresa,
  t.plan_status as estado,
  t.plan_name as plan
from public.profiles p
join public.tenants t on t.id = p.tenant_id
order by p.is_super_admin desc, p.created_at asc;
