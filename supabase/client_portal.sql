-- ============================================================================
-- Plaggo MIP — Portal de Clientes (Enlace Privado + PIN y Correo + Contraseña)
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% seguro volver a ejecutarlo (idempotente).
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Tabla de accesos al Portal de Clientes (1 configuración por cliente y empresa)
create table if not exists public.client_portals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  client_id text not null,
  client_name text not null default '',
  access_token text not null unique,
  enabled boolean not null default true,
  require_pin boolean not null default false,
  pin_hash text,
  portal_email text,
  password_hash text,
  show_billing boolean not null default false,
  show_trends boolean not null default true,
  last_accessed_at timestamptz,
  access_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, client_id)
);

create index if not exists idx_client_portals_tenant
  on public.client_portals (tenant_id);

create unique index if not exists idx_client_portals_email_unique
  on public.client_portals (lower(portal_email))
  where portal_email is not null and trim(portal_email) <> '';

grant select, insert, update, delete on public.client_portals to authenticated;
alter table public.client_portals enable row level security;

drop policy if exists "client_portals_same_tenant" on public.client_portals;
create policy "client_portals_same_tenant" on public.client_portals
  for all
  using (tenant_id = public.current_tenant_id() or public.is_super_admin())
  with check (tenant_id = public.current_tenant_id() or public.is_super_admin());

-- 1b. Tabla de documentos privados por cliente (Facturas SAT PDF/XML, Contratos, etc.)
create table if not exists public.client_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  client_id text not null,
  category text not null default 'Factura SAT (PDF)',
  title text not null,
  reference_code text not null default '',
  notes text not null default '',
  file_path text not null,
  file_name text not null,
  file_mime text not null default '',
  file_size bigint not null default 0,
  visible_in_portal boolean not null default true,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_client_documents_lookup
  on public.client_documents (tenant_id, client_id, created_at desc);

grant select, insert, update, delete on public.client_documents to authenticated;
alter table public.client_documents enable row level security;

drop policy if exists "client_documents_same_tenant" on public.client_documents;
create policy "client_documents_same_tenant" on public.client_documents
  for all
  using (tenant_id = public.current_tenant_id() or public.is_super_admin())
  with check (tenant_id = public.current_tenant_id() or public.is_super_admin());

-- 1c. Bucket de Storage para descargas directas desde el Portal (sin permiso de listar)
insert into storage.buckets (id, name, public)
values ('plaggo-client-docs', 'plaggo-client-docs', true)
on conflict (id) do nothing;

drop policy if exists "plaggo_client_docs_tenant_read" on storage.objects;
create policy "plaggo_client_docs_tenant_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'plaggo-client-docs'
    and (
      (storage.foldername(name))[1] = public.current_tenant_id()::text
      or public.is_super_admin()
    )
  );

drop policy if exists "plaggo_client_docs_tenant_write" on storage.objects;
create policy "plaggo_client_docs_tenant_write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'plaggo-client-docs'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
  );

drop policy if exists "plaggo_client_docs_tenant_delete" on storage.objects;
create policy "plaggo_client_docs_tenant_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'plaggo-client-docs'
    and (
      (storage.foldername(name))[1] = public.current_tenant_id()::text
      or public.is_super_admin()
    )
  );

-- 2. Función auxiliar privada: arma el paquete de SOLO LECTURA para un cliente
create or replace function public._build_client_portal_payload(p_portal public.client_portals)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant public.tenants%rowtype;
  v_client jsonb;
  v_certs jsonb;
  v_reports jsonb;
  v_wos jsonb;
  v_audit_docs jsonb;
  v_inventory jsonb;
  v_quotes jsonb := '[]'::jsonb;
  v_invoices jsonb := '[]'::jsonb;
  v_company jsonb;
