import { syncAiAssistant, toggleAiAssistant } from './components/aiAssistant.js';
import { initErrorReporter, openManualErrorReportModal, reportTechnicalError } from './components/errorReporter.js';
import { enhanceLoginInputs, startLoginVerifier } from './components/loginVerifier.js';
import { closeModal, openModal, showToast } from './components/modal.js';
import { markAllNotificationsRead, markNotificationRead, renderNotificationsBellHTML } from './components/notificationsBell.js';
import { initTrashSuction } from './components/trashSuction.js';
import { icon } from './icons.js';
import { renderAuditFolder } from './modules/auditFolder.js';
import { renderBilling } from './modules/billing.js';
import { renderCertificates } from './modules/certificates.js';
import {
  buildLocalClientPortalPayload,
  findLocalPortalByCredentials,
  findLocalPortalByToken,
  renderClientPortalError,
  renderClientPortalLoading,
  renderClientPortalPinGate,
  renderClientPortalView
} from './modules/clientPortal.js';
import { renderClients } from './modules/clients.js';
import { applyBrandingTheme, cycleThemeMode, getActiveThemeMode, getThemeMeta, renderCustomization } from './modules/customization.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderFieldReport } from './modules/fieldReport.js';
import { renderInventory } from './modules/inventory.js';
import {
  buildQuoteApprovalUrl,
  findLocalQuoteByToken,
  renderPublicQuoteError,
  renderPublicQuoteLoading,
  renderPublicQuoteView
} from './modules/quoteApproval.js';
import { renderQuotes } from './modules/quotes.js';
import {
  renderPublicServiceConfirmError,
  renderPublicServiceConfirmLoading,
  renderPublicServiceConfirmView
} from './modules/serviceConfirmation.js';
import { renderSuperAdmin } from './modules/superAdmin.js';
import { renderTeamSettings } from './modules/teamSettings.js';
import { renderTrends } from './modules/trends.js';
import { renderWorkOrders } from './modules/workOrders.js';
import { LATAM_COUNTRIES, REGION_GROUPS } from './regions.js';
import { PLAN_TIERS, store } from './store.js';
import {
  createOrGetQuoteLink,
  fetchAdminInvitePublic,
  fetchClientPortalByToken,
  fetchMyPaymentProofs,
  fetchPublicCertificateVerification,
  fetchPublicQuoteByToken,
  fetchPublicServiceConfirmation,
  fetchTenantClientPortals,
  loginClientPortal,
  listenPasswordRecovery,
  registerCloudErrorReporter,
  respondPublicServiceConfirmation,
  sendPasswordResetEmail,
  signInCloud,
  signInTechnicianCloud,
  signUpCloud,
  signUpInvitedAdmin,
  submitPaymentProof,
  updateCloudPassword,
  upsertCloudClientPortal
} from './supabaseClient.js';
import { decodeVerifyPayload, escapeHtml, formatDate, playNotificationTone } from './utils.js';

const ADMIN_NAV = [
  { id: 'dashboard', label: 'Resumen y Agenda', icon: 'layout-dashboard', section: 'Operación' },
  { id: 'clients', label: 'Clientes', icon: 'users', section: 'Operación' },
  { id: 'quotes', label: 'Cotizaciones', icon: 'file-text', section: 'Operación' },
  { id: 'workOrders', label: 'Órdenes de Trabajo', icon: 'clipboard-list', section: 'Operación' },
  { id: 'fieldReport', label: 'Reporte en Campo', icon: 'smartphone', section: 'Campo' },
  { id: 'certificates', label: 'Certificados', icon: 'award', section: 'Campo' },
  { id: 'trends', label: 'Tendencias', icon: 'trending-up', section: 'Campo' },
  { id: 'inventory', label: 'Inventario', icon: 'package', section: 'Control' },
  { id: 'billing', label: 'Facturación', icon: 'receipt', section: 'Control' },
  { id: 'auditFolder', label: 'Carpeta Sanitaria', icon: 'folder-check', section: 'Control' },
  { id: 'teamSettings', label: 'Empresa y Técnicos', icon: 'settings', section: 'Control' },
  { id: 'customization', label: 'Personalización', icon: 'palette', section: 'Control' }
];

const TECH_ALLOWED_ROUTES = ['workOrders', 'fieldReport', 'inventory'];
const CLIENT_DOT_COLORS = ['#84cc16', '#e11d48', '#7c3aed', '#0ea5e9', '#f59e0b'];

let activeRoute = 'dashboard';
let routeParams = {};
let mobileSidebarOpen = false;
let desktopSidebarCollapsed = false;
let notifOpen = false;
let searchQuery = '';
let dismissedAnnouncementText = '';
let myPaymentProofs = [];
let myPaymentProofsLoadedFor = '';

function buildStripeCheckoutUrl(baseUrl, tenant, session) {
  const raw = String(baseUrl || '').trim();
  if (!raw || raw === '#') return '#';
  try {
    const url = new URL(raw);
    const tid = String(tenant?.id || session?.tenantId || '').trim();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tid)) {
      url.searchParams.set('client_reference_id', tid);
    }
    const email = String(session?.email || tenant?.company?.email || '').trim();
    if (email && email.includes('@')) {
      url.searchParams.set('prefilled_email', email);
    }
    return url.toString();
  } catch {
    return raw;
  }
}

function openUploadPaymentProofModal(tenant, platformSettings, onSubmitted, preselectPlanId = null) {
  const sess = store.getState().session;
  if (!sess?.isCloud) {
    showToast('Inicia sesión en la nube (https://plaggo.app) para enviar tu comprobante.', 'warn');
    return;
  }
  const currentTier = store.getPlanTierInfo();
  const planList = Object.values(PLAN_TIERS);
  let selectedPlanId = (preselectPlanId && PLAN_TIERS[preselectPlanId]) ? preselectPlanId : (currentTier?.id || 'micro');
  const initialPlan = PLAN_TIERS[selectedPlanId] || PLAN_TIERS.micro;
  const defaultAmount = Number(initialPlan.monthlyPrice || 1100);
  const defaultCurrency = tenant.currencyCode || platformSettings.default_currency || 'MXN';
  const payInstructions = String(platformSettings.payment_instructions || '').trim();
  const supportEmail = platformSettings.support_email || 'soporte@plaggo.app';

  openModal({
    title: 'Planes y Suscripción — Plaggo MIP',
    size: 'lg',
    bodyHtml: `
      <div>
        <div class="text-sm fw-700" style="color:var(--primary);margin-bottom:4px;text-align:center;">Elige el plan ideal para tu empresa</div>
        <div class="text-xs text-muted" style="margin-bottom:12px;text-align:center;">Pago seguro con <strong>Stripe</strong>: acepta tarjetas de crédito y débito, Apple Pay, Google Pay y Link.</div>
        <div class="plan-tier-grid" id="proof-plan-grid">
          ${planList.map((p) => {
            const isSel = p.id === selectedPlanId;
            return `
            <div class="card" data-proof-plan="${escapeHtml(p.id)}" style="display:flex;flex-direction:column;gap:8px;text-align:left;padding:14px;margin:0;cursor:pointer;position:relative;border:${isSel ? '2px solid var(--primary)' : '1px solid var(--border)'};background:${isSel ? 'var(--primary-soft)' : 'var(--surface-alt)'};">
              <div class="fw-700" style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:13.5px;">
                <span>${escapeHtml(p.label)}</span>
                ${p.popular ? '<span class="badge badge-ok" style="font-size:9px;padding:2px 7px;">Más popular</span>' : (p.id === currentTier?.id ? '<span class="badge badge-primary" style="font-size:9px;padding:2px 7px;">Actual</span>' : '')}
              </div>
              <div class="text-xs text-muted" style="line-height:1.35;min-height:30px;">${escapeHtml(p.tagline || '')}</div>
              <div style="margin:2px 0;">
                <span class="fw-700" style="font-size:22px;color:var(--primary);letter-spacing:-0.02em;">$${Number(p.monthlyPrice).toLocaleString('es-MX', { minimumFractionDigits: 0 })}</span>
                <span class="text-xs text-muted"> MXN / mes + IVA</span>
              </div>
              <a class="btn ${p.popular ? 'btn-ok' : 'btn-primary'} btn-sm" style="width:100%;justify-content:center;text-decoration:none;" href="${escapeHtml(buildStripeCheckoutUrl(p.stripeUrl, tenant, sess))}" target="_blank" rel="noopener noreferrer" data-stripe-plan-link="${escapeHtml(p.id)}">${icon('credit-card', 13)} Suscribirme con Stripe</a>
              <div style="border-top:1px solid var(--border);padding-top:8px;margin-top:2px;display:flex;flex-direction:column;gap:4px;">
                ${(p.features || []).map((ft) => `<div class="text-xs" style="display:flex;align-items:flex-start;gap:5px;color:var(--text-secondary);"><span style="color:#16a34a;font-weight:800;">✓</span><span>${escapeHtml(ft)}</span></div>`).join('')}
              </div>
            </div>
          `;
          }).join('')}
        </div>
        <div style="margin-top:12px;padding:10px 14px;border-radius:12px;background:var(--primary-soft);border:1px solid var(--border);text-align:center;">
          <div class="text-xs fw-700" style="color:var(--primary);margin-bottom:2px;">🎁 Código <span class="mono">FUNDADOR2026</span> — 5 % de descuento congelado (válido hasta el 3 de enero de 2027)</div>
          <div class="text-xs text-muted" style="line-height:1.4;">Al ingresar el código en Stripe Checkout conservas tu precio rebajado indefinidamente. <strong>Importante:</strong> si cancelas tu suscripción, el beneficio del precio rebajado y congelado se elimina para siempre.</div>
        </div>
        <div class="text-xs text-muted" style="text-align:center;margin-top:10px;">
          ¿Dudas con tu suscripción? Escríbenos a <strong>${escapeHtml(supportEmail)}</strong>.
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cerrar</button>
    `,
    onMount() {}
  });
}

function getFirstAllowedAdminRoute() {
  const found = ADMIN_NAV.find((item) => store.canAccessRoute(item.id));
  return found ? found.id : 'dashboard';
}

function navigate(route, params = {}) {
  const state = store.getState();
  let target = route;
  if (target === 'superAdmin' && !store.isSuperAdmin()) target = getFirstAllowedAdminRoute();
  if (state.role === 'technician') {
    activeRoute = TECH_ALLOWED_ROUTES.includes(target) ? target : 'workOrders';
  } else {
    activeRoute = store.canAccessRoute(target) ? target : getFirstAllowedAdminRoute();
  }
  routeParams = params || {};
  mobileSidebarOpen = false;
  notifOpen = false;
  searchQuery = '';
  renderApp();
}

function renderNavCounts(routeId, tenant) {
  if (routeId === 'workOrders') {
    const open = tenant.workOrders.filter((w) => w.status !== 'Completada' && w.status !== 'Cancelada').length;
    return open > 0 ? `<span class="nav-count">${open}</span>` : '';
  }
  if (routeId === 'teamSettings') {
    const q = store.getTechQuota();
    return `<span class="nav-count">${q.activeCount}/${q.totalSeats}</span>`;
  }
  return '';
}

function buildSearchResults(query, tenant) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results = [];
  for (const c of tenant.clients) {
    if (c.businessName.toLowerCase().includes(q) || c.taxId.toLowerCase().includes(q)) {
      results.push({ label: c.businessName, tag: 'Cliente', route: 'clients', params: { clientId: c.id } });
    }
  }
  for (const qt of tenant.quotes) {
    if (qt.folio.toLowerCase().includes(q)) {
      results.push({ label: qt.folio, tag: `Cotización`, route: 'quotes', params: { highlightId: qt.id } });
    }
  }
  for (const wo of tenant.workOrders) {
    if (wo.folio.toLowerCase().includes(q) || wo.serviceType.toLowerCase().includes(q)) {
      results.push({ label: `${wo.folio} — ${wo.serviceType}`, tag: wo.status, route: 'workOrders', params: { highlightId: wo.id } });
    }
  }
  for (const cert of tenant.certificates) {
    if (cert.folio.toLowerCase().includes(q)) {
      results.push({ label: cert.folio, tag: 'Certificado', route: 'certificates', params: { certId: cert.id } });
    }
  }
  return results.slice(0, 7);
}

