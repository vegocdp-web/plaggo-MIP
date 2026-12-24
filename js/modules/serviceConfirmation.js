// ============================================================================
// Plaggo MIP — Página Pública de Confirmación de Servicio (#confirm=<TOKEN>)
// Permite al cliente confirmar su servicio de mañana o solicitar cambio de
// horario en 1 clic sin necesidad de iniciar sesión.
// ============================================================================

import { icon } from '../icons.js';
import { escapeHtml, formatDate, formatDateTime } from '../utils.js';

export function buildServiceConfirmUrl(token) {
  const base = `${window.location.origin}${window.location.pathname.replace(/\/index\.html$/i, '/')}`;
  return `${base.endsWith('/') ? base : `${base}/`}#confirm=${encodeURIComponent(token)}`;
}

export function renderPublicServiceConfirmLoading(root) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="login-card view-enter" style="text-align:center;">
        <div class="login-brand-row" style="margin-bottom:12px;">
          <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
          <span class="login-brand-name">Plaggo MIP</span>
        </div>
        <p class="text-sm text-muted">Cargando detalles de tu servicio...</p>
      </div>
    </div>
  `;
}

export function renderPublicServiceConfirmError(root, message) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="login-card view-enter" style="text-align:center;">
        <div class="login-brand-row" style="margin-bottom:14px;">
          <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
          <span class="login-brand-name">Plaggo MIP</span>
        </div>
        <div class="login-banner login-banner-error">${escapeHtml(message || 'Enlace de confirmación inválido o expirado.')}</div>
        <p class="text-xs text-muted" style="margin-top:8px;">Si necesitas apoyo, contacta directamente a tu proveedor de control de plagas.</p>
      </div>
    </div>
  `;
}

