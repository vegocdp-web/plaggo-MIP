import { showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { getCountryConfig } from '../regions.js';
import { store } from '../store.js';
import { respondPublicQuote, sendCloudEmail } from '../supabaseClient.js';
import {
  buildWhatsAppUrl,
  calcTotals,
  escapeHtml,
  formatDate,
  formatDateTime,
  formatMoney,
  renderCompanyDocLogo
} from '../utils.js';
import { applyBrandingTheme } from './customization.js';

export function buildQuoteApprovalUrl(token) {
  return `${window.location.origin}${window.location.pathname}#quote=${encodeURIComponent(token)}`;
}

export function findLocalQuoteByToken(token) {
  const state = store.getState();
  for (const tenant of state.tenants || []) {
    const quote = (tenant.quotes || []).find((q) => q.approvalToken === token);
    if (quote) {
      const client = (tenant.clients || []).find((c) => c.id === quote.clientId) || { businessName: 'Cliente' };
      const branch = (client.branches || []).find((b) => b.id === quote.branchId) || {};
      return {
        tenant,
        company: tenant.company || {},
        client,
        branch,
        quote,
        approval: {
          token,
          status: quote.status === 'Aprobada' || quote.status === 'OT generada' || quote.status === 'Convertida'
            ? 'approved'
            : (quote.status === 'Rechazada' ? 'rejected' : 'pending'),
          approved_by_name: quote.approvedByName || '',
          client_notes: quote.clientApprovalNotes || '',
          responded_at: quote.approvedAt || quote.rejectedAt || null
        }
      };
    }
  }
  return null;
}

export function renderPublicQuoteLoading(root) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="card view-enter login-card" style="text-align:center;padding:34px 24px;">
        <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="brand-login-logo" style="margin:0 auto 12px;">
        <h3>Cargando Cotización...</h3>
        <p class="text-sm text-muted">Obteniendo el detalle actualizado de tu propuesta.</p>
      </div>
    </div>
  `;
}

export function renderPublicQuoteError(root, message, onBack) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="card view-enter login-card" style="text-align:center;padding:30px 24px;">
        <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="brand-login-logo" style="margin:0 auto 10px;">
        <span class="badge badge-danger" style="margin-bottom:10px;">Cotización no disponible</span>
        <h3 style="margin:4px 0 8px;">No se pudo abrir este enlace</h3>
        <p class="text-sm text-secondary" style="margin-bottom:18px;">${escapeHtml(message || 'Verifica el enlace con tu proveedor de control de plagas.')}</p>
        <button type="button" class="btn btn-primary btn-block" id="qt-err-back-btn">Ir a Plaggo MIP</button>
      </div>
    </div>
  `;
  root.querySelector('#qt-err-back-btn')?.addEventListener('click', () => {
    if (typeof onBack === 'function') onBack();
  });
}

