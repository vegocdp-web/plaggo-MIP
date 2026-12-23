-- ============================================================================
-- Plaggo MIP — Buzón de Reportes de Plagas y Peticiones en el Portal de Clientes
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% seguro volver a ejecutarlo (idempotente).
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Tabla de solicitudes/reportes enviados por los clientes desde su Portal
create table if not exists public.client_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  client_id text not null,
  portal_id uuid references public.client_portals(id) on delete set null,
  folio text not null,
  request_type text not null default 'plaga' check (request_type in ('plaga', 'visita', 'peticion')),
  urgency text not null default 'normal' check (urgency in ('normal', 'urgente')),
  branch_name text not null default '',
  sender_name text not null default '',
  message text not null,
  status text not null default 'nuevo' check (status in ('nuevo', 'en_atencion', 'resuelto')),
  provider_notes text not null default '',
  work_order_id text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_client_requests_tenant
  on public.client_requests (tenant_id, created_at desc);

create index if not exists idx_client_requests_client
  on public.client_requests (tenant_id, client_id, created_at desc);

grant select, insert, update, delete on public.client_requests to authenticated;
alter table public.client_requests enable row level security;

-- Privacidad estricta: SOLO la empresa de fumigación dueña puede ver o editar sus solicitudes
drop policy if exists "client_requests_same_tenant" on public.client_requests;
create policy "client_requests_same_tenant" on public.client_requests
  for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

-- 2. Función interna (NO expuesta) para autenticar el portal por enlace+PIN o correo+contraseña
create or replace function public._resolve_portal_actor(
  p_token text default '',
  p_pin text default '',
  p_email text default '',
  p_password text default ''
)
returns public.client_portals
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_portal public.client_portals%rowtype;
  v_tenant public.tenants%rowtype;
begin
  if coalesce(trim(p_token), '') <> '' then
    select * into v_portal
    from public.client_portals
    where token = trim(p_token)
    limit 1;

    if not found or not v_portal.active then
      raise exception 'Este enlace del portal no existe o está desactivado.';
    end if;

    if v_portal.require_pin and v_portal.pin_hash is not null then
      if coalesce(trim(p_pin), '') = '' or v_portal.pin_hash <> crypt(trim(p_pin), v_portal.pin_hash) then
        raise exception 'PIN de acceso incorrecto.';
      end if;
    end if;
  elsif coalesce(trim(p_email), '') <> '' then
    select * into v_portal
    from public.client_portals
    where lower(portal_email) = lower(trim(p_email))
    limit 1;

    if not found or not v_portal.active or v_portal.password_hash is null then
      raise exception 'Acceso de portal no válido.';
    end if;

    if v_portal.password_hash <> crypt(coalesce(p_password, ''), v_portal.password_hash) then
      raise exception 'Credenciales de portal incorrectas.';
    end if;
  else
    raise exception 'Faltan credenciales del portal.';
  end if;

  select * into v_tenant from public.tenants where id = v_portal.tenant_id;
  if not found or v_tenant.plan_status = 'suspended' then
    raise exception 'El portal de este proveedor no está disponible en este momento.';
  end if;

  return v_portal;
end;
$$;

-- 3. RPC Pública: obtener el historial de reportes/peticiones del cliente en su portal
create or replace function public.get_client_portal_requests(
  p_token text default '',
  p_pin text default '',
  p_email text default '',
  p_password text default ''
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_portal public.client_portals%rowtype;
  v_rows jsonb;
begin
  v_portal := public._resolve_portal_actor(p_token, p_pin, p_email, p_password);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'folio', r.folio,
    'request_type', r.request_type,
    'urgency', r.urgency,
    'branch_name', r.branch_name,
    'sender_name', r.sender_name,
    'message', r.message,
    'status', r.status,
    'provider_notes', r.provider_notes,
    'work_order_id', r.work_order_id,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  ) order by r.created_at desc), '[]'::jsonb)
  into v_rows
  from public.client_requests r
  where r.tenant_id = v_portal.tenant_id
    and r.client_id = v_portal.client_id;

  return jsonb_build_object('ok', true, 'requests', v_rows);
exception
  when others then
    return jsonb_build_object('ok', false, 'error', SQLERRM, 'requests', '[]'::jsonb);
end;
$$;

