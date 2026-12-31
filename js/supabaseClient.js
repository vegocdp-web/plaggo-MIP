import { compressImageForUpload } from './utils.js';

export const SUPABASE_URL = 'https://czcqptbxwymswhctoiax.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_2zqR8qGdlxYrvIpZb4D-pQ_7RwkaPYf';
export const STORAGE_BUCKET = 'plaggo-files';

const SYNC_COLLECTIONS = [
  'clients',
  'quotes',
  'workOrders',
  'serviceReports',
  'certificates',
  'inventory',
  'inventoryMovements',
  'kardex',
  'invoices',
  'auditDocuments',
  'archivedDocuments',
  'serviceCatalog',
  'labCatalogCustom',
  'trashBin'
];

let clientInstance = null;
let cloudErrorReporter = null;

export function registerCloudErrorReporter(fn) {
  cloudErrorReporter = typeof fn === 'function' ? fn : null;
}

const IGNORED_CLOUD_ERR_RE = /failed to fetch|networkerror|load failed|network request failed|fetch failed|abort|timeout|timed out|sin conexi[oó]n|offline|jwt|token|expired|expirad|no autenticado|sesi[oó]n|suscripci[oó]n|prueba|venci|pausad|suspendid|l[ií]mite|cupo|ya existe|duplicad|inv[aá]lid|incorrect|no encontrad|m[ií]nimo|sin permiso|permisos|acceso denegado|rate limit|demasiadas|too many|401|429/i;

function notifyCloudTechnicalError(opLabel, err, detail = '') {
  if (!cloudErrorReporter) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const rawMsg = typeof err === 'string'
    ? err
    : (err?.message || err?.error_description || err?.details || '');
  const code = (typeof err === 'object' && err) ? String(err.code || err.status || err.statusCode || '') : '';
  if (!rawMsg && !code) return;
  if (code === '401' || code === '429') return;
  if (IGNORED_CLOUD_ERR_RE.test(rawMsg)) return;
  const summary = `[${opLabel}]${code ? ` (${code})` : ''} ${rawMsg || 'Error técnico en nube'}`;
  const stackInfo = [detail, err?.hint || '', err?.details || ''].filter(Boolean).join(' | ');
  try {
    cloudErrorReporter(summary, stackInfo);
  } catch {
    // Nunca interferir con el flujo normal
  }
}

export function getSupabase() {
  if (!clientInstance && typeof window !== 'undefined' && window.supabase?.createClient) {
    clientInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return clientInstance;
}

async function hasActiveCloudAuth(sb) {
  try {
    const { data } = await sb.auth.getSession();
    return Boolean(data?.session?.user);
  } catch {
    return false;
  }
}

export async function signInCloud(email, password) {
  const sb = getSupabase();
  if (!sb) return { error: { message: 'Librería de Supabase aún no cargada.' } };
  return sb.auth.signInWithPassword({ email: String(email).trim(), password });
}

export async function signUpCloud({ email, password, fullName, companyName, regionCode = 'MX', phone = '' }) {
  const sb = getSupabase();
  if (!sb) return { error: { message: 'Librería de Supabase aún no cargada.' } };

  const res = await sb.auth.signUp({
    email: String(email).trim(),
    password,
    options: {
      data: {
        full_name: fullName,
        company_name: companyName,
        region_code: regionCode,
        phone: String(phone || '').trim()
      }
    }
  });
  if (res.error) return res;

  let tenantId = null;
  if (res.data?.session) {
    const boot = await sb.rpc('bootstrap_tenant', {
      p_company_name: companyName || 'Mi Empresa MIP',
      p_region_code: regionCode || 'MX',
      p_full_name: fullName || 'Administrador',
      p_phone: phone || ''
    });
    if (boot.error) return { data: res.data, error: boot.error };
    tenantId = boot.data?.tenant_id || boot.data?.tenantId || (typeof boot.data === 'string' ? boot.data : null);
  }

  // Si bootstrap_tenant aún no registró legal_acceptances (p. ej. flujo alterno), respaldo cliente
  const newUserId = res.data?.user?.id || res.data?.session?.user?.id || null;
  if (newUserId && res.data?.session && !tenantId) {
    try {
      const { data: versions } = await sb
        .from('legal_document_versions')
        .select('id, document_type')
        .eq('is_active', true)
        .in('document_type', ['terms', 'privacy_dpa']);

      if (Array.isArray(versions) && versions.length > 0) {
        const rows = versions.map((v) => ({
          user_id: newUserId,
          tenant_id: tenantId || null,
          document_version_id: v.id,
          acceptance_method: 'signup_clickwrap',
          accepted_at: new Date().toISOString()
        }));
        await sb.from('legal_acceptances').insert(rows);
      }
    } catch (legalErr) {
      console.warn('No se pudo registrar legal_acceptances:', legalErr?.message || legalErr);
    }
  }
  return res;
}

export async function signOutCloud() {
  const sb = getSupabase();
  if (!sb) return;
  await sb.auth.signOut();
}

export async function sendPasswordResetEmail(email) {
  const sb = getSupabase();
  if (!sb) return { error: { message: 'Librería de Supabase aún no cargada.' } };
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { error: { message: 'Escribe un correo electrónico válido.' } };
  }
  const base = `${window.location.origin}${window.location.pathname.replace(/\/index\.html$/i, '/')}`;
  const redirectTo = `${base.endsWith('/') ? base : `${base}/`}#reset-password`;
  return sb.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
}

export async function updateCloudPassword(newPassword) {
  const sb = getSupabase();
  if (!sb) return { error: { message: 'Librería de Supabase aún no cargada.' } };
  const pwd = String(newPassword || '');
  if (pwd.length < 6) {
    return { error: { message: 'La nueva contraseña debe tener al menos 6 caracteres.' } };
  }
  return sb.auth.updateUser({ password: pwd });
}

