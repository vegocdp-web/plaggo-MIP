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

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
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
    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ ok: false, error: 'SUPABASE_ENV_MISSING' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const callerIp =
      req.headers.get('cf-connecting-ip') ||
      (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
      'unknown';

    const body = await req.json().catch(() => ({}));
    const docId = String(body?.docId || '').trim();
    const token = String(body?.token || '').trim();
    const pin = String(body?.pin || '').trim();
    const email = String(body?.email || '').trim();
    const password = String(body?.password || '');

    if (!docId || (!token && !email)) {
      return new Response(JSON.stringify({ ok: false, error: 'Credenciales o documento inválidos.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const sb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
      global: { headers: { 'x-forwarded-for': callerIp } },
    });

    const quota = await sb.rpc('consume_edge_quota', {
      p_key: `portal_doc_ip:${callerIp}`,
      p_limit: 60,
      p_window_seconds: 3600,
    });
    if (quota.data && quota.data.allowed === false) {
      return new Response(JSON.stringify({ ok: false, error: 'Demasiadas descargas solicitadas. Intenta más tarde.' }), {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: check, error: checkErr } = await sb.rpc('verify_portal_document_access', {
      p_doc_id: docId,
      p_token: token,
      p_pin: pin,
      p_email: email,
      p_password: password,
    });

    if (checkErr || !check?.ok || !check?.file_path) {
      return new Response(
        JSON.stringify({ ok: false, error: check?.error || checkErr?.message || 'Acceso denegado al documento.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: signed, error: signErr } = await sb.storage
      .from('plaggo-client-docs')
      .createSignedUrl(String(check.file_path), 600);

    if (signErr || !signed?.signedUrl) {
      return new Response(JSON.stringify({ ok: false, error: 'No se pudo generar el enlace temporal seguro.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ ok: true, signedUrl: signed.signedUrl, expiresIn: 600 }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: (err as Error)?.message || 'Error interno' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