begin
  select * into v_tenant from public.tenants where id = p_portal.tenant_id;
  if not found then
    return '{}'::jsonb;
  end if;

  v_company := jsonb_build_object(
    'name', coalesce(v_tenant.company_config->>'name', v_tenant.name, 'Proveedor MIP'),
    'countryCode', coalesce(v_tenant.company_config->>'countryCode', v_tenant.region_code, 'MX'),
    'taxId', coalesce(v_tenant.company_config->>'taxId', ''),
    'sanitaryLicense', coalesce(v_tenant.company_config->>'sanitaryLicense', ''),
    'sanitaryOfficer', coalesce(v_tenant.company_config->>'sanitaryOfficer', ''),
    'sanitaryOfficerId', coalesce(v_tenant.company_config->>'sanitaryOfficerId', ''),
    'address', coalesce(v_tenant.company_config->>'address', ''),
    'phone', coalesce(v_tenant.company_config->>'phone', ''),
    'email', coalesce(v_tenant.company_config->>'email', ''),
    'logoDataUrl', coalesce(v_tenant.company_config->>'logoDataUrl', ''),
    'sanitaryOfficerSignature', coalesce(v_tenant.company_config->>'sanitaryOfficerSignature', ''),
    'primaryColor', coalesce(v_tenant.company_config->>'primaryColor', ''),
    'accentColor', coalesce(v_tenant.company_config->>'accentColor', '')
  );

  select (r.data - 'portal') into v_client
  from public.tenant_records r
  where r.tenant_id = p_portal.tenant_id
    and r.collection = 'clients'
    and r.id = p_portal.client_id
  limit 1;

  select coalesce(jsonb_agg(r.data order by r.data->>'issuedAt' desc, r.updated_at desc), '[]'::jsonb)
  into v_certs
  from public.tenant_records r
  where r.tenant_id = p_portal.tenant_id
    and r.collection = 'certificates'
    and r.data->>'clientId' = p_portal.client_id;

  select coalesce(jsonb_agg(r.data order by r.data->>'date' desc, r.updated_at desc), '[]'::jsonb)
  into v_reports
  from public.tenant_records r
  where r.tenant_id = p_portal.tenant_id
    and r.collection = 'serviceReports'
    and r.data->>'clientId' = p_portal.client_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.data->>'id',
    'folio', r.data->>'folio',
    'branchId', r.data->>'branchId',
    'scheduledAt', r.data->>'scheduledAt',
    'status', r.data->>'status',
    'serviceType', r.data->>'serviceType',
    'areas', r.data->>'areas',
    'pestTargets', coalesce(r.data->'pestTargets', '[]'::jsonb),
    'reportId', r.data->>'reportId'
  ) order by r.data->>'scheduledAt' desc, r.updated_at desc), '[]'::jsonb)
  into v_wos
  from public.tenant_records r
  where r.tenant_id = p_portal.tenant_id
    and r.collection = 'workOrders'
    and r.data->>'clientId' = p_portal.client_id;

  select coalesce(jsonb_agg(r.data order by r.updated_at desc), '[]'::jsonb)
  into v_audit_docs
  from public.tenant_records r
  where r.tenant_id = p_portal.tenant_id
    and r.collection = 'auditDocuments';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.data->>'id',
    'name', r.data->>'name',
    'brand', r.data->>'brand',
    'activeIngredient', r.data->>'activeIngredient',
    'registryCode', r.data->>'registryCode',
    'unit', r.data->>'unit'
  )), '[]'::jsonb)
  into v_inventory
  from public.tenant_records r
  where r.tenant_id = p_portal.tenant_id
    and r.collection = 'inventory';

  if p_portal.show_billing then
    select coalesce(jsonb_agg(r.data order by r.data->>'date' desc, r.updated_at desc), '[]'::jsonb)
    into v_quotes
    from public.tenant_records r
    where r.tenant_id = p_portal.tenant_id
      and r.collection = 'quotes'
      and r.data->>'clientId' = p_portal.client_id;

    select coalesce(jsonb_agg(r.data order by r.data->>'issueDate' desc, r.updated_at desc), '[]'::jsonb)
    into v_invoices
    from public.tenant_records r
    where r.tenant_id = p_portal.tenant_id
      and r.collection = 'invoices'
      and r.data->>'clientId' = p_portal.client_id;
  end if;

  return jsonb_build_object(
    'portal', jsonb_build_object(
      'clientId', p_portal.client_id,
      'clientName', coalesce(v_client->>'businessName', p_portal.client_name, 'Cliente'),
      'showBilling', p_portal.show_billing,
      'showTrends', p_portal.show_trends,
      'requirePin', p_portal.require_pin,
      'accessCount', p_portal.access_count,
      'lastAccessedAt', p_portal.last_accessed_at
    ),
    'company', v_company,
    'client', coalesce(v_client, jsonb_build_object('id', p_portal.client_id, 'businessName', p_portal.client_name, 'branches', '[]'::jsonb)),
    'certificates', v_certs,
    'serviceReports', v_reports,
    'workOrders', v_wos,
    'auditDocuments', v_audit_docs,
    'clientDocuments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'category', d.category,
        'title', d.title,
        'reference_code', d.reference_code,
        'notes', d.notes,
        'file_path', d.file_path,
        'file_name', d.file_name,
        'file_mime', d.file_mime,
        'file_size', d.file_size,
        'created_at', d.created_at
      ) order by d.created_at desc)
      from public.client_documents d
      where d.tenant_id = p_portal.tenant_id
        and d.client_id = p_portal.client_id
        and d.visible_in_portal = true
    ), '[]'::jsonb),
    'inventory', v_inventory,
    'quotes', v_quotes,
    'invoices', v_invoices
  );