export function listenPasswordRecovery(onRecovery) {
  const sb = getSupabase();
  if (!sb || typeof onRecovery !== 'function') return;
  sb.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      onRecovery();
    }
  });
}

export const DEFAULT_PLATFORM_SETTINGS = {
  allow_public_signups: true,
  default_trial_days: 15,
  default_monthly_price: 1100,
  default_currency: 'MXN',
  support_whatsapp: '522297721891',
  support_email: 'soporte@plaggo.app',
  payment_link_url: '',
  payment_instructions: '',
  global_announcement: '',
  maintenance_mode: false
};

export async function fetchPublicPlatformSettings() {
  const sb = getSupabase();
  if (!sb) return { ...DEFAULT_PLATFORM_SETTINGS };
  try {
    const { data, error } = await sb.rpc('get_public_platform_settings');
    if (error || !data || typeof data !== 'object') {
      return { ...DEFAULT_PLATFORM_SETTINGS };
    }
    return { ...DEFAULT_PLATFORM_SETTINGS, ...data };
  } catch {
    return { ...DEFAULT_PLATFORM_SETTINGS };
  }
}

export async function getCloudSessionContext() {
  const sb = getSupabase();
  if (!sb) return null;
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.user) return null;

  const platformSettings = await fetchPublicPlatformSettings();

  let { data: profile, error: profErr } = await sb
    .from('profiles')
    .select('id, tenant_id, role, full_name, email, phone, active, is_super_admin, is_primary_admin, role_title, admin_permissions')
    .eq('id', session.user.id)
    .maybeSingle();

  // Compatibilidad si aún no se ejecutan columnas nuevas en Supabase
  if (profErr && /is_super_admin|is_primary_admin|role_title|admin_permissions/i.test(profErr.message || '')) {
    const fallbackProf = await sb
      .from('profiles')
      .select('id, tenant_id, role, full_name, email, phone, active, is_super_admin')
      .eq('id', session.user.id)
      .maybeSingle();
    if (fallbackProf.error && /is_super_admin/i.test(fallbackProf.error.message || '')) {
      const legacyProf = await sb
        .from('profiles')
        .select('id, tenant_id, role, full_name, email, phone, active')
        .eq('id', session.user.id)
        .maybeSingle();
      profile = legacyProf.data ? { ...legacyProf.data, is_super_admin: false } : null;
      profErr = legacyProf.error;
    } else {
      profile = fallbackProf.data || null;
      profErr = fallbackProf.error;
    }
  }

  if (profErr) return { session, profile: null, tenantRow: null, platformSettings, error: profErr.message };

  // Si el usuario confirmó su correo después del registro y aún no tiene empresa, crearla ahora
  if (!profile) {
    const meta = session.user.user_metadata || {};
    const boot = await sb.rpc('bootstrap_tenant', {
      p_company_name: meta.company_name || 'Mi Empresa MIP',
      p_region_code: meta.region_code || 'MX',
      p_full_name: meta.full_name || session.user.email || 'Administrador',
      p_phone: String(meta.phone || '').trim()
    });
    if (boot.error) return { session, profile: null, tenantRow: null, platformSettings, error: boot.error.message };

    let retry = await sb
      .from('profiles')
      .select('id, tenant_id, role, full_name, email, phone, active, is_super_admin, is_primary_admin, role_title, admin_permissions')
      .eq('id', session.user.id)
      .maybeSingle();
    if (retry.error && /is_super_admin|is_primary_admin|role_title|admin_permissions/i.test(retry.error.message || '')) {
      retry = await sb
        .from('profiles')
        .select('id, tenant_id, role, full_name, email, phone, active')
        .eq('id', session.user.id)
        .maybeSingle();
      if (retry.data) retry.data.is_super_admin = false;
    }
    if (retry.error) return { session, profile: null, tenantRow: null, platformSettings, error: retry.error.message };
    profile = retry.data || null;
  }

  if (!profile) return { session, profile: null, tenantRow: null, platformSettings, error: 'No se encontró perfil para este usuario.' };

  let { data: tenantRow, error: tenErr } = await sb
    .from('tenants')
    .select('id, name, region_code, company_config, plan_status, plan_tier, trial_ends_at, subscription_ends_at, plan_name, monthly_price, currency_code, max_admins, max_technicians, suspended_reason')
    .eq('id', profile.tenant_id)
    .maybeSingle();

  if (tenErr && /plan_tier|subscription_ends_at|plan_name|max_admins|max_technicians|suspended_reason/i.test(tenErr.message || '')) {
    const fallbackTen = await sb
      .from('tenants')
      .select('id, name, region_code, company_config, plan_status, trial_ends_at')
      .eq('id', profile.tenant_id)
      .maybeSingle();
    tenantRow = fallbackTen.data || null;
    tenErr = fallbackTen.error;
  }

  if (tenErr || !tenantRow) return { session, profile, tenantRow: null, platformSettings, error: tenErr?.message || 'No se encontró la empresa en Supabase.' };

  return { session, profile, tenantRow, platformSettings };
}

export async function loadCloudTenantRecords(tenantId) {
  const sb = getSupabase();
  if (!sb || !tenantId) return null;
  const { data, error } = await sb
    .from('tenant_records')
    .select('id, collection, data')
    .eq('tenant_id', tenantId);
  if (error) return null;

  const grouped = {};
  for (const col of SYNC_COLLECTIONS) grouped[col] = [];
  for (const row of data || []) {
    if (grouped[row.collection]) {
      grouped[row.collection].push(row.data);
    }
  }
  return grouped;
}

