-- ============================================================================
-- Plaggo MIP — Recordatorios Automáticos 24 h Antes y Confirmación de Servicio
-- Enlace público: https://plaggo.app/#confirm=<TOKEN>
--
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% idempotente (seguro volver a ejecutarlo).
-- ============================================================================

create table if not exists public.service_confirmations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  work_order_id text not null,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'reschedule')),
  confirmed_by_name text not null default '',
  client_notes text not null default '',
  responded_at timestamptz,
  reminder_email_sent_at timestamptz,
  reminder_email_to text not null default '',
  created_at timestamptz not null default now(),
  unique (tenant_id, work_order_id)
);

create index if not exists idx_service_confirmations_tenant
  on public.service_confirmations (tenant_id, work_order_id);

create index if not exists idx_service_confirmations_token
  on public.service_confirmations (token);

alter table public.service_confirmations enable row level security;

drop policy if exists "service_confirmations_same_tenant" on public.service_confirmations;
create policy "service_confirmations_same_tenant"
  on public.service_confirmations
  for all
  to authenticated
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

grant select, insert, update, delete on public.service_confirmations to authenticated;

-- 1. RPC Proveedor: crear u obtener enlace único de confirmación para una OT
create or replace function public.create_or_get_service_confirmation_link(p_work_order_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tid uuid := public.current_tenant_id();
  v_row public.service_confirmations%rowtype;
begin
  if auth.uid() is null or v_tid is null then
    return jsonb_build_object('ok', false, 'error', 'Debes iniciar sesión.');
  end if;

  if coalesce(trim(p_work_order_id), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Orden de trabajo inválida.');
  end if;

  select * into v_row
  from public.service_confirmations
  where tenant_id = v_tid and work_order_id = trim(p_work_order_id)
  limit 1;

  if not found then
    insert into public.service_confirmations (tenant_id, work_order_id, token, status)
    values (v_tid, trim(p_work_order_id), replace(gen_random_uuid()::text, '-', ''), 'pending')
    returning * into v_row;
  end if;

  return jsonb_build_object(
    'ok', true,
    'token', v_row.token,
    'status', v_row.status,
    'confirmed_by_name', v_row.confirmed_by_name,
    'client_notes', v_row.client_notes,
    'responded_at', v_row.responded_at,
    'reminder_email_sent_at', v_row.reminder_email_sent_at
  );
end;
$$;

-- 2. RPC Pública: leer resumen de la OT asociada al token (solo datos públicos de la cita)
create or replace function public.get_public_service_confirmation(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_sc public.service_confirmations%rowtype;
  v_tenant public.tenants%rowtype;
  v_wo jsonb;
  v_client jsonb;
  v_branch jsonb;
  v_company jsonb;
  v_tech_name text := '';
begin
  if coalesce(trim(p_token), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Enlace de confirmación inválido.');
  end if;

  select * into v_sc
  from public.service_confirmations
  where token = trim(p_token)
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Este enlace de confirmación no existe o ya no está disponible.');
  end if;

  select * into v_tenant from public.tenants where id = v_sc.tenant_id;
  v_company := coalesce(v_tenant.company_config, '{}'::jsonb);

  select data into v_wo
  from public.tenant_records
  where tenant_id = v_sc.tenant_id
    and collection = 'workOrders'
    and id = v_sc.work_order_id
  limit 1;

  if v_wo is null then
    return jsonb_build_object('ok', false, 'error', 'La orden de trabajo ya no está disponible.');
  end if;

  select data into v_client
  from public.tenant_records
  where tenant_id = v_sc.tenant_id
    and collection = 'clients'
    and id = (v_wo ->> 'clientId')
  limit 1;

  if v_client is not null and coalesce(v_wo ->> 'branchId', '') <> '' then
    select elem into v_branch
    from jsonb_array_elements(coalesce(v_client -> 'branches', '[]'::jsonb)) elem
    where (elem ->> 'id') = (v_wo ->> 'branchId')
    limit 1;
  end if;

  v_tech_name := coalesce(nullif(v_wo ->> 'technicianName', ''), '');
  if v_tech_name = '' and coalesce(v_wo ->> 'technicianId', '') <> '' then
    select t.full_name into v_tech_name
    from public.tenant_technicians t
    where t.tenant_id = v_sc.tenant_id
      and t.id::text = (v_wo ->> 'technicianId')
    limit 1;
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', v_sc.status,
    'confirmedByName', v_sc.confirmed_by_name,
    'clientNotes', v_sc.client_notes,
    'respondedAt', v_sc.responded_at,
    'company', jsonb_build_object(
      'name', coalesce(nullif(v_company ->> 'name', ''), v_tenant.name, 'Empresa MIP'),
      'phone', coalesce(v_company ->> 'phone', ''),
      'email', coalesce(v_company ->> 'email', ''),
      'logoDataUrl', coalesce(v_company ->> 'logoDataUrl', ''),
      'primaryColor', coalesce(v_company -> 'branding' ->> 'primaryColor', '#0a14a8')
    ),
    'order', jsonb_build_object(
      'folio', coalesce(v_wo ->> 'folio', 'OT'),
      'serviceType', coalesce(v_wo ->> 'serviceType', 'Servicio de Control de Plagas'),
      'scheduledDate', coalesce(nullif(v_wo ->> 'scheduledDate', ''), left(coalesce(v_wo ->> 'scheduledAt', ''), 10)),
      'scheduledTime', coalesce(
        nullif(v_wo ->> 'scheduledTime', ''),
        case when coalesce(v_wo ->> 'scheduledAt', '') like '%T%' then substring(v_wo ->> 'scheduledAt' from 12 for 5) else '' end
      ),
      'technicianName', coalesce(v_tech_name, ''),
      'clientName', coalesce(v_client ->> 'businessName', 'Cliente'),
      'branchName', coalesce(v_branch ->> 'name', ''),
      'branchAddress', coalesce(v_branch ->> 'address', '')
    )
  );
end;
$$;

-- 3. RPC Pública: el cliente confirma o solicita cambio de horario
create or replace function public.respond_public_service_confirmation(
  p_token text,
  p_decision text,
  p_name text default '',
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sc public.service_confirmations%rowtype;
  v_clean_decision text := lower(trim(coalesce(p_decision, '')));
  v_clean_name text := trim(coalesce(p_name, ''));
  v_clean_notes text := trim(coalesce(p_notes, ''));
  v_now timestamptz := now();
  v_wo_label text;
begin
  if v_clean_decision not in ('confirmed', 'reschedule') then
    return jsonb_build_object('ok', false, 'error', 'Decisión inválida.');
  end if;

  select * into v_sc
  from public.service_confirmations
  where token = trim(coalesce(p_token, ''))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Enlace de confirmación inválido.');
  end if;

  update public.service_confirmations
  set status = v_clean_decision,
      confirmed_by_name = case when v_clean_name <> '' then v_clean_name else confirmed_by_name end,
      client_notes = v_clean_notes,
      responded_at = v_now
  where id = v_sc.id
  returning * into v_sc;

  v_wo_label := case when v_clean_decision = 'confirmed' then 'Confirmado' else 'Reprogramar' end;

  update public.tenant_records
  set data = data || jsonb_build_object(
        'clientConfirmStatus', v_wo_label,
        'clientConfirmedAt', v_now,
        'clientConfirmedByName', v_sc.confirmed_by_name,
        'clientConfirmNotes', v_sc.client_notes
      ),
      updated_at = v_now
  where tenant_id = v_sc.tenant_id
    and collection = 'workOrders'
    and id = v_sc.work_order_id;

  return jsonb_build_object(
    'ok', true,
    'status', v_sc.status,
    'clientConfirmStatus', v_wo_label,
    'respondedAt', v_now
  );
end;
$$;

grant execute on function public.create_or_get_service_confirmation_link(text) to authenticated;
grant execute on function public.get_public_service_confirmation(text) to anon, authenticated;
grant execute on function public.respond_public_service_confirmation(text, text, text, text) to anon, authenticated;

select 'service_confirmations_listo' as resultado;
