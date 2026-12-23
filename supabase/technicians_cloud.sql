-- ============================================================================
-- Plaggo MIP — Acceso Real en la Nube para los 7 Técnicos (Celular / Tablet / PC)
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% seguro volver a ejecutarlo (idempotente).
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Tabla de técnicos por empresa (con PIN/contraseña cifrado y sesión revocable)
create table if not exists public.tenant_technicians (
  id text not null,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  phone text not null default '',
  phone_digits text not null default '',
  email text not null default '',
  zone text not null default 'General',
  license_code text not null default '',
  status text not null default 'Activo' check (status in ('Activo', 'Inactivo')),
  signature_data_url text not null default '',
  pin_hash text,
  session_token text,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);

create index if not exists idx_tenant_technicians_tenant
  on public.tenant_technicians (tenant_id, status);

create unique index if not exists idx_tenant_tech_session_token
  on public.tenant_technicians (session_token)
  where session_token is not null;

create unique index if not exists idx_tenant_tech_active_email
  on public.tenant_technicians (lower(email))
  where status = 'Activo' and email is not null and trim(email) <> '';

grant select, insert, update, delete on public.tenant_technicians to authenticated;
alter table public.tenant_technicians enable row level security;

-- Privacidad estricta: SOLO la empresa dueña puede administrar sus técnicos
drop policy if exists "tenant_technicians_same_tenant" on public.tenant_technicians;
create policy "tenant_technicians_same_tenant" on public.tenant_technicians
  for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

-- 2. Función auxiliar privada: arma el paquete operativo para el técnico (sin finanzas)
create or replace function public._build_technician_payload(p_tech public.tenant_technicians)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_tenant public.tenants%rowtype;
  v_records jsonb;
  v_techs jsonb;
begin
  select * into v_tenant from public.tenants where id = p_tech.tenant_id;
  if not found then
    return '{}'::jsonb;
  end if;

  -- Solo colecciones necesarias para trabajo en campo (SIN quotes, invoices ni auditDocuments)
  select jsonb_build_object(
    'clients', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'clients'), '[]'::jsonb),
    'workOrders', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'workOrders'), '[]'::jsonb),
    'serviceReports', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'serviceReports'), '[]'::jsonb),
    'certificates', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'certificates'), '[]'::jsonb),
    'inventory', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'inventory'), '[]'::jsonb),
    'inventoryMovements', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'inventoryMovements'), '[]'::jsonb),
    'serviceCatalog', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'serviceCatalog'), '[]'::jsonb),
    'labCatalogCustom', coalesce((select jsonb_agg(r.data) from public.tenant_records r where r.tenant_id = p_tech.tenant_id and r.collection = 'labCatalogCustom'), '[]'::jsonb)
  ) into v_records;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'phone', t.phone,
    'email', t.email,
    'zone', t.zone,
    'licenseCode', t.license_code,
    'status', t.status,
    'signatureDataUrl', case when t.id = p_tech.id then t.signature_data_url else '' end
  ) order by t.created_at asc), '[]'::jsonb)
  into v_techs
  from public.tenant_technicians t
  where t.tenant_id = p_tech.tenant_id;

  return jsonb_build_object(
    'tech', jsonb_build_object(
      'id', p_tech.id,
      'name', p_tech.name,
      'phone', p_tech.phone,
      'email', p_tech.email,
      'zone', p_tech.zone,
      'licenseCode', p_tech.license_code,
      'status', p_tech.status,
      'signatureDataUrl', p_tech.signature_data_url
    ),
    'technicians', v_techs,
    'tenantRow', jsonb_build_object(
      'id', v_tenant.id,
      'name', v_tenant.name,
      'region_code', v_tenant.region_code,
      'company_config', v_tenant.company_config,
      'plan_status', v_tenant.plan_status,
      'plan_name', v_tenant.plan_name,
      'trial_ends_at', v_tenant.trial_ends_at,
      'subscription_ends_at', v_tenant.subscription_ends_at,
      'max_technicians', coalesce(v_tenant.max_technicians, 7),
      'suspended_reason', coalesce(v_tenant.suspended_reason, '')
    ),
    'records', v_records
  );
end;
$$;