export async function saveCloudCompanyConfig(tenantId, companyObj) {
  const sb = getSupabase();
  if (!sb || !tenantId || !companyObj) return { ok: false };
  if (!(await hasActiveCloudAuth(sb))) {
    return { ok: false, sessionExpired: true, error: { message: 'Tu sesión en la nube expiró. Vuelve a iniciar sesión para guardar cambios.' } };
  }
  const { error } = await sb
    .from('tenants')
    .update({
      name: companyObj.name || 'Mi Empresa MIP',
      region_code: companyObj.countryCode || 'MX',
      company_config: companyObj,
      updated_at: new Date().toISOString()
    })
    .eq('id', tenantId);
  if (error) {
    notifyCloudTechnicalError('Guardar empresa', error);
    return { ok: false, error: error.message || 'No se pudo guardar la configuración de empresa.' };
  }
  return { ok: true };
}

export async function syncCloudTenantState(tenantId, tenantObj, userId = null, canSyncCollection = null) {
  const sb = getSupabase();
  if (!sb || !tenantId || !tenantObj) return { ok: false };
  if (!(await hasActiveCloudAuth(sb))) {
    return { ok: false, sessionExpired: true, error: { message: 'Tu sesión en la nube expiró. Vuelve a iniciar sesión para guardar cambios.' } };
  }

  // 1. Actualizar configuración de empresa solo si el rol tiene permiso
  if (typeof canSyncCollection !== 'function' || canSyncCollection('__company__')) {
    await sb
      .from('tenants')
      .update({
        name: tenantObj.company?.name || tenantObj.name || 'Mi Empresa MIP',
        region_code: tenantObj.company?.countryCode || tenantObj.regionCode || 'MX',
        company_config: tenantObj.company || {},
        updated_at: new Date().toISOString()
      })
      .eq('id', tenantId);
  }

  // 2. Sincronizar registros por colección permitida para este usuario
  const rows = [];
  for (const col of SYNC_COLLECTIONS) {
    if (typeof canSyncCollection === 'function' && !canSyncCollection(col)) continue;
    const list = Array.isArray(tenantObj[col]) ? tenantObj[col] : [];
    for (const item of list) {
      if (!item?.id) continue;
      rows.push({
        id: String(item.id),
        tenant_id: tenantId,
        collection: col,
        data: item,
        updated_by: userId || null,
        updated_at: new Date().toISOString()
      });
    }
  }

  let lastError = null;
  let lastErrorCol = '';
  const CHUNK_SIZE = 15;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const { error } = await sb
      .from('tenant_records')
      .upsert(chunk, { onConflict: 'tenant_id,collection,id' });
    if (error) {
      for (const singleRow of chunk) {
        const retry = await sb
          .from('tenant_records')
          .upsert(singleRow, { onConflict: 'tenant_id,collection,id' });
        if (retry.error) {
          lastError = retry.error;
          lastErrorCol = singleRow.collection || '';
        }
      }
      if (lastError) {
        console.warn('Error parcial en syncCloudTenantState:', lastError?.message || lastError);
      }
    }
  }
  if (lastError) {
    notifyCloudTechnicalError(`Sincronizar ${lastErrorCol || 'datos'}`, lastError);
    return { ok: false, error: lastError };
  }

  return { ok: true, count: rows.length };
}

export async function upsertCloudRecord(tenantId, collection, item, userId = null) {
  const sb = getSupabase();
  if (!sb || !tenantId || !collection || !item?.id) return { ok: false };
  if (!(await hasActiveCloudAuth(sb))) {
    return { ok: false, sessionExpired: true, error: { message: 'Tu sesión en la nube expiró. Vuelve a iniciar sesión para guardar cambios.' } };
  }
  const { error } = await sb
    .from('tenant_records')
    .upsert({
      id: String(item.id),
      tenant_id: tenantId,
      collection: String(collection),
      data: item,
      updated_by: userId || null,
      updated_at: new Date().toISOString()
    }, { onConflict: 'tenant_id,collection,id' });
  if (error) {
    notifyCloudTechnicalError(`Guardar ${collection}`, error);
    return { ok: false, error };
  }
  return { ok: true };
}

export async function deleteCloudRecord(tenantId, collection, id) {
  const sb = getSupabase();
  if (!sb || !tenantId || !collection || !id) return { ok: false };
  if (!(await hasActiveCloudAuth(sb))) {
    return { ok: false, sessionExpired: true, error: { message: 'Tu sesión en la nube expiró. Vuelve a iniciar sesión para guardar cambios.' } };
  }
  const { error } = await sb
    .from('tenant_records')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('collection', String(collection))
    .eq('id', String(id));
  if (error) {
    notifyCloudTechnicalError(`Eliminar ${collection}`, error);
    return { ok: false, error };
  }
  return { ok: true };
}

