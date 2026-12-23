-- ============================================================================
-- Plaggo MIP — Aprobación en Línea de Cotizaciones (#quote=<TOKEN>)
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% seguro volver a ejecutarlo (idempotente).
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Tabla de enlaces públicos de cotización (1 enlace único por cotización)
create table if not exists public.quote_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  quote_id text not null,
  token text not null unique,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  approved_by_name text not null default '',
  client_notes text not null default '',
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, quote_id)
);

create index if not exists idx_quote_approvals_tenant
  on public.quote_approvals (tenant_id, quote_id);

grant select, insert, update, delete on public.quote_approvals to authenticated;
alter table public.quote_approvals enable row level security;

-- Privacidad estricta: SOLO la empresa dueña puede administrar sus enlaces de cotización
drop policy if exists "quote_approvals_same_tenant" on public.quote_approvals;
create policy "quote_approvals_same_tenant" on public.quote_approvals
  for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

-- 2. RPC Proveedor: crear u obtener enlace único de aprobación para una cotización
create or replace function public.create_or_get_quote_link(p_quote_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_row public.quote_approvals%rowtype;
begin
  if auth.uid() is null or v_tenant_id is null then
    raise exception 'Debes iniciar sesión para generar el enlace de cotización.';
  end if;
  if not public.is_tenant_access_allowed(v_tenant_id) then
    raise exception 'Tu suscripción no está activa para generar enlaces.';
  end if;
  if coalesce(trim(p_quote_id), '') = '' then
    raise exception 'Cotización inválida.';
  end if;

  select * into v_row
  from public.quote_approvals
  where tenant_id = v_tenant_id and quote_id = trim(p_quote_id)
  limit 1;

  if not found then
    insert into public.quote_approvals (tenant_id, quote_id, token, status)
    values (v_tenant_id, trim(p_quote_id), replace(gen_random_uuid()::text, '-', ''), 'pending')
    returning * into v_row;
  end if;

  return jsonb_build_object(
    'ok', true,
    'token', v_row.token,
    'status', v_row.status,
    'approved_by_name', v_row.approved_by_name,
    'client_notes', v_row.client_notes,
    'responded_at', v_row.responded_at
  );
end;
$$;

-- 3. RPC Pública: ver una cotización específica mediante su token único
create or replace function public.get_public_quote_by_token(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_qa public.quote_approvals%rowtype;
  v_tenant public.tenants%rowtype;
  v_quote jsonb;
  v_client jsonb;
  v_branch jsonb;
  v_company jsonb;
begin
  if coalesce(trim(p_token), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Enlace de cotización inválido.');
  end if;

  select * into v_qa
  from public.quote_approvals
  where token = trim(p_token)
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Este enlace de cotización no existe o ya no está disponible.');
  end if;

  select * into v_tenant from public.tenants where id = v_qa.tenant_id;
  if not found or v_tenant.plan_status = 'suspended' then
    return jsonb_build_object('ok', false, 'error', 'La cotización no está disponible en este momento.');
  end if;

  select r.data into v_quote
  from public.tenant_records r
  where r.tenant_id = v_qa.tenant_id
    and r.collection = 'quotes'
    and r.id = v_qa.quote_id
  limit 1;

  if v_quote is null then
    return jsonb_build_object('ok', false, 'error', 'Esta cotización fue eliminada o actualizada. Contacta a tu proveedor.');
  end if;

  select jsonb_build_object(
    'businessName', coalesce(r.data->>'businessName', 'Cliente'),
    'contactName', coalesce(r.data->>'contactName', ''),
    'taxId', coalesce(r.data->>'taxId', ''),
    'address', coalesce(r.data->>'address', ''),
    'email', coalesce(r.data->>'email', '')
  ) into v_client
  from public.tenant_records r
  where r.tenant_id = v_qa.tenant_id
    and r.collection = 'clients'
    and r.id = (v_quote->>'clientId')
  limit 1;

  select elem into v_branch
  from public.tenant_records r,
       jsonb_array_elements(coalesce(r.data->'branches', '[]'::jsonb)) elem
  where r.tenant_id = v_qa.tenant_id
    and r.collection = 'clients'
    and r.id = (v_quote->>'clientId')
    and elem->>'id' = (v_quote->>'branchId')
  limit 1;

  v_company := jsonb_build_object(
    'name', coalesce(v_tenant.company_config->>'name', v_tenant.name, 'Proveedor MIP'),
    'countryCode', coalesce(v_tenant.company_config->>'countryCode', v_tenant.region_code, 'MX'),
    'taxId', coalesce(v_tenant.company_config->>'taxId', ''),
    'sanitaryLicense', coalesce(v_tenant.company_config->>'sanitaryLicense', ''),
    'sanitaryOfficer', coalesce(v_tenant.company_config->>'sanitaryOfficer', ''),
    'address', coalesce(v_tenant.company_config->>'address', ''),
    'phone', coalesce(v_tenant.company_config->>'phone', ''),
    'email', coalesce(v_tenant.company_config->>'email', ''),
    'logoDataUrl', coalesce(v_tenant.company_config->>'logoDataUrl', ''),
    'primaryColor', coalesce(v_tenant.company_config->>'primaryColor', ''),
    'accentColor', coalesce(v_tenant.company_config->>'accentColor', '')
  );

  return jsonb_build_object(
    'ok', true,
    'approval', jsonb_build_object(
      'token', v_qa.token,
      'status', v_qa.status,
      'approved_by_name', v_qa.approved_by_name,
      'client_notes', v_qa.client_notes,
      'responded_at', v_qa.responded_at
    ),
    'company', v_company,
    'client', coalesce(v_client, jsonb_build_object('businessName', 'Cliente')),
    'branch', coalesce(v_branch, '{}'::jsonb),
    'quote', v_quote
  );
end;
$$;

-- 4. RPC Pública: el cliente aprueba o solicita cambios/rechaza la cotización en línea
create or replace function public.respond_public_quote(
  p_token text,
  p_decision text,
  p_signer_name text default '',
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qa public.quote_approvals%rowtype;
  v_tenant public.tenants%rowtype;
  v_quote jsonb;
  v_next_status text;
  v_now text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  v_clean_name text := trim(coalesce(p_signer_name, ''));
  v_clean_notes text := trim(coalesce(p_notes, ''));
  v_client_name text := 'Cliente';
begin
  if p_decision not in ('approved', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'Decisión inválida.');
  end if;

  if p_decision = 'approved' and v_clean_name = '' then
    return jsonb_build_object('ok', false, 'error', 'Escribe tu nombre completo para aprobar la cotización.');
  end if;

  select * into v_qa
  from public.quote_approvals
  where token = trim(coalesce(p_token, ''))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Enlace de cotización no encontrado.');
  end if;

  select * into v_tenant from public.tenants where id = v_qa.tenant_id;
  select r.data into v_quote
  from public.tenant_records r
  where r.tenant_id = v_qa.tenant_id
    and r.collection = 'quotes'
    and r.id = v_qa.quote_id
  limit 1;

  if v_quote is null then
    return jsonb_build_object('ok', false, 'error', 'Cotización no encontrada.');
  end if;

  select coalesce(r.data->>'businessName', 'Cliente') into v_client_name
  from public.tenant_records r
  where r.tenant_id = v_qa.tenant_id
    and r.collection = 'clients'
    and r.id = (v_quote->>'clientId')
  limit 1;

  if coalesce(v_quote->>'status', '') in ('OT generada', 'Convertida') then
    return jsonb_build_object('ok', false, 'error', 'Esta cotización ya fue convertida en Orden de Trabajo.');
  end if;

  v_next_status := case when p_decision = 'approved' then 'Aprobada' else 'Rechazada' end;

  update public.quote_approvals
  set status = p_decision,
      approved_by_name = v_clean_name,
      client_notes = v_clean_notes,
      responded_at = now()
  where id = v_qa.id;

  -- Actualizar automáticamente el estatus de la cotización en el panel del proveedor
  v_quote := v_quote || jsonb_build_object(
    'status', v_next_status,
    'approvedOnline', (p_decision = 'approved'),
    'approvedByName', v_clean_name,
    'clientApprovalNotes', v_clean_notes,
    'approvedAt', case when p_decision = 'approved' then to_jsonb(v_now) else coalesce(v_quote->'approvedAt', 'null'::jsonb) end,
    'rejectedAt', case when p_decision = 'rejected' then to_jsonb(v_now) else coalesce(v_quote->'rejectedAt', 'null'::jsonb) end
  );

  update public.tenant_records
  set data = v_quote,
      updated_at = now()
  where tenant_id = v_qa.tenant_id
    and collection = 'quotes'
    and id = v_qa.quote_id;

  return jsonb_build_object(
    'ok', true,
    'decision', p_decision,
    'status', v_next_status,
    'quoteFolio', coalesce(v_quote->>'folio', v_qa.quote_id),
    'clientName', v_client_name,
    'companyName', coalesce(v_tenant.company_config->>'name', v_tenant.name, 'Proveedor MIP'),
    'companyEmail', coalesce(v_tenant.company_config->>'email', ''),
    'respondedAt', v_now
  );
end;
$$;

grant execute on function public.create_or_get_quote_link(text) to authenticated;
grant execute on function public.get_public_quote_by_token(text) to anon, authenticated;
grant execute on function public.respond_public_quote(text, text, text, text) to anon, authenticated;

-- Verificación rápida
select 'quote_approvals listo' as estado, count(*) as enlaces_creados from public.quote_approvals;
