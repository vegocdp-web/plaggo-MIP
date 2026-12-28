-- ============================================================================
-- Plaggo MIP — Resumen de Endurecimiento de Seguridad (YA APLICADO EN PRODUCCIÓN)
-- Proyecto Supabase: czcqptbxwymswhctoiax (diciembre 2026)
-- NOTA: Este archivo documenta la arquitectura de seguridad activa en vivo.
-- No almacena llaves secretas ni tokens internos.
-- ============================================================================

-- 1. Esquema privado no expuesto al Data API: app_private
--    - app_private.auth_rate_limits (bloqueo por IP/identificador: 5 intentos / 15 min)
--    - app_private.api_quotas (cuotas atómicas para send-email, plaggo-ai, portal-doc-url)
--    - app_private.internal_secrets (secretos internos accesibles solo vía service_role)
--    - app_private.stripe_webhook_events (idempotencia atómica de eventos Stripe)

-- 2. Triggers de protección de columnas privilegiadas:
--    - public.guard_profile_privileged_columns() en public.profiles
--      Bloquea is_super_admin, tenant_id, role, active, is_primary_admin, admin_permissions.
--    - public.guard_tenant_subscription_columns() en public.tenants
--      Bloquea plan_status, plan_tier, plan_name, trial_ends_at, subscription_ends_at,
--      monthly_price, max_admins, max_technicians, stripe_customer_id, stripe_subscription_id,
--      founder_discount_active.

-- 3. RBAC real en PostgreSQL + RLS estricto con vigencia de suscripción:
--    - public.is_tenant_access_allowed(tenant_id) aplicado en todas las tablas multi-tenant.
--    - public.can_access_collection(collection) y public.can_admin_perform(action) aplicados
--      en SELECT/INSERT/UPDATE/DELETE de public.tenant_records y storage.objects.
--    - tenant_records_collection_check ampliado para incluir 'kardex' y 'trashBin'.

-- 4. Privatización total de Supabase Storage:
--    - plaggo-files y plaggo-client-docs configurados con public = false,
--      file_size_limit = 10485760 (10 MB) y whitelist estricta de MIME no ejecutables.
--    - Acceso desde Portal Cliente mediante Signed URLs de 10 minutos vía Edge Function
--      portal-doc-url + public.verify_portal_document_access().

-- 5. Verificación real de Certificados QR, Sesiones de Técnicos y Aislamiento por Tenant:
--    - Índices únicos de correo por empresa (tenant_id, lower(email)) en tenant_technicians y client_portals.
--    - Sesiones de técnico con expiración (session_expires_at), logout real (technician_cloud_logout)
--      y restricción de escritura en technician_cloud_sync a sus propias órdenes de trabajo.
--    - public.get_public_certificate_verification() valida cada QR contra tenant_records en vivo.
--    - REVOKE EXECUTE/TRUNCATE/TRIGGER/REFERENCES de PUBLIC, anon y authenticated con privilegios mínimos.