export async function uploadCloudFile(tenantId, folder, file) {
  const sb = getSupabase();
  if (!sb || !tenantId || !file) return { error: { message: 'Sin conexión a Storage.' } };
  const readyFile = await compressImageForUpload(file);
  const safeName = `${Date.now()}_${String(readyFile.name || 'archivo').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const path = `${tenantId}/${folder}/${safeName}`;
  const { error } = await sb.storage.from(STORAGE_BUCKET).upload(path, readyFile, {
    upsert: true,
    cacheControl: '31536000',
    contentType: readyFile.type || undefined
  });
  if (error) {
    notifyCloudTechnicalError(`Subir archivo (${folder})`, error);
    return { error };
  }
  return { path, fileName: readyFile.name };
}

export async function getCloudFileUrl(path, expiresIn = 3600) {
  const sb = getSupabase();
  if (!sb || !path) return null;
  const { data } = await sb.storage.from(STORAGE_BUCKET).createSignedUrl(path, expiresIn);
  return data?.signedUrl || null;
}

export async function invokePlaggoAi({ message, history = [], context = {}, techSessionToken = '' }) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible' };
  try {
    const { data, error } = await sb.functions.invoke('plaggo-ai', {
      body: {
        message,
        history,
        context,
        ...(techSessionToken ? { techSessionToken } : {})
      }
    });
    if (error) return { error: error.message || 'Edge Function no disponible' };
    if (data?.error) return { error: data.error };
    return {
      text: data?.text || '',
      sources: Array.isArray(data?.sources) ? data.sources : [],
      provider: data?.provider || 'gemini'
    };
  } catch (err) {
    return { error: err?.message || 'Error de red' };
  }
}

export async function sendCloudEmail({ to, subject, text, html = '', replyTo = '', fromName = '', attachment = null, eventType = '' }) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible' };
  try {
    const { data, error } = await sb.functions.invoke('send-email', {
      body: {
        to,
        subject,
        text,
        html: html || undefined,
        replyTo,
        fromName,
        attachment,
        ...(eventType ? { eventType } : {})
      }
    });
    if (error) return { error: error.message || 'Edge Function send-email no disponible' };
    if (data?.error) return { error: data.error };
    return { ok: true, id: data?.id || null };
  } catch (err) {
    return { error: err?.message || 'Error de red al enviar correo' };
  }
}

export async function sendPublicEventEmail(publicEvent) {
  const sb = getSupabase();
  if (!sb || !publicEvent) return { error: 'Supabase no disponible' };
  try {
    const { data, error } = await sb.functions.invoke('send-email', {
      body: { publicEvent }
    });
    if (error) return { error: error.message || 'No se pudo enviar la notificación' };
    if (data?.error) return { error: data.error };
    return { ok: true, id: data?.id || null };
  } catch (err) {
    return { error: err?.message || 'Error de red al notificar' };
  }
}

export async function fetchSuperAdminDashboard() {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_dashboard');
  if (error) return { error: error.message || 'No se pudo cargar el panel Súper Admin.' };
  return { ok: true, data };
}

export async function superAdminUpdateTenant({
  tenantId,
  planStatus,
  planName = null,
  trialEndsAt = null,
  subscriptionEndsAt = null,
  clearSubscriptionEnd = false,
  monthlyPrice = null,
  currencyCode = null,
  maxAdmins = null,
  maxTechnicians = null,
  adminNotes = null,
  suspendedReason = null
}) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_update_tenant', {
    p_tenant_id: tenantId,
    p_plan_status: planStatus,
    p_plan_name: planName,
    p_trial_ends_at: trialEndsAt,
    p_subscription_ends_at: subscriptionEndsAt,
    p_clear_subscription_end: Boolean(clearSubscriptionEnd),
    p_monthly_price: monthlyPrice,
    p_currency_code: currencyCode,
    p_max_technicians: maxTechnicians,
    p_admin_notes: adminNotes,
    p_suspended_reason: suspendedReason,
    p_max_admins: maxAdmins
  });
  if (error) return { error: error.message || 'No se pudo actualizar la empresa.' };
  return { ok: true, data };
}

export async function superAdminRecordPayment({
  tenantId,
  amount,
  currencyCode = 'MXN',
  paymentMethod = 'Transferencia SPEI',
  reference = '',
  daysAdded = 30,
  notes = '',
  planName = 'Mensual'
}) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_record_payment', {
    p_tenant_id: tenantId,
    p_amount: Number(amount || 0),
    p_currency_code: currencyCode || 'MXN',
    p_payment_method: paymentMethod || 'Transferencia SPEI',
    p_reference: reference || '',
    p_days_added: Number(daysAdded ?? 30),
    p_notes: notes || '',
    p_plan_name: planName || 'Mensual'
  });
  if (error) return { error: error.message || 'No se pudo registrar el pago.' };
  return { ok: true, data };
}

export async function superAdminQuickAction({ tenantId, action, days = 30, reason = '' }) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_quick_action', {
    p_tenant_id: tenantId,
    p_action: action,
    p_days: Number(days || 30),
    p_reason: reason || ''
  });
  if (error) return { error: error.message || 'No se pudo aplicar la acción.' };
  return { ok: true, data };
}

export async function superAdminToggleUser(profileId, active) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_toggle_user', {
    p_profile_id: profileId,
    p_active: Boolean(active)
  });
  if (error) return { error: error.message || 'No se pudo actualizar el usuario.' };
  return { ok: true, data };
}

export async function superAdminDeleteTenant(tenantId) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_delete_tenant', {
    p_tenant_id: tenantId
  });
  if (error) return { error: error.message || 'No se pudo eliminar la empresa.' };
  return { ok: true, data };
}

export async function superAdminUpdateSettings(settings) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_update_settings', {
    p_allow_public_signups: Boolean(settings.allow_public_signups),
    p_default_trial_days: Number(settings.default_trial_days || 15),
    p_default_monthly_price: Number(settings.default_monthly_price || 0),
    p_default_currency: settings.default_currency || 'MXN',
    p_support_whatsapp: settings.support_whatsapp || '',
    p_support_email: settings.support_email || '',
    p_payment_link_url: settings.payment_link_url || '',
    p_payment_instructions: settings.payment_instructions || '',
    p_global_announcement: settings.global_announcement || '',
    p_maintenance_mode: Boolean(settings.maintenance_mode)
  });
  if (error) return { error: error.message || 'No se pudo guardar la configuración global.' };
  return { ok: true, data };
}

export async function submitPaymentProof({
  tenantId,
  amount,
  currencyCode = 'MXN',
  paymentMethod = 'Transferencia SPEI',
  reference = '',
  notes = '',
  file = null,
  notifyEmail = 'vegocdp@gmail.com'
}) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  if (!file) return { error: 'Selecciona la foto o PDF de tu comprobante de pago.' };

  const up = await uploadCloudFile(tenantId, 'payment-proofs', file);
  if (up?.error) {
    return { error: up.error.message || 'No se pudo subir el archivo del comprobante.' };
  }

  const { data, error } = await sb.rpc('submit_payment_proof', {
    p_amount: Number(amount || 0),
    p_currency_code: currencyCode || 'MXN',
    p_payment_method: paymentMethod || 'Transferencia SPEI',
    p_reference: reference || '',
    p_notes: notes || '',
    p_file_path: up.path || '',
    p_file_name: file.name || 'comprobante',
    p_file_mime: file.type || ''
  });

  if (error) {
    return { error: error.message || 'No se pudo registrar el comprobante en la nube.' };
  }

  // Notificar automáticamente por correo al dueño de Plaggo MIP
  if (notifyEmail) {
    const companyName = data?.tenant_name || 'Empresa Plaggo MIP';
    const sender = data?.submitter_name || 'Cliente';
    const senderMail = data?.submitter_email || '';
    await sendCloudEmail({
      to: notifyEmail,
      subject: `Nuevo comprobante de pago — ${companyName} (${Number(amount || 0).toFixed(2)} ${currencyCode})`,
      text: [
        `Se recibió un nuevo comprobante de pago en Plaggo MIP (https://plaggo.app):`,
        ``,
        `Empresa: ${companyName}`,
        `Usuario: ${sender}${senderMail ? ` (${senderMail})` : ''}`,
        `Monto: ${Number(amount || 0).toFixed(2)} ${currencyCode}`,
        `Método: ${paymentMethod}`,
        `Referencia: ${reference || 'Sin referencia'}`,
        `Archivo adjunto en nube: ${file.name}`,
        notes ? `Notas: ${notes}` : '',
        ``,
        `Ingresa a https://plaggo.app -> Súper Admin -> Comprobantes para ver el archivo y aprobar +30 días en 1 clic.`
      ].filter(Boolean).join('\n'),
      replyTo: senderMail || notifyEmail,
      fromName: 'Plaggo MIP — Pagos',
      eventType: 'payment_proof'
    });
  }

  return { ok: true, data };
}

