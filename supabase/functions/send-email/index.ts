import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const ALLOWED_ORIGINS = new Set([
  'https://plaggo.app',
  'https://www.plaggo.app',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
]);

function buildCorsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '';
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://plaggo.app';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email) && email.length <= 254;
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
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método no permitido' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const resendKey = Deno.env.get('RESEND_API_KEY');
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!resendKey) {
      return new Response(
        JSON.stringify({ error: 'RESEND_API_KEY_NOT_CONFIGURED' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!supabaseUrl || !serviceKey) {
      return new Response(
        JSON.stringify({ error: 'SUPABASE_ENV_MISSING' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const defaultFrom = Deno.env.get('RESEND_FROM_EMAIL') || 'onboarding@resend.dev';
    const callerIp =
      req.headers.get('cf-connecting-ip') ||
      (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
      'unknown';

    const body = await req.json();

    // =========================================================================
    // MODE B: Server-verified Public Event Notification (NO arbitrary recipient/content!)
    // =========================================================================
    if (body?.publicEvent && typeof body.publicEvent === 'object') {
      const ev = body.publicEvent;
      const ipQuota = await sb.rpc('consume_edge_quota', {
        p_key: `pub_email_ip:${callerIp}`,
        p_limit: 12,
        p_window_seconds: 3600,
      });
      if (ipQuota.data && ipQuota.data.allowed === false) {
        return new Response(JSON.stringify({ error: 'Límite de notificaciones alcanzado.' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      let targetTo = '';
      let targetSubject = '';
      let targetText = '';
      let senderLabel = 'Plaggo MIP';

      if (ev.kind === 'quote_response' && ev.token) {
        const { data: qa } = await sb
          .from('quote_approvals')
          .select('id, tenant_id, quote_id, status, approved_by_name, client_notes, responded_at')
          .eq('token', String(ev.token).trim())
          .maybeSingle();

        if (!qa || !qa.responded_at || (Date.now() - new Date(qa.responded_at).getTime() > 10 * 60 * 1000)) {
          return new Response(JSON.stringify({ error: 'Evento de cotización inválido o expirado.' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const dedup = await sb.rpc('consume_edge_quota', {
          p_key: `pub_quote_ev:${qa.id}`,
          p_limit: 2,
          p_window_seconds: 86400,
        });
        if (dedup.data && dedup.data.allowed === false) {
          return new Response(JSON.stringify({ ok: true, skipped: true }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const { data: tenant } = await sb
          .from('tenants')
          .select('name, company_config, plan_status, trial_ends_at, subscription_ends_at')
          .eq('id', qa.tenant_id)
          .maybeSingle();

        if (!tenant || !isTenantSubscriptionLive(tenant)) {
          return new Response(JSON.stringify({ error: 'Empresa no disponible.' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const companyCfg = (tenant.company_config || {}) as Record<string, any>;
        targetTo = String(companyCfg.email || '').trim();
        if (!isValidEmail(targetTo)) {
          return new Response(JSON.stringify({ ok: true, skipped: true }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const { data: qRec } = await sb
          .from('tenant_records')
          .select('data')
          .eq('tenant_id', qa.tenant_id)
          .eq('collection', 'quotes')
          .eq('id', qa.quote_id)
          .maybeSingle();

        const folio = String(qRec?.data?.folio || qa.quote_id);
        const companyName = String(companyCfg.name || tenant.name || 'Proveedor MIP');
        const approved = qa.status === 'approved';
        senderLabel = 'Plaggo MIP — Cotizaciones';
        targetSubject = approved
          ? `¡Cotización APROBADA en línea! — ${folio}`
          : `Cambios solicitados en cotización ${folio}`;
        targetText = [
          `Hola equipo de ${companyName},`,
          ``,
          `Tu cliente respondió en línea a la cotización ${folio}:`,
          `Estatus: ${approved ? 'APROBADA' : 'SOLICITÓ CAMBIOS / RECHAZADA'}`,
          `Nombre: ${qa.approved_by_name || 'No especificado'}`,
          qa.client_notes ? `Comentarios: ${qa.client_notes}` : '',
          ``,
          `Ingresa a https://plaggo.app -> Cotizaciones para continuar.`
        ].filter(Boolean).join('\n');

      } else if (ev.kind === 'portal_request' && ev.requestId) {
        const { data: reqRow } = await sb
          .from('client_requests')
          .select('id, tenant_id, folio, request_type, urgency, branch_name, sender_name, message, created_at')
          .eq('id', String(ev.requestId).trim())
          .maybeSingle();

        if (!reqRow || (Date.now() - new Date(reqRow.created_at).getTime() > 10 * 60 * 1000)) {
          return new Response(JSON.stringify({ error: 'Solicitud de portal inválida o expirada.' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const dedup = await sb.rpc('consume_edge_quota', {
          p_key: `pub_req_ev:${reqRow.id}`,
          p_limit: 1,
          p_window_seconds: 86400,
        });
        if (dedup.data && dedup.data.allowed === false) {
          return new Response(JSON.stringify({ ok: true, skipped: true }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const { data: tenant } = await sb
          .from('tenants')
          .select('name, company_config, plan_status, trial_ends_at, subscription_ends_at')
          .eq('id', reqRow.tenant_id)
          .maybeSingle();

        if (!tenant || !isTenantSubscriptionLive(tenant)) {
          return new Response(JSON.stringify({ error: 'Empresa no disponible.' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const companyCfg = (tenant.company_config || {}) as Record<string, any>;
        targetTo = String(companyCfg.email || '').trim();
        if (!isValidEmail(targetTo)) {
          return new Response(JSON.stringify({ ok: true, skipped: true }), {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const companyName = String(companyCfg.name || tenant.name || 'Proveedor MIP');
        senderLabel = 'Plaggo MIP — Portal Cliente';
        targetSubject = `${reqRow.urgency === 'urgente' ? '[URGENTE] ' : ''}Nueva solicitud en Portal Cliente (${reqRow.folio})`;
        targetText = [
          `Hola equipo de ${companyName},`,
          ``,
          `Recibiste un nuevo reporte/solicitud desde el Portal de Clientes:`,
          `Folio: ${reqRow.folio}`,
          `Tipo: ${reqRow.request_type} (${reqRow.urgency})`,
          reqRow.branch_name ? `Sucursal: ${reqRow.branch_name}` : '',
          reqRow.sender_name ? `Reportó: ${reqRow.sender_name}` : '',
          `Detalle: ${reqRow.message}`,
          ``,
          `Ingresa a https://plaggo.app para atenderlo.`
        ].filter(Boolean).join('\n');
      } else {
        return new Response(JSON.stringify({ error: 'Tipo de notificación pública no soportado.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const fromHeader = defaultFrom.includes('<') ? defaultFrom : `${senderLabel} <${defaultFrom}>`;
      const pubRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [targetTo],
          subject: targetSubject,
          text: targetText,
        }),
      });
      const pubData = await pubRes.json().catch(() => ({}));
      if (!pubRes.ok) {
        return new Response(JSON.stringify({ error: pubData?.message || 'Error al enviar notificación' }), {
          status: pubRes.status,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, id: pubData?.id || null }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // =========================================================================
    // MODE A: Strictly Authenticated Admin Session Required
    // =========================================================================
    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return new Response(JSON.stringify({ error: 'No autenticado.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: userRes, error: userErr } = await sb.auth.getUser(jwt);
    if (userErr || !userRes?.user) {
      return new Response(JSON.stringify({ error: 'Sesión inválida o expirada.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: profile } = await sb
      .from('profiles')
      .select('id, tenant_id, role, full_name, email, active, is_super_admin')
      .eq('id', userRes.user.id)
      .maybeSingle();

    if (!profile || !profile.active || (profile.role !== 'admin' && !profile.is_super_admin)) {
      return new Response(JSON.stringify({ error: 'Sin permisos para enviar correos.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: tenant } = await sb
      .from('tenants')
      .select('id, name, company_config, plan_status, trial_ends_at, subscription_ends_at')
      .eq('id', profile.tenant_id)
      .maybeSingle();

    if (!tenant) {
      return new Response(JSON.stringify({ error: 'Empresa no encontrada.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Special case: payment proof notice to platform support (allowed even if trial expired)
    if (body?.eventType === 'payment_proof') {
      const pfQuota = await sb.rpc('consume_edge_quota', {
        p_key: `proof_email:${tenant.id}`,
        p_limit: 5,
        p_window_seconds: 3600,
      });
      if (pfQuota.data && pfQuota.data.allowed === false) {
        return new Response(JSON.stringify({ error: 'Límite de avisos de comprobante alcanzado por hora.' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: ps } = await sb.from('platform_settings').select('support_email').eq('id', 1).maybeSingle();
      const supportTo = isValidEmail(String(ps?.support_email || '')) ? String(ps?.support_email) : 'soporte@plaggo.app';
      const fromHeader = defaultFrom.includes('<') ? defaultFrom : `Plaggo MIP — Pagos <${defaultFrom}>`;
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: fromHeader,
          to: [supportTo],
          subject: String(body?.subject || `Nuevo comprobante — ${tenant.name}`).slice(0, 180),
          text: String(body?.text || '').slice(0, 4000),
          ...(isValidEmail(String(profile.email || '')) ? { reply_to: String(profile.email) } : {}),
        }),
      });
      const d = await r.json().catch(() => ({}));
      return new Response(JSON.stringify(r.ok ? { ok: true, id: d?.id || null } : { error: d?.message || 'Error' }), {
        status: r.ok ? 200 : r.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!profile.is_super_admin && !isTenantSubscriptionLive(tenant)) {
      return new Response(JSON.stringify({ error: 'Tu suscripción o periodo de prueba ha vencido.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const hrQuota = await sb.rpc('consume_edge_quota', {
      p_key: `email_hr:${tenant.id}`,
      p_limit: profile.is_super_admin ? 150 : 30,
      p_window_seconds: 3600,
    });
    if (hrQuota.data && hrQuota.data.allowed === false) {
      return new Response(JSON.stringify({ error: 'Has alcanzado el límite de 30 correos por hora.' }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!profile.is_super_admin && tenant.plan_status === 'trial') {
      const dayQuota = await sb.rpc('consume_edge_quota', {
        p_key: `email_trial_day:${tenant.id}`,
        p_limit: 15,
        p_window_seconds: 86400,
      });
      if (dayQuota.data && dayQuota.data.allowed === false) {
        return new Response(JSON.stringify({ error: 'Límite diario de 15 correos en cuenta de prueba alcanzado. Activa tu plan para ampliar el envío.' }), {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const { to, subject, text, html, attachment } = body;
    const cleanTo = String(to || '').trim();
    const cleanSubject = String(subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    const cleanText = String(text || '').slice(0, 25000);

    if (!isValidEmail(cleanTo) || !cleanSubject || !cleanText) {
      return new Response(
        JSON.stringify({ error: 'Destinatario, asunto o mensaje inválidos.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const companyCfg = (tenant.company_config || {}) as Record<string, any>;
    const verifiedCompanyName = String(companyCfg.name || tenant.name || 'Empresa MIP')
      .replace(/[<>"]/g, '')
      .trim()
      .slice(0, 70);
    const safeDisplayName = profile.is_super_admin
      ? String(body?.fromName || verifiedCompanyName || 'Plaggo MIP').replace(/[<>"]/g, '').trim().slice(0, 70)
      : `${verifiedCompanyName} (vía Plaggo MIP)`;
    const fromHeader = defaultFrom.includes('<') ? defaultFrom : `${safeDisplayName} <${defaultFrom}>`;

    const payload: Record<string, unknown> = {
      from: fromHeader,
      to: [cleanTo],
      subject: cleanSubject,
      text: cleanText,
    };

    if (html && String(html).trim()) {
      const rawHtml = String(html);
      if (rawHtml.length > 80000 || /<script\b|javascript:|on\w+\s*=/i.test(rawHtml)) {
        return new Response(
          JSON.stringify({ error: 'Contenido HTML rechazado por políticas de seguridad.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      payload.html = rawHtml;
    }

    const allowedReplyEmails = new Set(
      [String(companyCfg.email || '').trim().toLowerCase(), String(profile.email || '').trim().toLowerCase(), String(userRes.user.email || '').trim().toLowerCase()]
        .filter((e) => isValidEmail(e))
    );
    const requestedReply = String(body?.replyTo || '').trim().toLowerCase();
    if (requestedReply && allowedReplyEmails.has(requestedReply)) {
      payload.reply_to = requestedReply;
    } else if (isValidEmail(String(companyCfg.email || '').trim())) {
      payload.reply_to = String(companyCfg.email).trim();
    } else if (isValidEmail(String(profile.email || '').trim())) {
      payload.reply_to = String(profile.email).trim();
    }

    if (attachment?.filename && attachment?.contentBase64) {
      const safeFile = String(attachment.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const b64 = String(attachment.contentBase64);
      if (!/\.pdf$/i.test(safeFile)) {
        return new Response(
          JSON.stringify({ error: 'Solo se permiten archivos adjuntos en formato PDF.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      if (b64.length > 6_200_000) {
        return new Response(
          JSON.stringify({ error: 'El PDF adjunto supera el tamaño máximo permitido (4.5 MB).' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      payload.attachments = [{ filename: safeFile, content: b64 }];
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
      return new Response(
        JSON.stringify({ error: data?.message || 'Error al enviar correo con Resend' }),
        { status: res.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, id: data?.id || null }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error)?.message || 'Error interno en send-email' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
