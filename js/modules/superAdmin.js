import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import {
  DEFAULT_PLATFORM_SETTINGS,
  fetchSuperAdminDashboard,
  getCloudFileUrl,
  sendCloudEmail,
  superAdminClearResolvedErrors,
  superAdminDeleteErrorReport,
  superAdminDeleteTenant,
  superAdminQuickAction,
  superAdminRecordPayment,
  superAdminResolveErrorReport,
  superAdminReviewPaymentProof,
  superAdminToggleUser,
  superAdminUpdateSettings,
  superAdminUpdateTenant
} from '../supabaseClient.js';
import { buildWhatsAppUrl, escapeHtml, formatDate, formatDateTime } from '../utils.js';

let activeTab = 'tenants';
let tenantFilter = 'all';
let errorFilter = 'open';
let searchTerm = '';
let userSearch = '';
let paymentSearch = '';
let dashboardCache = null;
let loadingState = false;
let loadError = '';

const CURRENCIES = ['MXN', 'USD', 'COP', 'CLP', 'PEN', 'ARS', 'GTQ', 'CRC', 'DOP', 'EUR'];
const PAYMENT_METHODS = ['Transferencia SPEI', 'Mercado Pago', 'Stripe / Tarjeta', 'Link de pago', 'Depósito / Efectivo', 'Otro'];

function fmtAmount(amount, currency = 'MXN') {
  const num = Number(amount || 0);
  try {
    return `${new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)} ${currency}`;
  } catch {
    return `$${num.toFixed(2)} ${currency}`;
  }
}

function toDateInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dateInputToEndOfDayISO(dateStr) {
  if (!dateStr) return null;
  return new Date(`${dateStr}T23:59:59`).toISOString();
}

function getTenantComputedStatus(t) {
  const now = Date.now();
  if (t.plan_status === 'suspended') {
    const pausedSecs = Number(t.trial_paused_remaining_seconds || 0);
    if (pausedSecs > 0) {
      const pausedDays = Math.max(1, Math.ceil(pausedSecs / 86400));
      return {
        key: 'paused_trial',
        label: `Prueba Pausada (${pausedDays}d)`,
        badge: 'badge-warn',
        isBlocked: true,
        isPausedTrial: true,
        expiresAt: null,
        daysLeft: pausedDays,
        pausedAt: t.trial_paused_at || null
      };
    }
    return { key: 'suspended', label: 'Suspendida', badge: 'badge-danger', isBlocked: true, expiresAt: null, daysLeft: 0 };
  }
  if (t.plan_status === 'trial') {
    const exp = t.trial_ends_at ? new Date(t.trial_ends_at).getTime() : 0;
    const msLeft = exp - now;
    const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
    if (msLeft <= 0) {
      return { key: 'expired', label: 'Prueba Vencida', badge: 'badge-danger', isBlocked: true, expiresAt: t.trial_ends_at, daysLeft: 0 };
    }
    if (daysLeft <= 2) {
      return { key: 'expiring', label: `Prueba (${daysLeft}d)`, badge: 'badge-warn', isBlocked: false, expiresAt: t.trial_ends_at, daysLeft };
    }
    return { key: 'trial', label: `Prueba (${daysLeft}d)`, badge: 'badge-info', isBlocked: false, expiresAt: t.trial_ends_at, daysLeft };
  }
  // plan_status === 'active'
  if (!t.subscription_ends_at) {
    return { key: 'lifetime', label: 'Vitalicia', badge: 'badge-primary', isBlocked: false, expiresAt: null, daysLeft: null };
  }
  const exp = new Date(t.subscription_ends_at).getTime();
  const msLeft = exp - now;
  const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
  if (msLeft <= 0) {
    return { key: 'expired', label: 'Mensualidad Vencida', badge: 'badge-danger', isBlocked: true, expiresAt: t.subscription_ends_at, daysLeft: 0 };
  }
  if (daysLeft <= 5) {
    return { key: 'expiring', label: `Por vencer (${daysLeft}d)`, badge: 'badge-warn', isBlocked: false, expiresAt: t.subscription_ends_at, daysLeft };
  }
  return { key: 'active', label: `Activa (${daysLeft}d)`, badge: 'badge-ok', isBlocked: false, expiresAt: t.subscription_ends_at, daysLeft };
}

function getPrimaryContact(t) {
  const admin = (t.profiles || []).find((p) => p.role === 'admin') || (t.profiles || [])[0] || {};
  return {
    name: admin.full_name || 'Sin titular',
    email: admin.email || t.company_email || '',
    phone: admin.phone || t.company_phone || ''
  };
}

function buildLocalPreviewData() {
  const state = store.getState();
  const now = Date.now();
  return {
    isLocalPreview: true,
    settings: { ...DEFAULT_PLATFORM_SETTINGS, ...store.getPlatformSettings() },
    tenants: (state.tenants || []).map((t, idx) => ({
      id: t.id,
      name: t.company?.name || t.name || 'Empresa Demo',
      region_code: t.company?.countryCode || 'MX',
      plan_status: idx === 0 ? 'active' : 'trial',
      plan_name: idx === 0 ? 'Dueño / Vitalicio' : 'Prueba 15 días',
      trial_ends_at: new Date(now + 4 * 86400000).toISOString(),
      subscription_ends_at: idx === 0 ? null : new Date(now + 18 * 86400000).toISOString(),
      monthly_price: idx === 0 ? 0 : 499,
      currency_code: 'MXN',
      max_admins: 2,
      max_technicians: 5,
      admin_notes: idx === 0 ? 'Cuenta principal de prueba local' : 'Prospecto demo',
      suspended_reason: '',
      last_payment_at: null,
      created_at: new Date(now - (idx + 1) * 86400000 * 3).toISOString(),
      company_email: t.company?.email || '',
      company_phone: t.company?.phone || '',
      profiles: (t.administrators || []).map((a, aIdx) => ({
        id: a.id,
        full_name: a.name,
        email: a.email,
        phone: t.company?.phone || '',
        role: 'admin',
        active: a.status === 'Activo',
        is_super_admin: idx === 0 && aIdx === 0,
        created_at: new Date(now - 86400000 * 5).toISOString()
      })),
      stats: {
        clients: (t.clients || []).length,
        quotes: (t.quotes || []).length,
        workOrders: (t.workOrders || []).length,
        certificates: (t.certificates || []).length,
        invoices: (t.invoices || []).length,
        totalRecords: (t.clients || []).length + (t.workOrders || []).length + (t.certificates || []).length
      },
      total_paid: 0,
      payments_count: 0
    })),
    payments: [],
    proofs: []
  };
}

function openReviewProofModal(proof, onDone) {
  const isPending = proof.status === 'pending';
  const isPdf = /pdf/i.test(proof.file_mime || '') || /\.pdf$/i.test(proof.file_name || '');

  openModal({
    title: `Comprobante de Pago — ${proof.tenant_name}`,
    size: 'lg',
    bodyHtml: `
      <div class="grid-2" style="margin-bottom:12px;">
        <div class="card" style="padding:12px;background:var(--surface-alt);">
          <div class="text-xs text-muted">Empresa / Usuario</div>
          <div class="fw-700">${escapeHtml(proof.tenant_name)}</div>
          <div class="text-xs text-secondary">${escapeHtml(proof.submitter_name)} (${escapeHtml(proof.submitter_email || '—')})</div>
          <div class="text-xs text-muted" style="margin-top:6px;">Enviado: ${escapeHtml(formatDateTime(proof.created_at))}</div>
        </div>
        <div class="card" style="padding:12px;background:var(--surface-alt);">
          <div class="text-xs text-muted">Datos reportados</div>
          <div class="fw-700 text-ok" style="font-size:16px;">${escapeHtml(fmtAmount(proof.amount, proof.currency_code || 'MXN'))}</div>
          <div class="text-xs">${escapeHtml(proof.payment_method)} · Ref: <span class="mono">${escapeHtml(proof.reference || '—')}</span></div>
          ${proof.notes ? `<div class="text-xs text-secondary" style="margin-top:4px;">Nota: ${escapeHtml(proof.notes)}</div>` : ''}
        </div>
      </div>

      <div class="card" style="padding:12px;margin-bottom:14px;text-align:center;background:#f8fafc;">
        <div class="text-xs fw-600 text-muted" style="margin-bottom:8px;">Archivo adjunto: ${escapeHtml(proof.file_name || 'comprobante')}</div>
        <div id="sa-proof-preview-host" class="text-sm text-muted" style="padding:16px;">Cargando vista previa segura...</div>
      </div>

      ${isPending ? `
        <form id="sa-review-proof-form">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label">Monto a registrar *</label>
              <input type="number" step="0.01" min="0" class="input" name="amount" required value="${Number(proof.amount || 0)}">
            </div>
            <div class="form-group">
              <label class="form-label">Días de acceso a sumar *</label>
              <select class="select" name="daysAdded">
                <option value="30" selected>+30 días (Mensual)</option>
                <option value="60">+60 días (Bimestral)</option>
                <option value="90">+90 días (Trimestral)</option>
                <option value="180">+180 días (Semestral)</option>
                <option value="365">+365 días (Anual)</option>
                <option value="0">Sin vencimiento (Vitalicio)</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Nota de revisión (si rechazas, el cliente verá este motivo)</label>
            <input class="input" name="reviewNotes" placeholder="Ej. Transferencia verificada en BBVA / o Comprobante ilegible">
          </div>
        </form>
      ` : `
        <div class="alert ${proof.status === 'approved' ? 'alert-ok' : 'alert-danger'}">
          <div class="text-sm">
            <strong>Estado:</strong> ${proof.status === 'approved' ? `Aprobado (+${proof.days_added} días)` : 'Rechazado'}
            ${proof.reviewed_at ? ` · ${escapeHtml(formatDateTime(proof.reviewed_at))}` : ''}
            ${proof.review_notes ? `<div class="text-xs" style="margin-top:4px;">${escapeHtml(proof.review_notes)}</div>` : ''}
          </div>
        </div>
      `}
    `,
    footerHtml: isPending ? `
      <button type="button" class="btn" data-modal-close>Cerrar</button>
      <button type="button" class="btn btn-danger" id="sa-proof-reject-btn">${icon('x', 15)} Rechazar</button>
      <button type="button" class="btn btn-ok" id="sa-proof-approve-btn">${icon('check', 15)} Aprobar y Activar</button>
    ` : `<button type="button" class="btn btn-primary" data-modal-close>Cerrar</button>`,
    async onMount(modalEl) {
      const host = modalEl.querySelector('#sa-proof-preview-host');
      if (host) {
        if (!proof.file_path) {
          host.innerHTML = '<span class="text-muted text-xs">No se adjuntó archivo.</span>';
        } else {
          const url = await getCloudFileUrl(proof.file_path, 600);
          if (!url) {
            host.innerHTML = '<span class="text-danger text-xs">No se pudo generar el enlace seguro del archivo.</span>';
          } else if (isPdf) {
            host.innerHTML = `
              <iframe src="${escapeHtml(url)}" style="width:100%;height:340px;border:1px solid var(--border);border-radius:8px;background:#fff;"></iframe>
              <div style="margin-top:8px;"><a class="btn btn-sm btn-primary" href="${escapeHtml(url)}" target="_blank" rel="noopener">${icon('download', 14)} Abrir / Descargar PDF</a></div>
            `;
          } else {
            host.innerHTML = `
              <img src="${escapeHtml(url)}" alt="Comprobante de pago" style="max-width:100%;max-height:360px;border-radius:8px;border:1px solid var(--border);object-fit:contain;background:#fff;">
              <div style="margin-top:8px;"><a class="btn btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener">${icon('download', 14)} Abrir imagen completa</a></div>
            `;
          }
        }
      }

      if (!isPending) return;

      const submitDecision = async (decision, btn) => {
        if (dashboardCache?.isLocalPreview) {
          showToast('Vista previa local: revisa comprobantes desde plaggo.app.', 'warn');
          return;
        }
        const form = modalEl.querySelector('#sa-review-proof-form');
        if (decision === 'approved' && !form.reportValidity()) return;
        const fd = new FormData(form);
        btn.disabled = true;
        btn.textContent = decision === 'approved' ? 'Activando...' : 'Rechazando...';

        const res = await superAdminReviewPaymentProof({
          proofId: proof.id,
          decision,
          daysAdded: Number(fd.get('daysAdded') ?? 30),
          amount: Number(fd.get('amount') ?? proof.amount ?? 0),
          reviewNotes: String(fd.get('reviewNotes') || '')
        });
        if (!res.ok) {
          btn.disabled = false;
          btn.textContent = decision === 'approved' ? 'Aprobar y Activar' : 'Rechazar';
          showToast(res.error || 'No se pudo procesar la revisión.', 'danger');
          return;
        }
        closeModal();
        showToast(decision === 'approved' ? `Pago aprobado y suscripción activada para ${proof.tenant_name}.` : 'Comprobante rechazado.', decision === 'approved' ? 'ok' : 'info');
        onDone();
      };

      modalEl.querySelector('#sa-proof-approve-btn')?.addEventListener('click', (e) => submitDecision('approved', e.currentTarget));
      modalEl.querySelector('#sa-proof-reject-btn')?.addEventListener('click', (e) => submitDecision('rejected', e.currentTarget));
    }
  });
}

function downloadCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openPaymentModal(tenant, tenantsList, settings, onDone) {
  const defaultPrice = Number(tenant?.monthly_price || settings?.default_monthly_price || 1100);
  const defaultCurrency = tenant?.currency_code || settings?.default_currency || 'MXN';

  openModal({
    title: tenant ? `Registrar Pago y Renovar — ${tenant.name}` : 'Registrar Pago de Suscripción',
    size: 'md',
    bodyHtml: `
      <form id="sa-payment-form">
        ${!tenant ? `
          <div class="form-group">
            <label class="form-label">Empresa *</label>
            <select class="select" name="tenantId" required>
              ${tenantsList.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${escapeHtml(getPrimaryContact(t).email || t.region_code)})</option>`).join('')}
            </select>
          </div>
        ` : `<input type="hidden" name="tenantId" value="${escapeHtml(tenant.id)}">`}

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Monto recibido *</label>
            <input type="number" step="0.01" min="0" class="input" name="amount" required value="${defaultPrice}">
          </div>
          <div class="form-group">
            <label class="form-label">Moneda</label>
            <select class="select" name="currencyCode">
              ${CURRENCIES.map((c) => `<option value="${c}" ${c === defaultCurrency ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Periodo a activar *</label>
            <select class="select" name="daysAdded" id="sa-pay-days">
              <option value="30" selected>+30 días (Mensual)</option>
              <option value="60">+60 días (Bimestral)</option>
              <option value="90">+90 días (Trimestral)</option>
              <option value="180">+180 días (Semestral)</option>
              <option value="365">+365 días (Anual)</option>
              <option value="0">Sin vencimiento (Vitalicio)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nombre del Plan</label>
            <input class="input" name="planName" id="sa-pay-plan" value="Mensual">
          </div>
          <div class="form-group">
            <label class="form-label">Método de pago</label>
            <select class="select" name="paymentMethod">
              ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Folio / Referencia</label>
            <input class="input mono" name="reference" placeholder="Ej. SPEI-849201">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Notas internas</label>
          <textarea class="textarea" name="notes" rows="2" placeholder="Comprobante recibido por WhatsApp, factura enviada, etc."></textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-ok" id="sa-save-payment-btn">${icon('check', 15)} Guardar Pago y Activar</button>
    `,
    onMount(modalEl) {
      const daysSel = modalEl.querySelector('#sa-pay-days');
      const planInp = modalEl.querySelector('#sa-pay-plan');
      daysSel?.addEventListener('change', () => {
        const d = Number(daysSel.value);
        if (d === 30) planInp.value = 'Mensual';
        else if (d === 60) planInp.value = 'Bimestral';
        else if (d === 90) planInp.value = 'Trimestral';
        else if (d === 180) planInp.value = 'Semestral';
        else if (d === 365) planInp.value = 'Anual';
        else if (d === 0) planInp.value = 'Vitalicio / Indefinido';
      });

      modalEl.querySelector('#sa-save-payment-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#sa-payment-form');
        if (!form.reportValidity()) return;
        if (dashboardCache?.isLocalPreview) {
          showToast('Modo vista previa local: inicia sesión en plaggo.app para guardar pagos reales.', 'warn');
          return;
        }
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        const fd = new FormData(form);
        const res = await superAdminRecordPayment({
          tenantId: String(fd.get('tenantId')),
          amount: Number(fd.get('amount') || 0),
          currencyCode: String(fd.get('currencyCode') || 'MXN'),
          paymentMethod: String(fd.get('paymentMethod') || 'Transferencia SPEI'),
          reference: String(fd.get('reference') || ''),
          daysAdded: Number(fd.get('daysAdded') ?? 30),
          notes: String(fd.get('notes') || ''),
          planName: String(fd.get('planName') || 'Mensual')
        });
        if (!res.ok) {
          btn.disabled = false;
          btn.innerHTML = `${icon('check', 15)} Guardar Pago y Activar`;
          showToast(res.error || 'No se pudo registrar el pago.', 'danger');
          return;
        }
        closeModal();
        showToast('Pago registrado y suscripción activada.', 'ok');
        onDone();
      });
    }
  });
}