export async function fetchMyPaymentProofs() {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb.rpc('get_my_payment_proofs');
  if (error || !Array.isArray(data)) return [];
  return data;
}

export async function superAdminReviewPaymentProof({
  proofId,
  decision,
  daysAdded = 30,
  amount = null,
  reviewNotes = ''
}) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_review_payment_proof', {
    p_proof_id: proofId,
    p_decision: decision,
    p_days_added: Number(daysAdded ?? 30),
    p_amount: amount === null || amount === '' ? null : Number(amount),
    p_review_notes: reviewNotes || ''
  });
  if (error) return { error: error.message || 'No se pudo revisar el comprobante.' };
  return { ok: true, data };
}

export async function fetchTenantClientPortals() {
  const sb = getSupabase();
  if (!sb) return { ok: false, portals: [], error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_tenant_client_portals');
  if (error) return { ok: false, portals: [], error: error.message || 'Falta ejecutar supabase/client_portal.sql.' };
  return { ok: true, portals: Array.isArray(data) ? data : [] };
}

export async function upsertCloudClientPortal({
  clientId,
  clientName = '',
  enabled = true,
  requirePin = false,
  pin = '',
  clearPin = false,
  portalEmail = '',
  password = '',
  clearPassword = false,
  showBilling = false,
  showTrends = true,
  regenerateToken = false
}) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('upsert_client_portal', {
    p_client_id: String(clientId),
    p_client_name: clientName || '',
    p_enabled: Boolean(enabled),
    p_require_pin: Boolean(requirePin),
    p_pin: pin || '',
    p_clear_pin: Boolean(clearPin),
    p_portal_email: portalEmail || '',
    p_password: password || '',
    p_clear_password: Boolean(clearPassword),
    p_show_billing: Boolean(showBilling),
    p_show_trends: Boolean(showTrends),
    p_regenerate_token: Boolean(regenerateToken)
  });
  if (error) {
    notifyCloudTechnicalError('Portal de cliente', error);
    return { ok: false, error: error.message || 'No se pudo guardar la configuración del portal.' };
  }
  return { ok: Boolean(data?.ok), portal: data?.portal || null, error: data?.error || '' };
}

export async function fetchClientPortalByToken(token, pin = '') {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_client_portal_by_token', {
    p_token: String(token || '').trim(),
    p_pin: String(pin || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo abrir el portal.' };
  return data || { ok: false, error: 'Respuesta inválida del servidor.' };
}

export async function loginClientPortal(email, password) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('client_portal_login', {
    p_email: String(email || '').trim(),
    p_password: String(password || '')
  });
  if (error) return { ok: false, error: error.message || 'No se pudo iniciar sesión en el portal.' };
  return data || { ok: false, error: 'Respuesta inválida del servidor.' };
}

export const CLIENT_DOCS_BUCKET = 'plaggo-client-docs';

export function getClientDocPublicUrl(_filePath) {
  return '';
}

export async function getSignedClientDocumentUrl({ doc, isPortal = false, authCreds = null } = {}) {
  if (!doc) return '';
  if (doc.fileDataUrl) return doc.fileDataUrl;
  const filePath = String(doc.file_path || '').trim();
  if (!filePath) return '';
  const sb = getSupabase();
  if (!sb) return '';

  if (isPortal) {
    try {
      const { data, error } = await sb.functions.invoke('portal-doc-url', {
        body: {
          docId: doc.id,
          ...(authCreds || {})
        }
      });
      if (error || !data?.ok || !data?.signedUrl) return '';
      return String(data.signedUrl);
    } catch {
      return '';
    }
  }

  try {
    const { data, error } = await sb.storage.from(CLIENT_DOCS_BUCKET).createSignedUrl(filePath, 600);
    if (error || !data?.signedUrl) return '';
    return String(data.signedUrl);
  } catch {
    return '';
  }
}

