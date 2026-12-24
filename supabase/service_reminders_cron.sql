-- ============================================================================
-- Plaggo MIP — Permisos para service-reminders + Cron Automático Diario (9:00 a.m. CDMX)
--
-- Ejecuta este script completo en: Supabase Dashboard -> SQL Editor -> New query
-- Es 100% idempotente (seguro volver a ejecutarlo).
-- ============================================================================

-- 1. Asegurar permisos de lectura/escritura para service_role (Edge Function service-reminders)
grant select on table public.tenants to service_role;
grant select on table public.tenant_records to service_role;
grant select, insert, update, delete on table public.service_confirmations to service_role;

-- 2. Habilitar extensiones para tareas programadas y llamadas HTTP automáticas
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 3. Reemplazar el job si ya existía (evita duplicados)
do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'plaggo-service-reminders-daily'
  limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
end;
$$;

-- 4. Programar ejecución diaria a las 15:00 UTC (9:00 a.m. hora Centro de México)
select cron.schedule(
  'plaggo-service-reminders-daily',
  '0 15 * * *',
  $$
  select net.http_post(
    url := 'https://czcqptbxwymswhctoiax.supabase.co/functions/v1/service-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer sb_publishable_2zqR8qGdlxYrvIpZb4D-pQ_7RwkaPYf',
      'apikey', 'sb_publishable_2zqR8qGdlxYrvIpZb4D-pQ_7RwkaPYf'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- 5. Confirmar que el job quedó activo
select jobid, jobname, schedule, active
from cron.job
where jobname = 'plaggo-service-reminders-daily';