end;
$$;

-- 3. RPC para el proveedor: listar configuración de portales de su empresa
create or replace function public.get_tenant_client_portals()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select jsonb_agg(jsonb_build_object(
        'id', cp.id,
        'client_id', cp.client_id,
        'client_name', cp.client_name,
        'access_token', cp.access_token,
        'enabled', cp.enabled,
        'require_pin', cp.require_pin,
        'has_pin', (cp.pin_hash is not null),
        'portal_email', coalesce(cp.portal_email, ''),
        'has_password', (cp.password_hash is not null),
        'show_billing', cp.show_billing,
        'show_trends', cp.show_trends,
        'last_accessed_at', cp.last_accessed_at,
        'access_count', cp.access_count,
        'updated_at', cp.updated_at
      ))
      from public.client_portals cp
      where cp.tenant_id = public.current_tenant_id()
    ),
    '[]'::jsonb
  );
$$;

-- 4. RPC para el proveedor: crear/actualizar el portal de un cliente
create or replace function public.upsert_client_portal(
  p_client_id text,
  p_client_name text default '',
  p_enabled boolean default true,
  p_require_pin boolean default false,
  p_pin text default '',
  p_clear_pin boolean default false,
  p_portal_email text default '',
  p_password text default '',
  p_clear_password boolean default false,
  p_show_billing boolean default false,
  p_show_trends boolean default true,
  p_regenerate_token boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_existing public.client_portals%rowtype;
  v_clean_email text := nullif(lower(trim(coalesce(p_portal_email, ''))), '');
  v_clean_pin text := nullif(trim(coalesce(p_pin, '')), '');
  v_clean_pass text := nullif(coalesce(p_password, ''), '');
  v_token text;
  v_pin_hash text;
  v_pass_hash text;
  v_saved public.client_portals%rowtype;
begin
  if auth.uid() is null or v_tenant_id is null then
    raise exception 'Debes iniciar sesión como empresa para configurar el portal.';
  end if;

  if not public.is_tenant_access_allowed(v_tenant_id) then
    raise exception 'Tu suscripción no está activa para modificar portales de clientes.';
  end if;

  if p_client_id is null or trim(p_client_id) = '' then
    raise exception 'Cliente inválido.';
  end if;

  select * into v_existing
  from public.client_portals
  where tenant_id = v_tenant_id and client_id = p_client_id;

  if v_clean_email is not null then
    if exists (
      select 1 from public.client_portals
      where lower(portal_email) = v_clean_email
        and not (tenant_id = v_tenant_id and client_id = p_client_id)
    ) then
      raise exception 'Ese correo ya está asignado al portal de otro cliente.';
    end if;
  end if;

  if v_existing.id is null or p_regenerate_token then
    v_token := encode(gen_random_bytes(16), 'hex');
  else
    v_token := v_existing.access_token;
  end if;

  if p_clear_pin then
    v_pin_hash := null;
  elsif v_clean_pin is not null then
    v_pin_hash := crypt(v_clean_pin, gen_salt('bf'));
  else
    v_pin_hash := v_existing.pin_hash;
  end if;

  if p_clear_password then
    v_pass_hash := null;
  elsif v_clean_pass is not null then
    if length(v_clean_pass) < 6 then
      raise exception 'La contraseña del portal debe tener al menos 6 caracteres.';
    end if;
    v_pass_hash := crypt(v_clean_pass, gen_salt('bf'));
  else
    v_pass_hash := v_existing.password_hash;
  end if;

  insert into public.client_portals (
    tenant_id, client_id, client_name, access_token, enabled,
    require_pin, pin_hash, portal_email, password_hash,
    show_billing, show_trends, updated_at
  )
  values (
    v_tenant_id,
    p_client_id,
    coalesce(nullif(trim(p_client_name), ''), 'Cliente'),
    v_token,
    coalesce(p_enabled, true),
    coalesce(p_require_pin, false) and (v_pin_hash is not null),
    v_pin_hash,
    v_clean_email,
    v_pass_hash,
    coalesce(p_show_billing, false),
    coalesce(p_show_trends, true),
    now()
  )
  on conflict (tenant_id, client_id) do update set
    client_name = coalesce(nullif(trim(excluded.client_name), ''), public.client_portals.client_name),
    access_token = excluded.access_token,
    enabled = excluded.enabled,
    require_pin = excluded.require_pin,
    pin_hash = excluded.pin_hash,
    portal_email = excluded.portal_email,
    password_hash = excluded.password_hash,
    show_billing = excluded.show_billing,
    show_trends = excluded.show_trends,
    updated_at = now()
  returning * into v_saved;

  return jsonb_build_object(
    'ok', true,
    'portal', jsonb_build_object(
      'id', v_saved.id,
      'client_id', v_saved.client_id,
      'client_name', v_saved.client_name,
      'access_token', v_saved.access_token,
      'enabled', v_saved.enabled,
      'require_pin', v_saved.require_pin,
      'has_pin', (v_saved.pin_hash is not null),
      'portal_email', coalesce(v_saved.portal_email, ''),
      'has_password', (v_saved.password_hash is not null),
      'show_billing', v_saved.show_billing,
      'show_trends', v_saved.show_trends,
      'last_accessed_at', v_saved.last_accessed_at,
      'access_count', v_saved.access_count,
      'updated_at', v_saved.updated_at
    )
  );
end;
$$;

-- 5. RPC pública (Opción A): acceso por enlace privado (#portal=<token>) + PIN opcional
create or replace function public.get_client_portal_by_token(
  p_token text,
  p_pin text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_portal public.client_portals%rowtype;
  v_tenant_status text;
  v_company_name text;
begin
  if p_token is null or trim(p_token) = '' then
    return jsonb_build_object('ok', false, 'error', 'Enlace de portal inválido.');
  end if;

  select * into v_portal
  from public.client_portals
  where access_token = trim(p_token)
  limit 1;

  if not found or not v_portal.enabled then
    return jsonb_build_object('ok', false, 'error', 'Este enlace fue desactivado o no existe. Contacta a tu proveedor de control de plagas.');
  end if;

  select plan_status, coalesce(company_config->>'name', name)
  into v_tenant_status, v_company_name
  from public.tenants
  where id = v_portal.tenant_id;

  if v_tenant_status = 'suspended' then
    return jsonb_build_object('ok', false, 'error', 'El portal de tu proveedor no está disponible en este momento.');
  end if;

  if v_portal.require_pin and v_portal.pin_hash is not null then
    if coalesce(trim(p_pin), '') = '' then
      return jsonb_build_object(
        'ok', false,
        'requiresPin', true,
        'companyName', coalesce(v_company_name, 'Proveedor MIP'),
        'clientName', coalesce(v_portal.client_name, 'Cliente')
      );
    end if;
    if v_portal.pin_hash <> crypt(trim(p_pin), v_portal.pin_hash) then
      return jsonb_build_object(
        'ok', false,
        'requiresPin', true,
        'error', 'El PIN ingresado no es correcto.',
        'companyName', coalesce(v_company_name, 'Proveedor MIP'),
        'clientName', coalesce(v_portal.client_name, 'Cliente')
      );
    end if;
  end if;

  update public.client_portals
  set last_accessed_at = now(),
      access_count = coalesce(access_count, 0) + 1
  where id = v_portal.id
  returning * into v_portal;

  return jsonb_build_object(
    'ok', true,
    'authMode', 'link',
    'data', public._build_client_portal_payload(v_portal)
  );
end;
$$;

-- 6. RPC pública (Opción B): acceso con correo y contraseña propios desde plaggo.app
create or replace function public.client_portal_login(
  p_email text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_portal public.client_portals%rowtype;
  v_tenant_status text;
begin
  if coalesce(trim(p_email), '') = '' or coalesce(p_password, '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Ingresa tu correo y contraseña de cliente.');
  end if;

  select * into v_portal
  from public.client_portals
  where lower(portal_email) = lower(trim(p_email))
  limit 1;

  if not found or not v_portal.enabled or v_portal.password_hash is null then
    return jsonb_build_object('ok', false, 'error', 'Correo o contraseña incorrectos, o tu acceso no está activado.');
  end if;

  if v_portal.password_hash <> crypt(p_password, v_portal.password_hash) then
    return jsonb_build_object('ok', false, 'error', 'Correo o contraseña incorrectos.');
  end if;

  select plan_status into v_tenant_status from public.tenants where id = v_portal.tenant_id;
  if v_tenant_status = 'suspended' then
    return jsonb_build_object('ok', false, 'error', 'El portal de tu proveedor no está disponible en este momento.');
  end if;

  update public.client_portals
  set last_accessed_at = now(),
      access_count = coalesce(access_count, 0) + 1
  where id = v_portal.id
  returning * into v_portal;

  return jsonb_build_object(
    'ok', true,
    'authMode', 'credentials',
    'data', public._build_client_portal_payload(v_portal)
  );
end;
$$;

-- 6b. RPCs para administrar documentos por cliente (Facturas SAT PDF/XML, Contratos, etc.)
create or replace function public.get_tenant_client_documents(p_client_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'client_id', d.client_id,
        'category', d.category,
        'title', d.title,
        'reference_code', d.reference_code,
        'notes', d.notes,
        'file_path', d.file_path,
        'file_name', d.file_name,
        'file_mime', d.file_mime,
        'file_size', d.file_size,
        'visible_in_portal', d.visible_in_portal,
        'created_at', d.created_at
      ) order by d.created_at desc)
      from public.client_documents d
      where d.tenant_id = public.current_tenant_id()
        and d.client_id = p_client_id
    ),
    '[]'::jsonb
  );
$$;

create or replace function public.add_client_document(
  p_client_id text,
  p_category text default 'Factura SAT (PDF)',
  p_title text default 'Documento',
  p_reference_code text default '',
  p_notes text default '',
  p_file_path text default '',
  p_file_name text default '',
  p_file_mime text default '',
  p_file_size bigint default 0,
  p_visible_in_portal boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_doc public.client_documents%rowtype;
begin
  if auth.uid() is null or v_tenant_id is null then
    raise exception 'Debes iniciar sesión para subir documentos.';
  end if;
  if not public.is_tenant_access_allowed(v_tenant_id) then
    raise exception 'Tu suscripción no está activa para subir documentos.';
  end if;
  if coalesce(trim(p_client_id), '') = '' or coalesce(trim(p_file_path), '') = '' then
    raise exception 'Cliente o archivo inválido.';
  end if;

  insert into public.client_documents (
    tenant_id, client_id, category, title, reference_code, notes,
    file_path, file_name, file_mime, file_size, visible_in_portal, uploaded_by
  )
  values (
    v_tenant_id,
    trim(p_client_id),
    coalesce(nullif(trim(p_category), ''), 'Otro Documento'),
    coalesce(nullif(trim(p_title), ''), p_file_name, 'Documento'),
    coalesce(trim(p_reference_code), ''),
    coalesce(trim(p_notes), ''),
    trim(p_file_path),
    coalesce(nullif(trim(p_file_name), ''), 'archivo'),
    coalesce(trim(p_file_mime), ''),
    greatest(0, coalesce(p_file_size, 0)),
    coalesce(p_visible_in_portal, true),
    auth.uid()
  )
  returning * into v_doc;

  return jsonb_build_object('ok', true, 'document', to_jsonb(v_doc));
end;
$$;

create or replace function public.toggle_client_document_visibility(
  p_doc_id uuid,
  p_visible boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.current_tenant_id() is null then
    raise exception 'No autenticado.';
  end if;
  update public.client_documents
  set visible_in_portal = coalesce(p_visible, true)
  where id = p_doc_id
    and tenant_id = public.current_tenant_id();
  return jsonb_build_object('ok', true, 'id', p_doc_id, 'visible_in_portal', coalesce(p_visible, true));
end;
$$;

create or replace function public.delete_client_document(p_doc_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_file_path text;
begin
  if auth.uid() is null or public.current_tenant_id() is null then
    raise exception 'No autenticado.';
  end if;
  delete from public.client_documents
  where id = p_doc_id
    and tenant_id = public.current_tenant_id()
  returning file_path into v_file_path;

  return jsonb_build_object('ok', true, 'file_path', coalesce(v_file_path, ''));
end;
$$;

-- 7. Permisos de ejecución (la función interna _build_client_portal_payload NO se expone)
revoke all on function public._build_client_portal_payload(public.client_portals) from public, anon, authenticated;
grant execute on function public.get_tenant_client_portals() to authenticated;
grant execute on function public.upsert_client_portal(text, text, boolean, boolean, text, boolean, text, text, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.get_client_portal_by_token(text, text) to anon, authenticated;
grant execute on function public.client_portal_login(text, text) to anon, authenticated;
grant execute on function public.get_tenant_client_documents(text) to authenticated;
grant execute on function public.add_client_document(text, text, text, text, text, text, text, text, bigint, boolean) to authenticated;
grant execute on function public.toggle_client_document_visibility(uuid, boolean) to authenticated;
grant execute on function public.delete_client_document(uuid) to authenticated;

-- Verificación rápida
select
  'client_portals y client_documents listos' as estado,
  (select count(*) from public.client_portals) as portales_creados,
  (select count(*) from public.client_documents) as documentos_clientes;
