import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const TIER_BY_PRICE: Record<string, { tier: 'micro' | 'mediana' | 'grande'; label: string; maxAdmins: number; maxTechs: number; monthlyPrice: number }> = {
  'price_1UrSi3C8zTbL0tf8gS9tabZt': { tier: 'micro', label: 'Micro Empresa', maxAdmins: 2, maxTechs: 5, monthlyPrice: 1100 },
  'price_1UrSinC8zTbL0tf8tUvIErVu': { tier: 'mediana', label: 'Empresa Mediana', maxAdmins: 4, maxTechs: 10, monthlyPrice: 1500 },
  'price_1UrSiqC8zTbL0tf8VHAI9Ynl': { tier: 'grande', label: 'Empresa Grande', maxAdmins: 10, maxTechs: 20, monthlyPrice: 4000 },
};

const TIER_BY_PLINK: Record<string, { tier: 'micro' | 'mediana' | 'grande'; label: string; maxAdmins: number; maxTechs: number; monthlyPrice: number }> = {
  'plink_1UrSjBC8zTbL0tf8oahAcTYq': TIER_BY_PRICE['price_1UrSi3C8zTbL0tf8gS9tabZt'],
  'plink_1UrSjDC8zTbL0tf8GPiDhkPr': TIER_BY_PRICE['price_1UrSinC8zTbL0tf8tUvIErVu'],
  'plink_1UrSjFC8zTbL0tf8u7D8K5xz': TIER_BY_PRICE['price_1UrSiqC8zTbL0tf8VHAI9Ynl'],
};

function inferTierFromAmountCentavos(centavos: number) {
  if (centavos >= 340000) return TIER_BY_PRICE['price_1UrSiqC8zTbL0tf8VHAI9Ynl'];
  if (centavos >= 135000) return TIER_BY_PRICE['price_1UrSinC8zTbL0tf8tUvIErVu'];
  return TIER_BY_PRICE['price_1UrSi3C8zTbL0tf8gS9tabZt'];
}

function constantTimeHexEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyStripeSignature(rawBody: string, sigHeader: string, secret: string): Promise<boolean> {
  if (!sigHeader || !secret) return false;
  const parts = sigHeader.split(',').map((p) => p.trim());
  let timestamp = '';
  const signatures: string[] = [];

  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx <= 0) continue;
    const k = p.slice(0, idx);
    const v = p.slice(idx + 1);
    if (k === 't') timestamp = v;
    else if (k === 'v1') signatures.push(v);
  }

  if (!timestamp || signatures.length === 0) return false;
  const tsSec = Number(timestamp);
  if (!Number.isFinite(tsSec) || Math.abs(Math.floor(Date.now() / 1000) - tsSec) > 300) {
    return false;
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${rawBody}`));
  const expectedHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return signatures.some((sig) => constantTimeHexEquals(sig.toLowerCase(), expectedHex));
}

async function findTenantId(
  sb: ReturnType<typeof createClient>,
  opts: { clientRef?: string; subscriptionId?: string; customerId?: string; email?: string }
): Promise<string | null> {
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (opts.clientRef && uuidRe.test(opts.clientRef)) {
    const { data } = await sb.from('tenants').select('id').eq('id', opts.clientRef).maybeSingle();
    if (data?.id) return data.id;
  }
  if (opts.subscriptionId) {
    const { data } = await sb.from('tenants').select('id').eq('stripe_subscription_id', opts.subscriptionId).maybeSingle();
    if (data?.id) return data.id;
  }
  if (opts.customerId) {
    const { data } = await sb.from('tenants').select('id').eq('stripe_customer_id', opts.customerId).maybeSingle();
    if (data?.id) return data.id;
  }
  const cleanEmail = String(opts.email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes('@')) {
    const { data: prof } = await sb
      .from('profiles')
      .select('tenant_id, is_primary_admin')
      .ilike('email', cleanEmail)
      .order('is_primary_admin', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (prof?.tenant_id) return prof.tenant_id;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ error: 'SUPABASE_ENV_MISSING' }), { status: 500 });
    }

    const sb = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    let webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';
    if (!webhookSecret) {
      const { data: internalSec } = await sb.rpc('get_internal_secret', {
        p_secret_key: 'stripe_webhook_signing_secret',
      });
      if (typeof internalSec === 'string') webhookSecret = internalSec;
    }

    if (!webhookSecret) {
      return new Response(JSON.stringify({ error: 'WEBHOOK_SECRET_NOT_CONFIGURED' }), { status: 503 });
    }

    const sigHeader = req.headers.get('stripe-signature') || '';
    const rawBody = await req.text();
    const valid = await verifyStripeSignature(rawBody, sigHeader, webhookSecret);
    if (!valid) {
      return new Response(JSON.stringify({ error: 'Invalid Stripe signature' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const event = JSON.parse(rawBody);
    const eventId = String(event?.id || '');
    const eventType = String(event?.type || '');
    if (!eventId || !eventType) {
      return new Response(JSON.stringify({ error: 'Invalid event payload' }), { status: 400 });
    }

    const { data: claimed } = await sb.rpc('claim_stripe_webhook_event', {
      p_event_id: eventId,
      p_event_type: eventType,
    });
    if (claimed === false) {
      return new Response(JSON.stringify({ received: true, duplicate: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const obj = event?.data?.object || {};

    if (eventType === 'checkout.session.completed') {
      const clientRef = String(obj.client_reference_id || '').trim();
      const customerId = typeof obj.customer === 'string' ? obj.customer : String(obj.customer?.id || '');
      const subscriptionId = typeof obj.subscription === 'string' ? obj.subscription : String(obj.subscription?.id || '');
      const email = String(obj.customer_details?.email || obj.customer_email || '').trim();
      const plinkId = typeof obj.payment_link === 'string' ? obj.payment_link : '';
      const subtotalCentavos = Number(obj.amount_subtotal || obj.amount_total || 110000);
      const totalCentavos = Number(obj.amount_total || subtotalCentavos);
      const discountCentavos = Number(obj.total_details?.amount_discount || 0);

      const tenantId = await findTenantId(sb, { clientRef, subscriptionId, customerId, email });
      if (tenantId) {
        const tierInfo = (plinkId && TIER_BY_PLINK[plinkId]) ? TIER_BY_PLINK[plinkId] : inferTierFromAmountCentavos(subtotalCentavos);
        const subEnd = new Date(Date.now() + 33 * 86400_000).toISOString();
        const paidAmount = Math.round(totalCentavos) / 100;
        const currency = String(obj.currency || 'mxn').toUpperCase();

        await sb
          .from('tenants')
          .update({
            plan_status: 'active',
            plan_tier: tierInfo.tier,
            plan_name: tierInfo.label,
            max_admins: tierInfo.maxAdmins,
            max_technicians: tierInfo.maxTechs,
            monthly_price: paidAmount > 0 ? paidAmount : tierInfo.monthlyPrice,
            currency_code: currency,
            subscription_ends_at: subEnd,
            last_payment_at: new Date().toISOString(),
            suspended_reason: '',
            ...(customerId ? { stripe_customer_id: customerId } : {}),
            ...(subscriptionId ? { stripe_subscription_id: subscriptionId } : {}),
            ...(discountCentavos > 0 ? { founder_discount_active: true } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', tenantId);
      }
    } else if (eventType === 'invoice.paid') {
      const customerId = typeof obj.customer === 'string' ? obj.customer : '';
      const subscriptionId = typeof obj.subscription === 'string'
        ? obj.subscription
        : String(obj.parent?.subscription_details?.subscription || '');
      const email = String(obj.customer_email || '').trim();
      const tenantId = await findTenantId(sb, { subscriptionId, customerId, email });

      if (tenantId) {
        const lines = Array.isArray(obj.lines?.data) ? obj.lines.data : [];
        let matchedTier = null;
        let maxPeriodEndSec = 0;
        for (const ln of lines) {
          const priceId = String(ln?.price?.id || ln?.pricing?.price_details?.price || '');
          if (priceId && TIER_BY_PRICE[priceId]) matchedTier = TIER_BY_PRICE[priceId];
          const pEnd = Number(ln?.period?.end || 0);
          if (pEnd > maxPeriodEndSec) maxPeriodEndSec = pEnd;
        }
        const subtotalCentavos = Number(obj.subtotal || obj.amount_paid || 110000);
        const tierInfo = matchedTier || inferTierFromAmountCentavos(subtotalCentavos);
        const subEnd = maxPeriodEndSec > 0
          ? new Date((maxPeriodEndSec + 2 * 86400) * 1000).toISOString()
          : new Date(Date.now() + 32 * 86400_000).toISOString();
        const paidAmount = Math.round(Number(obj.amount_paid || 0)) / 100;
        const currency = String(obj.currency || 'mxn').toUpperCase();
        const hasDiscount = Array.isArray(obj.total_discount_amounts) && obj.total_discount_amounts.some((d: any) => Number(d?.amount || 0) > 0);

        await sb
          .from('tenants')
          .update({
            plan_status: 'active',
            plan_tier: tierInfo.tier,
            plan_name: tierInfo.label,
            max_admins: tierInfo.maxAdmins,
            max_technicians: tierInfo.maxTechs,
            monthly_price: paidAmount > 0 ? paidAmount : tierInfo.monthlyPrice,
            currency_code: currency,
            subscription_ends_at: subEnd,
            last_payment_at: new Date().toISOString(),
            suspended_reason: '',
            ...(customerId ? { stripe_customer_id: customerId } : {}),
            ...(subscriptionId ? { stripe_subscription_id: subscriptionId } : {}),
            ...(hasDiscount ? { founder_discount_active: true } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', tenantId);

        if (paidAmount > 0) {
          const ref = String(obj.number || obj.id || '');
          await sb.from('subscription_payments').insert({
            tenant_id: tenantId,
            amount: paidAmount,
            currency_code: currency,
            payment_method: 'Stripe / Tarjeta',
            reference: ref,
            days_added: 30,
            notes: `Cobro automático Stripe (${tierInfo.label}${hasDiscount ? ' · Descuento Fundador' : ''})`,
            paid_at: new Date().toISOString(),
          });
        }
      }
    } else if (eventType === 'customer.subscription.updated') {
      const subscriptionId = String(obj.id || '');
      const customerId = typeof obj.customer === 'string' ? obj.customer : '';
      const tenantId = await findTenantId(sb, { subscriptionId, customerId });
      if (tenantId) {
        const items = Array.isArray(obj.items?.data) ? obj.items.data : [];
        const priceId = String(items[0]?.price?.id || '');
        const tierInfo = TIER_BY_PRICE[priceId] || null;
        const periodEndSec = Number(obj.current_period_end || items[0]?.current_period_end || 0);
        const st = String(obj.status || '');

        const patch: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        };
        if (tierInfo) {
          patch.plan_tier = tierInfo.tier;
          patch.plan_name = tierInfo.label;
          patch.max_admins = tierInfo.maxAdmins;
          patch.max_technicians = tierInfo.maxTechs;
        }
        if (periodEndSec > 0) {
          patch.subscription_ends_at = new Date((periodEndSec + 2 * 86400) * 1000).toISOString();
        }
        if (st === 'canceled' || st === 'unpaid') {
          patch.plan_status = 'suspended';
          patch.founder_discount_active = false;
          patch.suspended_reason = 'Suscripción cancelada o impaga en Stripe.';
        } else if (st === 'active') {
          patch.plan_status = 'active';
          patch.suspended_reason = '';
        }
        await sb.from('tenants').update(patch).eq('id', tenantId);
      }
    } else if (eventType === 'customer.subscription.deleted') {
      const subscriptionId = String(obj.id || '');
      const customerId = typeof obj.customer === 'string' ? obj.customer : '';
      const tenantId = await findTenantId(sb, { subscriptionId, customerId });
      if (tenantId) {
        await sb
          .from('tenants')
          .update({
            plan_status: 'suspended',
            founder_discount_active: false,
            stripe_subscription_id: null,
            suspended_reason: 'Tu suscripción de Stripe fue cancelada.',
            updated_at: new Date().toISOString(),
          })
          .eq('id', tenantId);
      }
    } else if (eventType === 'invoice.payment_failed') {
      const customerId = typeof obj.customer === 'string' ? obj.customer : '';
      const subscriptionId = typeof obj.subscription === 'string' ? obj.subscription : '';
      const email = String(obj.customer_email || '').trim();
      const tenantId = await findTenantId(sb, { subscriptionId, customerId, email });
      if (tenantId) {
        const { data: ten } = await sb.from('tenants').select('subscription_ends_at').eq('id', tenantId).maybeSingle();
        const alreadyPast = !ten?.subscription_ends_at || new Date(ten.subscription_ends_at).getTime() <= Date.now();
        if (alreadyPast) {
          await sb
            .from('tenants')
            .update({
              plan_status: 'suspended',
              suspended_reason: 'No se pudo procesar la renovación automática en Stripe. Actualiza tu método de pago.',
              updated_at: new Date().toISOString(),
            })
            .eq('id', tenantId);
        }
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error)?.message || 'Webhook error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