function renderActiveModule(container) {
  const ctx = { navigate, params: routeParams };
  switch (activeRoute) {
    case 'dashboard': renderDashboard(container, ctx); break;
    case 'clients': renderClients(container, ctx); break;
    case 'quotes': renderQuotes(container, ctx); break;
    case 'workOrders': renderWorkOrders(container, ctx); break;
    case 'fieldReport': renderFieldReport(container, ctx); break;
    case 'certificates': renderCertificates(container, ctx); break;
    case 'trends': renderTrends(container, ctx); break;
    case 'inventory': renderInventory(container, ctx); break;
    case 'billing': renderBilling(container, ctx); break;
    case 'auditFolder': renderAuditFolder(container, ctx); break;
    case 'teamSettings': renderTeamSettings(container, ctx); break;
    case 'customization': renderCustomization(container, ctx); break;
    case 'superAdmin': renderSuperAdmin(container, ctx); break;
    default: renderDashboard(container, ctx);
  }
}

let loginTab = 'cloud';
let bypassConocenosRedirect = false;
let passwordRecoveryActive = false;
let pendingSpinModuleEnter = false;
let inviteHashAttempted = '';
let confirmHashAttempted = '';

async function openPublicServiceConfirmByToken(root, token) {
  renderPublicServiceConfirmLoading(root);
  const res = await fetchPublicServiceConfirmation(token);
  if (!res?.ok) {
    renderPublicServiceConfirmError(root, res?.error || 'No se pudo cargar la confirmación del servicio.');
    return;
  }
  renderPublicServiceConfirmView(root, {
    data: res,
    onRespond: ({ decision, name, notes }) => respondPublicServiceConfirmation({ token, decision, name, notes })
  });
}