export function renderPublicServiceConfirmView(root, { data, onRespond }) {
  const company = data.company || {};
  const order = data.order || {};
  let currentStatus = data.status || 'pending';
  let currentNotes = data.clientNotes || '';
  let currentName = data.confirmedByName || '';
  let currentRespondedAt = data.respondedAt || null;

  const paint = () => {
    const isConfirmed = currentStatus === 'confirmed';
    const isReschedule = currentStatus === 'reschedule';

    root.innerHTML = `
      <div class="login-shell">
        <div class="login-card view-enter" style="max-width:480px;">
          <header class="login-head" style="margin-bottom:18px;">
            ${company.logoDataUrl
              ? `<img src="${escapeHtml(company.logoDataUrl)}" alt="${escapeHtml(company.name || '')}" style="max-height:46px;max-width:190px;object-fit:contain;margin:0 auto 10px;display:block;">`
              : `<div class="login-brand-row" style="margin-bottom:6px;">
                   <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="login-brand-mark">
                   <span class="login-brand-name">${escapeHtml(company.name || 'Empresa MIP')}</span>
                 </div>`}
            <div class="fw-700" style="font-size:15px;">${escapeHtml(company.name || 'Proveedor MIP')}</div>
            <p class="login-subtitle">Confirmación de servicio programado</p>
          </header>

          ${isConfirmed ? `
            <div class="login-banner login-banner-ok" style="text-align:center;">
              <div class="fw-700" style="margin-bottom:4px;">${icon('check', 14)} ¡Servicio confirmado!</div>
              <div>Gracias${currentName ? `, <strong>${escapeHtml(currentName)}</strong>` : ''}. Notificamos a <strong>${escapeHtml(company.name || 'tu proveedor')}</strong>.</div>
              ${currentRespondedAt ? `<div class="text-xs" style="margin-top:4px;opacity:0.8;">Confirmado: ${escapeHtml(formatDateTime(currentRespondedAt))}</div>` : ''}
            </div>
          ` : isReschedule ? `
            <div class="login-banner login-banner-warn" style="text-align:center;">
              <div class="fw-700" style="margin-bottom:4px;">Solicitud de cambio enviada</div>
              <div>Tu proveedor <strong>${escapeHtml(company.name || '')}</strong> recibió tu aviso y se pondrá en contacto contigo.</div>
              ${currentNotes ? `<div class="text-xs" style="margin-top:4px;"><em>“${escapeHtml(currentNotes)}”</em></div>` : ''}
            </div>
          ` : ''}

          <div class="card" style="padding:14px;background:var(--surface-alt);margin-bottom:16px;font-size:13px;line-height:1.6;">
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <span class="text-muted">Folio</span>
              <span class="fw-700 mono">${escapeHtml(order.folio || 'OT')}</span>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <span class="text-muted">Cliente</span>
              <span class="fw-600" style="text-align:right;">${escapeHtml(order.clientName || 'Cliente')}</span>
            </div>
            ${order.branchName ? `
              <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
                <span class="text-muted">Sucursal</span>
                <span style="text-align:right;">${escapeHtml(order.branchName)}</span>
              </div>
            ` : ''}
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <span class="text-muted">Servicio</span>
              <span style="text-align:right;">${escapeHtml(order.serviceType || 'Control de Plagas')}</span>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <span class="text-muted">Fecha y hora</span>
              <span class="fw-700" style="text-align:right;">${escapeHtml(order.scheduledDate ? formatDate(order.scheduledDate) : 'Próxima')}${order.scheduledTime ? ` · ${escapeHtml(order.scheduledTime)} h` : ''}</span>
            </div>
            ${order.technicianName ? `
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <span class="text-muted">Técnico asignado</span>
                <span style="text-align:right;">${escapeHtml(order.technicianName)}</span>
              </div>
            ` : ''}
          </div>

          <form id="svc-confirm-form" class="login-form">
            <div class="login-field">
              <label class="login-label" for="svc-name">Tu nombre (opcional)</label>
              <input id="svc-name" class="input" name="name" value="${escapeHtml(currentName)}" placeholder="Ej. Gerente de sucursal">
            </div>
            <div class="login-field">
              <label class="login-label" for="svc-notes">Indicaciones o motivo si necesitas cambiar horario</label>
              <textarea id="svc-notes" class="textarea" rows="2" name="notes" placeholder="Ej. Acceder por puerta de proveedores, o prefiero moverlo a la tarde...">${escapeHtml(currentNotes)}</textarea>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="btn btn-ok" id="svc-confirm-yes" style="flex:1;min-height:42px;">
                ${icon('check', 16)} Confirmar servicio
              </button>
              <button type="button" class="btn" id="svc-confirm-reschedule" style="flex:1;min-height:42px;background:var(--surface);color:var(--primary);">
                Solicitar cambio
              </button>
            </div>
          </form>

          ${company.phone ? `
            <div class="login-switch-row" style="margin-top:14px;">
              ¿Dudas urgentes? Contacta al <a class="login-text-link" href="tel:${escapeHtml(company.phone)}">${escapeHtml(company.phone)}</a>
            </div>
          ` : ''}
        </div>
        <div class="login-caption">Enviado mediante Plaggo MIP</div>
      </div>
    `;

    const submitDecision = async (decision, btn) => {
      const nameVal = String(root.querySelector('#svc-name')?.value || '').trim();
      const notesVal = String(root.querySelector('#svc-notes')?.value || '').trim();
      if (decision === 'reschedule' && !notesVal) {
        root.querySelector('#svc-notes')?.focus();
        alert('Por favor indica brevemente qué horario te funciona o el motivo del cambio.');
        return;
      }
      const yesBtn = root.querySelector('#svc-confirm-yes');
      const noBtn = root.querySelector('#svc-confirm-reschedule');
      if (yesBtn) yesBtn.disabled = true;
      if (noBtn) noBtn.disabled = true;
      if (btn) btn.textContent = 'Enviando...';

      const res = await onRespond({ decision, name: nameVal, notes: notesVal });
      if (!res?.ok) {
        if (yesBtn) yesBtn.disabled = false;
        if (noBtn) noBtn.disabled = false;
        alert(res?.error || 'No se pudo registrar tu respuesta. Intenta nuevamente.');
        paint();
        return;
      }
      currentStatus = decision;
      currentName = nameVal || currentName;
      currentNotes = notesVal;
      currentRespondedAt = res.respondedAt || new Date().toISOString();
      paint();
    };

    root.querySelector('#svc-confirm-yes')?.addEventListener('click', (e) => submitDecision('confirmed', e.currentTarget));
    root.querySelector('#svc-confirm-reschedule')?.addEventListener('click', (e) => submitDecision('reschedule', e.currentTarget));
  };

  paint();
}
