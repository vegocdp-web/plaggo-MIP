import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://plaggo.app',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function constantTimeEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getTomorrowDateISO(tzOffsetHours = -6): string {
  const nowUtc = Date.now();
  const localMs = nowUtc + tzOffsetHours * 3600_000;
  const tomorrow = new Date(localMs + 86_400_000);
  return tomorrow.toISOString().slice(0, 10);
}

function formatReadableDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${d} ${months[(m - 1) % 12]} ${y}`;
}

function isTenantSubscriptionLive(tenant: Record<string, any>): boolean {
  const status = String(tenant?.plan_status || 'trial');
  const now = Date.now();
  if (status === 'suspended') return false;
  if (status === 'trial') {
    const exp = tenant?.trial_ends_at ? new Date(tenant.trial_ends_at).getTime() : 0;
    return exp > now;
  }
  if (status === 'active') {
    if (!tenant?.subscription_ends_at) return true;
    return new Date(tenant.subscription_ends_at).getTime() > now;
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const resendKey = Deno.env.get('RESEND_API_KEY') || '';
    const defaultFrom = Deno.env.get('RESEND_FROM_EMAIL') || 'onboarding@resend.dev';
    const appBaseUrl = (Deno.env.get('APP_BASE_URL') || 'https://plaggo.app').replace(/\/$/, '');

    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ ok: false, error: 'SUPABASE_ENV_MISSING' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!resendKey) {
      return new Response(JSON.stringify({ ok: false, error: 'RESEND_API_KEY_NOT_CONFIGURED' }), {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    });

    const providedCronSecret = (req.headers.get('x-cron-secret') || '').trim();
    const { data: expectedSecret } = await sb.rpc('get_internal_secret', {
      p_secret_key: 'cron_service_reminders_token',
    });

    const isCronCaller = Boolean(
      providedCronSecret &&
      typeof expectedSecret === 'string' &&
      constantTimeEquals(providedCronSecret, expectedSecret)
    );

    let isSuperAdminCaller = false;
    if (!isCronCaller) {
      const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
      if (jwt) {
        const { data: uRes } = await sb.auth.getUser(jwt);
        if (uRes?.user) {
          const { data: prof } = await sb
            .from('profiles')
            .select('active, is_super_admin')
            .eq('id', uRes.user.id)
            .maybeSingle();
          isSuperAdminCaller = Boolean(prof?.active && prof?.is_super_admin);
        }
      }
    }

    if (!isCronCaller && !isSuperAdminCaller) {
      return new Response(JSON.stringify({ ok: false, error: 'No autorizado.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const targetDateISO = getTomorrowDateISO(-6);
    let bodyTargetDate = '';
    if (isSuperAdminCaller) {
      try {
        const body = await req.json();
        if (body?.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.targetDate))) {
          bodyTargetDate = String(body.targetDate);
        }
      } catch {
        // Ignore empty JSON
      }
    }
    const checkDate = bodyTargetDate || targetDateISO;

    const { data: tenants, error: tenErr } = await sb
      .from('tenants')
      .select('id, name, company_config, plan_status, trial_ends_at, subscription_ends_at');

    if (tenErr) {
      return new Response(JSON.stringify({ ok: false, error: tenErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let scanned = 0;
    let sent = 0;
    let skipped = 0;
    const errors: Array<{ workOrderId: string; error: string }> = [];
    const nowIso = new Date().toISOString();

    for (const tenant of tenants || []) {
      if (!isTenantSubscriptionLive(tenant)) continue;

      const { data: records } = await sb
        .from('tenant_records')
        .select('id, collection, data')
        .eq('tenant_id', tenant.id)
        .in('collection', ['workOrders', 'clients']);

      if (!records || records.length === 0) continue;

      const clientsMap = new Map<string, Record<string, any>>();
      const workOrders: Array<Record<string, any>> = [];

      for (const rec of records) {
        if (rec.collection === 'clients') {
          clientsMap.set(rec.id, rec.data || {});
        } else if (rec.collection === 'workOrders') {
          workOrders.push(rec.data || {});
        }
      }

      const company = (tenant.company_config || {}) as Record<string, any>;
      const companyName = String(company.name || tenant.name || 'Plaggo MIP').trim();
      const companyEmail = String(company.email || '').trim();
      const companyPhone = String(company.phone || '').trim();

      for (const wo of workOrders) {
        const rawScheduled = String(wo.scheduledAt || wo.scheduledDate || '').trim();
        const scheduledDate = rawScheduled.slice(0, 10);
        if (scheduledDate !== checkDate) continue;
        scanned += 1;

        const woStatus = String(wo.status || '');
        if (woStatus === 'Completada' || woStatus === 'Cancelada') {
          skipped += 1;
          continue;
        }
        if (String(wo.clientConfirmStatus || '') === 'Confirmado') {
          skipped += 1;
          continue;
        }

        const client = clientsMap.get(String(wo.clientId || ''));
        const toEmail = String(client?.email || '').trim();
        if (!toEmail || !toEmail.includes('@')) {
          skipped += 1;
          continue;
        }

        const workOrderId = String(wo.id || '').trim();
        if (!workOrderId) {
          skipped += 1;
          continue;
        }

        let { data: sc } = await sb
          .from('service_confirmations')
          .select('id, token, status, reminder_email_sent_at')
          .eq('tenant_id', tenant.id)
          .eq('work_order_id', workOrderId)
          .maybeSingle();

        if (sc?.reminder_email_sent_at) {
          skipped += 1;
          continue;
        }

        if (!sc) {
          const token = crypto.randomUUID().replace(/-/g, '');
          const ins = await sb
            .from('service_confirmations')
            .insert({
              tenant_id: tenant.id,
              work_order_id: workOrderId,
              token,
              status: 'pending',
            })
            .select('id, token, status, reminder_email_sent_at')
            .single();
          if (ins.error) {
            errors.push({ workOrderId, error: ins.error.message });
            continue;
          }
          sc = ins.data;
        }

        const branch = Array.isArray(client?.branches)
          ? client.branches.find((b: any) => b.id === wo.branchId)
          : null;

        const confirmUrl = `${appBaseUrl}/#confirm=${encodeURIComponent(sc.token)}`;
        const clientName = String(client?.businessName || 'Cliente');
        const branchName = String(branch?.name || '');
        const folio = String(wo.folio || 'OT');
        const serviceType = String(wo.serviceType || 'Servicio de Control de Plagas');
        const timeStr = String(wo.scheduledTime || (rawScheduled.includes('T') ? rawScheduled.slice(11, 16) : '')).trim();
        const dateStr = formatReadableDate(scheduledDate);

        const subject = `Recordatorio de servicio mañana (${dateStr}${timeStr ? ` · ${timeStr}` : ''}) — ${companyName}`;
        const text = [
          `Hola ${clientName},`,
          ``,
          `Te recordamos que mañana ${dateStr}${timeStr ? ` a las ${timeStr} h` : ''} tenemos programado tu servicio de ${serviceType}${branchName ? ` en ${branchName}` : ''} (Folio: ${folio}).`,
          ``,
          `Por favor confirma tu recepción o solicita cambio de horario aquí:`,
          confirmUrl,
          ``,
          companyPhone ? `Dudas o comentarios: ${companyPhone}` : '',
          `${companyName}`,
        ].filter(Boolean).join('\n');

        const html = `
          <div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f5f8ff;border-radius:16px;">
            <div style="background:#ffffff;border:1px solid #dbe4f5;border-radius:14px;padding:26px;">
              <div style="font-size:12px;font-weight:700;color:#0a14a8;letter-spacing:0.04em;text-transform:uppercase;margin-bottom:8px;">
                Recordatorio de servicio
              </div>
              <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">
                Mañana tienes servicio programado
              </h2>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#334155;">
                Hola <strong>${escapeHtml(clientName)}</strong>, te recordamos que en aproximadamente <strong>24 horas</strong> realizaremos tu servicio con <strong>${escapeHtml(companyName)}</strong>.
              </p>
              <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:13px;color:#1e293b;line-height:1.6;">
                <div><strong>Folio:</strong> ${escapeHtml(folio)}</div>
                <div><strong>Servicio:</strong> ${escapeHtml(serviceType)}</div>
                <div><strong>Fecha y hora:</strong> ${escapeHtml(dateStr)}${timeStr ? ` · ${escapeHtml(timeStr)} h` : ''}</div>
                ${branchName ? `<div><strong>Sucursal:</strong> ${escapeHtml(branchName)}</div>` : ''}
              </div>
              <div style="text-align:center;margin:22px 0;">
                <a href="${confirmUrl}" style="display:inline-block;padding:13px 28px;background:#0a14a8;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;border-radius:999px;">
                  Confirmar servicio
                </a>
              </div>
              <p style="margin:0;font-size:12px;color:#64748b;text-align:center;line-height:1.5;">
                ¿Necesitas cambiar el horario o dejar una indicación para el técnico? Puedes hacerlo desde el mismo botón.
              </p>
            </div>
            <div style="text-align:center;font-size:11px;color:#64748b;margin-top:12px;">
              ${escapeHtml(companyName)}${companyPhone ? ` · ${escapeHtml(companyPhone)}` : ''}
            </div>
          </div>
        `;

        const cleanFromName = `${companyName.replace(/[<>"]/g, '').trim() || 'Empresa MIP'} (vía Plaggo MIP)`;
        const fromHeader = defaultFrom.includes('<') ? defaultFrom : `${cleanFromName} <${defaultFrom}>`;

        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromHeader,
            to: [toEmail],
            subject,
            text,
            html,
            ...(companyEmail.includes('@') ? { reply_to: companyEmail } : {}),
          }),
        });

        if (!resendRes.ok) {
          const errJson = await resendRes.json().catch(() => ({}));
          errors.push({ workOrderId, error: errJson?.message || `Resend HTTP ${resendRes.status}` });
          continue;
        }

        await sb
          .from('service_confirmations')
          .update({
            reminder_email_sent_at: nowIso,
            reminder_email_to: toEmail,
          })
          .eq('id', sc.id);

        sent += 1;
      }
    }

    return new Response(
      JSON.stringify({ ok: true, targetDate: checkDate, scanned, sent, skipped, errors }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: (err as Error)?.message || 'Error interno' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