export function renderPublicQuoteView(root, { payload, isLocal = false, onBack }) {
  const company = payload.company || {};
  const client = payload.client || {};
  const branch = payload.branch || {};
  const quote = payload.quote || {};
  const approval = payload.approval || {};
  const region = getCountryConfig(company.countryCode || 'MX');
  const items = Array.isArray(quote.items) ? quote.items : [];
  const taxMode = quote.taxMode || 'add';
  const taxRate = Number(company.taxRate ?? region.defaultTaxRate ?? 16);
  const totals = calcTotals(items, taxRate, quote.discount || null, taxMode);
  const statusNow = quote.status || '';
  const isAlreadyApproved = approval.status === 'approved' || statusNow === 'Aprobada' || statusNow === 'OT generada' || statusNow === 'Convertida';
  const isAlreadyRejected = approval.status === 'rejected' || statusNow === 'Rechazada';
  const isPending = !isAlreadyApproved && !isAlreadyRejected;

  applyBrandingTheme(company);

  const waUrl = company.phone
    ? buildWhatsAppUrl(
      company.phone,
      `Hola ${company.name || ''}, te escribo respecto a la cotización ${quote.folio || ''} de ${client.businessName || ''}.`,
      region.phonePrefix
    )
    : '';

  const taxLabel = taxMode === 'exempt'
    ? `Sin ${region.taxName} (Exento)`
    : taxMode === 'included'
      ? `${region.taxName} incluido (${taxRate}%)`
      : `${region.taxName} (${taxRate}%)`;

  root.innerHTML = `
    <div style="min-height:100vh;background:var(--bg);padding:20px 14px 48px;">
      <div style="max-width:860px;margin:0 auto;">
        <div class="card view-enter" style="padding:22px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;padding-bottom:14px;border-bottom:var(--frame-width) solid var(--frame-color);margin-bottom:16px;">
            <div style="display:flex;align-items:flex-start;gap:12px;min-width:0;">
              ${renderCompanyDocLogo(company, 52)}
              <div>
                <div class="text-xs fw-700" style="color:var(--primary);">PROPUESTA COMERCIAL Y COTIZACIÓN</div>
                <h2 style="margin:2px 0;font-size:18px;">${escapeHtml(company.name || 'Proveedor MIP')}</h2>
                ${company.address ? `<div class="text-xs text-secondary">${escapeHtml(company.address)}</div>` : ''}
                <div class="text-xs text-muted">
                  ${company.taxId ? `<strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(company.taxId)}</span>` : ''}
                  ${company.sanitaryLicense ? ` · <strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono">${escapeHtml(company.sanitaryLicense)}</span>` : ''}
                </div>
              </div>
            </div>
            <div style="text-align:right;">
              <div class="mono" style="font-size:20px;font-weight:700;color:var(--primary);">${escapeHtml(quote.folio || 'COT')}</div>
              <div class="text-xs">Fecha: <strong>${escapeHtml(formatDate(quote.date, region.locale))}</strong></div>
              <div class="text-xs">Vigencia: <strong>${escapeHtml(formatDate(quote.validUntil, region.locale))}</strong></div>
              <div style="margin-top:6px;">
                <span class="badge ${isAlreadyApproved ? 'badge-ok' : isAlreadyRejected ? 'badge-danger' : 'badge-info'}">
                  ${isAlreadyApproved ? 'Aprobada' : isAlreadyRejected ? 'Cambios / Rechazada' : 'Pendiente de aprobación'}
                </span>
              </div>
            </div>
          </div>

          <div class="grid-2" style="gap:12px;margin-bottom:16px;">
            <div class="card" style="padding:12px;background:var(--surface-alt);">
              <div class="text-xs fw-700" style="color:var(--primary);margin-bottom:4px;">CLIENTE</div>
              <div class="fw-700">${escapeHtml(client.businessName || 'Cliente')}</div>
              ${branch.name ? `<div class="text-xs text-secondary">Sucursal: ${escapeHtml(branch.name)}</div>` : ''}
              ${branch.address || client.address ? `<div class="text-xs text-muted">${escapeHtml(branch.address || client.address)}</div>` : ''}
              ${client.contactName ? `<div class="text-xs" style="margin-top:4px;">Atención: <strong>${escapeHtml(client.contactName)}</strong></div>` : ''}
            </div>
            <div class="card" style="padding:12px;background:var(--surface-alt);">
              <div class="text-xs fw-700" style="color:var(--primary);margin-bottom:4px;">ALCANCE</div>
              ${Array.isArray(quote.pestTargets) && quote.pestTargets.length > 0 ? `<div class="text-xs"><strong>Plagas objetivo:</strong> ${escapeHtml(quote.pestTargets.join(', '))}</div>` : ''}
              ${quote.frequency ? `<div class="text-xs" style="margin-top:3px;"><strong>Frecuencia:</strong> ${escapeHtml(quote.frequency)}</div>` : ''}
              ${quote.paymentTerms ? `<div class="text-xs" style="margin-top:3px;"><strong>Condiciones de pago:</strong> ${escapeHtml(quote.paymentTerms)}</div>` : ''}
              ${quote.notes ? `<div class="text-xs text-secondary" style="margin-top:4px;">${escapeHtml(quote.notes)}</div>` : ''}
            </div>
          </div>

          <div class="table-wrap" style="margin-bottom:14px;">
            <table class="table">
              <thead>
                <tr>
                  <th>Concepto / Descripción</th>
                  <th>Unidad</th>
                  <th style="text-align:right;">Cant.</th>
                  <th style="text-align:right;">P. Unitario</th>
                  <th style="text-align:right;">Importe</th>
                </tr>
              </thead>
              <tbody>
                ${items.map((it) => `
                  <tr>
                    <td>
                      <div class="fw-600">${escapeHtml(it.name || it.itemType || 'Servicio')}</div>
                      ${it.details ? `<div class="text-xs text-muted" style="margin-top:2px;">${escapeHtml(it.details)}</div>` : ''}
                    </td>
                    <td class="text-sm">${escapeHtml(it.unit || 'Servicio')}</td>
                    <td style="text-align:right;" class="tabular">${Number(it.qty || 0)}</td>
                    <td style="text-align:right;" class="tabular">${escapeHtml(formatMoney(it.unitPrice, region))}</td>
                    <td style="text-align:right;" class="fw-600 tabular">${escapeHtml(formatMoney(Number(it.qty || 0) * Number(it.unitPrice || 0), region))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div style="display:flex;justify-content:flex-end;margin-bottom:18px;">
            <div style="min-width:250px;text-align:right;">
              ${totals.discountAmount > 0 ? `
                <div class="text-sm">Subtotal bruto: <strong>${escapeHtml(formatMoney(totals.subtotalBeforeDiscount, region))}</strong></div>
                <div class="text-sm text-ok">Descuento: <strong>-${escapeHtml(formatMoney(totals.discountAmount, region))}</strong></div>
              ` : ''}
              <div class="text-sm">Subtotal: <strong>${escapeHtml(formatMoney(totals.subtotal, region))}</strong></div>
              <div class="text-sm">${escapeHtml(taxLabel)}: <strong>${escapeHtml(formatMoney(totals.tax, region))}</strong></div>
              <div style="font-size:20px;font-weight:700;color:var(--primary);margin-top:4px;padding-top:6px;border-top:2px solid var(--border);">
                Total: ${escapeHtml(formatMoney(totals.total, region))}
              </div>
            </div>
          </div>

          ${isAlreadyApproved ? `
            <div class="alert alert-ok" style="flex-direction:column;gap:6px;">
              <div class="fw-700">${icon('check', 16)} ¡Cotización aprobada en línea!</div>
              <div class="text-sm">
                ${approval.approved_by_name ? `Autorizada por <strong>${escapeHtml(approval.approved_by_name)}</strong>` : 'Autorizada por el cliente'}
                ${approval.responded_at ? ` el ${escapeHtml(formatDateTime(approval.responded_at, region.locale))}` : ''}.
              </div>
              ${approval.client_notes ? `<div class="text-xs"><strong>Comentarios:</strong> ${escapeHtml(approval.client_notes)}</div>` : ''}
              <div class="text-xs text-secondary">Tu proveedor ya recibió la confirmación para agendar tu Orden de Trabajo.</div>
            </div>
          ` : isAlreadyRejected ? `
            <div class="alert alert-warn" style="flex-direction:column;gap:6px;">
              <div class="fw-700">Respuesta enviada: solicitud de cambios / rechazo</div>
              ${approval.approved_by_name ? `<div class="text-sm">Por: <strong>${escapeHtml(approval.approved_by_name)}</strong></div>` : ''}
              ${approval.client_notes ? `<div class="text-xs"><strong>Comentarios:</strong> ${escapeHtml(approval.client_notes)}</div>` : ''}
              <div class="text-xs text-secondary">Tu proveedor revisará tus comentarios para enviarte una propuesta ajustada.</div>
            </div>
          ` : `
            <div class="card" style="padding:16px;background:var(--surface-alt);border-color:var(--border-strong);">
              <h3 style="margin:0 0 6px;">Confirmar aprobación de esta cotización</h3>
              <p class="text-xs text-secondary" style="margin-bottom:12px;">
                Escribe tu nombre completo y presiona <strong>Aprobar Cotización</strong> para autorizar el servicio y notificar automáticamente a <strong>${escapeHtml(company.name || 'tu proveedor')}</strong>.
              </p>
              <form id="public-quote-respond-form">
                <div class="form-grid">
                  <div class="form-group">
                    <label class="form-label">Tu nombre completo *</label>
                    <input class="input" name="signerName" required value="${escapeHtml(client.contactName || '')}" placeholder="Ej. Ing. Liliana Franco">
                  </div>
                  <div class="form-group">
                    <label class="form-label">Fecha preferida o comentarios (opcional)</label>
                    <input class="input" name="notes" placeholder="Ej. Aprobada, podemos recibirlos el martes 9:00 am">
                  </div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                  <button type="button" class="btn btn-ok btn-lg" id="pub-qt-approve-btn" style="flex:1;min-width:200px;">${icon('check', 16)} Aprobar Cotización</button>
                  <button type="button" class="btn btn-danger" id="pub-qt-reject-btn">${icon('x', 15)} Pedir Cambios / Rechazar</button>
                </div>
              </form>
            </div>
          `}

          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:16px;padding-top:12px;border-top:1px solid var(--border);">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${waUrl ? `<a class="btn btn-whatsapp btn-sm" href="${waUrl}" target="_blank" rel="noopener">${icon('message-circle', 14)} Contactar por WhatsApp</a>` : ''}
              ${company.email ? `<a class="btn btn-sm" href="mailto:${encodeURIComponent(company.email)}">${icon('mail', 14)} Correo</a>` : ''}
            </div>
            <button type="button" class="btn btn-sm" id="pub-qt-print-btn">${icon('printer', 14)} Imprimir / Guardar PDF</button>
          </div>
        </div>
        <div class="text-xs text-muted" style="text-align:center;margin-top:10px;">
          Documento generado con <strong>Plaggo MIP</strong> · Propuesta válida hasta ${escapeHtml(formatDate(quote.validUntil, region.locale))}
        </div>
      </div>
    </div>
  `;

  root.querySelector('#pub-qt-print-btn')?.addEventListener('click', () => window.print());

  if (!isPending) return;

  const submitDecision = async (decision, btn) => {
    const form = root.querySelector('#public-quote-respond-form');
    const fd = new FormData(form);
    const signerName = String(fd.get('signerName') || '').trim();
    const notes = String(fd.get('notes') || '').trim();
    if (decision === 'approved' && !signerName) {
      showToast('Escribe tu nombre completo para aprobar la cotización.', 'warn');
      form.querySelector('[name="signerName"]')?.focus();
      return;
    }
    if (decision === 'rejected' && !window.confirm('¿Confirmas que deseas solicitar cambios o rechazar esta cotización?')) return;

    btn.disabled = true;
    btn.textContent = decision === 'approved' ? 'Aprobando...' : 'Enviando...';

    if (isLocal) {
      const hit = findLocalQuoteByToken(approval.token);
      if (hit) {
        const nowIso = new Date().toISOString();
        hit.quote.status = decision === 'approved' ? 'Aprobada' : 'Rechazada';
        hit.quote.approvedOnline = decision === 'approved';
        hit.quote.approvedByName = signerName;
        hit.quote.clientApprovalNotes = notes;
        if (decision === 'approved') hit.quote.approvedAt = nowIso;
        else hit.quote.rejectedAt = nowIso;
        store.persist();
        payload.quote = hit.quote;
        payload.approval = { ...approval, status: decision, approved_by_name: signerName, client_notes: notes, responded_at: nowIso };
      }
      showToast(decision === 'approved' ? '¡Cotización aprobada (Demo local)!' : 'Respuesta registrada (Demo local).', 'ok');
      renderPublicQuoteView(root, { payload, isLocal, onBack });
      return;
    }

    const res = await respondPublicQuote({ token: approval.token, decision, signerName, notes });
    if (!res?.ok) {
      btn.disabled = false;
      btn.textContent = decision === 'approved' ? 'Aprobar Cotización' : 'Pedir Cambios / Rechazar';
      showToast(res?.error || 'No se pudo registrar tu respuesta.', 'danger');
      return;
    }

    // Notificar por correo a la empresa de fumigación si tiene correo configurado
    if (res.companyEmail) {
      sendCloudEmail({
        to: res.companyEmail,
        subject: decision === 'approved'
          ? `¡Cotización APROBADA en línea! — ${res.quoteFolio} (${res.clientName})`
          : `Cambios solicitados en cotización ${res.quoteFolio} (${res.clientName})`,
        text: [
          `Hola equipo de ${res.companyName},`,
          ``,
          `El cliente "${res.clientName}" respondió en línea a la cotización ${res.quoteFolio}:`,
          `Estatus: ${decision === 'approved' ? 'APROBADA' : 'SOLICITÓ CAMBIOS / RECHAZADA'}`,
          `Nombre: ${signerName || 'No especificado'}`,
          notes ? `Comentarios: ${notes}` : '',
          ``,
          `Ingresa a https://plaggo.app -> Cotizaciones para continuar con la Orden de Trabajo.`
        ].filter(Boolean).join('\n'),
        fromName: 'Plaggo MIP — Cotizaciones'
      }).catch(() => {});
    }

    payload.quote = { ...quote, status: res.status, approvedByName: signerName, clientApprovalNotes: notes };
    payload.approval = { ...approval, status: decision, approved_by_name: signerName, client_notes: notes, responded_at: res.respondedAt || new Date().toISOString() };
    showToast(decision === 'approved' ? '¡Gracias! Cotización aprobada y notificada.' : 'Tu respuesta fue enviada al proveedor.', 'ok', 5000);
    renderPublicQuoteView(root, { payload, isLocal, onBack });
  };

  root.querySelector('#pub-qt-approve-btn')?.addEventListener('click', (e) => submitDecision('approved', e.currentTarget));
  root.querySelector('#pub-qt-reject-btn')?.addEventListener('click', (e) => submitDecision('rejected', e.currentTarget));
}