function openEditTenantModal(t, isOwnTenant, onDone) {
  const isLifetime = t.plan_status === 'active' && !t.subscription_ends_at;
  openModal({
    title: `Editar Suscripción — ${t.name}`,
    size: 'md',
    bodyHtml: `
      <form id="sa-edit-tenant-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Estado del Acceso *</label>
            <select class="select" name="planStatus" id="sa-edit-status">
              <option value="trial" ${t.plan_status === 'trial' ? 'selected' : ''}>Prueba Temporal (trial)</option>
              <option value="active" ${t.plan_status === 'active' ? 'selected' : ''}>Activa / Suscripción (active)</option>
              <option value="suspended" ${t.plan_status === 'suspended' ? 'selected' : ''} ${isOwnTenant ? 'disabled' : ''}>Suspendida / Bloqueada (suspended)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nombre del Plan</label>
            <input class="input" name="planName" value="${escapeHtml(t.plan_name || '')}" placeholder="Ej. Mensual Pro">
          </div>
          <div class="form-group">
            <label class="form-label">Fin de Prueba (si es trial)</label>
            <input type="date" class="input" name="trialEndsAt" value="${escapeHtml(toDateInputValue(t.trial_ends_at))}">
          </div>
          <div class="form-group">
            <label class="form-label">Vencimiento de Mensualidad</label>
            <input type="date" class="input" name="subscriptionEndsAt" id="sa-edit-sub-date" value="${escapeHtml(toDateInputValue(t.subscription_ends_at))}" ${isLifetime ? 'disabled' : ''}>
          </div>
          <div class="form-group full" style="margin-top:-4px;">
            <label class="checkbox-chip" style="width:fit-content;">
              <input type="checkbox" name="isLifetime" id="sa-edit-lifetime" ${isLifetime ? 'checked' : ''}>
              <span>Acceso indefinido / Vitalicio (sin fecha de vencimiento)</span>
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">Mensualidad acordada</label>
            <input type="number" step="0.01" min="0" class="input" name="monthlyPrice" value="${Number(t.monthly_price || 0)}">
          </div>
          <div class="form-group">
            <label class="form-label">Moneda</label>
            <select class="select" name="currencyCode">
              ${CURRENCIES.map((c) => `<option value="${c}" ${c === (t.currency_code || 'MXN') ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Categoría / Plan rápido (rellena cupos automáticamente)</label>
            <select class="select" id="sa-plan-tier-preset">
              <option value="custom" ${Number(t.max_admins || 2) !== 2 && Number(t.max_admins || 2) !== 4 && Number(t.max_admins || 2) !== 10 ? 'selected' : ''}>Personalizado</option>
              <option value="micro" ${Number(t.max_admins || 2) === 2 && Number(t.max_technicians || 5) === 5 ? 'selected' : ''}>Micro Empresa — 2 admins · 5 técnicos ($1,100.00 MXN/mes)</option>
              <option value="mediana" ${Number(t.max_admins || 2) === 4 && Number(t.max_technicians || 5) === 10 ? 'selected' : ''}>Empresa Mediana — 4 admins · 10 técnicos ($1,500.00 MXN/mes)</option>
              <option value="grande" ${Number(t.max_admins || 2) >= 10 || Number(t.max_technicians || 5) >= 20 ? 'selected' : ''}>Empresa Grande — 10 admins · 20 técnicos ($4,000.00 MXN/mes)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Cupo máx. administradores</label>
            <input type="number" min="1" max="999" class="input" name="maxAdmins" id="sa-edit-max-admins" value="${Number(t.max_admins || 2)}">
          </div>
          <div class="form-group">
            <label class="form-label">Cupo máx. técnicos</label>
            <input type="number" min="1" max="500" class="input" name="maxTechnicians" id="sa-edit-max-techs" value="${Number(t.max_technicians || 5)}">
          </div>
          <div class="form-group full">
            <label class="form-label">País</label>
            <input class="input" value="${escapeHtml(t.region_code || 'MX')}" disabled>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Motivo de suspensión (visible al cliente solo si está suspendida)</label>
          <input class="input" name="suspendedReason" value="${escapeHtml(t.suspended_reason || '')}" placeholder="Ej. Mensualidad pendiente de pago">
        </div>
        <div class="form-group">
          <label class="form-label">Notas privadas del Súper Admin (el cliente nunca ve esto)</label>
          <textarea class="textarea" name="adminNotes" rows="3" placeholder="Acuerdos, día de corte, teléfono alternativo, seguimiento...">${escapeHtml(t.admin_notes || '')}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="sa-save-tenant-btn">${icon('check', 15)} Guardar Cambios</button>
    `,
    onMount(modalEl) {
      const lifeChk = modalEl.querySelector('#sa-edit-lifetime');
      const subInp = modalEl.querySelector('#sa-edit-sub-date');
      const presetSel = modalEl.querySelector('#sa-plan-tier-preset');
      const planNameInp = modalEl.querySelector('input[name="planName"]');
      const maxAdminsInp = modalEl.querySelector('#sa-edit-max-admins');
      const maxTechsInp = modalEl.querySelector('#sa-edit-max-techs');
      lifeChk?.addEventListener('change', () => {
        if (subInp) subInp.disabled = lifeChk.checked;
      });
      const priceInp = modalEl.querySelector('input[name="monthlyPrice"]');
      presetSel?.addEventListener('change', () => {
        const v = presetSel.value;
        if (v === 'micro') {
          if (maxAdminsInp) maxAdminsInp.value = '2';
          if (maxTechsInp) maxTechsInp.value = '5';
          if (priceInp) priceInp.value = '1100';
          if (planNameInp) planNameInp.value = 'Micro Empresa';
        } else if (v === 'mediana') {
          if (maxAdminsInp) maxAdminsInp.value = '4';
          if (maxTechsInp) maxTechsInp.value = '10';
          if (priceInp) priceInp.value = '1500';
          if (planNameInp) planNameInp.value = 'Empresa Mediana';
        } else if (v === 'grande') {
          if (maxAdminsInp) maxAdminsInp.value = '10';
          if (maxTechsInp) maxTechsInp.value = '20';
          if (priceInp) priceInp.value = '4000';
          if (planNameInp) planNameInp.value = 'Empresa Grande';
        }
      });

      modalEl.querySelector('#sa-save-tenant-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#sa-edit-tenant-form');
        if (!form.reportValidity()) return;
        if (dashboardCache?.isLocalPreview) {
          showToast('Modo vista previa local: aplica cambios desde plaggo.app.', 'warn');
          return;
        }
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        const fd = new FormData(form);
        const clearSub = Boolean(lifeChk?.checked);
        const subDateStr = String(fd.get('subscriptionEndsAt') || '').trim();
        const trialDateStr = String(fd.get('trialEndsAt') || '').trim();

        const res = await superAdminUpdateTenant({
          tenantId: t.id,
          planStatus: String(fd.get('planStatus')),
          planName: String(fd.get('planName') || ''),
          trialEndsAt: trialDateStr ? dateInputToEndOfDayISO(trialDateStr) : null,
          subscriptionEndsAt: !clearSub && subDateStr ? dateInputToEndOfDayISO(subDateStr) : null,
          clearSubscriptionEnd: clearSub,
          monthlyPrice: Number(fd.get('monthlyPrice') || 0),
          currencyCode: String(fd.get('currencyCode') || 'MXN'),
          maxAdmins: Number(fd.get('maxAdmins') || 2),
          maxTechnicians: Number(fd.get('maxTechnicians') || 5),
          adminNotes: String(fd.get('adminNotes') || ''),
          suspendedReason: String(fd.get('suspendedReason') || '')
        });
        if (!res.ok) {
          btn.disabled = false;
          btn.innerHTML = `${icon('check', 15)} Guardar Cambios`;
          showToast(res.error || 'No se pudo actualizar la empresa.', 'danger');
          return;
        }
        closeModal();
        showToast(`Suscripción de ${t.name} actualizada.`, 'ok');
        onDone();
      });
    }
  });
}

function openInspectTenantModal(t, payments, myUserId, onDone) {
  const status = getTenantComputedStatus(t);
  const tenantPayments = (payments || []).filter((p) => p.tenant_id === t.id);
  const profiles = t.profiles || [];

  openModal({
    title: `Radiografía de Empresa — ${t.name}`,
    size: 'lg',
    bodyHtml: `
      <div class="card" style="padding:12px;margin-bottom:14px;background:var(--surface-alt);">
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;">
          <div>
            <span class="badge ${status.badge}">${escapeHtml(status.label)}</span>
            <span class="badge" style="margin-left:6px;">${escapeHtml(t.plan_name || 'Plan')}</span>
            <span class="badge" style="margin-left:6px;">Cupo: ${Number(t.max_admins || 2) >= 999 ? 'Admins ilimitados' : `${Number(t.max_admins || 2)} admins`} + ${Number(t.max_technicians || 5)} técnicos</span>
          </div>
          <div class="text-xs text-muted">
            Alta: ${escapeHtml(formatDate(t.created_at))}
            ${t.last_payment_at ? ` · Último pago: ${escapeHtml(formatDate(t.last_payment_at))}` : ''}
          </div>
        </div>
        ${t.admin_notes ? `<div class="text-xs" style="margin-top:8px;"><strong>Notas privadas:</strong> ${escapeHtml(t.admin_notes)}</div>` : ''}
      </div>

      <h4 style="margin-bottom:8px;">Usuarios de esta empresa (${profiles.length})</h4>
      <div class="table-wrap" style="margin-bottom:16px;">
        <table class="table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo / Teléfono</th>
              <th>Rol</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            ${profiles.length === 0 ? '<tr><td colspan="5" class="text-muted text-sm">Sin usuarios registrados.</td></tr>' : profiles.map((p) => `
              <tr>
                <td class="fw-600">${escapeHtml(p.full_name || 'Usuario')}${p.is_super_admin ? ' <span class="badge badge-primary">Súper Admin</span>' : ''}</td>
                <td>
                  <div class="text-sm">${escapeHtml(p.email || '—')}</div>
                  ${p.phone ? `<div class="text-xs text-muted">${escapeHtml(p.phone)}</div>` : ''}
                </td>
                <td><span class="badge">${p.role === 'technician' ? 'Técnico' : 'Admin'}</span></td>
                <td><span class="badge ${p.active ? 'badge-ok' : 'badge-danger'}">${p.active ? 'Activo' : 'Desactivado'}</span></td>
                <td>
                  ${p.id === myUserId ? '<span class="text-xs text-muted">Tu usuario</span>' : `
                    <button type="button" class="btn btn-sm ${p.active ? 'btn-danger' : 'btn-ok'}" data-inspect-toggle-user="${escapeHtml(p.id)}" data-next-active="${p.active ? '0' : '1'}">
                      ${p.active ? 'Desactivar' : 'Activar'}
                    </button>
                  `}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <h4 style="margin-bottom:8px;">Historial de pagos (${tenantPayments.length})</h4>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Monto</th>
              <th>Método</th>
              <th>Referencia</th>
              <th>Días</th>
            </tr>
          </thead>
          <tbody>
            ${tenantPayments.length === 0 ? '<tr><td colspan="5" class="text-muted text-sm">Sin pagos registrados todavía.</td></tr>' : tenantPayments.map((pay) => `
              <tr>
                <td class="text-sm">${escapeHtml(formatDateTime(pay.paid_at))}</td>
                <td class="fw-600 text-ok">${escapeHtml(fmtAmount(pay.amount, pay.currency_code))}</td>
                <td class="text-sm">${escapeHtml(pay.payment_method)}</td>
                <td class="mono text-xs">${escapeHtml(pay.reference || '—')}</td>
                <td class="text-sm">${Number(pay.days_added) <= 0 ? 'Vitalicio' : `+${pay.days_added}d`}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-primary" data-modal-close>Cerrar</button>`,
    onMount(modalEl) {
      modalEl.querySelectorAll('[data-inspect-toggle-user]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (dashboardCache?.isLocalPreview) {
            showToast('Vista previa local: usa plaggo.app para modificar usuarios.', 'warn');
            return;
          }
          const profileId = btn.dataset.inspectToggleUser;
          const nextActive = btn.dataset.nextActive === '1';
          btn.disabled = true;
          const res = await superAdminToggleUser(profileId, nextActive);
          if (!res.ok) {
            btn.disabled = false;
            showToast(res.error || 'No se pudo cambiar el estado del usuario.', 'danger');
            return;
          }
          closeModal();
          showToast(nextActive ? 'Usuario activado.' : 'Usuario desactivado.', 'ok');
          onDone();
        });
      });
    }
  });
}