export async function fetchPublicCertificateVerification({ token = '', legacyFolio = '', legacyCompany = '' } = {}) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_public_certificate_verification', {
    p_token: String(token || '').trim(),
    p_legacy_folio: String(legacyFolio || '').trim(),
    p_legacy_company: String(legacyCompany || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo verificar el certificado.' };
  return data || { ok: false, error: 'Certificado no encontrado.' };
}

export async function fetchCloudClientDocuments(clientId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, documents: [], error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_tenant_client_documents', {
    p_client_id: String(clientId || '')
  });
  if (error) return { ok: false, documents: [], error: error.message || 'No se pudieron cargar los documentos.' };
  return { ok: true, documents: Array.isArray(data) ? data : [] };
}

export async function uploadAndSaveClientDocument({
  tenantId,
  clientId,
  category = 'Factura SAT (PDF)',
  title = '',
  referenceCode = '',
  notes = '',
  visibleInPortal = true,
  file = null
}) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  if (!tenantId || !clientId || !file) return { ok: false, error: 'Falta seleccionar un archivo válido.' };

  const readyFile = await compressImageForUpload(file);
  const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  const safeClient = String(clientId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeName = String(readyFile.name || 'documento').replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `${tenantId}/${safeClient}/${rand}_${safeName}`;

  const up = await sb.storage.from(CLIENT_DOCS_BUCKET).upload(filePath, readyFile, {
    upsert: false,
    cacheControl: '31536000',
    contentType: readyFile.type || undefined
  });
  if (up.error) {
    notifyCloudTechnicalError('Subir documento cliente', up.error);
    return { ok: false, error: up.error.message || 'No se pudo subir el archivo a la nube.' };
  }

  const { data, error } = await sb.rpc('add_client_document', {
    p_client_id: String(clientId),
    p_category: category || 'Otro Documento',
    p_title: title || readyFile.name || 'Documento',
    p_reference_code: referenceCode || '',
    p_notes: notes || '',
    p_file_path: filePath,
    p_file_name: readyFile.name || 'documento',
    p_file_mime: readyFile.type || '',
    p_file_size: Number(readyFile.size || 0),
    p_visible_in_portal: Boolean(visibleInPortal)
  });

  if (error) {
    notifyCloudTechnicalError('Registrar documento cliente', error);
    await sb.storage.from(CLIENT_DOCS_BUCKET).remove([filePath]).catch(() => {});
    return { ok: false, error: error.message || 'No se pudo registrar el documento.' };
  }
  return { ok: true, document: data?.document || null };
}

export async function toggleCloudClientDocumentVisibility(docId, visible) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('toggle_client_document_visibility', {
    p_doc_id: docId,
    p_visible: Boolean(visible)
  });
  if (error) return { ok: false, error: error.message || 'No se pudo cambiar la visibilidad.' };
  return { ok: true, data };
}

export async function deleteCloudClientDocument(docId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('delete_client_document', {
    p_doc_id: docId
  });
  if (error) return { ok: false, error: error.message || 'No se pudo eliminar el documento.' };
  if (data?.file_path) {
    await sb.storage.from(CLIENT_DOCS_BUCKET).remove([data.file_path]).catch(() => {});
  }
  return { ok: true };
}

// ============================================================================
// Técnicos en la Nube (Acceso real por Teléfono/Correo + PIN sin usar Auth Admin)
// ============================================================================
const TECH_SYNC_COLLECTIONS = [
  'workOrders',
  'serviceReports',
  'certificates',
  'inventory',
  'inventoryMovements',
  'clients'
];

export async function fetchCloudTechnicians() {
  const sb = getSupabase();
  if (!sb) return { ok: false, technicians: [], error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_tenant_technicians');
  if (error) return { ok: false, technicians: [], error: error.message || 'No se pudieron cargar los técnicos.' };
  return { ok: true, technicians: Array.isArray(data) ? data : [] };
}

export async function upsertCloudTechnician({
  id = '',
  name = '',
  phone = '',
  email = '',
  zone = 'General',
  licenseCode = '',
  status = 'Activo',
  pin = '',
  signatureDataUrl = null
}) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('upsert_tenant_technician', {
    p_id: id || '',
    p_name: name || '',
    p_phone: phone || '',
    p_email: email || '',
    p_zone: zone || 'General',
    p_license_code: licenseCode || '',
    p_status: status || 'Activo',
    p_pin: pin || '',
    p_signature_data_url: signatureDataUrl
  });
  if (error) {
    notifyCloudTechnicalError('Guardar técnico', error);
    return { ok: false, error: error.message || 'No se pudo guardar el técnico.' };
  }
  return { ok: Boolean(data?.ok), technician: data?.technician || null };
}

export async function deleteCloudTechnician(techId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('delete_tenant_technician', { p_id: String(techId || '') });
  if (error) return { ok: false, error: error.message || 'No se pudo eliminar el técnico.' };
  return { ok: true, data };
}