async function openAdminInviteAcceptanceView(root, token) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="login-card view-enter" style="text-align:center;">
        <div class="login-brand-row" style="margin-bottom:12px;">
          <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
          <span class="login-brand-name">Plaggo MIP</span>
        </div>
        <p class="text-sm text-muted">Verificando tu invitación...</p>
      </div>
    </div>
  `;

  const info = await fetchAdminInvitePublic(token);
  if (!info?.ok || info.status !== 'pending') {
    const errMsg = info?.status === 'accepted'
      ? 'Esta invitación ya fue utilizada. Inicia sesión con tu correo y contraseña.'
      : (info?.error || 'Invitación inválida o revocada.');
    root.innerHTML = `
      <div class="login-shell">
        <div class="login-card view-enter" style="text-align:center;">
          <div class="login-brand-row" style="margin-bottom:12px;">
            <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
            <span class="login-brand-name">Plaggo MIP</span>
          </div>
          <div class="login-banner login-banner-error">${escapeHtml(errMsg)}</div>
          <a href="./index.html#login" class="login-submit" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none;">Ir a iniciar sesión</a>
        </div>
      </div>
    `;
    return;
  }

  let existingMode = false;
  let invErr = '';
  let invInfo = '';

  const renderInviteForm = () => {
    root.innerHTML = `
      <div class="login-shell">
        <div class="login-card view-enter">
          <header class="login-head">
            <div class="login-brand-row">
              <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
              <span class="login-brand-name">Plaggo MIP</span>
            </div>
            <p class="login-subtitle">Invitación a <strong>${escapeHtml(info.companyName)}</strong></p>
          </header>

          <div class="login-banner login-banner-ok">
            Te invitaron como <strong>${escapeHtml(info.roleTitle || 'Administrador')}</strong>. ${existingMode ? 'Inicia sesión con tu contraseña actual para unirte.' : 'Crea tu contraseña para activar tu acceso.'}
          </div>

          ${invErr ? `<div class="login-banner login-banner-error">${escapeHtml(invErr)}</div>` : ''}
          ${invInfo ? `<div class="login-banner login-banner-ok">${escapeHtml(invInfo)}</div>` : ''}

          <form id="accept-admin-invite-form" class="login-form">
            <div class="login-field">
              <label class="login-label">Nombre</label>
              <input class="login-input" name="fullName" value="${escapeHtml(info.fullName || '')}" required>
            </div>
            <div class="login-field">
              <label class="login-label">Correo</label>
              <input type="email" class="login-input" name="email" value="${escapeHtml(info.email || '')}" readonly>
            </div>
            <div class="login-field">
              <label class="login-label">${existingMode ? 'Tu contraseña actual' : 'Crea una contraseña (mín. 6 caracteres)'}</label>
              <input type="password" class="login-input" name="password" required minlength="6" placeholder="••••••••">
            </div>
            <button type="submit" class="login-submit" id="accept-invite-submit">${existingMode ? 'Entrar y Aceptar Invitación' : 'Crear Contraseña y Entrar'}</button>
          </form>

          <div class="login-switch-row">
            <button type="button" class="login-text-link" id="toggle-invite-mode">
              ${existingMode ? 'Soy usuario nuevo, crear contraseña' : 'Ya tengo cuenta en Plaggo MIP con este correo'}
            </button>
          </div>
        </div>
      </div>
    `;

    enhanceLoginInputs(root);

    root.querySelector('#toggle-invite-mode')?.addEventListener('click', () => {
      existingMode = !existingMode;
      invErr = '';
      invInfo = '';
      renderInviteForm();
    });

    root.querySelector('#accept-admin-invite-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const btn = root.querySelector('#accept-invite-submit');
      const passInput = form.querySelector('input[name="password"]');
      const fd = new FormData(form);
      if (btn) { btn.disabled = true; btn.textContent = 'Activando acceso...'; }
      const verifier = startLoginVerifier(passInput);
      const res = await signUpInvitedAdmin({
        email: info.email,
        password: String(fd.get('password') || ''),
        fullName: String(fd.get('fullName') || info.fullName || ''),
        token,
        existingAccount: existingMode
      });
      if (!res?.ok) {
        await verifier.resolve(false);
        invErr = res?.error || 'No se pudo aceptar la invitación.';
        renderInviteForm();
        return;
      }
      if (res.needsEmailConfirm) {
        await verifier.resolve(true);
        invErr = '';
        invInfo = res.message;
        renderInviteForm();
        return;
      }
      const hyd = await store.hydrateFromCloud();
      if (!hyd?.ok) {
        await verifier.resolve(false);
        invErr = hyd?.error || 'Invitación aceptada, pero no se pudo cargar la empresa.';
        renderInviteForm();
        return;
      }
      await verifier.resolve(true);
      inviteHashAttempted = '';
      window.history.replaceState(null, '', window.location.pathname);
      activeRoute = getFirstAllowedAdminRoute();
      showToast(`Bienvenido a ${info.companyName}, ${store.getState().session?.name || ''}`, 'ok');
      renderApp();
    });
  };

  renderInviteForm();
}
let loginError = '';
let loginInfo = '';

let activePortalSession = null;
let portalHashAttempted = '';
let activeQuoteHashAttempted = '';

function exitPublicQuote() {
  activeQuoteHashAttempted = '';
  if (window.location.hash.startsWith('#quote=')) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  applyBrandingTheme(null);
  renderApp();
}

async function openPublicQuoteByToken(root, token) {
  renderPublicQuoteLoading(root);
  const localHit = findLocalQuoteByToken(token);
  if (localHit && !store.getState().session?.isCloud) {
    renderPublicQuoteView(root, { payload: localHit, isLocal: true, onBack: exitPublicQuote });
    return;
  }
  const res = await fetchPublicQuoteByToken(token);
  if (res?.ok) {
    renderPublicQuoteView(root, { payload: res, isLocal: false, onBack: exitPublicQuote });
    return;
  }
  if (isLocalDevCheck() && localHit) {
    renderPublicQuoteView(root, { payload: localHit, isLocal: true, onBack: exitPublicQuote });
    return;
  }
  renderPublicQuoteError(root, res?.error || 'Enlace de cotización inválido.', exitPublicQuote);
}

function isLocalDevCheck() {
  return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

function exitClientPortal() {
  activePortalSession = null;
  portalHashAttempted = '';
  if (window.location.hash.startsWith('#portal=')) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  applyBrandingTheme(null);
  renderApp();
}

async function openClientPortalByToken(root, token, pin = '') {
  renderClientPortalLoading(root);
  const localHit = findLocalPortalByToken(token);
  if (localHit && !store.getState().session?.isCloud) {
    const p = localHit.client.portal || {};
    if (!p.enabled) {
      renderClientPortalError(root, 'Este enlace fue desactivado por tu proveedor.', exitClientPortal);
      return;
    }
    if (p.requirePin && p.pin) {
      if (!pin) {
        renderClientPortalPinGate(root, {
          companyName: localHit.tenant.company?.name,
          clientName: localHit.client.businessName,
          onSubmitPin: (entered) => openClientPortalByToken(root, token, entered),
          onBack: exitClientPortal
        });
        return;
      }
      if (String(pin).trim() !== String(p.pin).trim()) {
        renderClientPortalPinGate(root, {
          companyName: localHit.tenant.company?.name,
          clientName: localHit.client.businessName,
          error: 'El PIN ingresado no es correcto.',
          onSubmitPin: (entered) => openClientPortalByToken(root, token, entered),
          onBack: exitClientPortal
        });
        return;
      }
    }
    activePortalSession = { data: buildLocalClientPortalPayload(localHit.client.id), authMode: 'link' };
    renderApp();
    return;
  }

  const res = await fetchClientPortalByToken(token, pin);
  if (res?.ok && res?.data) {
    activePortalSession = { data: res.data, authMode: 'link', authCreds: { token, pin } };
    renderApp();
    return;
  }
  if (res?.requiresPin) {
    renderClientPortalPinGate(root, {
      companyName: res.companyName || 'Proveedor MIP',
      clientName: res.clientName || 'Cliente',
      error: res.error || '',
      onSubmitPin: (entered) => openClientPortalByToken(root, token, entered),
      onBack: exitClientPortal
    });
    return;
  }
  renderClientPortalError(root, res?.error || 'No se pudo abrir el portal.', exitClientPortal);
}

function renderLogin(root) {
  const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const platformSettings = store.getPlatformSettings();
  const signupsAllowed = platformSettings.allow_public_signups !== false;
  const trialDays = Number(platformSettings.default_trial_days || 15);
  const supportWa = String(platformSettings.support_whatsapp || '522297721891').replace(/\D/g, '') || '522297721891';

  if (!isLocalDev && (loginTab === 'admin' || loginTab === 'technician')) {
    loginTab = 'cloud';
  }

  const isCompanyTab = loginTab === 'cloud' || loginTab === 'cloudSignup';
  const isDemoTab = loginTab === 'admin' || loginTab === 'technician';
  const subtitle =
    loginTab === 'cloudSignup' ? `Crea tu cuenta · ${trialDays} día${trialDays === 1 ? '' : 's'} gratis` :
    loginTab === 'cloudTech' ? 'Acceso rápido para técnicos de campo' :
    loginTab === 'clientPortal' ? 'Consulta tus reportes y certificados' :
    loginTab === 'admin' ? 'Acceso demo local (Administrador)' :
    loginTab === 'technician' ? 'Acceso demo local (Técnico)' :
    'El cerebro digital de tu empresa MIP';

  root.innerHTML = `
    <div class="login-shell">
      <div class="login-card view-enter">
        <header class="login-head">
          <div class="login-brand-row">
            <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
            <span class="login-brand-name">Plaggo MIP</span>
          </div>
          <p class="login-subtitle">${escapeHtml(subtitle)}</p>
        </header>

        ${platformSettings.maintenance_mode ? `
          <div class="login-banner login-banner-warn">
            <strong>Mantenimiento:</strong> solo acceso de Súper Administrador.
          </div>
        ` : ''}

        <div class="login-segmented" role="tablist" aria-label="Tipo de acceso">
          <button type="button" role="tab" aria-selected="${isCompanyTab}" class="login-seg-btn ${isCompanyTab ? 'active' : ''}" data-login-tab="cloud">Empresa</button>
          <button type="button" role="tab" aria-selected="${loginTab === 'cloudTech'}" class="login-seg-btn ${loginTab === 'cloudTech' ? 'active' : ''}" data-login-tab="cloudTech">Técnico</button>
          <button type="button" role="tab" aria-selected="${loginTab === 'clientPortal'}" class="login-seg-btn ${loginTab === 'clientPortal' ? 'active' : ''}" data-login-tab="clientPortal">Cliente</button>
        </div>

        ${loginError ? `<div class="login-banner login-banner-error">${escapeHtml(loginError)}</div>` : ''}
        ${loginInfo ? `<div class="login-banner login-banner-ok">${escapeHtml(loginInfo)}</div>` : ''}

        ${loginTab === 'cloud' ? `
          <form id="login-cloud-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="lc-email">Correo</label>
              <input id="lc-email" type="email" class="login-input" name="email" required autocomplete="email" placeholder="tu@empresa.com">
            </div>
            <div class="login-field">
              <label class="login-label" for="lc-pass">Contraseña</label>
              <input id="lc-pass" type="password" class="login-input" name="password" required autocomplete="current-password" placeholder="••••••••">
            </div>
            <div style="text-align:right;margin:-6px 0 4px;">
              <button type="button" class="login-text-link" data-login-tab="forgot" style="font-size:12.5px;">¿Olvidaste tu contraseña?</button>
            </div>
            <button type="submit" class="login-submit" id="cloud-login-btn">Entrar</button>
          </form>
          <div class="login-switch-row">
            ¿Nuevo en Plaggo?
            <button type="button" class="login-text-link" data-login-tab="cloudSignup">Crear empresa (${trialDays} días gratis)</button>
          </div>
        ` : loginTab === 'forgot' ? `
          <form id="forgot-password-form" class="login-form">
            <p class="text-xs text-muted" style="margin:0 0 6px;line-height:1.45;">
              Escribe el correo con el que te registraste y te enviaremos un enlace seguro para crear una nueva contraseña.
            </p>
            <div class="login-field">
              <label class="login-label" for="fp-email">Correo registrado</label>
              <input id="fp-email" type="email" class="login-input" name="email" required autocomplete="email" placeholder="tu@empresa.com">
            </div>
            <button type="submit" class="login-submit" id="forgot-submit-btn">Enviar enlace de recuperación</button>
          </form>
          <div class="login-switch-row">
            <button type="button" class="login-text-link" data-login-tab="cloud">Volver a iniciar sesión</button>
          </div>
        ` : loginTab === 'resetPassword' ? `
          <form id="reset-password-form" class="login-form">
            <p class="text-xs text-muted" style="margin:0 0 6px;line-height:1.45;">
              Escribe y confirma tu nueva contraseña (mínimo 6 caracteres).
            </p>
            <div class="login-field">
              <label class="login-label" for="rp-pass">Nueva contraseña</label>
              <input id="rp-pass" type="password" class="login-input" name="password" required minlength="6" autocomplete="new-password" placeholder="Mínimo 6 caracteres">
            </div>
            <div class="login-field">
              <label class="login-label" for="rp-pass2">Confirmar nueva contraseña</label>
              <input id="rp-pass2" type="password" class="login-input" name="passwordConfirm" required minlength="6" autocomplete="new-password" placeholder="Repite tu contraseña">
            </div>
            <button type="submit" class="login-submit" id="reset-submit-btn">Guardar nueva contraseña</button>
          </form>
          <div class="login-switch-row">
            <button type="button" class="login-text-link" data-login-tab="cloud">Volver a iniciar sesión</button>
          </div>
        ` : loginTab === 'cloudSignup' ? (signupsAllowed ? `
          <form id="signup-cloud-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="sc-company">Empresa</label>
              <input id="sc-company" class="login-input" name="companyName" required placeholder="Control Sanitario del Norte">
            </div>
            <div class="login-two-col">
              <div class="login-field">
                <label class="login-label" for="sc-name">Tu nombre *</label>
                <input id="sc-name" class="login-input" name="fullName" required placeholder="Juan Pérez">
              </div>
              <div class="login-field">
                <label class="login-label" for="sc-country">País *</label>
                <select id="sc-country" class="login-input" name="regionCode">
                  ${LATAM_COUNTRIES.map((c) => `<option value="${c.code}" ${c.code === 'MX' ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="login-two-col">
              <div class="login-field">
                <label class="login-label" for="sc-phone">Celular / WhatsApp *</label>
                <input id="sc-phone" type="tel" class="login-input" name="phone" required autocomplete="tel" minlength="8" maxlength="20" placeholder="55 1234 5678">
              </div>
              <div class="login-field">
                <label class="login-label" for="sc-email">Correo *</label>
                <input id="sc-email" type="email" class="login-input" name="email" required autocomplete="email" placeholder="tu@empresa.com">
              </div>
            </div>
            <div class="login-field">
              <label class="login-label" for="sc-pass">Contraseña</label>
              <input id="sc-pass" type="password" class="login-input" name="password" required minlength="6" autocomplete="new-password" placeholder="Mínimo 6 caracteres">
            </div>
            <label class="login-legal-check" for="cloud-legal-accept" style="display:flex;align-items:flex-start;gap:9px;margin:2px 0 4px;font-size:12.5px;line-height:1.45;color:var(--text-secondary,#475569);cursor:pointer;">
              <input id="cloud-legal-accept" type="checkbox" required style="margin-top:2px;width:16px;height:16px;accent-color:var(--primary,#0a14a8);flex-shrink:0;cursor:pointer;">
              <span>Acepto los <a href="./terminos/" target="_blank" rel="noopener noreferrer" style="color:var(--primary,#0a14a8);font-weight:600;text-decoration:underline;">Términos y Condiciones</a> y el <a href="./privacidad/" target="_blank" rel="noopener noreferrer" style="color:var(--primary,#0a14a8);font-weight:600;text-decoration:underline;">Centro Legal de Privacidad y Muralla Comercial</a> de plaggo.app.</span>
            </label>
            <button type="submit" class="login-submit" id="cloud-signup-btn" disabled style="opacity:0.55;cursor:not-allowed;">Crear cuenta</button>
          </form>
          <div class="login-switch-row">
            ¿Ya tienes cuenta?
            <button type="button" class="login-text-link" data-login-tab="cloud">Iniciar sesión</button>
          </div>
        ` : `
          <div class="login-paused">
            <p>El registro abierto está pausado temporalmente. Solicita acceso directo por WhatsApp.</p>
            <a class="btn btn-whatsapp btn-block" href="https://wa.me/${supportWa}?text=${encodeURIComponent('Hola, me interesa probar Plaggo MIP para mi empresa.')}" target="_blank" rel="noopener">Solicitar acceso</a>
            <div class="login-switch-row" style="margin-top:12px;">
              <button type="button" class="login-text-link" data-login-tab="cloud">Volver a iniciar sesión</button>
            </div>
          </div>
        `) : loginTab === 'cloudTech' ? `
          <form id="login-cloud-tech-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="lt-id">Teléfono o correo</label>
              <input id="lt-id" class="login-input" name="identifier" required placeholder="55 1234 5678">
            </div>
            <div class="login-field">
              <label class="login-label" for="lt-pin">PIN o contraseña</label>
              <input id="lt-pin" type="password" class="login-input mono" name="pin" required placeholder="••••">
            </div>
            <button type="submit" class="login-submit" id="cloud-tech-login-btn">Entrar a Mi Ruta</button>
          </form>
        ` : loginTab === 'clientPortal' ? `
          <form id="login-client-portal-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="cp-email">Correo</label>
              <input id="cp-email" type="email" class="login-input" name="email" required autocomplete="email" placeholder="gerente@tuempresa.com">
            </div>
            <div class="login-field">
              <label class="login-label" for="cp-pass">Contraseña</label>
              <input id="cp-pass" type="password" class="login-input" name="password" required autocomplete="current-password" placeholder="••••••••">
            </div>
            <button type="submit" class="login-submit" id="client-portal-login-btn">Ver mis documentos</button>
          </form>
        ` : loginTab === 'admin' ? `
          <form id="login-admin-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="da-email">Correo (Demo local)</label>
              <input id="da-email" type="email" class="login-input" name="email" required value="alejandro@plaggomx.com">
            </div>
            <div class="login-field">
              <label class="login-label" for="da-pass">Contraseña</label>
              <input id="da-pass" type="password" class="login-input" name="password" required value="admin123">
            </div>
            <button type="submit" class="login-submit">Entrar (Demo)</button>
          </form>
          <div class="login-switch-row">
            <button type="button" class="login-text-link" data-login-tab="cloud">Volver al acceso real</button>
          </div>
        ` : `
          <form id="login-tech-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="dt-phone">Teléfono (Demo local)</label>
              <input id="dt-phone" class="login-input" name="phone" required value="55 3210 4411">
            </div>
            <div class="login-field">
              <label class="login-label" for="dt-pin">PIN</label>
              <input id="dt-pin" type="password" class="login-input mono" name="pin" required maxlength="6" value="1234">
            </div>
            <button type="submit" class="login-submit">Entrar a Mi Ruta (Demo)</button>
          </form>
          <div class="login-switch-row">
            <button type="button" class="login-text-link" data-login-tab="cloud">Volver al acceso real</button>
          </div>
        `}

        ${isLocalDev ? `
          <details class="login-demo-drawer" ${isDemoTab ? 'open' : ''}>
            <summary>Entorno de prueba local</summary>
            <div class="login-demo-grid">
              <button type="button" class="login-demo-chip" data-quick-admin="alejandro@plaggomx.com">Admin MX</button>
              <button type="button" class="login-demo-chip" data-quick-admin="mariana@plaggomx.com">Admin 2 MX</button>
              <button type="button" class="login-demo-chip" data-quick-tech="55 3210 4411">Técnico MX</button>
              <button type="button" class="login-demo-chip" data-quick-admin="camila@andinas.co">Admin CO</button>
            </div>
            <div class="login-demo-links">
              <button type="button" class="login-text-link" data-login-tab="admin">Form Demo Admin</button>
              <span aria-hidden="true">·</span>
              <button type="button" class="login-text-link" data-login-tab="technician">Form Demo Técnico</button>
            </div>
          </details>
        ` : ''}
      </div>
      <div class="login-caption">
        Control de Plagas Profesional · LATAM · <a href="./conocenos/" class="login-text-link" style="font-weight:500;">Conócenos</a>
      </div>
    </div>
  `;

  enhanceLoginInputs(root);

  root.querySelectorAll('[data-login-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      loginTab = btn.dataset.loginTab;
      loginError = '';
      loginInfo = '';
      renderLogin(root);
    });
  });

  root.querySelector('#forgot-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = root.querySelector('#forgot-submit-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Enviando enlace...'; }
    const fd = new FormData(e.target);
    const res = await sendPasswordResetEmail(fd.get('email'));
    if (res?.error) {
      loginError = res.error.message || 'No se pudo enviar el enlace de recuperación.';
      loginInfo = '';
      renderLogin(root);
      return;
    }
    loginError = '';
    loginInfo = 'Te enviamos un enlace seguro a tu correo para crear una nueva contraseña. Revisa tu bandeja de entrada o Spam.';
    loginTab = 'cloud';
    renderLogin(root);
  });

  root.querySelector('#reset-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p1 = String(fd.get('password') || '');
    const p2 = String(fd.get('passwordConfirm') || '');
    if (p1.length < 6) {
      loginError = 'La contraseña debe tener al menos 6 caracteres.';
      renderLogin(root);
      return;
    }
    if (p1 !== p2) {
      loginError = 'Las contraseñas no coinciden. Verifica ambos campos.';
      renderLogin(root);
      return;
    }
    const btn = root.querySelector('#reset-submit-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
    const res = await updateCloudPassword(p1);
    if (res?.error) {
      loginError = res.error.message || 'No se pudo actualizar la contraseña. Solicita un nuevo enlace.';
      renderLogin(root);
      return;
    }
    passwordRecoveryActive = false;
    try { history.replaceState(null, '', `${window.location.pathname}#login`); } catch (_) {}
    loginError = '';
    loginInfo = '¡Contraseña actualizada! Ya puedes iniciar sesión con tu nueva contraseña.';
    loginTab = 'cloud';
    showToast('Contraseña actualizada correctamente.', 'ok');
    const hyd = await store.hydrateFromCloud();
    if (hyd?.ok) {
      activeRoute = store.getState().role === 'technician' ? 'workOrders' : 'dashboard';
      renderApp();
      return;
    }
    renderLogin(root);
  });

  root.querySelector('#login-cloud-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = root.querySelector('#cloud-login-btn');
    const passInput = form.querySelector('input[name="password"]');
    const fd = new FormData(form);
    if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
    const verifier = startLoginVerifier(passInput);
    const res = await signInCloud(fd.get('email'), fd.get('password'));
    if (res.error) {
      await verifier.resolve(false);
      loginError = res.error.message || 'No se pudo iniciar sesión en Supabase.';
      renderLogin(root);
      return;
    }
    const hyd = await store.hydrateFromCloud();
    if (!hyd?.ok) {
      await verifier.resolve(false);
      loginError = hyd?.error || 'Sesión iniciada pero falta ejecutar supabase/schema.sql en tu proyecto Supabase.';
      renderLogin(root);
      return;
    }
    await verifier.resolve(true);
    loginError = '';
    loginInfo = '';
    activeRoute = store.getState().role === 'technician' ? 'workOrders' : 'dashboard';
    showToast(`Bienvenido a la nube, ${store.getState().session.name}`, 'ok');
    renderApp();
  });

  const legalChk = root.querySelector('#cloud-legal-accept');
  const signupBtnEl = root.querySelector('#cloud-signup-btn');
  if (legalChk && signupBtnEl) {
    const syncSignupBtn = () => {
      const ok = Boolean(legalChk.checked);
      signupBtnEl.disabled = !ok;
      signupBtnEl.style.opacity = ok ? '1' : '0.55';
      signupBtnEl.style.cursor = ok ? 'pointer' : 'not-allowed';
    };
    legalChk.addEventListener('change', syncSignupBtn);
    syncSignupBtn();
  }

  root.querySelector('#signup-cloud-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!root.querySelector('#cloud-legal-accept')?.checked) {
      loginError = 'Debes aceptar los Términos y Condiciones y el Centro Legal de Privacidad para crear tu cuenta.';
      renderLogin(root);
      return;
    }
    const btn = root.querySelector('#cloud-signup-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Creando empresa...'; }
    const fd = new FormData(e.target);
    const cleanPhone = String(fd.get('phone') || '').trim();
    if (cleanPhone.replace(/\D/g, '').length < 8) {
      loginError = 'Ingresa un número de celular válido (mínimo 8 dígitos).';
      renderLogin(root);
      return;
    }
    const res = await signUpCloud({
      email: fd.get('email'),
      password: fd.get('password'),
      fullName: fd.get('fullName'),
      companyName: fd.get('companyName'),
      regionCode: fd.get('regionCode'),
      phone: cleanPhone
    });
    if (res.error) {
      loginError = res.error.message || 'No se pudo crear la cuenta en Supabase.';
      renderLogin(root);
      return;
    }
    if (!res.data?.session) {
      loginError = '';
      loginInfo = 'Cuenta creada. Revisa tu correo para confirmar la cuenta y luego inicia sesión en "Entrar (Nube)".';
      loginTab = 'cloud';
      renderLogin(root);
      return;
    }
    const hyd = await store.hydrateFromCloud();
    if (hyd?.ok) {
      loginError = '';
      loginInfo = '';
      activeRoute = 'dashboard';
      showToast('Empresa creada y conectada a Supabase.', 'ok');
      renderApp();
    } else {
      loginError = hyd?.error || 'Usuario creado, pero falta ejecutar supabase/schema.sql en tu Supabase.';
      renderLogin(root);
    }
  });

  root.querySelector('#login-cloud-tech-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = root.querySelector('#cloud-tech-login-btn');
    const pinInput = form.querySelector('input[name="pin"]');
    const fd = new FormData(form);
    if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
    const identifier = String(fd.get('identifier') || '').trim();
    const pin = String(fd.get('pin') || '').trim();
    const verifier = startLoginVerifier(pinInput);

    const res = await signInTechnicianCloud(identifier, pin);
    if (res?.ok && res?.payload) {
      const applied = store.applyCloudTechnicianPayload(res.sessionToken, res.payload);
      if (applied.ok) {
        await verifier.resolve(true);
        loginError = '';
        loginInfo = '';
        activeRoute = 'workOrders';
        const techTenant = store.getActiveTenant();
        const pendingOrders = (techTenant?.workOrders || []).filter((w) =>
          (!techTenant.currentTechId || w.technicianId === techTenant.currentTechId) &&
          w.status !== 'Completada' && w.status !== 'Cancelada'
        );
        if (pendingOrders.length > 0) {
          playNotificationTone('order');
          showToast(`Bienvenido, ${applied.session.name}. Tienes ${pendingOrders.length} orden(es) pendiente(s) en tu ruta.`, 'ok', 5500);
        } else {
          showToast(`Bienvenido a tu ruta, ${applied.session.name}`, 'ok');
        }
        renderApp();
        return;
      }
    }

    await verifier.resolve(false);
    loginError = res?.error || 'Teléfono/correo o PIN incorrectos.';
    renderLogin(root);
  });

  root.querySelector('#login-client-portal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = root.querySelector('#client-portal-login-btn');
    const passInput = form.querySelector('input[name="password"]');
    const fd = new FormData(form);
    if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
    const email = String(fd.get('email') || '').trim();
    const password = String(fd.get('password') || '');
    const verifier = startLoginVerifier(passInput);

    // Intentar primero en Supabase Cloud
    const res = await loginClientPortal(email, password);
    if (res?.ok && res?.data) {
      await verifier.resolve(true);
      loginError = '';
      loginInfo = '';
      activePortalSession = { data: res.data, authMode: 'credentials', authCreds: { email, password } };
      renderApp();
      return;
    }

    // Respaldo demo local (solo en localhost)
    if (isLocalDev) {
      const localHit = findLocalPortalByCredentials(email, password);
      if (localHit) {
        await verifier.resolve(true);
        loginError = '';
        loginInfo = '';
        activePortalSession = { data: buildLocalClientPortalPayload(localHit.client.id), authMode: 'credentials' };
        renderApp();
        return;
      }
    }

    await verifier.resolve(false);
    loginError = res?.error || 'Correo o contraseña incorrectos.';
    renderLogin(root);
  });

  root.querySelector('#login-admin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    const passInput = form.querySelector('input[name="password"]');
    const fd = new FormData(form);
    if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
    const verifier = startLoginVerifier(passInput);
    const res = store.loginAdmin(fd.get('email'), fd.get('password'));
    if (!res.ok) {
      await verifier.resolve(false);
      loginError = res.error;
      renderLogin(root);
      return;
    }
    await verifier.resolve(true);
    loginError = '';
    activeRoute = 'dashboard';
    showToast(`Bienvenido, ${res.session.name}`, 'ok');
    renderApp();
  });

  root.querySelector('#login-tech-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    const pinInput = form.querySelector('input[name="pin"]');
    const fd = new FormData(form);
    if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
    const verifier = startLoginVerifier(pinInput);
    const res = store.loginTechnician(fd.get('phone'), fd.get('pin'));
    if (!res.ok) {
      await verifier.resolve(false);
      loginError = res.error;
      renderLogin(root);
      return;
    }
    await verifier.resolve(true);
    loginError = '';
    activeRoute = 'workOrders';
    showToast(`Bienvenido, ${res.session.name}`, 'ok');
    renderApp();
  });

  root.querySelectorAll('[data-quick-admin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.loginAdmin(btn.dataset.quickAdmin, 'admin123');
      if (res.ok) {
        activeRoute = 'dashboard';
        showToast(`Sesión iniciada: ${res.session.name}`, 'ok');
        renderApp();
      }
    });
  });

  root.querySelectorAll('[data-quick-tech]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.loginTechnician(btn.dataset.quickTech, '1234');
      if (res.ok) {
        activeRoute = 'workOrders';
        showToast(`Sesión iniciada: ${res.session.name}`, 'ok');
        renderApp();
      }
    });
  });
}

