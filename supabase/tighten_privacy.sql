-- ============================================================================
-- Plaggo MIP — Blindaje Estricto de Privacidad para Súper Admin
-- Ejecuta este script corto en: Supabase Dashboard -> SQL Editor -> New query
-- Solo afecta permisos RLS: no borra ningún dato ni afecta la app.
-- ============================================================================

-- 1. En plaggo-files, el Súper Admin SOLO puede leer comprobantes de pago (payment-proofs)
drop policy if exists "plaggo_files_super_admin_read" on storage.objects;
create policy "plaggo_files_super_admin_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'plaggo-files'
    and (storage.foldername(name))[2] = 'payment-proofs'
    and public.is_super_admin()
  );

-- 2. En client_portals, SOLO la empresa dueña puede ver o editar sus portales
drop policy if exists "client_portals_same_tenant" on public.client_portals;
create policy "client_portals_same_tenant" on public.client_portals
  for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

-- 3. En client_documents (Facturas SAT y docs), SOLO la empresa dueña puede ver o editar
drop policy if exists "client_documents_same_tenant" on public.client_documents;
create policy "client_documents_same_tenant" on public.client_documents
  for all
  using (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

-- 4. En plaggo-client-docs (Storage), SOLO la empresa dueña puede leer o borrar sus archivos
drop policy if exists "plaggo_client_docs_tenant_read" on storage.objects;
create policy "plaggo_client_docs_tenant_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'plaggo-client-docs'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
  );

drop policy if exists "plaggo_client_docs_tenant_delete" on storage.objects;
create policy "plaggo_client_docs_tenant_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'plaggo-client-docs'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
  );

select 'Privacidad estricta aplicada correctamente' as estado;