export async function signInTechnicianCloud(identifier, pin) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('technician_cloud_login', {
    p_identifier: String(identifier || '').trim(),
    p_pin: String(pin || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo iniciar sesión como técnico.' };
  return data || { ok: false, error: 'Respuesta inválida del servidor.' };
}

export async function signOutTechnicianCloud(sessionToken) {
  const sb = getSupabase();
  if (!sb || !sessionToken) return { ok: false };
  const { data, error } = await sb.rpc('technician_cloud_logout', {
    p_session_token: String(sessionToken || '').trim()
  });
  if (error) return { ok: false, error: error.message };
  return data || { ok: true };
}

export async function refreshTechnicianCloud(sessionToken) {
  const sb = getSupabase();
  if (!sb || !sessionToken) return { ok: false, error: 'Sin sesión de técnico.' };
  const { data, error } = await sb.rpc('technician_cloud_refresh', {
    p_session_token: String(sessionToken).trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo actualizar la ruta.' };
  return data || { ok: false, error: 'Respuesta inválida del servidor.' };
}

export async function syncTechnicianCloudRecords(sessionToken, tenantObj) {
  const sb = getSupabase();
  if (!sb || !sessionToken || !tenantObj) return { ok: false };
  const rows = [];
  for (const col of TECH_SYNC_COLLECTIONS) {
    const list = Array.isArray(tenantObj[col]) ? tenantObj[col] : [];
    for (const item of list) {
      if (!item?.id) continue;
      rows.push({ id: String(item.id), collection: col, data: item });
    }
  }
  const { data, error } = await sb.rpc('technician_cloud_sync', {
    p_session_token: String(sessionToken).trim(),
    p_rows: rows
  });
  if (error) {
    notifyCloudTechnicalError('Sincronizar técnico', error);
    return { ok: false, error };
  }
  if (data && data.ok === false) {
    if (!data.expired) notifyCloudTechnicalError('Sincronizar técnico', data.error);
    return { ok: false, expired: Boolean(data.expired), error: data.error };
  }
  return { ok: true, count: data?.count || 0 };
}

// ============================================================================
// Aprobación en línea de Cotizaciones (#quote=<TOKEN>)
// ============================================================================
export async function createOrGetQuoteLink(quoteId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('create_or_get_quote_link', {
    p_quote_id: String(quoteId || '')
  });
  if (error) {
    notifyCloudTechnicalError('Enlace cotización', error);
    return { ok: false, error: error.message || 'Falta ejecutar supabase/quote_approval.sql en Supabase.' };
  }
  return data || { ok: false, error: 'No se pudo generar el enlace.' };
}

export async function fetchPublicQuoteByToken(token) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_public_quote_by_token', {
    p_token: String(token || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo cargar la cotización.' };
  return data || { ok: false, error: 'Enlace inválido.' };
}

export async function respondPublicQuote({ token, decision, signerName = '', notes = '' }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('respond_public_quote', {
    p_token: String(token || '').trim(),
    p_decision: String(decision || ''),
    p_signer_name: String(signerName || '').trim(),
    p_notes: String(notes || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo registrar tu respuesta.' };
  return data || { ok: false, error: 'Respuesta inválida.' };
}

// ============================================================================
// Buzón de Reportes y Peticiones de Clientes (Portal -> Proveedor)
// ============================================================================
export async function fetchClientPortalRequests({ token = '', pin = '', email = '', password = '' }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.', requests: [] };
  const { data, error } = await sb.rpc('get_client_portal_requests', {
    p_token: String(token || '').trim(),
    p_pin: String(pin || '').trim(),
    p_email: String(email || '').trim(),
    p_password: String(password || '')
  });
  if (error) return { ok: false, error: error.message || 'Falta ejecutar supabase/client_requests.sql.', requests: [] };
  return data || { ok: false, requests: [] };
}

export async function submitClientPortalRequest({
  token = '',
  pin = '',
  email = '',
  password = '',
  requestType = 'plaga',
  urgency = 'normal',
  branchName = '',
  senderName = '',
  message = ''
}) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('submit_client_portal_request', {
    p_token: String(token || '').trim(),
    p_pin: String(pin || '').trim(),
    p_email: String(email || '').trim(),
    p_password: String(password || ''),
    p_request_type: String(requestType || 'plaga'),
    p_urgency: String(urgency || 'normal'),
    p_branch_name: String(branchName || '').trim(),
    p_sender_name: String(senderName || '').trim(),
    p_message: String(message || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo enviar el reporte o petición.' };
  return data || { ok: false, error: 'Respuesta inválida.' };
}

export async function fetchTenantClientRequests() {
  const sb = getSupabase();
  if (!sb) return { ok: false, requests: [] };
  const { data, error } = await sb.rpc('get_tenant_client_requests');
  if (error) return { ok: false, error: error.message || '', requests: [] };
  return data || { ok: false, requests: [] };
}

export async function updateTenantClientRequest({ requestId, status, providerNotes = '', workOrderId = '' }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('update_tenant_client_request', {
    p_request_id: String(requestId || ''),
    p_status: String(status || 'en_atencion'),
    p_provider_notes: String(providerNotes || ''),
    p_work_order_id: String(workOrderId || '')
  });
  if (error) return { ok: false, error: error.message || 'No se pudo actualizar la solicitud.' };
  return data || { ok: false, error: 'No se pudo actualizar.' };
}

// --- Gestión de Múltiples Administradores e Invitaciones ---
export async function fetchCloudTenantAdmins() {
  const sb = getSupabase();
  if (!sb) return { ok: false, admins: [], invites: [] };
  const { data, error } = await sb.rpc('list_tenant_admins');
  if (error) return { ok: false, error: error.message || '', admins: [], invites: [] };
  return data || { ok: false, admins: [], invites: [] };
}

export async function createCloudAdminInvite({ fullName, email, roleTitle = 'Administrador', permissions = null }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('create_admin_invite', {
    p_full_name: String(fullName || '').trim(),
    p_email: String(email || '').trim().toLowerCase(),
    p_role_title: String(roleTitle || 'Administrador').trim(),
    p_permissions: permissions
  });
  if (error) return { ok: false, error: error.message || 'No se pudo crear la invitación. Verifica haber ejecutado supabase/multi_admins.sql.' };
  return data || { ok: false, error: 'Respuesta inválida.' };
}

export async function revokeCloudAdminInvite(inviteId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('revoke_admin_invite', {
    p_invite_id: String(inviteId || '')
  });
  if (error) return { ok: false, error: error.message || 'No se pudo revocar la invitación.' };
  return data || { ok: false, error: 'No se pudo revocar.' };
}

export async function updateCloudTenantAdmin({ profileId, roleTitle = null, permissions = null, active = null }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('update_tenant_admin', {
    p_profile_id: String(profileId || ''),
    p_role_title: roleTitle,
    p_permissions: permissions,
    p_active: typeof active === 'boolean' ? active : null
  });
  if (error) return { ok: false, error: error.message || 'No se pudo actualizar el administrador.' };
  return data || { ok: false, error: 'No se pudo actualizar.' };
}

export async function fetchAdminInvitePublic(token) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_admin_invite_public', {
    p_token: String(token || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo consultar la invitación.' };
  return data || { ok: false, error: 'Invitación no encontrada.' };
}

export async function acceptCloudAdminInvite(token) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('accept_admin_invite', {
    p_token: String(token || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo aceptar la invitación.' };
  return data || { ok: false, error: 'No se pudo aceptar la invitación.' };
}

export async function signUpInvitedAdmin({ email, password, fullName, token, existingAccount = false }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Librería de Supabase aún no cargada.' };

  const cleanEmail = String(email || '').trim().toLowerCase();
  if (existingAccount) {
    const signInRes = await sb.auth.signInWithPassword({ email: cleanEmail, password });
    if (signInRes.error) return { ok: false, error: signInRes.error.message || 'Credenciales incorrectas.' };
  } else {
    const signUpRes = await sb.auth.signUp({
      email: cleanEmail,
      password,
      options: { data: { full_name: String(fullName || '').trim() } }
    });
    if (signUpRes.error) return { ok: false, error: signUpRes.error.message || 'No se pudo crear tu cuenta.' };
    if (!signUpRes.data?.session) {
      return {
        ok: true,
        needsEmailConfirm: true,
        message: 'Cuenta creada. Confirma tu correo y vuelve a abrir este enlace de invitación para entrar a tu empresa.'
      };
    }
  }

  const acc = await acceptCloudAdminInvite(token);
  if (!acc?.ok) return { ok: false, error: acc?.error || 'No se pudo vincular tu cuenta a la empresa.' };
  return { ok: true, tenantId: acc.tenantId };
}

// --- Confirmación de servicio 24 h antes (#confirm=<TOKEN>) ---
export async function createOrGetServiceConfirmationLink(workOrderId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('create_or_get_service_confirmation_link', {
    p_work_order_id: String(workOrderId || '').trim()
  });
  if (error) {
    notifyCloudTechnicalError('Enlace confirmación', error);
    return { ok: false, error: error.message || 'No se pudo generar el enlace de confirmación.' };
  }
  return data || { ok: false, error: 'Respuesta inválida.' };
}

export async function fetchPublicServiceConfirmation(token) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('get_public_service_confirmation', {
    p_token: String(token || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo cargar la orden de trabajo.' };
  return data || { ok: false, error: 'Enlace no encontrado.' };
}

export async function respondPublicServiceConfirmation({ token, decision, name = '', notes = '' }) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('respond_public_service_confirmation', {
    p_token: String(token || '').trim(),
    p_decision: String(decision || 'confirmed'),
    p_name: String(name || '').trim(),
    p_notes: String(notes || '').trim()
  });
  if (error) return { ok: false, error: error.message || 'No se pudo guardar tu respuesta.' };
  return data || { ok: false, error: 'Respuesta inválida.' };
}

// --- Reportes Técnicos de Errores (0 correos, auto-limpieza en BD) ---
export async function submitErrorReport({
  source = 'auto',
  route = '',
  errorMessage = '',
  errorStack = '',
  userDescription = '',
  deviceInfo = '',
  appVersion = '',
  fingerprint = '',
  reporterName = '',
  userRole = ''
}) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  try {
    const { data, error } = await sb.rpc('submit_error_report', {
      p_source: source === 'manual' ? 'manual' : 'auto',
      p_route: String(route || ''),
      p_error_message: String(errorMessage || ''),
      p_error_stack: String(errorStack || ''),
      p_user_description: String(userDescription || '').trim(),
      p_device_info: String(deviceInfo || ''),
      p_app_version: String(appVersion || ''),
      p_fingerprint: String(fingerprint || ''),
      p_reporter_name: String(reporterName || ''),
      p_user_role: String(userRole || '')
    });
    if (error) return { ok: false, error: error.message || 'No se pudo registrar el reporte.' };
    return data || { ok: false, error: 'Respuesta inválida.' };
  } catch (err) {
    return { ok: false, error: err?.message || 'Error de red al enviar el reporte.' };
  }
}

export async function superAdminResolveErrorReport(reportId, status = 'resolved', adminNotes = '') {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_resolve_error_report', {
    p_report_id: String(reportId || ''),
    p_status: status === 'open' ? 'open' : 'resolved',
    p_admin_notes: String(adminNotes || '')
  });
  if (error) return { ok: false, error: error.message || 'No se pudo actualizar el reporte.' };
  return data || { ok: true };
}

export async function superAdminDeleteErrorReport(reportId) {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_delete_error_report', {
    p_report_id: String(reportId || '')
  });
  if (error) return { ok: false, error: error.message || 'No se pudo eliminar el reporte.' };
  return data || { ok: true };
}

export async function superAdminClearResolvedErrors() {
  const sb = getSupabase();
  if (!sb) return { ok: false, error: 'Supabase no disponible.' };
  const { data, error } = await sb.rpc('super_admin_clear_resolved_errors');
  if (error) return { ok: false, error: error.message || 'No se pudieron limpiar los reportes resueltos.' };
  return data || { ok: true };
}