function openSendClientEmailModal(t, settings) {
  const contact = getPrimaryContact(t);
  const status = getTenantComputedStatus(t);
  const priceStr = fmtAmount(t.monthly_price || settings?.default_monthly_price || 1100, t.currency_code || settings?.default_currency || 'MXN');
  const payLinkLine = settings?.payment_link_url ? `\nEnlace directo de pago: ${settings.payment_link_url}` : '';
  const payInstrLine = settings?.payment_instructions ? `\nDatos para transferencia:\n${settings.payment_instructions}` : '';

  const templates = {
    reminder: {
      subject: `Recordatorio de suscripción Plaggo MIP — ${t.name}`,
      body: `Hola ${contact.name},\n\nTe recordamos que el acceso de ${t.name} en Plaggo MIP (https://plaggo.app) está próximo a vencer${status.expiresAt ? ` el ${formatDate(status.expiresAt)}` : ''}.\n\nPlan mensual: ${priceStr}${payLinkLine}${payInstrLine}\n\nUna vez realizado el pago, respóndenos con tu comprobante para renovar tu mes de inmediato.\n\nSaludos,\nEquipo Plaggo MIP`
    },
    confirmed: {
      subject: `Pago confirmado y suscripción activa — Plaggo MIP`,
      body: `Hola ${contact.name},\n\nConfirmamos la recepción de tu pago para ${t.name}. Tu cuenta en https://plaggo.app se encuentra activa y lista para seguir trabajando sin interrupciones.\n\n¡Gracias por confiar en Plaggo MIP!\nEquipo Plaggo MIP`
    },
    suspended: {
      subject: `Aviso de pausa de acceso — Plaggo MIP (${t.name})`,
      body: `Hola ${contact.name},\n\nEl acceso de ${t.name} a Plaggo MIP ha sido pausado por vencimiento de mensualidad. Toda tu información, clientes y certificados permanecen resguardados de forma segura.${payLinkLine}${payInstrLine}\n\nEnvíanos tu comprobante para reactivar tu cuenta en minutos.\n\nSaludos,\nEquipo Plaggo MIP`
    }
  };

  openModal({
    title: `Enviar Correo a ${t.name}`,
    size: 'md',
    bodyHtml: `
      <form id="sa-email-form">
        <div class="form-group">
          <label class="form-label">Plantilla rápida</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" data-sa-tpl="reminder">Recordatorio de pago</button>
            <button type="button" class="btn btn-sm" data-sa-tpl="confirmed">Pago confirmado</button>
            <button type="button" class="btn btn-sm" data-sa-tpl="suspended">Aviso de suspensión</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Destinatario *</label>
          <input type="email" class="input" name="to" required value="${escapeHtml(contact.email)}" placeholder="cliente@empresa.com">
        </div>
        <div class="form-group">
          <label class="form-label">Asunto *</label>
          <input class="input" name="subject" id="sa-mail-subject" required value="${escapeHtml(templates.reminder.subject)}">
        </div>
        <div class="form-group">
          <label class="form-label">Mensaje *</label>
          <textarea class="textarea" name="body" id="sa-mail-body" rows="8" required>${escapeHtml(templates.reminder.body)}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="sa-send-mail-btn">${icon('mail', 15)} Enviar Correo Ahora</button>
    `,
    onMount(modalEl) {
      modalEl.querySelectorAll('[data-sa-tpl]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tpl = templates[btn.dataset.saTpl];
          if (!tpl) return;
          modalEl.querySelector('#sa-mail-subject').value = tpl.subject;
          modalEl.querySelector('#sa-mail-body').value = tpl.body;
        });
      });

      modalEl.querySelector('#sa-send-mail-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#sa-email-form');
        if (!form.reportValidity()) return;
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Enviando...';
        const fd = new FormData(form);
        const res = await sendCloudEmail({
          to: String(fd.get('to')).trim(),
          subject: String(fd.get('subject')).trim(),
          text: String(fd.get('body')),
          replyTo: settings?.support_email || 'soporte@plaggo.app',
          fromName: 'Plaggo MIP — Suscripciones'
        });
        if (!res.ok) {
          btn.disabled = false;
          btn.innerHTML = `${icon('mail', 15)} Enviar Correo Ahora`;
          showToast(res.error || 'No se pudo enviar el correo.', 'danger');
          return;
        }
        closeModal();
        showToast(`Correo enviado a ${fd.get('to')}.`, 'ok');
      });
    }
  });
}

async function refreshDashboard(container) {
  const sess = store.getState().session;
  if (!sess?.isCloud) {
    dashboardCache = buildLocalPreviewData();
    loadError = '';
    loadingState = false;
    drawSuperAdmin(container);
    return;
  }

  loadingState = true;
  loadError = '';
  drawSuperAdmin(container);

  const res = await fetchSuperAdminDashboard();
  loadingState = false;
  if (!res.ok) {
    loadError = res.error || 'Error al cargar datos del Súper Admin.';
    dashboardCache = null;
  } else {
    dashboardCache = res.data;
    if (res.data?.settings) {
      store.setPlatformSettings(res.data.settings);
    }
  }
  drawSuperAdmin(container);
}