async function renderPublicCertificateVerification(root, token) {
  const cleanToken = decodeURIComponent(String(token || '').trim());
  const attachGoHome = () => {
    root.querySelector('#verify-go-home')?.addEventListener('click', () => {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      renderApp();
    });
  };

  if (!cleanToken) {
    root.innerHTML = `
      <div class="login-screen">
        <div class="login-card" style="max-width:480px;text-align:center;">
          <h2 style="margin-bottom:8px;">Código de Verificación Inválido</h2>
          <p class="text-sm text-secondary" style="margin-bottom:16px;">No se pudo leer la información del certificado en este enlace.</p>
          <button type="button" class="btn btn-primary" id="verify-go-home">Ir a Plaggo MIP</button>
        </div>
      </div>
    `;
    attachGoHome();
    return;
  }

  root.innerHTML = `
    <div class="login-screen">
      <div class="login-card" style="max-width:480px;text-align:center;">
        <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" style="width:42px;height:42px;margin:0 auto 10px;">
        <h3 style="margin-bottom:6px;">Verificando autenticidad en Plaggo MIP...</h3>
        <p class="text-sm text-secondary">Consultando el registro oficial del certificado en la nube.</p>
      </div>
    </div>
  `;

  const isOpaqueHexToken = /^[a-f0-9]{24,64}$/i.test(cleanToken);
  const legacyDecoded = isOpaqueHexToken ? null : decodeVerifyPayload(cleanToken);

  let verifiedData = null;
  const cloudRes = await fetchPublicCertificateVerification(
    isOpaqueHexToken
      ? { token: cleanToken }
      : { legacyFolio: legacyDecoded?.f || '', legacyCompany: legacyDecoded?.e || '' }
  );

  if (cloudRes?.ok && cloudRes?.certificate) {
    const c = cloudRes.certificate;
    const isMx = String(c.regionCode || 'MX').toUpperCase() === 'MX';
    verifiedData = {
      f: c.folio,
      n: isMx ? 'NOM-256-SSA1-2012 (México)' : `Registro Oficial (${c.regionCode})`,
      e: c.companyName || '—',
      l: c.sanitaryLicense || '—',
      r: c.companyTaxId || '—',
      c: c.clientName || '—',
      b: c.branchName || 'Matriz',
      s: `${c.serviceCategory || 'Control de Plagas'} (${c.sectorType || 'Comercial'})`,
      p: [Array.isArray(c.pestTargets) ? c.pestTargets.join(', ') : '', c.otherPests || ''].filter(Boolean).join(', ') || 'General',
      i: formatDate(c.issuedAt),
      v: formatDate(c.nextServiceDate),
      o: `${c.sanitaryOfficer || '—'}${c.sanitaryOfficerId ? ` (${c.sanitaryOfficerId})` : ''}`,
      t: c.technicianName || '—'
    };
  } else if (isLocalDevCheck()) {
    for (const t of store.getState().tenants || []) {
      const hit = (t.certificates || []).find((cert) =>
        (isOpaqueHexToken && cert.verifyToken === cleanToken) ||
        (legacyDecoded?.f && cert.folio === legacyDecoded.f && t.company?.name === legacyDecoded.e)
      );
      if (hit) {
        const cli = (t.clients || []).find((x) => x.id === hit.clientId);
        const br = cli?.branches?.find((x) => x.id === hit.branchId);
        verifiedData = {
          f: hit.folio,
          n: 'Certificado Demo Local',
          e: t.company?.name || '—',
          l: t.company?.sanitaryLicense || '—',
          r: t.company?.taxId || '—',
          c: cli?.businessName || '—',
          b: br?.name || 'Matriz',
          s: `${hit.serviceCategory || 'Control de Plagas'} (${hit.sectorType || 'Comercial'})`,
          p: (hit.pestTargets || []).join(', ') || 'General',
          i: formatDate(hit.issuedAt),
          v: formatDate(hit.nextServiceDate),
          o: t.company?.sanitaryOfficer || '—',
          t: hit.technicianName || '—'
        };
        break;
      }
    }
  }

  if (!verifiedData) {
    root.innerHTML = `
      <div class="login-screen" style="padding:18px;">
        <div class="login-card" style="max-width:500px;text-align:center;">
          <span class="badge badge-danger" style="font-size:12px;padding:5px 10px;margin-bottom:10px;">CERTIFICADO NO VERIFICADO</span>
          <h2 style="margin-bottom:8px;">No existe registro oficial para este código</h2>
          <p class="text-sm text-secondary" style="margin-bottom:16px;">
            ${escapeHtml(cloudRes?.error || 'Este certificado no se encuentra registrado, fue dado de baja o el código QR fue alterado.')}
          </p>
          <button type="button" class="btn btn-primary" id="verify-go-home">Ir a Plaggo MIP</button>
        </div>
      </div>
    `;
    attachGoHome();
    return;
  }

  root.innerHTML = `
    <div class="login-screen" style="padding:18px;">
      <div class="login-card" style="max-width:540px;width:100%;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;">
          <span class="badge badge-ok" style="font-size:12px;padding:5px 10px;">${icon('shield-check', 14)} CERTIFICADO VERIFICADO EN PLAGGO MIP</span>
          <span class="mono fw-700" style="font-size:16px;color:var(--primary);">${escapeHtml(verifiedData.f)}</span>
        </div>
        <div class="text-xs fw-700 text-muted" style="margin-bottom:10px;">${escapeHtml(verifiedData.n || 'NOM-256-SSA1-2012')}</div>

        <div class="card" style="background:var(--surface-alt);margin-bottom:12px;padding:12px;">
          <div class="text-sm" style="margin-bottom:6px;"><strong>Empresa Emisora:</strong> ${escapeHtml(verifiedData.e)}</div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Licencia Sanitaria:</strong> <span class="mono">${escapeHtml(verifiedData.l)}</span></div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>RFC / ID Fiscal:</strong> <span class="mono">${escapeHtml(verifiedData.r)}</span></div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Establecimiento / Cliente:</strong> ${escapeHtml(verifiedData.c)} (${escapeHtml(verifiedData.b)})</div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Tipo de Servicio:</strong> ${escapeHtml(verifiedData.s)}</div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Plagas Objetivo:</strong> ${escapeHtml(verifiedData.p)}</div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Fecha de Expedición:</strong> ${escapeHtml(verifiedData.i)}</div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Vigencia / Próximo Servicio:</strong> <strong style="color:var(--ok);">${escapeHtml(verifiedData.v)}</strong></div>
          <div class="text-sm" style="margin-bottom:6px;"><strong>Responsable Sanitario:</strong> ${escapeHtml(verifiedData.o)}</div>
          <div class="text-sm"><strong>Técnico Aplicador:</strong> ${escapeHtml(verifiedData.t)}</div>
        </div>

        <button type="button" class="btn btn-block" id="verify-go-home">Ir al Sistema Plaggo MIP</button>
      </div>
    </div>
  `;
  attachGoHome();
}