-- 3. Función auxiliar privada: verifica si la empresa del técnico tiene acceso vigente
create or replace function public._is_tenant_subscription_live(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and not coalesce((select maintenance_mode from public.platform_settings where id = 1), false)
      and (
        (t.plan_status = 'active' and (t.subscription_ends_at is null or t.subscription_ends_at > now()))
        or (t.plan_status = 'trial' and t.trial_ends_at > now())
      )
  );
$$;

-- 4. RPC Admin: listar técnicos de su empresa (sin hashes ni tokens)
create or replace function public.get_tenant_technicians()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(
    (
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'phone', t.phone,
        'email', t.email,
        'zone', t.zone,
        'licenseCode', t.license_code,
        'status', t.status,
        'signatureDataUrl', t.signature_data_url,
        'hasPin', (t.pin_hash is not null),
        'lastLoginAt', t.last_login_at,
        'createdAt', t.created_at
      ) order by t.created_at asc)
      from public.tenant_technicians t
      where t.tenant_id = public.current_tenant_id()
    ),
    '[]'::jsonb
  );
$$;

-- 5. RPC Admin: crear o actualizar técnico (respeta cupo máximo de técnicos, por defecto 7)
create or replace function public.upsert_tenant_technician(
  p_id text,
  p_name text,
  p_phone text default '',
  p_email text default '',
  p_zone text default 'General',
  p_license_code text default '',
  p_status text default 'Activo',
  p_pin text default '',
  p_signature_data_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_existing public.tenant_technicians%rowtype;
  v_clean_id text := coalesce(nullif(trim(p_id), ''), 'tech-' || encode(gen_random_bytes(6), 'hex'));
  v_clean_phone text := trim(coalesce(p_phone, ''));
  v_phone_digits text := regexp_replace(v_clean_phone, '\D', '', 'g');
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_status text := case when p_status = 'Inactivo' then 'Inactivo' else 'Activo' end;
  v_clean_pin text := nullif(trim(coalesce(p_pin, '')), '');
  v_max_techs integer := 7;
  v_active_count integer := 0;
  v_pin_hash text;
  v_session_token text;
  v_sig text;
  v_saved public.tenant_technicians%rowtype;
begin
  if auth.uid() is null or v_tenant_id is null then
    raise exception 'Debes iniciar sesión como Administrador para gestionar técnicos.';
  end if;
  if not public.is_tenant_access_allowed(v_tenant_id) then
    raise exception 'Tu suscripción no está activa para gestionar técnicos.';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'El nombre del técnico es obligatorio.';
  end if;
  if v_phone_digits = '' and v_clean_email = '' then
    raise exception 'Ingresa al menos un teléfono/WhatsApp o un correo para el acceso del técnico.';
  end if;

  select * into v_existing
  from public.tenant_technicians
  where tenant_id = v_tenant_id and id = v_clean_id;

  select coalesce(max_technicians, 7) into v_max_techs
  from public.tenants where id = v_tenant_id;

  -- Validar cupo máximo al crear o reactivar un técnico
  if v_clean_status = 'Activo' and (v_existing.id is null or v_existing.status <> 'Activo') then
    select count(*) into v_active_count
    from public.tenant_technicians
    where tenant_id = v_tenant_id and status = 'Activo';

    if v_active_count >= v_max_techs then
      raise exception 'SEAT_LIMIT_REACHED: Ya alcanzaste el máximo de % técnicos activos incluidos en tu plan.', v_max_techs;
    end if;
  end if;

  -- Validar teléfono único entre técnicos activos (últimos 10 dígitos si aplica)
  if v_clean_status = 'Activo' and length(v_phone_digits) >= 7 then
    if exists (
      select 1 from public.tenant_technicians t
      where t.status = 'Activo'
        and t.phone_digits <> ''
        and (
          t.phone_digits = v_phone_digits
          or (length(t.phone_digits) >= 10 and length(v_phone_digits) >= 10 and right(t.phone_digits, 10) = right(v_phone_digits, 10))
        )
        and not (t.tenant_id = v_tenant_id and t.id = v_clean_id)
    ) then
      raise exception 'Ese teléfono/WhatsApp ya está registrado para otro técnico activo.';
    end if;
  end if;

  -- Validar correo único entre técnicos activos
  if v_clean_status = 'Activo' and v_clean_email <> '' then
    if exists (
      select 1 from public.tenant_technicians t
      where t.status = 'Activo'
        and lower(t.email) = v_clean_email
        and not (t.tenant_id = v_tenant_id and t.id = v_clean_id)
    ) then
      raise exception 'Ese correo ya está asignado a otro técnico activo.';
    end if;
  end if;

  if v_clean_pin is not null then
    if length(v_clean_pin) < 4 then
      raise exception 'El PIN o contraseña del técnico debe tener al menos 4 caracteres.';
    end if;
    v_pin_hash := crypt(v_clean_pin, gen_salt('bf'));
    -- Al cambiar PIN se cierra cualquier sesión anterior del técnico por seguridad
    v_session_token := null;
  else
    v_pin_hash := v_existing.pin_hash;
    v_session_token := case when v_clean_status = 'Activo' then v_existing.session_token else null end;
  end if;

  if p_signature_data_url is not null then
    v_sig := p_signature_data_url;
  else
    v_sig := coalesce(v_existing.signature_data_url, '');
  end if;

  insert into public.tenant_technicians (
    id, tenant_id, name, phone, phone_digits, email, zone, license_code,
    status, signature_data_url, pin_hash, session_token, updated_at
  )
  values (
    v_clean_id, v_tenant_id, trim(p_name), v_clean_phone, v_phone_digits,
    v_clean_email, coalesce(nullif(trim(p_zone), ''), 'General'),
    coalesce(trim(p_license_code), ''), v_clean_status, v_sig,
    v_pin_hash, v_session_token, now()
  )
  on conflict (tenant_id, id) do update set
    name = excluded.name,
    phone = excluded.phone,
    phone_digits = excluded.phone_digits,
    email = excluded.email,
    zone = excluded.zone,
    license_code = excluded.license_code,
    status = excluded.status,
    signature_data_url = excluded.signature_data_url,
    pin_hash = excluded.pin_hash,
    session_token = excluded.session_token,
    updated_at = now()
  returning * into v_saved;

  return jsonb_build_object(
    'ok', true,
    'technician', jsonb_build_object(
      'id', v_saved.id,
      'name', v_saved.name,
      'phone', v_saved.phone,
      'email', v_saved.email,
      'zone', v_saved.zone,
      'licenseCode', v_saved.license_code,
      'status', v_saved.status,
      'signatureDataUrl', v_saved.signature_data_url,
      'hasPin', (v_saved.pin_hash is not null),
      'lastLoginAt', v_saved.last_login_at
    )
  );
end;
$$;

-- 6. RPC Admin: eliminar técnico
create or replace function public.delete_tenant_technician(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if auth.uid() is null or public.current_tenant_id() is null then
    raise exception 'No autenticado.';
  end if;
  delete from public.tenant_technicians
  where tenant_id = public.current_tenant_id() and id = p_id;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

-- 7. RPC Pública: inicio de sesión real en la nube para técnicos (Teléfono o Correo + PIN)
create or replace function public.technician_cloud_login(
  p_identifier text,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_raw text := trim(coalesce(p_identifier, ''));
  v_digits text := regexp_replace(v_raw, '\D', '', 'g');
  v_is_email boolean := position('@' in v_raw) > 0;
  v_tech public.tenant_technicians%rowtype;
  v_token text;
begin
  if v_raw = '' or coalesce(trim(p_pin), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Ingresa tu teléfono/correo y tu PIN de acceso.');
  end if;

  if v_is_email then
    select * into v_tech
    from public.tenant_technicians
    where lower(email) = lower(v_raw)
    order by (status = 'Activo') desc, updated_at desc
    limit 1;
  else
    select * into v_tech
    from public.tenant_technicians
    where v_digits <> '' and phone_digits <> ''
      and (
        phone_digits = v_digits
        or (length(phone_digits) >= 10 and length(v_digits) >= 10 and right(phone_digits, 10) = right(v_digits, 10))
      )
    order by (status = 'Activo') desc, updated_at desc
    limit 1;
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Técnico no encontrado. Verifica tu teléfono o correo con tu administrador.');
  end if;

  if v_tech.status <> 'Activo' then
    return jsonb_build_object('ok', false, 'error', 'Tu acceso de técnico está dado de baja. Contacta a tu administrador.');
  end if;

  if v_tech.pin_hash is null or v_tech.pin_hash <> crypt(trim(p_pin), v_tech.pin_hash) then
    return jsonb_build_object('ok', false, 'error', 'PIN o contraseña incorrectos.');
  end if;

  if not public._is_tenant_subscription_live(v_tech.tenant_id) then
    return jsonb_build_object('ok', false, 'error', 'La suscripción de tu empresa no está activa en este momento. Avisa a tu administrador.');
  end if;

  v_token := coalesce(v_tech.session_token, encode(gen_random_bytes(24), 'hex'));

  update public.tenant_technicians
  set session_token = v_token,
      last_login_at = now()
  where tenant_id = v_tech.tenant_id and id = v_tech.id
  returning * into v_tech;

  return jsonb_build_object(
    'ok', true,
    'sessionToken', v_token,
    'payload', public._build_technician_payload(v_tech)
  );
end;
$$;

-- 8. RPC Pública: recargar datos en vivo para la sesión del técnico
create or replace function public.technician_cloud_refresh(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_tech public.tenant_technicians%rowtype;
begin
  if coalesce(trim(p_session_token), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Sesión inválida.');
  end if;

  select * into v_tech
  from public.tenant_technicians
  where session_token = trim(p_session_token)
  limit 1;

  if not found or v_tech.status <> 'Activo' then
    return jsonb_build_object('ok', false, 'expired', true, 'error', 'Tu sesión de técnico fue cerrada o dada de baja.');
  end if;

  if not public._is_tenant_subscription_live(v_tech.tenant_id) then
    return jsonb_build_object('ok', false, 'expired', true, 'error', 'La suscripción de tu empresa no está activa en este momento.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'payload', public._build_technician_payload(v_tech)
  );
end;
$$;

-- 9. RPC Pública: sincronizar reportes, órdenes, certificados e inventario hechos en campo por el técnico
create or replace function public.technician_cloud_sync(
  p_session_token text,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_tech public.tenant_technicians%rowtype;
  v_row jsonb;
  v_col text;
  v_id text;
  v_data jsonb;
  v_count integer := 0;
begin
  if coalesce(trim(p_session_token), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Sesión inválida.');
  end if;

  select * into v_tech
  from public.tenant_technicians
  where session_token = trim(p_session_token)
  limit 1;

  if not found or v_tech.status <> 'Activo' then
    return jsonb_build_object('ok', false, 'expired', true, 'error', 'Tu usuario de técnico fue dado de baja o se cambió el PIN.');
  end if;

  if not public._is_tenant_subscription_live(v_tech.tenant_id) then
    return jsonb_build_object('ok', false, 'expired', true, 'error', 'La suscripción de tu empresa no está activa.');
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('ok', true, 'count', 0);
  end if;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_col := v_row->>'collection';
    v_id := v_row->>'id';
    v_data := v_row->'data';

    -- Solo colecciones operativas de campo permitidas
    if v_id is not null and v_col in ('workOrders', 'serviceReports', 'certificates', 'inventory', 'inventoryMovements', 'clients') then
      insert into public.tenant_records (id, tenant_id, collection, data, updated_at)
      values (v_id, v_tech.tenant_id, v_col, coalesce(v_data, '{}'::jsonb), now())
      on conflict (tenant_id, collection, id) do update set
        data = excluded.data,
        updated_at = now();
      v_count := v_count + 1;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;

-- 10. Permisos de ejecución (las funciones internas NO se exponen)
revoke all on function public._build_technician_payload(public.tenant_technicians) from public, anon, authenticated;
revoke all on function public._is_tenant_subscription_live(uuid) from public, anon, authenticated;
grant execute on function public.get_tenant_technicians() to authenticated;
grant execute on function public.upsert_tenant_technician(text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.delete_tenant_technician(text) to authenticated;
grant execute on function public.technician_cloud_login(text, text) to anon, authenticated;
grant execute on function public.technician_cloud_refresh(text) to anon, authenticated;
grant execute on function public.technician_cloud_sync(text, jsonb) to anon, authenticated;

-- Verificación rápida
select 'tenant_technicians listo' as estado, count(*) as tecnicos_en_nube from public.tenant_technicians;