-- 4. RPC Pública: el cliente envía un reporte de plaga o petición especial a su proveedor
create or replace function public.submit_client_portal_request(
  p_token text default '',
  p_pin text default '',
  p_email text default '',
  p_password text default '',
  p_request_type text default 'plaga',
  p_urgency text default 'normal',
  p_branch_name text default '',
  p_sender_name text default '',
  p_message text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_portal public.client_portals%rowtype;
  v_tenant public.tenants%rowtype;
  v_type text := case when p_request_type in ('plaga', 'visita', 'peticion') then p_request_type else 'peticion' end;
  v_urg text := case when p_urgency in ('normal', 'urgente') then p_urgency else 'normal' end;
  v_msg text := trim(coalesce(p_message, ''));
  v_sender text := trim(coalesce(p_sender_name, ''));
  v_branch text := trim(coalesce(p_branch_name, ''));
  v_year text := to_char(now(), 'YYYY');
  v_seq integer;
  v_folio text;
  v_row public.client_requests%rowtype;
begin
  if v_msg = '' then
    return jsonb_build_object('ok', false, 'error', 'Escribe el detalle de tu reporte o petición.');
  end if;

  v_portal := public._resolve_portal_actor(p_token, p_pin, p_email, p_password);
  select * into v_tenant from public.tenants where id = v_portal.tenant_id;

  select count(*) + 1 into v_seq
  from public.client_requests
  where tenant_id = v_portal.tenant_id
    and to_char(created_at, 'YYYY') = v_year;

  v_folio := 'SOL-' || v_year || '-' || lpad(v_seq::text, 3, '0');

  insert into public.client_requests (
    tenant_id, client_id, portal_id, folio, request_type, urgency,
    branch_name, sender_name, message, status
  ) values (
    v_portal.tenant_id, v_portal.client_id, v_portal.id, v_folio, v_type, v_urg,
    v_branch, v_sender, v_msg, 'nuevo'
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'request', jsonb_build_object(
      'id', v_row.id,
      'folio', v_row.folio,
      'request_type', v_row.request_type,
      'urgency', v_row.urgency,
      'branch_name', v_row.branch_name,
      'sender_name', v_row.sender_name,
      'message', v_row.message,
      'status', v_row.status,
      'provider_notes', v_row.provider_notes,
      'work_order_id', v_row.work_order_id,
      'created_at', v_row.created_at,
      'updated_at', v_row.updated_at
    ),
    'companyName', coalesce(v_tenant.company_config->>'name', v_tenant.name, 'Proveedor MIP'),
    'companyEmail', coalesce(v_tenant.company_config->>'email', ''),
    'clientName', coalesce(v_portal.client_name, 'Cliente')
  );
exception
  when others then
    return jsonb_build_object('ok', false, 'error', SQLERRM);
end;
$$;

-- 5. RPC Proveedor: listar todas las solicitudes de sus clientes
create or replace function public.get_tenant_client_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_rows jsonb;
begin
  if auth.uid() is null or v_tenant_id is null then
    return jsonb_build_object('ok', false, 'error', 'Debes iniciar sesión.', 'requests', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'client_id', r.client_id,
    'folio', r.folio,
    'request_type', r.request_type,
    'urgency', r.urgency,
    'branch_name', r.branch_name,
    'sender_name', r.sender_name,
    'message', r.message,
    'status', r.status,
    'provider_notes', r.provider_notes,
    'work_order_id', r.work_order_id,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  ) order by r.created_at desc), '[]'::jsonb)
  into v_rows
  from public.client_requests r
  where r.tenant_id = v_tenant_id;

  return jsonb_build_object('ok', true, 'requests', v_rows);
end;
$$;

-- 6. RPC Proveedor: actualizar estatus o nota de respuesta de una solicitud
create or replace function public.update_tenant_client_request(
  p_request_id uuid,
  p_status text,
  p_provider_notes text default '',
  p_work_order_id text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_next_status text := case when p_status in ('nuevo', 'en_atencion', 'resuelto') then p_status else 'en_atencion' end;
  v_row public.client_requests%rowtype;
begin
  if auth.uid() is null or v_tenant_id is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  update public.client_requests
  set status = v_next_status,
      provider_notes = coalesce(p_provider_notes, provider_notes),
      work_order_id = case when coalesce(trim(p_work_order_id), '') <> '' then trim(p_work_order_id) else work_order_id end,
      updated_at = now()
  where id = p_request_id
    and tenant_id = v_tenant_id
  returning * into v_row;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Solicitud no encontrada.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'request', jsonb_build_object(
      'id', v_row.id,
      'client_id', v_row.client_id,
      'folio', v_row.folio,
      'request_type', v_row.request_type,
      'urgency', v_row.urgency,
      'branch_name', v_row.branch_name,
      'sender_name', v_row.sender_name,
      'message', v_row.message,
      'status', v_row.status,
      'provider_notes', v_row.provider_notes,
      'work_order_id', v_row.work_order_id,
      'created_at', v_row.created_at,
      'updated_at', v_row.updated_at
    )
  );
end;
$$;

-- 7. Permisos de ejecución
revoke all on function public._resolve_portal_actor(text, text, text, text) from public, anon, authenticated;
grant execute on function public.get_client_portal_requests(text, text, text, text) to anon, authenticated;
grant execute on function public.submit_client_portal_request(text, text, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.get_tenant_client_requests() to authenticated;
grant execute on function public.update_tenant_client_request(uuid, text, text, text) to authenticated;

-- Verificación rápida
select 'client_requests listo' as estado, count(*) as solicitudes_creadas from public.client_requests;