function renderApp() {
  const state = store.getState();
  const root = document.getElementById('app-root');
  if (!root) return;

  if (window.location.hash.startsWith('#verify=')) {
    renderPublicCertificateVerification(root, window.location.hash.slice(8));
    return;
  }

  if (window.location.hash.startsWith('#quote=')) {
    const qToken = decodeURIComponent(window.location.hash.slice(7).trim());
    if (qToken && activeQuoteHashAttempted !== qToken) {
      activeQuoteHashAttempted = qToken;
      const aiHost = document.getElementById('ai-assistant-root');
      if (aiHost) aiHost.innerHTML = '';
      openPublicQuoteByToken(root, qToken);
      return;
    }
    if (qToken) return;
  }

  if (activePortalSession?.data) {
    const aiHost = document.getElementById('ai-assistant-root');
    if (aiHost) aiHost.innerHTML = '';
    renderClientPortalView(root, {
      data: activePortalSession.data,
      authMode: activePortalSession.authMode || 'link',
      authCreds: activePortalSession.authCreds || null,
      onExit: exitClientPortal
    });
    return;
  }

  if (window.location.hash.startsWith('#portal=')) {
    const token = decodeURIComponent(window.location.hash.slice(8).trim());
    if (token && portalHashAttempted !== token) {
      portalHashAttempted = token;
      const aiHost = document.getElementById('ai-assistant-root');
      if (aiHost) aiHost.innerHTML = '';
      openClientPortalByToken(root, token);
      return;
    }
    if (token) return;
  }

  if (window.location.hash.startsWith('#confirm=')) {
    const cToken = decodeURIComponent(window.location.hash.slice(9).trim());
    if (cToken && confirmHashAttempted !== cToken) {
      confirmHashAttempted = cToken;
      const aiHost = document.getElementById('ai-assistant-root');
      if (aiHost) aiHost.innerHTML = '';
      openPublicServiceConfirmByToken(root, cToken);
      return;
    }
    if (cToken) return;
  }

  if (window.location.hash.startsWith('#invite=')) {
    const invToken = decodeURIComponent(window.location.hash.slice(8).trim());
    if (invToken && inviteHashAttempted !== invToken) {
      inviteHashAttempted = invToken;
      const aiHost = document.getElementById('ai-assistant-root');
      if (aiHost) aiHost.innerHTML = '';
      openAdminInviteAcceptanceView(root, invToken);
      return;
    }
    if (invToken) return;
  }

  const rawHashCheck = (window.location.hash || '').trim().toLowerCase();
  if (passwordRecoveryActive || rawHashCheck.includes('reset-password') || rawHashCheck.includes('type=recovery')) {
    passwordRecoveryActive = true;
    bypassConocenosRedirect = true;
    loginTab = 'resetPassword';
    applyBrandingTheme(null);
    renderLogin(root);
    return;
  }

  if (!state.session) {
    const rawHash = (window.location.hash || '').trim().toLowerCase();
    const isAuthRoute = rawHash === '#login' || rawHash === '#acceso' || rawHash === '#registro' || rawHash === '#reset-password';
    if (rawHash === '#registro') {
      loginTab = 'cloudSignup';
      bypassConocenosRedirect = true;
    } else if (rawHash === '#reset-password') {
      loginTab = 'resetPassword';
      bypassConocenosRedirect = true;
    } else if (rawHash === '#login' || rawHash === '#acceso') {
      bypassConocenosRedirect = true;
    }
    if (!bypassConocenosRedirect && !isAuthRoute) {
      window.location.replace('./conocenos/');
      return;
    }
    applyBrandingTheme(null);
    renderLogin(root);
    syncAiAssistant({ activeRoute, navigate });
    return;
  }

  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  applyBrandingTheme(tenant.company);

  const trial = store.getTrialStatus();
  const platformSettings = store.getPlatformSettings();

  if (trial.isExpired) {
    const supportWa = String(platformSettings.support_whatsapp || '522297721891').replace(/\D/g, '') || '522297721891';
    const supportEmail = platformSettings.support_email || 'soporte@plaggo.app';
    const payUrl = String(platformSettings.payment_link_url || '').trim();
    const payInstructions = String(platformSettings.payment_instructions || '').trim();
    const companyName = tenant.company?.name || 'tu empresa';
    const priceNum = Number(tenant.monthlyPrice || platformSettings.default_monthly_price || 0);
    const priceCur = tenant.currencyCode || platformSettings.default_currency || 'MXN';
    const priceText = priceNum > 0 ? `$${priceNum.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${priceCur}/mes` : '';
    const maxAdmins = Number(tenant.maxAdmins || tenant.license?.baseAdminSeats || 1);
    const maxTechs = Number(tenant.maxTechnicians || tenant.license?.baseTechSeats || 7);
    const totalUsersIncluded = maxAdmins + maxTechs;

    let badgeLabel = 'Acceso Temporal Finalizado';
    let heading = `Tu periodo de prueba de ${Number(platformSettings.default_trial_days || 15)} días ha terminado`;
    let desc = `La cuenta de prueba para <strong>${escapeHtml(companyName)}</strong> cumplió su vigencia. Activa tu mensualidad en <strong>Plaggo MIP</strong> para conservar toda tu información y seguir operando.`;
    let waMsg = `Hola, terminé mi prueba en Plaggo MIP (${companyName}) y quiero activar mi suscripción mensual.`;
    let showPaymentBlock = true;

    if (trial.blockReason === 'maintenance') {
      badgeLabel = 'Mantenimiento Programado';
      heading = 'Estamos mejorando Plaggo MIP';
      desc = 'La plataforma se encuentra en mantenimiento breve. Tus datos están 100% seguros; intenta nuevamente en unos minutos.';
      waMsg = `Hola, veo la pantalla de mantenimiento en Plaggo MIP (${companyName}).`;
      showPaymentBlock = false;
    } else if (trial.blockReason === 'user_inactive') {
      badgeLabel = 'Usuario Desactivado';
      heading = 'Tu acceso individual está pausado';
      desc = escapeHtml(trial.suspendedReason || 'Tu usuario fue desactivado por el administrador de Plaggo MIP.');
      waMsg = `Hola, mi usuario en Plaggo MIP (${companyName}) aparece desactivado.`;
      showPaymentBlock = false;
    } else if (trial.blockReason === 'suspended') {
      badgeLabel = 'Cuenta Suspendida';
      heading = 'El acceso de tu empresa está pausado';
      desc = trial.suspendedReason
        ? `${escapeHtml(trial.suspendedReason)}<br><br>Toda tu información sigue resguardada. Realiza tu pago o contáctanos para reactivar de inmediato.`
        : `El acceso para <strong>${escapeHtml(companyName)}</strong> fue suspendido temporalmente. Contáctanos para reactivar tu licencia.`;
      waMsg = `Hola, mi cuenta de Plaggo MIP (${companyName}) aparece suspendida y quiero reactivarla.`;
    } else if (trial.blockReason === 'subscription_expired') {
      badgeLabel = 'Mensualidad Vencida';
      heading = 'Tu suscripción mensual ha vencido';
      desc = `La mensualidad de <strong>${escapeHtml(companyName)}</strong> venció${trial.subscriptionEndsAt ? ` el <strong>${escapeHtml(formatDate(trial.subscriptionEndsAt))}</strong>` : ''}. Renueva tu suscripción para recuperar el acceso completo a tus clientes, órdenes y certificados.`;
      waMsg = `Hola, venció mi mensualidad en Plaggo MIP (${companyName}) y quiero renovar mi acceso.`;
    }

    const latestProof = myPaymentProofs[0] || null;
    if (state.session?.isCloud && myPaymentProofsLoadedFor !== state.session.tenantId) {
      myPaymentProofsLoadedFor = state.session.tenantId;
      fetchMyPaymentProofs().then((list) => {
        myPaymentProofs = list;
        if (list.length > 0 && store.getTrialStatus().isExpired) renderApp();
      });
    }

    root.innerHTML = `
      <div style="min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);">
        <div class="card view-enter" style="width:100%;max-width:860px;padding:28px;text-align:center;">
          <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="brand-login-logo" style="margin:0 auto 10px;">
          <div class="brand-slogan brand-slogan-lg" style="margin-bottom:14px;">El cerebro digital de tu empresa MIP.</div>
          <span class="badge ${trial.blockReason === 'maintenance' ? 'badge-warn' : 'badge-danger'}" style="margin-bottom:12px;">${escapeHtml(badgeLabel)}</span>
          <h2 style="margin:6px 0 8px;">${escapeHtml(heading)}</h2>
          <p class="text-sm text-secondary" style="margin-bottom:14px;">${desc}</p>

          ${showPaymentBlock && latestProof ? `
            <div class="alert ${latestProof.status === 'pending' ? 'alert-info' : latestProof.status === 'rejected' ? 'alert-danger' : 'alert-ok'}" style="text-align:left;margin-bottom:14px;">
              <div class="text-xs">
                ${latestProof.status === 'pending'
                  ? `<strong>Comprobante en revisión:</strong> Enviaste ${escapeHtml(latestProof.file_name || 'archivo')} (Ref: ${escapeHtml(latestProof.reference || '—')}). En cuanto se apruebe, presiona <em>"Ya pagué · Verificar acceso"</em>.`
                  : latestProof.status === 'rejected'
                    ? `<strong>Último comprobante rechazado:</strong> ${escapeHtml(latestProof.review_notes || 'Verifica el archivo o referencia y vuelve a enviarlo.')}`
                    : `<strong>Último comprobante aprobado:</strong> ${escapeHtml(latestProof.file_name || '')}`}
              </div>
            </div>
          ` : ''}

          ${showPaymentBlock ? `
            <div style="text-align:left;margin-bottom:16px;">
              <div class="text-sm fw-700" style="color:var(--primary);margin-bottom:10px;text-align:center;">Elige tu plan — pago seguro con Tarjeta de crédito/débito, Apple Pay, Google Pay o Link</div>
              <div class="plan-tier-grid">
                ${Object.values(PLAN_TIERS).map((p) => {
                  const isCurr = p.id === store.getPlanTierInfo()?.id;
                  return `
                    <div class="card" style="display:flex;flex-direction:column;gap:8px;text-align:left;padding:16px;margin:0;border:${p.popular ? '2px solid var(--primary)' : '1px solid var(--border)'};background:${p.popular ? 'var(--primary-soft)' : 'var(--surface-alt)'};">
                      <div class="fw-700" style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:14.5px;">
                        <span>${escapeHtml(p.label)}</span>
                        ${p.popular ? '<span class="badge badge-ok" style="font-size:9.5px;padding:2px 8px;">Más popular</span>' : (isCurr ? '<span class="badge badge-primary" style="font-size:9.5px;padding:2px 8px;">Actual</span>' : '')}
                      </div>
                      <div class="text-xs text-muted" style="line-height:1.4;min-height:32px;">${escapeHtml(p.tagline || '')}</div>
                      <div style="margin:2px 0;">
                        <span class="fw-700" style="font-size:26px;color:var(--primary);letter-spacing:-0.02em;">$${Number(p.monthlyPrice).toLocaleString('es-MX', { minimumFractionDigits: 0 })}</span>
                        <span class="text-xs text-muted"> MXN / mes + IVA</span>
                      </div>
                      <a class="btn ${p.popular ? 'btn-ok' : 'btn-primary'}" style="width:100%;justify-content:center;text-decoration:none;" href="${escapeHtml(buildStripeCheckoutUrl(p.stripeUrl, tenant, state.session))}" target="_blank" rel="noopener noreferrer">${icon('credit-card', 14)} Suscribirme ahora</a>
                      <div style="border-top:1px solid var(--border);padding-top:10px;margin-top:4px;display:flex;flex-direction:column;gap:5px;">
                        ${(p.features || []).map((ft) => `<div class="text-xs" style="display:flex;align-items:flex-start;gap:6px;color:var(--text-secondary);"><span style="color:#16a34a;font-weight:800;">✓</span><span>${escapeHtml(ft)}</span></div>`).join('')}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
              <div style="margin-top:12px;padding:10px 14px;border-radius:12px;background:var(--primary-soft);border:1px solid var(--border);text-align:center;">
                <div class="text-xs fw-700" style="color:var(--primary);margin-bottom:2px;">🎁 Código <span class="mono">FUNDADOR2026</span> — 5 % de descuento congelado (válido hasta el 3 de enero de 2027)</div>
                <div class="text-xs text-muted" style="line-height:1.4;">Al ingresar el código en Stripe Checkout conservas tu precio rebajado indefinidamente. <strong>Importante:</strong> si cancelas tu suscripción, el beneficio del precio rebajado y congelado se elimina para siempre.</div>
              </div>
            </div>
          ` : ''}

          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-bottom:14px;">
            <a class="btn btn-whatsapp" href="https://wa.me/${supportWa}?text=${encodeURIComponent(waMsg)}" target="_blank" rel="noopener">${icon('message-circle', 15)} WhatsApp</a>
            ${supportEmail ? `<a class="btn" href="mailto:${encodeURIComponent(supportEmail)}?subject=${encodeURIComponent(`Activar licencia Plaggo MIP — ${companyName}`)}">Correo</a>` : ''}
          </div>

          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="trial-recheck-btn">${icon('refresh-cw', 13)} Ya pagué · Verificar acceso</button>
            <button type="button" class="btn btn-sm" id="trial-logout-btn">Cerrar sesión</button>
          </div>
        </div>
      </div>
    `;
    root.querySelectorAll('[data-trial-pick-plan]').forEach((pBtn) => {
      pBtn.addEventListener('click', () => {
        const picked = pBtn.dataset.trialPickPlan;
        openUploadPaymentProofModal(tenant, platformSettings, async () => {
          myPaymentProofs = await fetchMyPaymentProofs();
          renderApp();
        }, picked);
      });
    });
    root.querySelector('#trial-upload-proof-btn')?.addEventListener('click', () => {
      openUploadPaymentProofModal(tenant, platformSettings, async () => {
        myPaymentProofs = await fetchMyPaymentProofs();
        renderApp();
      });
    });
    root.querySelector('#trial-recheck-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Verificando...';
      await store.hydrateFromCloud();
      renderApp();
    });
    root.querySelector('#trial-logout-btn')?.addEventListener('click', () => {
      store.logout();
      renderApp();
    });
    syncAiAssistant({ activeRoute, navigate });
    return;
  }

  if (state.role === 'technician' && !TECH_ALLOWED_ROUTES.includes(activeRoute)) {
    activeRoute = 'workOrders';
  }

  const isTech = state.role === 'technician';
  const isSuperAdmin = store.isSuperAdmin();
  const canDelete = store.canPerformAction('deleteRecords');
  if (!isTech && !store.canAccessRoute(activeRoute)) {
    activeRoute = getFirstAllowedAdminRoute();
  }
  const offline = store.isOffline();
  const pendingSync = tenant.syncQueue.length;
  const sections = ['Operación', 'Campo', 'Control'];
  const activeAnnouncement = String(platformSettings.global_announcement || '').trim();
  const showAnnouncement = Boolean(activeAnnouncement && activeAnnouncement !== dismissedAnnouncementText);

  root.innerHTML = `
    <div class="app-shell ${isTech ? 'tech-mode' : ''} ${!isTech && desktopSidebarCollapsed ? 'sidebar-collapsed' : ''} ${!canDelete ? 'no-delete-perm' : ''}">
      ${!isTech ? `
        <aside class="icon-rail" aria-label="Accesos rápidos">
          <div class="rail-group">
            <button type="button" class="brand-logo-btn" data-route="${getFirstAllowedAdminRoute()}" title="Plaggo MIP">
              <img src="./assets/plaggo-mark.png" alt="Plaggo MIP">
            </button>
            ${store.canAccessRoute('dashboard') ? `<button type="button" class="rail-btn ${activeRoute === 'dashboard' ? 'active' : ''}" data-route="dashboard" title="Resumen">${icon('layout-dashboard', 18)}</button>` : ''}
            ${store.canAccessRoute('clients') ? `<button type="button" class="rail-btn ${activeRoute === 'clients' ? 'active' : ''}" data-route="clients" title="Clientes">${icon('users', 18)}</button>` : ''}
            ${store.canAccessRoute('fieldReport') ? `<button type="button" class="rail-btn ${activeRoute === 'fieldReport' ? 'active' : ''}" data-route="fieldReport" title="Reporte en Campo">${icon('smartphone', 18)}</button>` : ''}
            ${store.canAccessRoute('teamSettings') ? `<button type="button" class="rail-btn ${activeRoute === 'teamSettings' ? 'active' : ''}" data-route="teamSettings" title="Empresa, País y Equipo">${icon('settings', 18)}</button>` : ''}
            ${isSuperAdmin ? `<button type="button" class="rail-btn ${activeRoute === 'superAdmin' ? 'active' : ''}" data-route="superAdmin" title="Control Maestro · Súper Admin" style="color:var(--primary-text, var(--primary));">${icon('crown', 18)}</button>` : ''}
          </div>
          <div class="rail-group">
            <button type="button" class="rail-btn" id="reset-demo-btn" title="Restaurar datos de prueba">${icon('refresh-cw', 17)}</button>
          </div>
        </aside>

        <div class="sidebar-backdrop ${mobileSidebarOpen ? 'open' : ''}" id="sidebar-backdrop"></div>
        <aside class="sidebar ${mobileSidebarOpen ? 'open' : ''}">
          <div class="sidebar-brand">
            <div class="brand-mark" data-route="${getFirstAllowedAdminRoute()}" style="cursor:pointer;" title="Inicio">
              <img src="./assets/plaggo-mark.png" alt="Logo Plaggo MIP" class="brand-logo-mark">
              <div style="min-width:0;">
                <div class="brand-wordmark">Plaggo MIP</div>
                <div class="text-xs text-muted" style="font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;">${escapeHtml(tenant.company.name)}</div>
              </div>
            </div>
            <button class="btn btn-sm mobile-menu-btn" id="close-sidebar-btn" aria-label="Cerrar menú">${icon('x', 16)}</button>
          </div>

          ${store.canAccessRoute('workOrders') ? `
            <div class="sidebar-cta">
              <button type="button" class="sidebar-quick-btn" id="sidebar-new-wo-btn">
                <span style="display:inline-flex;align-items:center;gap:6px;">${icon('plus', 15)} Nueva Orden</span>
                <span class="sidebar-quick-kbd">OT</span>
              </button>
            </div>
          ` : ''}

          <nav class="sidebar-nav" aria-label="Módulos principales">
            ${isSuperAdmin ? `
              <div class="nav-section-label">Control Maestro</div>
              <button type="button" class="nav-item ${activeRoute === 'superAdmin' ? 'active' : ''}" data-route="superAdmin" style="${activeRoute !== 'superAdmin' ? 'background:var(--primary-soft);color:var(--primary-text, var(--primary));font-weight:700;' : ''}">
                ${icon('crown', 16)}
                <span>Súper Admin</span>
                <span class="nav-count" style="background:var(--primary);color:#fff;">PRO</span>
              </button>
            ` : ''}
            ${sections.map((sec) => {
              const secItems = ADMIN_NAV.filter((item) => item.section === sec && store.canAccessRoute(item.id));
              if (secItems.length === 0) return '';
              return `
                <div class="nav-section-label">${sec}</div>
                ${secItems.map((item) => `
                  <button type="button" class="nav-item ${activeRoute === item.id ? 'active' : ''}" data-route="${item.id}">
                    ${icon(item.icon, 16)}
                    <span>${escapeHtml(item.label)}</span>
                    ${renderNavCounts(item.id, tenant)}
                  </button>
                `).join('')}
              `;
            }).join('')}
          </nav>

          ${store.canAccessRoute('clients') ? `
            <div class="sidebar-clients">
              <div class="nav-section-label" style="padding:2px 4px 6px;">Clientes</div>
              ${tenant.clients.slice(0, 4).map((c, idx) => `
                <button type="button" class="sidebar-client-link" data-jump-client="${c.id}" title="${escapeHtml(c.businessName)}">
                  <span class="client-dot" style="background:${CLIENT_DOT_COLORS[idx % CLIENT_DOT_COLORS.length]};"></span>
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.businessName)}</span>
                </button>
              `).join('')}
            </div>
          ` : ''}
        </aside>
      ` : ''}

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            ${!isTech ? `
              <button type="button" class="btn btn-sm mobile-menu-btn" id="open-sidebar-btn" aria-label="Abrir menú">${icon('menu', 18)}</button>
              <div class="global-search" id="global-search-box">
                <span class="global-search-icon">${icon('search', 15)}</span>
                <input type="search" class="global-search-input" id="global-search-input" value="${escapeHtml(searchQuery)}" placeholder="Buscar clientes, folios, certificados..." autocomplete="off">
                <div id="global-search-dropdown"></div>
              </div>
            ` : `
              <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="brand-logo-mark" style="width:28px;height:28px;">
              <div class="topbar-title"><span class="brand-wordmark" style="font-size:15px;">Plaggo MIP</span> <span class="text-muted" style="font-weight:500;">· Campo</span></div>
            `}
          </div>

          <div class="topbar-right">
            ${isSuperAdmin ? `
              <button type="button" class="btn btn-sm ${activeRoute === 'superAdmin' ? 'btn-primary' : ''}" data-route="superAdmin" title="Abrir Panel de Súper Admin">${icon('crown', 14)} Súper Admin</button>
              <button type="button" class="btn btn-sm" id="sa-quick-lab-btn" title="Solo visible para ti (Súper Admin): probar vistas en 1 clic">${icon('eye', 14)} Probar Vistas</button>
            ` : ''}
            ${!isTech ? renderNotificationsBellHTML(tenant, region.locale, notifOpen) : ''}
            ${(() => {
              const tMeta = getThemeMeta(getActiveThemeMode(tenant.company));
              return `<button type="button" class="theme-toggle-btn" id="quick-theme-btn" data-theme-mode="${escapeHtml(tMeta.id)}" title="Tema: ${escapeHtml(tMeta.label)} (clic para cambiar)" aria-label="Cambiar tema de color">${icon(tMeta.iconName, 15)}</button>`;
            })()}
            ${trial.isTrial ? `<button type="button" class="badge badge-warn" id="topbar-upload-proof-btn" style="cursor:pointer;" title="Ver planes y suscribirme con Stripe">Prueba: ${trial.daysLeft} día${trial.daysLeft === 1 ? '' : 's'} · Ver planes</button>` : ''}
            ${trial.isSubscription && trial.isExpiringSoon ? `<button type="button" class="badge badge-warn" id="topbar-upload-proof-btn" style="cursor:pointer;" title="Clic para subir comprobante de renovación">Renovación: ${trial.daysLeft} día${trial.daysLeft === 1 ? '' : 's'} · Pagar</button>` : ''}
            <button type="button" class="btn btn-sm" id="report-bug-btn" title="Reportar una falla técnica a soporte">${icon('alert-triangle', 14)} Reportar falla</button>
            <button type="button" class="ai-topbar-btn" id="ai-topbar-toggle" title="Asistente IA para Plaggo MIP y Manejo Integral de Plagas">
              <img src="./assets/plaggo-mark.png" alt="IA" class="ai-fab-icon">
              <span>Asistente MIP · IA</span>
            </button>
            <button type="button" class="conn-pill ${offline || (state.session.isCloud && (store.cloudSyncState === 'expired' || store.cloudSyncState === 'error')) ? 'offline' : ''}" id="toggle-offline-btn" title="${state.session.isCloud && store.cloudSyncState === 'expired' ? 'Tu sesión expiró; clic para volver a iniciar sesión' : 'Clic para probar modo sin conexión'}">
              <span class="conn-dot"></span>
              <span>${offline ? `Sin conexión (${pendingSync})` : (state.session.isCloud ? (store.cloudSyncState === 'expired' ? 'Sesión expirada · Reingresar' : (store.cloudSyncState === 'error' ? 'Error de sincronización' : (store.cloudSyncState === 'syncing' ? 'Guardando nube...' : 'Nube conectada'))) : 'Demo local')}</span>
            </button>

            <div style="display:flex;align-items:center;gap:8px;">
              <span class="badge badge-primary">${escapeHtml(state.session.name)} (${state.session.isSuperAdmin ? 'Súper Admin' : (isTech ? 'Técnico' : 'Admin')})</span>
              <button type="button" class="btn btn-sm" id="logout-btn" title="Cerrar sesión">Salir</button>
            </div>
          </div>
        </header>

        ${showAnnouncement ? `
          <div class="sa-global-banner">
            <div style="display:flex;align-items:center;gap:8px;min-width:0;">
              ${icon('megaphone', 15)}
              <span>${escapeHtml(activeAnnouncement)}</span>
            </div>
            <button type="button" class="btn btn-sm" id="dismiss-announcement-btn" aria-label="Ocultar aviso" style="min-height:24px;padding:2px 8px;">${icon('x', 13)}</button>
          </div>
        ` : ''}

        <main class="content-wrap" id="module-container"></main>
      </div>

      ${isTech ? `
        <nav class="tech-bottom-nav" aria-label="Navegación de Técnico">
          <button type="button" class="tech-nav-btn ${activeRoute === 'workOrders' ? 'active' : ''}" data-route="workOrders">
            ${icon('navigation', 20)}
            <span>Mi Ruta</span>
          </button>
          <button type="button" class="tech-nav-btn ${activeRoute === 'fieldReport' ? 'active' : ''}" data-route="fieldReport">
            ${icon('smartphone', 20)}
            <span>Reporte</span>
          </button>
          <button type="button" class="tech-nav-btn ${activeRoute === 'inventory' ? 'active' : ''}" data-route="inventory">
            ${icon('package', 20)}
            <span>Inventario</span>
          </button>
        </nav>
      ` : ''}
    </div>
  `;

  root.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.closest('.sidebar, .icon-rail')) {
        pendingSpinModuleEnter = true;
      }
      navigate(btn.dataset.route);
    });
  });
  root.querySelector('#sidebar-new-wo-btn')?.addEventListener('click', () => navigate('workOrders', { openNew: true }));
  root.querySelectorAll('[data-jump-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.closest('.sidebar, .icon-rail')) {
        pendingSpinModuleEnter = true;
      }
      navigate('clients', { clientId: btn.dataset.jumpClient });
    });
  });

  const searchInput = root.querySelector('#global-search-input');
  const dropdownHost = root.querySelector('#global-search-dropdown');

  function updateSearchDropdown() {
    if (!dropdownHost) return;
    if (!searchQuery.trim()) {
      dropdownHost.innerHTML = '';
      return;
    }
    const results = buildSearchResults(searchQuery, store.getActiveTenant());
    dropdownHost.innerHTML = `
      <div class="search-dropdown">
        ${results.length === 0 ? '<div class="text-xs text-muted" style="padding:8px 10px;">Sin coincidencias</div>' : results.map((res, idx) => `
          <button type="button" class="search-result-item" data-search-idx="${idx}">
            <span class="fw-600" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(res.label)}</span>
            <span class="badge">${escapeHtml(res.tag)}</span>
          </button>
        `).join('')}
      </div>
    `;
    dropdownHost.querySelectorAll('[data-search-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hit = results[Number(btn.dataset.searchIdx)];
        if (hit) navigate(hit.route, hit.params);
      });
    });
  }

  searchInput?.addEventListener('input', (e) => { searchQuery = e.target.value; updateSearchDropdown(); });
  searchInput?.addEventListener('focus', () => { if (searchQuery.trim()) updateSearchDropdown(); });

  const setSidebarOpenState = (open) => {
    const isDesktop = window.innerWidth > 960;
    const shellEl = root.querySelector('.app-shell');
    const sidebarEl = root.querySelector('.sidebar');
    const backdropEl = root.querySelector('#sidebar-backdrop');
    if (!sidebarEl) return;
    if (isDesktop) {
      desktopSidebarCollapsed = !open;
      shellEl?.classList.toggle('sidebar-collapsed', desktopSidebarCollapsed);
      if (open) {
        sidebarEl.classList.remove('sidebar-just-opened');
        void sidebarEl.offsetWidth;
        sidebarEl.classList.add('sidebar-just-opened');
        setTimeout(() => sidebarEl.classList.remove('sidebar-just-opened'), 520);
      }
      return;
    }
    mobileSidebarOpen = Boolean(open);
    sidebarEl.classList.toggle('open', mobileSidebarOpen);
    backdropEl?.classList.toggle('open', mobileSidebarOpen);
    if (mobileSidebarOpen) {
      sidebarEl.classList.remove('sidebar-just-opened');
      void sidebarEl.offsetWidth;
      sidebarEl.classList.add('sidebar-just-opened');
      setTimeout(() => sidebarEl.classList.remove('sidebar-just-opened'), 520);
    }
  };

  root.querySelector('#open-sidebar-btn')?.addEventListener('click', () => {
    const isDesktop = window.innerWidth > 960;
    setSidebarOpenState(isDesktop ? desktopSidebarCollapsed : !mobileSidebarOpen);
  });
  root.querySelector('#close-sidebar-btn')?.addEventListener('click', () => setSidebarOpenState(false));
  root.querySelector('#sidebar-backdrop')?.addEventListener('click', () => setSidebarOpenState(false));
  root.querySelector('#dismiss-announcement-btn')?.addEventListener('click', () => {
    dismissedAnnouncementText = activeAnnouncement;
    renderApp();
  });

  root.querySelector('#report-bug-btn')?.addEventListener('click', openManualErrorReportModal);
  root.querySelector('#ai-topbar-toggle')?.addEventListener('click', toggleAiAssistant);
  root.querySelector('#quick-theme-btn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const nextMode = cycleThemeMode(tenant.company, btn);
    const nextMeta = getThemeMeta(nextMode);
    btn.innerHTML = icon(nextMeta.iconName, 15);
    btn.title = `Tema: ${nextMeta.label} (clic para cambiar)`;
    btn.dataset.themeMode = nextMeta.id;
    document.querySelectorAll('[data-theme-pick]').forEach((card) => {
      card.classList.toggle('active', card.dataset.themePick === nextMode);
    });
    showToast(`Tema cambiado a ${nextMeta.label}.`, 'info', 1800);
  });
  root.querySelector('#sa-quick-lab-btn')?.addEventListener('click', () => {
    const clients = tenant.clients || [];
    const quotes = tenant.quotes || [];
    const isCloudNow = Boolean(store.getState().session?.isCloud);
    openModal({
      title: 'Laboratorio Rápido de Pruebas (Solo Súper Admin)',
      size: 'md',
      bodyHtml: `
        <div class="alert alert-info" style="margin-bottom:12px;">
          <div class="text-xs"><strong>Privado para ti:</strong> este botón solo aparece en tu cuenta Súper Admin. Úsalo para abrir en 1 clic cualquier vista de cliente o cotización sin buscar pestañas.</div>
        </div>

        <div class="card" style="padding:12px;margin-bottom:12px;background:var(--surface-alt);">
          <div class="fw-700 text-sm" style="margin-bottom:6px;">1. Probar Portal de Cliente (incluye Buzón de Plagas y Peticiones)</div>
          ${clients.length === 0 ? '<div class="text-xs text-muted">No hay clientes registrados aún en esta empresa.</div>' : `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <select class="select" id="lab-client-select" style="flex:1;min-width:200px;">
                ${clients.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.businessName)}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-primary btn-sm" id="lab-open-portal-btn">${icon('external-link', 14)} Abrir Portal</button>
            </div>
          `}
        </div>

        <div class="card" style="padding:12px;margin-bottom:12px;background:var(--surface-alt);">
          <div class="fw-700 text-sm" style="margin-bottom:6px;">2. Probar Aprobación en Línea de Cotización</div>
          ${quotes.length === 0 ? '<div class="text-xs text-muted">No hay cotizaciones registradas aún en esta empresa.</div>' : `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <select class="select" id="lab-quote-select" style="flex:1;min-width:200px;">
                ${quotes.map((q) => {
                  const cli = clients.find((c) => c.id === q.clientId);
                  return `<option value="${escapeHtml(q.id)}">${escapeHtml(q.folio)} — ${escapeHtml(cli?.businessName || 'Cliente')} (${escapeHtml(q.status)})</option>`;
                }).join('')}
              </select>
              <button type="button" class="btn btn-primary btn-sm" id="lab-open-quote-btn">${icon('external-link', 14)} Abrir Cotización</button>
            </div>
          `}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="lab-go-alerts-btn">${icon('megaphone', 14)} Bandeja Global de Solicitudes</button>
          <button type="button" class="btn btn-sm" id="lab-go-techs-btn">${icon('users', 14)} Acceso de Técnicos</button>
        </div>
      `,
      footerHtml: `<button type="button" class="btn" data-modal-close>Cerrar</button>`,
      onMount(modalEl) {
        modalEl.querySelector('#lab-open-portal-btn')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const clientId = modalEl.querySelector('#lab-client-select')?.value;
          const cli = clients.find((c) => c.id === clientId);
          if (!cli) return;
          btn.disabled = true;
          btn.textContent = 'Abriendo...';

          let token = cli.portal?.token || '';
          if (isCloudNow) {
            const listRes = await fetchTenantClientPortals();
            const existing = (listRes?.portals || []).find((p) => p.client_id === cli.id);
            if (existing?.access_token && existing.enabled) {
              token = existing.access_token;
            } else {
              const up = await upsertCloudClientPortal({
                clientId: cli.id,
                clientName: cli.businessName,
                enabled: true,
                requirePin: false,
                showBilling: existing?.show_billing ?? false,
                showTrends: existing?.show_trends ?? true
              });
              if (!up?.ok || !up.portal?.access_token) {
                btn.disabled = false;
                btn.innerHTML = `${icon('external-link', 14)} Abrir Portal`;
                showToast(up?.error || 'No se pudo abrir el portal.', 'danger');
                return;
              }
              token = up.portal.access_token;
            }
          } else if (!token) {
            const arr = new Uint8Array(12);
            crypto.getRandomValues(arr);
            token = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
            cli.portal = { ...(cli.portal || {}), active: true, token };
            store.persist();
          }

          btn.disabled = false;
          btn.innerHTML = `${icon('external-link', 14)} Abrir Portal`;
          const url = `${window.location.origin}${window.location.pathname}#portal=${encodeURIComponent(token)}`;
          window.open(url, '_blank', 'noopener');
        });

        modalEl.querySelector('#lab-open-quote-btn')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const quoteId = modalEl.querySelector('#lab-quote-select')?.value;
          const q = quotes.find((item) => item.id === quoteId);
          if (!q) return;
          btn.disabled = true;
          btn.textContent = 'Abriendo...';

          let token = q.approvalToken || '';
          if (isCloudNow) {
            const res = await createOrGetQuoteLink(q.id);
            if (!res?.ok || !res.token) {
              btn.disabled = false;
              btn.innerHTML = `${icon('external-link', 14)} Abrir Cotización`;
              showToast(res?.error || 'No se pudo generar el enlace.', 'danger');
              return;
            }
            token = res.token;
            q.approvalToken = token;
            store.persist();
          } else if (!token) {
            const arr = new Uint8Array(12);
            crypto.getRandomValues(arr);
            token = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
            q.approvalToken = token;
            store.persist();
          }

          btn.disabled = false;
          btn.innerHTML = `${icon('external-link', 14)} Abrir Cotización`;
          window.open(buildQuoteApprovalUrl(token), '_blank', 'noopener');
        });

        modalEl.querySelector('#lab-go-alerts-btn')?.addEventListener('click', () => {
          closeModal();
          navigate('dashboard', { tab: 'alerts' });
        });
        modalEl.querySelector('#lab-go-techs-btn')?.addEventListener('click', () => {
          closeModal();
          navigate('teamSettings');
        });
      }
    });
  });
  root.querySelector('#notif-bell-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    notifOpen = !notifOpen;
    renderApp();
  });
  root.querySelector('#notif-mark-all-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    markAllNotificationsRead(tenant);
    renderApp();
  });
  root.querySelectorAll('[data-notif-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      markNotificationRead(tenant.id, btn.dataset.notifId);
      notifOpen = false;
      if (btn.dataset.notifWo) {
        navigate('workOrders', { highlightId: btn.dataset.notifWo });
      } else if (btn.dataset.notifClient) {
        navigate('clients', { clientId: btn.dataset.notifClient, detailTab: 'requests' });
      } else {
        navigate('quotes', { highlightId: btn.dataset.notifQuote || '' });
      }
    });
  });
  root.querySelector('#topbar-upload-proof-btn')?.addEventListener('click', () => {
    openUploadPaymentProofModal(tenant, platformSettings, async () => {
      myPaymentProofs = await fetchMyPaymentProofs();
    });
  });
  root.querySelector('#logout-btn')?.addEventListener('click', () => {
    bypassConocenosRedirect = true;
    try { sessionStorage.removeItem('plaggo_ai_greeted_v1'); } catch (_) {}
    store.logout();
    loginError = '';
    showToast('Sesión cerrada.', 'info');
    renderApp();
  });

  root.querySelector('#toggle-offline-btn')?.addEventListener('click', () => {
    if (store.cloudSyncState === 'expired') {
      store.logout();
      showToast('Inicia sesión nuevamente para reconectar con la nube.', 'info', 5000);
      renderApp();
      return;
    }
    const wasOffline = store.isOffline();
    store.toggleOfflineSimulation();
    showToast(wasOffline ? 'Conexión restablecida. Cola sincronizada.' : 'Modo Sin Conexión simulado activado.', wasOffline ? 'ok' : 'warn');
    renderApp();
  });

  root.querySelector('#reset-demo-btn')?.addEventListener('click', () => {
    if (window.confirm('¿Restaurar los datos demo iniciales de Plaggo MIP?')) {
      store.resetDemoData();
      activeRoute = store.getState().role === 'technician' ? 'workOrders' : 'dashboard';
      routeParams = {};
      showToast('Datos demo restaurados.', 'ok');
      renderApp();
    }
  });

  const moduleContainer = root.querySelector('#module-container');
  const useSpinEnter = pendingSpinModuleEnter;
  pendingSpinModuleEnter = false;
  if (moduleContainer) {
    moduleContainer.classList.remove('view-enter', 'spin-view-enter');
    void moduleContainer.offsetWidth;
    moduleContainer.classList.add(useSpinEnter ? 'spin-view-enter' : 'view-enter');
    renderActiveModule(moduleContainer);
  }
  syncAiAssistant({ activeRoute, navigate });
}

