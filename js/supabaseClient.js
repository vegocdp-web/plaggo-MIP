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
  'invoices',
  'auditDocuments',
  'archivedDocuments',
  'serviceCatalog',
  'labCatalogCustom'
];

let clientInstance = null;

export function getSupabase() {
  if (!clientInstance && typeof window !== 'undefined' && window.supabase?.createClient) {
    clientInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return clientInstance;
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
        region_code: regionCode
      }
    }
  });
  if (res.error) return res;

  if (res.data?.session) {
    const boot = await sb.rpc('bootstrap_tenant', {
      p_company_name: companyName || 'Mi Empresa MIP',
      p_region_code: regionCode || 'MX',
      p_full_name: fullName || 'Administrador',
      p_phone: phone || ''
    });
    if (boot.error) return { data: res.data, error: boot.error };
  }
  return res;
}

export async function signOutCloud() {
  const sb = getSupabase();
  if (!sb) return;
  await sb.auth.signOut();
}

export async function getCloudSessionContext() {
  const sb = getSupabase();
  if (!sb) return null;
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.user) return null;

  let { data: profile, error: profErr } = await sb
    .from('profiles')
    .select('id, tenant_id, role, full_name, email, phone, active')
    .eq('id', session.user.id)
    .maybeSingle();

  if (profErr) return { session, profile: null, tenantRow: null, error: profErr.message };

  // Si el usuario confirmó su correo después del registro y aún no tiene empresa, crearla ahora
  if (!profile) {
    const meta = session.user.user_metadata || {};
    const boot = await sb.rpc('bootstrap_tenant', {
      p_company_name: meta.company_name || 'Mi Empresa MIP',
      p_region_code: meta.region_code || 'MX',
      p_full_name: meta.full_name || session.user.email || 'Administrador',
      p_phone: ''
    });
    if (boot.error) return { session, profile: null, tenantRow: null, error: boot.error.message };

    const retry = await sb
      .from('profiles')
      .select('id, tenant_id, role, full_name, email, phone, active')
      .eq('id', session.user.id)
      .maybeSingle();
    if (retry.error) return { session, profile: null, tenantRow: null, error: retry.error.message };
    profile = retry.data || null;
  }

  if (!profile) return { session, profile: null, tenantRow: null, error: 'No se encontró perfil para este usuario.' };

  const { data: tenantRow, error: tenErr } = await sb
    .from('tenants')
    .select('id, name, region_code, company_config, plan_status, trial_ends_at')
    .eq('id', profile.tenant_id)
    .maybeSingle();

  if (tenErr || !tenantRow) return { session, profile, tenantRow: null, error: tenErr?.message || 'No se encontró la empresa en Supabase.' };

  return { session, profile, tenantRow };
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

export async function syncCloudTenantState(tenantId, tenantObj, userId = null) {
  const sb = getSupabase();
  if (!sb || !tenantId || !tenantObj) return { ok: false };

  // 1. Actualizar configuración de empresa
  await sb
    .from('tenants')
    .update({
      name: tenantObj.company?.name || tenantObj.name || 'Mi Empresa MIP',
      region_code: tenantObj.regionCode || 'MX',
      company_config: tenantObj.company || {},
      updated_at: new Date().toISOString()
    })
    .eq('id', tenantId);

  // 2. Sincronizar registros por colección
  const rows = [];
  for (const col of SYNC_COLLECTIONS) {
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

  if (rows.length > 0) {
    const { error } = await sb
      .from('tenant_records')
      .upsert(rows, { onConflict: 'tenant_id,collection,id' });
    if (error) return { ok: false, error };
  }
  return { ok: true, count: rows.length };
}

export async function uploadCloudFile(tenantId, folder, file) {
  const sb = getSupabase();
  if (!sb || !tenantId || !file) return { error: { message: 'Sin conexión a Storage.' } };
  const safeName = `${Date.now()}_${String(file.name || 'archivo').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const path = `${tenantId}/${folder}/${safeName}`;
  const { error } = await sb.storage.from(STORAGE_BUCKET).upload(path, file, { upsert: true });
  if (error) return { error };
  return { path, fileName: file.name };
}

export async function getCloudFileUrl(path, expiresIn = 3600) {
  const sb = getSupabase();
  if (!sb || !path) return null;
  const { data } = await sb.storage.from(STORAGE_BUCKET).createSignedUrl(path, expiresIn);
  return data?.signedUrl || null;
}

export async function invokePlaggoAi({ message, history = [], context = {} }) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible' };
  try {
    const { data, error } = await sb.functions.invoke('plaggo-ai', {
      body: { message, history, context }
    });
    if (error) return { error: error.message || 'Edge Function no disponible' };
    if (data?.error) return { error: data.error };
    return { text: data?.text || '', provider: data?.provider || 'gemini' };
  } catch (err) {
    return { error: err?.message || 'Error de red' };
  }
}

export async function sendCloudEmail({ to, subject, text, replyTo = '', fromName = '', attachment = null }) {
  const sb = getSupabase();
  if (!sb) return { error: 'Supabase no disponible' };
  try {
    const { data, error } = await sb.functions.invoke('send-email', {
      body: { to, subject, text, replyTo, fromName, attachment }
    });
    if (error) return { error: error.message || 'Edge Function send-email no disponible' };
    if (data?.error) return { error: data.error };
    return { ok: true, id: data?.id || null };
  } catch (err) {
    return { error: err?.message || 'Error de red al enviar correo' };
  }
}
