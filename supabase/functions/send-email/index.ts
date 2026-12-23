const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (!resendKey) {
      return new Response(
        JSON.stringify({ error: 'RESEND_API_KEY_NOT_CONFIGURED' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { to, subject, text, html, replyTo, fromName, attachment } = await req.json();
    if (!to || !subject || !text) {
      return new Response(
        JSON.stringify({ error: 'Faltan campos obligatorios (to, subject, text)' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const defaultFrom = Deno.env.get('RESEND_FROM_EMAIL') || 'onboarding@resend.dev';
    const cleanName = String(fromName || 'Plaggo MIP').replace(/[<>]/g, '').trim();
    const fromHeader = defaultFrom.includes('<') ? defaultFrom : `${cleanName} <${defaultFrom}>`;

    const payload: Record<string, unknown> = {
      from: fromHeader,
      to: [String(to).trim()],
      subject: String(subject).trim(),
      text: String(text),
    };

    if (html && String(html).trim()) {
      payload.html = String(html);
    }

    if (replyTo && String(replyTo).includes('@')) {
      payload.reply_to = String(replyTo).trim();
    }

    if (attachment?.filename && attachment?.contentBase64) {
      payload.attachments = [
        {
          filename: String(attachment.filename),
          content: String(attachment.contentBase64),
        },
      ];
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
      JSON.stringify({ error: err?.message || 'Error interno en send-email' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