document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('.btn:not(#open-sidebar-btn):not(#close-sidebar-btn)');
  if (!btn || btn.disabled) return;
  const rect = btn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  const ripple = document.createElement('span');
  ripple.className = 'btn-ripple';
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
  ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
  btn.appendChild(ripple);
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('#global-search-box')) {
    const dd = document.getElementById('global-search-dropdown');
    if (dd && dd.innerHTML) dd.innerHTML = '';
  }
  if (notifOpen && !e.target.closest('#notif-bell-wrap')) {
    notifOpen = false;
    renderApp();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

function detectDevicePerformanceMode() {
  try {
    const mem = Number(navigator.deviceMemory || 0);
    const cores = Number(navigator.hardwareConcurrency || 0);
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const isModest = (mem > 0 && mem <= 2) || (cores > 0 && cores <= 2) || saveData;
    document.documentElement.dataset.perf = isModest ? 'lite' : 'full';
  } catch (_) {
    document.documentElement.dataset.perf = 'full';
  }
}

detectDevicePerformanceMode();
initErrorReporter({
  getRoute: () => activeRoute,
  getSession: () => store.getState().session,
  isOffline: () => store.isOffline()
});
registerCloudErrorReporter((msg, detail) => reportTechnicalError(msg, detail));
initTrashSuction();
listenPasswordRecovery(() => {
  passwordRecoveryActive = true;
  bypassConocenosRedirect = true;
  loginTab = 'resetPassword';
  loginError = '';
  loginInfo = '';
  renderApp();
});

window.addEventListener('online', () => {
  const synced = store.syncPendingQueue();
  if (synced > 0) showToast(`Señal recuperada: ${synced} registro(s) sincronizado(s).`, 'ok');
  renderApp();
});

window.addEventListener('offline', () => {
  showToast('Sin conexión. Trabajando en modo local.', 'warn');
  renderApp();
});

store.loadPlatformSettings().then(() => {
  if (!store.getState().session) renderApp();
});

store.subscribe(() => {
  if (store.cloudSyncState === 'expired' && !store.sessionExpiredNotified && store.getState().session?.isCloud) {
    store.sessionExpiredNotified = true;
    showToast('Tu sesión en la nube expiró. Haz clic en "Sesión expirada · Reingresar" arriba para volver a entrar y guardar en la nube.', 'warn', 9000);
    renderApp();
  }
});

store.hydrateFromCloud().then((hyd) => {
  if (hyd?.ok) {
    activeRoute = store.getState().role === 'technician' ? 'workOrders' : 'dashboard';
    renderApp();
  } else if (hyd?.sessionExpired) {
    showToast(hyd.error || 'Tu sesión en la nube expiró. Inicia sesión nuevamente para sincronizar.', 'warn', 8000);
    renderApp();
  }
});

async function pollClientNotifications() {
  if (document.hidden) return;

  if (store.getState().session?.isCloudTech) {
    const tRes = await store.refreshTechnicianFromCloud();
    if (!tRes?.changed) return;
    if (tRes.expired) {
      renderApp();
      return;
    }
    if (tRes.newOrders?.length > 0) {
      playNotificationTone('order');
      for (const wo of tRes.newOrders) {
        showToast(`📋 Nueva Orden asignada: ${wo.folio} — ${wo.clientName}`, 'ok', 7000);
      }
    } else if (tRes.invChanged) {
      playNotificationTone('info');
      showToast('📦 Inventario actualizado desde oficina.', 'info', 4500);
    }
    // No re-renderizar si el técnico está escribiendo en Reporte en Campo o hay un modal abierto
    const hasOpenModal = Boolean(document.querySelector('#modal-root .modal-backdrop'));
    if (activeRoute !== 'fieldReport' && !hasOpenModal) {
      renderApp();
    }
    return;
  }

  const [res, reqRes] = await Promise.all([
    store.refreshQuotesFromCloud(),
    store.refreshClientRequestsFromCloud()
  ]);
  if (!res?.changed && !reqRes?.changed) return;
  let played = false;
  for (const item of res?.newResponses || []) {
    const label = item.approvedOnline
      ? `¡${item.clientName} aprobó la cotización ${item.folio}!`
      : `${item.clientName} pidió cambios en ${item.folio}`;
    showToast(label, item.approvedOnline ? 'ok' : 'warn', 6500);
    if (!played) { playNotificationTone('info'); played = true; }
  }
  for (const rep of res?.newFieldReports || []) {
    showToast(`📋 Técnico completó el reporte ${rep.folio} (${rep.clientName}).`, 'ok', 6500);
    if (!played) { playNotificationTone('info'); played = true; }
  }
  for (const woUpd of res?.newWorkOrderUpdates || []) {
    const iconTxt = woUpd.status === 'En camino' ? '🚗' : (woUpd.status === 'En sitio' ? '📍' : '✅');
    showToast(`${iconTxt} ${woUpd.techName} marcó "${woUpd.status}" en ${woUpd.folio} (${woUpd.clientName}).`, 'info', 6000);
    if (!played) { playNotificationTone('info'); played = true; }
  }
  for (const req of reqRes?.newRequests || []) {
    const prefix = req.urgency === 'urgente' ? '🚨 URGENTE: ' : '📩 ';
    showToast(`${prefix}${req.clientName} envió un reporte/petición (${req.folio}).`, req.urgency === 'urgente' ? 'warn' : 'info', 7000);
    if (!played) { playNotificationTone(req.urgency === 'urgente' ? 'urgent' : 'info'); played = true; }
  }
  const hasOpenModal = Boolean(document.querySelector('#modal-root .modal-backdrop'));
  if (!hasOpenModal) renderApp();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) pollClientNotifications();
});
setInterval(pollClientNotifications, 25000);

renderApp();
