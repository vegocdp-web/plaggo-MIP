-- ============================================================================
-- Plaggo MIP — Sellar Hashes SHA-256 de Documentos Legales (v1.0-2026-12)
--
-- Ejecuta este script en: Supabase Dashboard -> SQL Editor -> New query
-- Reemplaza los dos marcadores REEMPLAZAR_CON_SHA256_DE_... por los hashes
-- reales de los archivos publicados en https://plaggo.app/terminos/ y /privacidad/.
-- ============================================================================

update public.legal_document_versions
set content_sha256 = 'd6d5f9caa9a8056b6863a8a2e8d9861d6e68dc79e351770cc29c4089e44ac4b4'
where content_sha256 = 'REEMPLAZAR_CON_SHA256_DE_TERMINOS'
   or (document_type = 'terms' and is_active = true);

update public.legal_document_versions
set content_sha256 = '0811e5bd9b6dadb70e598082a3b1967a272c286c5279182b1678c8a03d28f688'
where content_sha256 = 'REEMPLAZAR_CON_SHA256_DE_PRIVACIDAD'
   or (document_type = 'privacy_dpa' and is_active = true);

-- Verificar que ambas filas quedaron selladas correctamente
select *
from public.legal_document_versions
order by document_type;