function drawSuperAdmin(container) {
  const sess = store.getState().session;
  const myTenantId = sess?.tenantId || '';
  const myUserId = sess?.userId || '';

  if (loadingState && !dashboardCache) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Control Maestro · Súper Admin</h2>
          <p class="text-muted text-sm">Cargando empresas, suscripciones y métricas globales desde Supabase...</p>
        </div>
      </div>
      <div class="card" style="padding:36px;text-align:center;">
        <div class="text-muted">Conectando con la nube de Plaggo MIP...</div>
      </div>
    `;
    return;
  }

  if (loadError) {
    const needsMigration = /super_admin_dashboard|does not exist|function/i.test(loadError);
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Control Maestro · Súper Admin</h2>
          <p class="text-muted text-sm">Administración total de Plaggo MIP.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-primary btn-sm" id="sa-retry-btn">${icon('refresh-cw', 14)} Reintentar</button>
        </div>
      </div>
      <div class="alert alert-danger">
        <div>
          <div class="fw-700">${needsMigration ? 'Falta ejecutar el script SQL del Súper Admin en Supabase' : 'No se pudo cargar el Panel Súper Admin'}</div>
          <div class="text-sm" style="margin-top:4px;">${escapeHtml(loadError)}</div>
          ${needsMigration ? '<div class="text-xs text-secondary" style="margin-top:6px;">Abre <strong>Supabase → SQL Editor → New query</strong>, pega el contenido de <code>supabase/super_admin.sql</code>, presiona <strong>Run</strong> y luego vuelve a dar clic en Reintentar.</div>' : ''}
        </div>
      </div>
    `;
    container.querySelector('#sa-retry-btn')?.addEventListener('click', () => refreshDashboard(container));
    return;
  }

  const data = dashboardCache || buildLocalPreviewData();
  const settings = { ...DEFAULT_PLATFORM_SETTINGS, ...(data.settings || {}) };
  const tenants = Array.isArray(data.tenants) ? data.tenants : [];
  const payments = Array.isArray(data.payments) ? data.payments : [];
  const proofs = Array.isArray(data.proofs) ? data.proofs : [];
  const pendingProofsCount = proofs.filter((p) => p.status === 'pending').length;
  const errorReports = Array.isArray(data.error_reports) ? data.error_reports : [];
  const openErrorsCount = errorReports.filter((er) => er.status === 'open').length;
  const filteredErrors = errorReports.filter((er) => {
    if (errorFilter === 'open') return er.status === 'open';
    if (errorFilter === 'resolved') return er.status === 'resolved';
    return true;
  });

  // Métricas globales
  const enriched = tenants.map((t) => ({ ...t, _status: getTenantComputedStatus(t), _contact: getPrimaryContact(t) }));
  const totalTenants = enriched.length;
  const activeCount = enriched.filter((t) => t._status.key === 'active' || t._status.key === 'lifetime' || (t._status.key === 'expiring' && t.plan_status === 'active')).length;
  const trialActiveCount = enriched.filter((t) => t.plan_status === 'trial' && !t._status.isBlocked).length;
  const pausedTrialCount = enriched.filter((t) => t._status.key === 'paused_trial').length;
  const expiringCount = enriched.filter((t) => t._status.key === 'expiring').length;
  const blockedCount = enriched.filter((t) => t._status.isBlocked).length;
  const mrr = enriched
    .filter((t) => t.plan_status === 'active' && !t._status.isBlocked && Number(t.monthly_price || 0) > 0)
    .reduce((sum, t) => sum + Number(t.monthly_price || 0), 0);

  const thirtyDaysAgo = Date.now() - 30 * 86400000;
  const collected30d = payments
    .filter((p) => new Date(p.paid_at).getTime() >= thirtyDaysAgo)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const collectedTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const avgTicket = payments.length > 0 ? collectedTotal / payments.length : 0;

  // Filtrado de empresas
  const q = searchTerm.trim().toLowerCase();
  const filteredTenants = enriched.filter((t) => {
    if (tenantFilter === 'active' && !(t.plan_status === 'active' && !t._status.isBlocked)) return false;
    if (tenantFilter === 'trial' && !(t.plan_status === 'trial' && !t._status.isBlocked)) return false;
    if (tenantFilter === 'expiring' && t._status.key !== 'expiring') return false;
    if (tenantFilter === 'expired' && t._status.key !== 'expired') return false;
    if (tenantFilter === 'paused_trial' && t._status.key !== 'paused_trial') return false;
    if (tenantFilter === 'suspended' && t._status.key !== 'suspended' && t._status.key !== 'paused_trial') return false;
    if (tenantFilter === 'lifetime' && t._status.key !== 'lifetime') return false;
    if (!q) return true;
    const hay = `${t.name} ${t.region_code} ${t.plan_name} ${t._contact.name} ${t._contact.email} ${t._contact.phone} ${t.admin_notes}`.toLowerCase();
    return hay.includes(q);
  });

  // Usuarios globales consolidados
  const allUsers = [];
  for (const t of enriched) {
    for (const p of t.profiles || []) {
      allUsers.push({ ...p, tenantName: t.name, tenantId: t.id, tenantStatus: t._status });
    }
  }
  const uq = userSearch.trim().toLowerCase();
  const filteredUsers = allUsers.filter((u) => {
    if (!uq) return true;
    return `${u.full_name} ${u.email} ${u.phone} ${u.tenantName} ${u.role}`.toLowerCase().includes(uq);
  });

  // Pagos filtrados
  const pq = paymentSearch.trim().toLowerCase();
  const filteredPayments = payments.filter((p) => {
    if (!pq) return true;
    return `${p.tenant_name} ${p.payment_method} ${p.reference} ${p.notes}`.toLowerCase().includes(pq);
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h2>Control Maestro · Súper Admin</h2>
          <span class="badge badge-primary">${icon('crown', 12)} Dueño de Plaggo MIP</span>
          ${data.isLocalPreview ? '<span class="badge badge-warn">Vista previa local</span>' : ''}
        </div>
        <p class="text-muted text-sm">Control absoluto de empresas, suscripciones mensuales, cobranza, usuarios y configuración global.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-ok btn-sm" id="sa-new-payment-btn">${icon('credit-card', 14)} Registrar Pago</button>
        <button type="button" class="btn btn-sm" id="sa-refresh-btn">${icon('refresh-cw', 14)} ${loadingState ? 'Actualizando...' : 'Actualizar'}</button>
      </div>
    </div>

    ${pendingProofsCount > 0 ? `
      <div class="alert alert-warn" style="margin-bottom:12px;">
        <div><strong>${icon('upload', 15)} Tienes ${pendingProofsCount} comprobante${pendingProofsCount === 1 ? '' : 's'} de pago por revisar:</strong> Un usuario subió su comprobante desde plaggo.app esperando activación.</div>
        <button type="button" class="btn btn-primary btn-sm" data-sa-jump-proofs>Revisar Ahora</button>
      </div>
    ` : ''}

    ${settings.maintenance_mode ? `
      <div class="alert alert-danger" style="margin-bottom:12px;">
        <div><strong>Modo Mantenimiento ACTIVO:</strong> Todas las empresas clientes tienen el acceso pausado. Solo tú como Súper Admin puedes entrar.</div>
        <button type="button" class="btn btn-sm" data-sa-jump-settings>Desactivar</button>
      </div>
    ` : ''}

    ${!settings.allow_public_signups ? `
      <div class="alert alert-warn" style="margin-bottom:12px;">
        <div><strong>Registros públicos pausados:</strong> El botón "Crear Empresa" está cerrado para nuevos usuarios.</div>
        <button type="button" class="btn btn-sm" data-sa-jump-settings>Cambiar</button>
      </div>
    ` : ''}

    ${settings.global_announcement ? `
      <div class="alert alert-info" style="margin-bottom:12px;">
        <div><strong>${icon('megaphone', 14)} Aviso global activo:</strong> ${escapeHtml(settings.global_announcement)}</div>
        <button type="button" class="btn btn-sm" data-sa-jump-settings>Editar</button>
      </div>
    ` : ''}

    <div class="sa-kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Empresas Totales</div>
        <div class="kpi-value">${totalTenants}</div>
        <div class="kpi-sub">${allUsers.length} usuario(s) registrado(s)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Suscripciones Activas</div>
        <div class="kpi-value text-ok">${activeCount}</div>
        <div class="kpi-sub">Con acceso vigente</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">En Prueba Vigente</div>
        <div class="kpi-value" style="color:var(--primary);">${trialActiveCount}</div>
        <div class="kpi-sub">Prueba base: ${Number(settings.default_trial_days || 15)} días</div>
      </div>
      <div class="kpi-card" data-sa-set-filter="expiring" style="cursor:pointer;" title="Ver empresas por vencer">
        <div class="kpi-label">Por Vencer (≤ 5d)</div>
        <div class="kpi-value text-warn">${expiringCount}</div>
        <div class="kpi-sub">Enviar recordatorio</div>
      </div>
      <div class="kpi-card" data-sa-set-filter="expired" style="cursor:pointer;" title="Ver empresas con prueba o mensualidad vencida">
        <div class="kpi-label">Vencidas / Suspendidas</div>
        <div class="kpi-value text-danger">${blockedCount}</div>
        <div class="kpi-sub">Clic para contactar</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">MRR / Cobrado (30d)</div>
        <div class="kpi-value text-ok" style="font-size:18px;">${escapeHtml(fmtAmount(mrr, settings.default_currency || 'MXN'))}</div>
        <div class="kpi-sub">30d: ${escapeHtml(fmtAmount(collected30d, settings.default_currency || 'MXN'))}</div>
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeTab === 'tenants' ? 'active' : ''}" data-sa-tab="tenants">
        ${icon('building', 14)} Empresas (${totalTenants})
      </button>
      <button type="button" class="tab-btn ${activeTab === 'proofs' ? 'active' : ''}" data-sa-tab="proofs">
        ${icon('upload', 14)} Comprobantes ${pendingProofsCount > 0 ? `<span class="badge badge-warn">${pendingProofsCount} nuevo${pendingProofsCount === 1 ? '' : 's'}</span>` : `(${proofs.length})`}
      </button>
      <button type="button" class="tab-btn ${activeTab === 'payments' ? 'active' : ''}" data-sa-tab="payments">
        ${icon('credit-card', 14)} Pagos y Finanzas (${payments.length})
      </button>
      <button type="button" class="tab-btn ${activeTab === 'users' ? 'active' : ''}" data-sa-tab="users">
        ${icon('users', 14)} Usuarios Globales (${allUsers.length})
      </button>
      <button type="button" class="tab-btn ${activeTab === 'errors' ? 'active' : ''}" data-sa-tab="errors">
        ${icon('alert-triangle', 14)} Errores / Soporte ${openErrorsCount > 0 ? `<span class="badge badge-danger">${openErrorsCount}</span>` : `(${errorReports.length})`}
      </button>
      <button type="button" class="tab-btn ${activeTab === 'settings' ? 'active' : ''}" data-sa-tab="settings">
        ${icon('settings', 14)} Configuración Global
      </button>
    </div>

    ${activeTab === 'tenants' ? `
      <div class="card" style="padding:16px;">
        <div class="filter-bar" style="justify-content:space-between;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;flex:1;">
            <input type="search" class="input" id="sa-tenant-search" value="${escapeHtml(searchTerm)}" placeholder="Buscar empresa, correo, teléfono..." style="min-width:230px;flex:1;max-width:340px;">
            <select class="select" id="sa-tenant-filter">
              <option value="all" ${tenantFilter === 'all' ? 'selected' : ''}>Todas (${totalTenants})</option>
              <option value="active" ${tenantFilter === 'active' ? 'selected' : ''}>Activas (${activeCount})</option>
              <option value="trial" ${tenantFilter === 'trial' ? 'selected' : ''}>En Prueba (${trialActiveCount})</option>
              <option value="expiring" ${tenantFilter === 'expiring' ? 'selected' : ''}>Por Vencer (${expiringCount})</option>
              <option value="expired" ${tenantFilter === 'expired' ? 'selected' : ''}>Vencidas (${enriched.filter((t) => t._status.key === 'expired').length})</option>
              <option value="paused_trial" ${tenantFilter === 'paused_trial' ? 'selected' : ''}>Pruebas Pausadas (${pausedTrialCount})</option>
              <option value="suspended" ${tenantFilter === 'suspended' ? 'selected' : ''}>Suspendidas</option>
              <option value="lifetime" ${tenantFilter === 'lifetime' ? 'selected' : ''}>Vitalicias</option>
            </select>
          </div>
          <button type="button" class="btn btn-sm" id="sa-export-tenants-csv">${icon('download', 14)} Exportar CSV</button>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Empresa</th>
                <th>Titular / Contacto</th>
                <th>Estado y Plan</th>
                <th>Vencimiento</th>
                <th>Uso</th>
                <th>Mensualidad</th>
                <th>Control Rápido</th>
              </tr>
            </thead>
            <tbody>
              ${filteredTenants.length === 0 ? `
                <tr><td colspan="7" class="text-muted text-sm" style="text-align:center;padding:24px;">No hay empresas que coincidan con el filtro.</td></tr>
              ` : filteredTenants.map((t) => {
                const isOwn = t.id === myTenantId;
                const st = t._status;
                const contact = t._contact;
                const waMsg = st.isBlocked
                  ? `Hola ${contact.name}, te escribo de Plaggo MIP. El acceso de ${t.name} venció y está listo para reactivarse en cuanto realices tu mensualidad. ¿Te comparto los datos de pago?`
                  : `Hola ${contact.name}, te escribo de Plaggo MIP para dar seguimiento a tu cuenta de ${t.name} (${st.label}). ¿Cómo te ha ido con el sistema?`;
                const waUrl = buildWhatsAppUrl(contact.phone, waMsg);
                return `
                  <tr>
                    <td>
                      <div class="fw-700" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <span>${escapeHtml(t.name)}</span>
                        <span class="badge">${escapeHtml(t.region_code || 'MX')}</span>
                        ${isOwn ? '<span class="badge badge-primary">Tu Empresa</span>' : ''}
                      </div>
                      <div class="text-xs text-muted">Alta: ${escapeHtml(formatDate(t.created_at))}</div>
                      ${t.admin_notes ? `<div class="text-xs text-secondary" style="margin-top:2px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(t.admin_notes)}">📝 ${escapeHtml(t.admin_notes)}</div>` : ''}
                    </td>
                    <td>
                      <div class="fw-600 text-sm">${escapeHtml(contact.name)}</div>
                      <div class="text-xs text-muted">${contact.email ? `<a href="mailto:${escapeHtml(contact.email)}" style="color:inherit;text-decoration:underline;">${escapeHtml(contact.email)}</a>` : 'Sin correo'}</div>
                      ${contact.phone ? `<div class="text-xs text-muted"><a href="tel:${escapeHtml(contact.phone.replace(/[^+\d]/g, ''))}" style="color:inherit;text-decoration:underline;">📱 ${escapeHtml(contact.phone)}</a></div>` : '<div class="text-xs text-warn">Sin celular</div>'}
                    </td>
                    <td>
                      <div><span class="badge ${st.badge}">${escapeHtml(st.label)}</span></div>
                      <div class="text-xs text-muted" style="margin-top:3px;">${escapeHtml(t.plan_name || 'Estándar')}</div>
                    </td>
                    <td>
                      ${st.key === 'lifetime'
                        ? '<span class="fw-600 text-sm" style="color:var(--primary);">Indefinido</span>'
                        : st.key === 'paused_trial'
                          ? `<div class="fw-600 text-sm" style="color:var(--warn);">Congelada (${st.daysLeft}d)</div>
                             <div class="text-xs text-muted">${st.pausedAt ? `Desde ${escapeHtml(formatDate(st.pausedAt))}` : 'Días guardados'}</div>`
                          : st.expiresAt
                            ? `<div class="fw-600 text-sm">${escapeHtml(formatDate(st.expiresAt))}</div>
                               <div class="text-xs ${st.isBlocked ? 'text-danger' : st.daysLeft <= 5 ? 'text-warn' : 'text-muted'}">${st.isBlocked ? 'Vencido' : `Restan ${st.daysLeft} día${st.daysLeft === 1 ? '' : 's'}`}</div>`
                            : '<span class="text-xs text-muted">—</span>'}
                    </td>
                    <td>
                      <div class="text-xs"><strong>${Number(t.stats?.clients || 0)}</strong> cli · <strong>${Number(t.stats?.workOrders || 0)}</strong> OTs</div>
                      <div class="text-xs text-muted">${Number(t.stats?.certificates || 0)} cert · ${(t.profiles || []).length} usr</div>
                    </td>
                    <td>
                      <div class="fw-600 text-sm tabular">${Number(t.monthly_price || 0) > 0 ? escapeHtml(fmtAmount(t.monthly_price, t.currency_code || 'MXN')) : '<span class="text-muted">$0</span>'}</div>
                      <div class="text-xs text-muted">Cobrado: ${escapeHtml(fmtAmount(t.total_paid || 0, t.currency_code || 'MXN'))}</div>
                    </td>
                    <td>
                      <div class="sa-action-row">
                        <button type="button" class="btn btn-ok btn-sm" data-sa-pay="${escapeHtml(t.id)}" title="Registrar pago y sumar +30 días">${icon('credit-card', 13)} Cobrar/+30d</button>
                        <button type="button" class="btn btn-sm" data-sa-edit="${escapeHtml(t.id)}" title="Editar plan, fecha, precio y cupo">${icon('edit', 13)} Editar</button>
                        <button type="button" class="btn btn-sm" data-sa-inspect="${escapeHtml(t.id)}" title="Ver uso, usuarios y pagos">${icon('eye', 13)}</button>
                        ${contact.phone ? `<a class="btn btn-whatsapp btn-sm" href="${waUrl}" target="_blank" rel="noopener" title="Escribir por WhatsApp">${icon('message-circle', 13)}${st.key === 'expired' || st.key === 'expiring' ? ' Contactar' : ''}</a>` : ''}
                        ${contact.email ? `<button type="button" class="btn btn-sm" data-sa-email="${escapeHtml(t.id)}" title="Enviar correo desde plaggo.app">${icon('mail', 13)}</button>` : ''}
                        ${!isOwn ? (
                          st.key === 'paused_trial'
                            ? `<button type="button" class="btn btn-primary btn-sm" data-sa-quick="resume_trial" data-tenant-id="${escapeHtml(t.id)}" title="Reanudar prueba con los ${st.daysLeft} día(s) congelados">${icon('play', 13)} Reanudar prueba</button>`
                            : t.plan_status === 'suspended'
                              ? `<button type="button" class="btn btn-primary btn-sm" data-sa-quick="reactivate" data-tenant-id="${escapeHtml(t.id)}" title="Reactivar acceso">${icon('check', 13)} Reactivar</button>`
                              : (
                                `${t.plan_status === 'trial' && !st.isBlocked
                                  ? `<button type="button" class="btn btn-warn btn-sm" data-sa-quick="pause_trial" data-tenant-id="${escapeHtml(t.id)}" title="Congelar los ${st.daysLeft} día(s) restantes de prueba">${icon('pause', 13)} Pausar prueba</button>`
                                  : ''}<button type="button" class="btn btn-danger btn-sm" data-sa-quick="suspend" data-tenant-id="${escapeHtml(t.id)}" title="Bloquear acceso al instante">${icon('ban', 13)} Suspender</button>`
                              )
                        ) : ''}
                        ${!isOwn ? `<button type="button" class="btn btn-danger btn-sm" data-sa-delete="${escapeHtml(t.id)}" title="Eliminar empresa definitivamente">${icon('trash', 13)}</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : activeTab === 'proofs' ? `
      <div class="card" style="padding:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0;">Comprobantes de Pago Recibidos</h3>
            <p class="text-xs text-muted" style="margin:2px 0 0;">Revisa la foto o PDF que subió el cliente y aprueba sus +30 días en 1 clic.</p>
          </div>
          <span class="badge ${pendingProofsCount > 0 ? 'badge-warn' : 'badge-ok'}">${pendingProofsCount} pendiente${pendingProofsCount === 1 ? '' : 's'}</span>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Empresa / Usuario</th>
                <th>Monto</th>
                <th>Método / Referencia</th>
                <th>Archivo</th>
                <th>Estado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${proofs.length === 0 ? `
                <tr><td colspan="7" class="text-muted text-sm" style="text-align:center;padding:24px;">Aún ningún cliente ha subido comprobantes desde plaggo.app.</td></tr>
              ` : proofs.map((pr) => `
                <tr>
                  <td class="text-sm">${escapeHtml(formatDateTime(pr.created_at))}</td>
                  <td>
                    <div class="fw-700">${escapeHtml(pr.tenant_name)}</div>
                    <div class="text-xs text-muted">${escapeHtml(pr.submitter_name)} · ${escapeHtml(pr.submitter_email || '—')}</div>
                  </td>
                  <td class="fw-700 tabular">${escapeHtml(fmtAmount(pr.amount, pr.currency_code || 'MXN'))}</td>
                  <td>
                    <div class="text-sm">${escapeHtml(pr.payment_method)}</div>
                    <div class="mono text-xs text-muted">Ref: ${escapeHtml(pr.reference || '—')}</div>
                  </td>
                  <td class="text-xs">${escapeHtml(pr.file_name || 'Sin archivo')}</td>
                  <td>
                    <span class="badge ${pr.status === 'pending' ? 'badge-warn' : pr.status === 'approved' ? 'badge-ok' : 'badge-danger'}">
                      ${pr.status === 'pending' ? 'Pendiente' : pr.status === 'approved' ? `Aprobado (+${pr.days_added}d)` : 'Rechazado'}
                    </span>
                  </td>
                  <td>
                    <div class="sa-action-row">
                      <button type="button" class="btn btn-sm ${pr.status === 'pending' ? 'btn-primary' : ''}" data-sa-review-proof="${escapeHtml(pr.id)}">
                        ${icon('eye', 13)} ${pr.status === 'pending' ? 'Ver y Revisar' : 'Ver'}
                      </button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : activeTab === 'payments' ? `
      <div class="grid-4" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">Total Cobrado Histórico</div>
          <div class="kpi-value text-ok" style="font-size:20px;">${escapeHtml(fmtAmount(collectedTotal, settings.default_currency || 'MXN'))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Cobrado (Últimos 30d)</div>
          <div class="kpi-value text-ok" style="font-size:20px;">${escapeHtml(fmtAmount(collected30d, settings.default_currency || 'MXN'))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pagos Registrados</div>
          <div class="kpi-value">${payments.length}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Ticket Promedio</div>
          <div class="kpi-value" style="font-size:20px;">${escapeHtml(fmtAmount(avgTicket, settings.default_currency || 'MXN'))}</div>
        </div>
      </div>

      <div class="card" style="padding:16px;">
        <div class="filter-bar" style="justify-content:space-between;">
          <input type="search" class="input" id="sa-payment-search" value="${escapeHtml(paymentSearch)}" placeholder="Buscar por empresa, método o referencia..." style="min-width:240px;flex:1;max-width:360px;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-ok btn-sm" id="sa-new-payment-btn-2">${icon('plus', 14)} Registrar Pago</button>
            <button type="button" class="btn btn-sm" id="sa-export-payments-csv">${icon('download', 14)} Exportar Pagos CSV</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Fecha y Hora</th>
                <th>Empresa</th>
                <th>Monto</th>
                <th>Método</th>
                <th>Referencia</th>
                <th>Periodo</th>
                <th>Notas</th>
              </tr>
            </thead>
            <tbody>
              ${filteredPayments.length === 0 ? `
                <tr><td colspan="7" class="text-muted text-sm" style="text-align:center;padding:24px;">Aún no hay pagos de suscripción registrados.</td></tr>
              ` : filteredPayments.map((p) => `
                <tr>
                  <td class="text-sm">${escapeHtml(formatDateTime(p.paid_at))}</td>
                  <td class="fw-600">${escapeHtml(p.tenant_name)}</td>
                  <td class="fw-700 text-ok tabular">${escapeHtml(fmtAmount(p.amount, p.currency_code || 'MXN'))}</td>
                  <td class="text-sm">${escapeHtml(p.payment_method)}</td>
                  <td class="mono text-xs">${escapeHtml(p.reference || '—')}</td>
                  <td><span class="badge badge-ok">${Number(p.days_added) <= 0 ? 'Vitalicio' : `+${p.days_added} días`}</span></td>
                  <td class="text-xs text-muted">${escapeHtml(p.notes || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : activeTab === 'users' ? `
      <div class="card" style="padding:16px;">
        <div class="filter-bar">
          <input type="search" class="input" id="sa-user-search" value="${escapeHtml(userSearch)}" placeholder="Buscar usuario por nombre, correo o empresa..." style="min-width:240px;flex:1;max-width:380px;">
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Correo / Teléfono</th>
                <th>Empresa</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Control</th>
              </tr>
            </thead>
            <tbody>
              ${filteredUsers.length === 0 ? `
                <tr><td colspan="6" class="text-muted text-sm" style="text-align:center;padding:24px;">Sin usuarios encontrados.</td></tr>
              ` : filteredUsers.map((u) => `
                <tr>
                  <td class="fw-600">
                    ${escapeHtml(u.full_name || 'Sin nombre')}
                    ${u.is_super_admin ? ' <span class="badge badge-primary">Súper Admin</span>' : ''}
                  </td>
                  <td>
                    <div class="text-sm">${escapeHtml(u.email || '—')}</div>
                    ${u.phone ? `<div class="text-xs text-muted">${escapeHtml(u.phone)}</div>` : ''}
                  </td>
                  <td>
                    <div class="fw-600 text-sm">${escapeHtml(u.tenantName)}</div>
                    <span class="badge ${u.tenantStatus.badge}" style="margin-top:2px;">${escapeHtml(u.tenantStatus.label)}</span>
                  </td>
                  <td><span class="badge">${u.role === 'technician' ? 'Técnico' : 'Admin'}</span></td>
                  <td><span class="badge ${u.active ? 'badge-ok' : 'badge-danger'}">${u.active ? 'Activo' : 'Desactivado'}</span></td>
                  <td>
                    ${u.id === myUserId ? '<span class="text-xs text-muted">Tu sesión</span>' : `
                      <button type="button" class="btn btn-sm ${u.active ? 'btn-danger' : 'btn-ok'}" data-sa-toggle-user="${escapeHtml(u.id)}" data-next-active="${u.active ? '0' : '1'}">
                        ${u.active ? 'Desactivar' : 'Activar'}
                      </button>
                    `}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : activeTab === 'errors' ? `
      <div class="card" style="padding:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0;">Errores y Reportes Técnicos</h3>
            <p class="text-xs text-muted" style="margin:2px 0 0;">Se agrupan errores iguales automáticamente y se purgan solos (resueltos &gt; 30d, tope 200 filas) para no consumir almacenamiento ni correos.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <select class="select" id="sa-error-filter" style="min-width:150px;">
              <option value="open" ${errorFilter === 'open' ? 'selected' : ''}>Abiertos (${openErrorsCount})</option>
              <option value="resolved" ${errorFilter === 'resolved' ? 'selected' : ''}>Resueltos (${errorReports.length - openErrorsCount})</option>
              <option value="all" ${errorFilter === 'all' ? 'selected' : ''}>Todos (${errorReports.length})</option>
            </select>
            ${errorReports.some((e) => e.status === 'resolved') ? `<button type="button" class="btn btn-sm" id="sa-clear-resolved-errors">${icon('trash', 13)} Limpiar resueltos</button>` : ''}
          </div>
        </div>

        ${filteredErrors.length === 0 ? `
          <div class="text-muted text-sm" style="text-align:center;padding:24px;">No hay reportes técnicos en esta vista.</div>
        ` : `
          <div style="display:flex;flex-direction:column;gap:10px;">
            ${filteredErrors.map((er) => `
              <div class="card" style="padding:12px 14px;margin:0;border-left:4px solid ${er.status === 'open' ? 'var(--danger)' : 'var(--ok)'};background:var(--surface-alt);">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                  <div style="min-width:0;flex:1;">
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px;">
                      <span class="badge ${er.status === 'open' ? 'badge-danger' : 'badge-ok'}">${er.status === 'open' ? 'Abierto' : 'Resuelto'}</span>
                      <span class="badge ${er.source === 'manual' ? 'badge-warn' : 'badge-primary'}">${er.source === 'manual' ? 'Manual' : 'Automático'}</span>
                      ${Number(er.occurrence_count || 1) > 1 ? `<span class="badge badge-info">×${Number(er.occurrence_count)} veces</span>` : ''}
                      <span class="mono text-xs text-muted">${escapeHtml(er.route || 'inicio')} · ${escapeHtml(er.app_version || '—')}</span>
                    </div>
                    <div class="fw-700 text-sm" style="margin-bottom:4px;">${escapeHtml(er.tenant_name || 'Sin empresa')} · ${escapeHtml(er.reporter_name || 'Usuario')} <span class="text-xs text-muted">(${escapeHtml(er.user_role || '—')})</span></div>
                    <div class="text-sm" style="margin-bottom:6px;"><strong>Descripción del usuario:</strong> ${escapeHtml(er.user_description || '')}</div>
                    <div class="mono text-xs" style="color:var(--danger);word-break:break-word;margin-bottom:4px;">${escapeHtml(er.error_message || '')}</div>
                    <div class="text-xs text-muted">Última vez: ${escapeHtml(formatDateTime(er.last_seen_at))} · ${escapeHtml(er.device_info || '')}</div>
                    ${er.error_stack ? `
                      <details style="margin-top:6px;font-size:11px;">
                        <summary style="cursor:pointer;color:var(--text-secondary);">Ver traza técnica</summary>
                        <pre class="mono" style="margin:6px 0 0;padding:8px;background:var(--surface);border:1px solid var(--border);border-radius:6px;white-space:pre-wrap;word-break:break-word;font-size:10px;max-height:180px;overflow:auto;">${escapeHtml(er.error_stack)}</pre>
                      </details>
                    ` : ''}
                    ${er.admin_notes ? `<div class="text-xs text-secondary" style="margin-top:6px;"><strong>Nota interna:</strong> ${escapeHtml(er.admin_notes)}</div>` : ''}
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${er.status === 'open'
                      ? `<button type="button" class="btn btn-ok btn-sm" data-sa-err-resolve="${escapeHtml(er.id)}" data-next-status="resolved">${icon('check', 13)} Resuelto</button>`
                      : `<button type="button" class="btn btn-sm" data-sa-err-resolve="${escapeHtml(er.id)}" data-next-status="open">Reabrir</button>`}
                    <button type="button" class="btn btn-danger btn-sm" data-sa-err-delete="${escapeHtml(er.id)}" title="Eliminar reporte">${icon('trash', 13)}</button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    ` : `
      <form id="sa-global-settings-form">
        <div class="grid-2">
          <div class="card" style="padding:18px;">
            <h3 style="margin-bottom:4px;">${icon('sliders', 16)} Registros y Pruebas Gratuitas</h3>
            <p class="text-xs text-muted" style="margin-bottom:14px;">Controla cómo ingresan las nuevas empresas a https://plaggo.app.</p>

            <div class="form-group">
              <label class="checkbox-chip">
                <input type="checkbox" name="allow_public_signups" ${settings.allow_public_signups ? 'checked' : ''}>
                <span><strong>Permitir registros públicos ("Crear Empresa")</strong></span>
              </label>
              <span class="text-xs text-muted">Si lo desactivas, nadie podrá crear cuentas nuevas hasta que lo vuelvas a encender.</span>
            </div>

            <div class="form-grid" style="margin-top:10px;">
              <div class="form-group">
                <label class="form-label">Días de prueba gratuita *</label>
                <input type="number" min="1" max="365" class="input" name="default_trial_days" required value="${Number(settings.default_trial_days || 15)}">
              </div>
              <div class="form-group">
                <label class="form-label">Moneda base</label>
                <select class="select" name="default_currency">
                  ${CURRENCIES.map((c) => `<option value="${c}" ${c === (settings.default_currency || 'MXN') ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
              </div>
              <div class="form-group full">
                <label class="form-label">Precio mensual estándar</label>
                <input type="number" step="0.01" min="0" class="input" name="default_monthly_price" value="${Number(settings.default_monthly_price || 1100)}">
              </div>
            </div>
          </div>

          <div class="card" style="padding:18px;">
            <h3 style="margin-bottom:4px;">${icon('credit-card', 16)} Pantalla de Cobro y Renovación</h3>
            <p class="text-xs text-muted" style="margin-bottom:14px;">Datos que verán automáticamente las empresas cuando venza su prueba o su mes.</p>

            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">WhatsApp de Ventas (con lada)</label>
                <input class="input mono" name="support_whatsapp" value="${escapeHtml(settings.support_whatsapp || '')}" placeholder="522297721891">
              </div>
              <div class="form-group">
                <label class="form-label">Correo de Soporte / Pagos</label>
                <input type="email" class="input" name="support_email" value="${escapeHtml(settings.support_email || '')}" placeholder="soporte@plaggo.app">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Enlace de Pago Online (Stripe / Mercado Pago / Clip)</label>
              <input type="url" class="input" name="payment_link_url" value="${escapeHtml(settings.payment_link_url || '')}" placeholder="https://mpago.la/... o https://buy.stripe.com/...">
              <span class="text-xs text-muted">Si pones un enlace, aparecerá un botón directo "Pagar Suscripción" en la pantalla de vencimiento.</span>
            </div>

            <div class="form-group">
              <label class="form-label">Instrucciones de Transferencia (CLABE / Banco / Beneficiario)</label>
              <textarea class="textarea" name="payment_instructions" rows="3" placeholder="Banco: BBVA&#10;CLABE: 012345678901234567&#10;Beneficiario: Vego CDP&#10;Envía tu comprobante por WhatsApp.">${escapeHtml(settings.payment_instructions || '')}</textarea>
            </div>
          </div>
        </div>

        <div class="card" style="padding:18px;margin-top:14px;">
          <h3 style="margin-bottom:4px;">${icon('megaphone', 16)} Aviso Global y Control de Emergencia</h3>
          <p class="text-xs text-muted" style="margin-bottom:14px;">Comunica novedades a todas las empresas o pausa la plataforma por mantenimiento.</p>

          <div class="form-group">
            <label class="form-label">Banner de Aviso Global (déjalo vacío para ocultarlo)</label>
            <input class="input" name="global_announcement" value="${escapeHtml(settings.global_announcement || '')}" placeholder="Ej. Nueva función disponible: ahora puedes enviar certificados por correo automático.">
          </div>

          <div class="sa-danger-zone">
            <label class="checkbox-chip" style="border-color:var(--danger-border);background:#fff;">
              <input type="checkbox" name="maintenance_mode" ${settings.maintenance_mode ? 'checked' : ''}>
              <span class="text-danger fw-700">${icon('power', 14)} Activar Modo Mantenimiento Global</span>
            </label>
            <p class="text-xs text-secondary" style="margin:6px 0 0;">
              Cuando está activo, todas las empresas ven una pantalla de "Mantenimiento en curso" y no pueden modificar datos. Tú como Súper Admin mantienes acceso normal.
            </p>
          </div>

          <div style="margin-top:16px;display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-lg" id="sa-save-settings-btn">${icon('check', 16)} Guardar Configuración Global</button>
          </div>
        </div>
      </form>
    `}
  `;

  // Eventos de navegación y recarga
  container.querySelector('#sa-refresh-btn')?.addEventListener('click', () => refreshDashboard(container));
  container.querySelector('#sa-new-payment-btn')?.addEventListener('click', () => openPaymentModal(null, tenants, settings, () => refreshDashboard(container)));
  container.querySelector('#sa-new-payment-btn-2')?.addEventListener('click', () => openPaymentModal(null, tenants, settings, () => refreshDashboard(container)));

  container.querySelectorAll('[data-sa-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.saTab;
      drawSuperAdmin(container);
    });
  });

  container.querySelectorAll('[data-sa-set-filter]').forEach((card) => {
    card.addEventListener('click', () => {
      activeTab = 'tenants';
      tenantFilter = card.dataset.saSetFilter || 'all';
      drawSuperAdmin(container);
    });
  });

  container.querySelectorAll('[data-sa-jump-settings]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = 'settings';
      drawSuperAdmin(container);
    });
  });

  container.querySelectorAll('[data-sa-jump-proofs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = 'proofs';
      drawSuperAdmin(container);
    });
  });

  container.querySelectorAll('[data-sa-review-proof]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const proof = proofs.find((p) => p.id === btn.dataset.saReviewProof);
      if (proof) openReviewProofModal(proof, () => refreshDashboard(container));
    });
  });

  // Búsquedas y filtros
  const tSearch = container.querySelector('#sa-tenant-search');
  tSearch?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    const pos = e.target.selectionStart;
    drawSuperAdmin(container);
    const nextInp = container.querySelector('#sa-tenant-search');
    if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(pos, pos); }
  });

  container.querySelector('#sa-tenant-filter')?.addEventListener('change', (e) => {
    tenantFilter = e.target.value;
    drawSuperAdmin(container);
  });

  const pSearch = container.querySelector('#sa-payment-search');
  pSearch?.addEventListener('input', (e) => {
    paymentSearch = e.target.value;
    const pos = e.target.selectionStart;
    drawSuperAdmin(container);
    const nextInp = container.querySelector('#sa-payment-search');
    if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(pos, pos); }
  });

  const uSearch = container.querySelector('#sa-user-search');
  uSearch?.addEventListener('input', (e) => {
    userSearch = e.target.value;
    const pos = e.target.selectionStart;
    drawSuperAdmin(container);
    const nextInp = container.querySelector('#sa-user-search');
    if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(pos, pos); }
  });

  // Exportar CSV
  container.querySelector('#sa-export-tenants-csv')?.addEventListener('click', () => {
    downloadCsv(
      `plaggo-empresas-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Empresa', 'País', 'Titular', 'Correo', 'Teléfono', 'Estado', 'Plan', 'Vencimiento', 'Mensualidad', 'Moneda', 'Total Cobrado', 'Clientes', 'OTs', 'Certificados', 'Notas'],
      filteredTenants.map((t) => [
        t.name,
        t.region_code,
        t._contact.name,
        t._contact.email,
        t._contact.phone,
        t._status.label,
        t.plan_name,
        t._status.key === 'lifetime' ? 'Indefinido' : (t._status.expiresAt ? formatDate(t._status.expiresAt) : ''),
        Number(t.monthly_price || 0),
        t.currency_code || 'MXN',
        Number(t.total_paid || 0),
        Number(t.stats?.clients || 0),
        Number(t.stats?.workOrders || 0),
        Number(t.stats?.certificates || 0),
        t.admin_notes || ''
      ])
    );
    showToast('Listado de empresas exportado a CSV.', 'ok');
  });

  container.querySelector('#sa-export-payments-csv')?.addEventListener('click', () => {
    downloadCsv(
      `plaggo-pagos-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Fecha', 'Empresa', 'Monto', 'Moneda', 'Método', 'Referencia', 'Días Agregados', 'Notas'],
      filteredPayments.map((p) => [
        formatDateTime(p.paid_at),
        p.tenant_name,
        Number(p.amount || 0),
        p.currency_code || 'MXN',
        p.payment_method,
        p.reference,
        Number(p.days_added) <= 0 ? 'Vitalicio' : p.days_added,
        p.notes
      ])
    );
    showToast('Historial de pagos exportado a CSV.', 'ok');
  });

  // Acciones por empresa
  container.querySelectorAll('[data-sa-pay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = tenants.find((x) => x.id === btn.dataset.saPay);
      if (target) openPaymentModal(target, tenants, settings, () => refreshDashboard(container));
    });
  });

  container.querySelectorAll('[data-sa-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = tenants.find((x) => x.id === btn.dataset.saEdit);
      if (target) openEditTenantModal(target, target.id === myTenantId, () => refreshDashboard(container));
    });
  });

  container.querySelectorAll('[data-sa-inspect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = tenants.find((x) => x.id === btn.dataset.saInspect);
      if (target) openInspectTenantModal(target, payments, myUserId, () => refreshDashboard(container));
    });
  });

  container.querySelectorAll('[data-sa-email]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = tenants.find((x) => x.id === btn.dataset.saEmail);
      if (target) openSendClientEmailModal(target, settings);
    });
  });

  container.querySelectorAll('[data-sa-quick]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (data.isLocalPreview) {
        showToast('Vista previa local: usa plaggo.app para suspender o reactivar cuentas.', 'warn');
        return;
      }
      const action = btn.dataset.saQuick;
      const tenantId = btn.dataset.tenantId;
      const target = tenants.find((x) => x.id === tenantId);
      if (!target) return;

      let reason = '';
      if (action === 'pause_trial') {
        const input = window.prompt(
          `¿Pausar la prueba gratuita de "${target.name}"?\nSe congelarán sus ${target._status?.daysLeft || 0} día(s) restantes y su acceso quedará en pausa hasta que presiones "Reanudar prueba".\n\nMensaje visible para el cliente (opcional):`,
          'Tu prueba gratuita está pausada a tu solicitud. Tus días restantes siguen congelados.'
        );
        if (input === null) return;
        reason = input;
      } else if (action === 'resume_trial') {
        if (!window.confirm(`¿Reanudar la prueba gratuita de "${target.name}" devolviéndole sus ${target._status?.daysLeft || 1} día(s) congelados desde este momento?`)) return;
      } else if (action === 'suspend') {
        const input = window.prompt(`¿Suspender el acceso de "${target.name}"?\nEscribe el motivo (opcional):`, 'Mensualidad pendiente de pago');
        if (input === null) return;
        reason = input;
      } else if (action === 'reactivate') {
        if (!window.confirm(`¿Reactivar el acceso de "${target.name}"? (Si su fecha ya venció, se le sumarán +30 días automáticamente).`)) return;
      }

      btn.disabled = true;
      const res = await superAdminQuickAction({ tenantId, action, days: 30, reason });
      if (!res.ok) {
        btn.disabled = false;
        showToast(res.error || 'No se pudo aplicar la acción.', 'danger');
        return;
      }
      const msg = action === 'pause_trial'
        ? `Prueba de ${target.name} pausada (${res.data?.remaining_days || target._status?.daysLeft || 1} día(s) congelados).`
        : action === 'resume_trial'
          ? `Prueba de ${target.name} reanudada (${res.data?.remaining_days || target._status?.daysLeft || 1} día(s) vigentes).`
          : action === 'suspend'
            ? `${target.name} suspendida.`
            : `${target.name} reactivada.`;
      showToast(msg, 'ok');
      refreshDashboard(container);
    });
  });

  container.querySelectorAll('[data-sa-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (data.isLocalPreview) {
        showToast('Vista previa local: usa plaggo.app para eliminar empresas.', 'warn');
        return;
      }
      const tenantId = btn.dataset.saDelete;
      const target = tenants.find((x) => x.id === tenantId);
      if (!target) return;
      const typed = window.prompt(`⚠️ ACCIÓN IRREVERSIBLE\nSe borrará "${target.name}" junto con TODOS sus clientes, órdenes, certificados, usuarios y pagos.\n\nEscribe ELIMINAR para confirmar:`);
      if (typed !== 'ELIMINAR') {
        if (typed !== null) showToast('Eliminación cancelada (debes escribir ELIMINAR).', 'info');
        return;
      }
      btn.disabled = true;
      const res = await superAdminDeleteTenant(tenantId);
      if (!res.ok) {
        btn.disabled = false;
        showToast(res.error || 'No se pudo eliminar la empresa.', 'danger');
        return;
      }
      showToast(`Empresa "${target.name}" eliminada permanentemente.`, 'ok');
      refreshDashboard(container);
    });
  });

  // Activar/desactivar usuario desde pestaña Usuarios Globales
  container.querySelectorAll('[data-sa-toggle-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (data.isLocalPreview) {
        showToast('Vista previa local: usa plaggo.app para modificar usuarios.', 'warn');
        return;
      }
      const profileId = btn.dataset.saToggleUser;
      const nextActive = btn.dataset.nextActive === '1';
      btn.disabled = true;
      const res = await superAdminToggleUser(profileId, nextActive);
      if (!res.ok) {
        btn.disabled = false;
        showToast(res.error || 'No se pudo actualizar el usuario.', 'danger');
        return;
      }
      showToast(nextActive ? 'Usuario activado.' : 'Usuario desactivado.', 'ok');
      refreshDashboard(container);
    });
  });

  // Eventos de pestaña Errores / Soporte
  container.querySelector('#sa-error-filter')?.addEventListener('change', (e) => {
    errorFilter = e.target.value;
    drawSuperAdmin(container);
  });

  container.querySelector('#sa-clear-resolved-errors')?.addEventListener('click', async () => {
    if (data.isLocalPreview) return;
    if (!window.confirm('¿Eliminar todos los reportes técnicos ya marcados como resueltos?')) return;
    const res = await superAdminClearResolvedErrors();
    if (!res?.ok) {
      showToast(res?.error || 'No se pudieron limpiar los reportes.', 'danger');
      return;
    }
    showToast(`Se limpiaron ${res.deleted || 0} reporte(s) resuelto(s).`, 'ok');
    refreshDashboard(container);
  });

  container.querySelectorAll('[data-sa-err-resolve]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (data.isLocalPreview) return;
      const reportId = btn.dataset.saErrResolve;
      const nextStatus = btn.dataset.nextStatus || 'resolved';
      btn.disabled = true;
      const res = await superAdminResolveErrorReport(reportId, nextStatus);
      if (!res?.ok) {
        btn.disabled = false;
        showToast(res?.error || 'No se pudo actualizar el reporte.', 'danger');
        return;
      }
      showToast(nextStatus === 'resolved' ? 'Reporte marcado como resuelto.' : 'Reporte reabierto.', 'ok');
      refreshDashboard(container);
    });
  });

  container.querySelectorAll('[data-sa-err-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (data.isLocalPreview) return;
      const reportId = btn.dataset.saErrDelete;
      if (!window.confirm('¿Eliminar este reporte técnico?')) return;
      btn.disabled = true;
      const res = await superAdminDeleteErrorReport(reportId);
      if (!res?.ok) {
        btn.disabled = false;
        showToast(res?.error || 'No se pudo eliminar el reporte.', 'danger');
        return;
      }
      showToast('Reporte eliminado.', 'ok');
      refreshDashboard(container);
    });
  });

  // Guardar configuración global
  container.querySelector('#sa-global-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (data.isLocalPreview) {
      showToast('Vista previa local: inicia sesión en plaggo.app para guardar la configuración global.', 'warn');
      return;
    }
    const btn = container.querySelector('#sa-save-settings-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
    const form = e.currentTarget;
    const fd = new FormData(form);
    const payload = {
      allow_public_signups: form.querySelector('[name="allow_public_signups"]')?.checked ?? true,
      default_trial_days: Number(fd.get('default_trial_days') || 15),
      default_monthly_price: Number(fd.get('default_monthly_price') || 1100),
      default_currency: String(fd.get('default_currency') || 'MXN'),
      support_whatsapp: String(fd.get('support_whatsapp') || ''),
      support_email: String(fd.get('support_email') || ''),
      payment_link_url: String(fd.get('payment_link_url') || ''),
      payment_instructions: String(fd.get('payment_instructions') || ''),
      global_announcement: String(fd.get('global_announcement') || ''),
      maintenance_mode: form.querySelector('[name="maintenance_mode"]')?.checked ?? false
    };

    const res = await superAdminUpdateSettings(payload);
    if (!res.ok) {
      if (btn) { btn.disabled = false; btn.innerHTML = `${icon('check', 16)} Guardar Configuración Global`; }
      showToast(res.error || 'Error al guardar configuración.', 'danger');
      return;
    }
    store.setPlatformSettings(res.data || payload);
    showToast('Configuración global guardada y aplicada en vivo.', 'ok');
    refreshDashboard(container);
  });
}

export function renderSuperAdmin(container) {
  if (!store.isSuperAdmin()) {
    container.innerHTML = `
      <div class="alert alert-danger">
        <div><strong>Acceso restringido:</strong> Este módulo es exclusivo del Súper Administrador de Plaggo MIP.</div>
      </div>
    `;
    return;
  }

  if (!dashboardCache && !loadingState) {
    refreshDashboard(container);
  } else {
    drawSuperAdmin(container);
  }
}
