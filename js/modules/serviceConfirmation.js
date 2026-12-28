// ============================================================================
// Plaggo MIP — Página Pública de Confirmación de Servicio (#confirm=<TOKEN>)
// Permite al cliente confirmar su servicio de mañana o solicitar cambio de
// horario en 1 clic sin necesidad de iniciar sesión.
// ============================================================================

import { openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import { createOrGetServiceConfirmationLink } from '../supabaseClient.js';
import { buildWhatsAppUrl, escapeHtml, formatDate, formatDateTime, sanitizeImageSrc } from '../utils.js';

export function buildServiceConfirmUrl(token) {
  const base = `${window.location.origin}${window.location.pathname.replace(/\/index\.html$/i, '/')}`;
  return `${base.endsWith('/') ? base : `${base}/`}#confirm=${encodeURIComponent(token)}`;
}

export function renderClientConfirmBadge(wo) {
  const st = String(wo?.clientConfirmStatus || '');
  if (st === 'Confirmado') {
    return `<span class="badge badge-ok" style="margin-top:3px;" title="${escapeHtml(wo.clientConfirmedByName ? `Confirmado por ${wo.clientConfirmedByName}` : 'Servicio confirmado por el cliente')}">${icon('check', 11)} Confirmado</span>`;
  }
  if (st === 'Reprogramar') {
    return `<span class="badge badge-warn" style="margin-top:3px;" title="${escapeHtml(wo.clientConfirmNotes || 'El cliente solicitó cambio de horario')}">${icon('alert-triangle', 11)} Reprogramar</span>`;
  }
  return '';
}

export async function openWorkOrderWhatsAppReminderModal({ wo, cli, br, tech, company, region }) {
  const isCloud = Boolean(store.getState().session?.isCloud);
  const companyName = String(company?.name || 'Tu proveedor MIP').trim();
  const clientName = String(cli?.businessName || 'Cliente').trim();
  const branchName = String(br?.name || '').trim();
  const branchAddress = String(br?.address || cli?.address || '').trim();
  const serviceType = String(wo?.serviceType || 'Control de Plagas').trim();
  const folio = String(wo?.folio || 'OT').trim();
  const techName = String(tech?.name || '').trim();
  const phone = String(cli?.whatsapp || cli?.phone || '').trim();
  const dateLabel = wo?.scheduledAt ? formatDateTime(wo.scheduledAt, region?.locale || 'es-MX') : (wo?.scheduledDate ? formatDate(wo.scheduledDate, region?.locale || 'es-MX') : 'próximamente');

  let confirmUrl = '';
  let linkError = '';
  if (isCloud) {
    const res = await createOrGetServiceConfirmationLink(wo.id);
    if (res?.ok && res.token) {
      confirmUrl = buildServiceConfirmUrl(res.token);
    } else {
      linkError = res?.error || 'No se pudo obtener el enlace de confirmación.';
    }
  }

  const msg24h = [
    `Hola ${clientName}, te saludamos de *${companyName}*.`,
    `Te recordamos que mañana *${dateLabel}* tenemos programado tu servicio de ${serviceType}${branchName ? ` en ${branchName}` : ''} (Folio: ${folio}).`,
    confirmUrl
      ? `Por favor confirma tu recepción o solicita cambio de horario aquí:\n${confirmUrl}`
      : `¿Nos confirmas por este medio si podemos asistir en el horario acordado?`,
    `¡Gracias por tu preferencia!`
  ].join('\n\n');

  const msg2h = [
    `Hola ${clientName}, te avisamos que en unas horas nuestro técnico${techName ? ` *${techName}*` : ''} llegará${branchName ? ` a *${branchName}*` : ''}${branchAddress ? ` (${branchAddress})` : ''} para realizar tu servicio de ${serviceType} (Folio: ${folio}).`,
    `Horario programado: *${dateLabel}*.`,
    confirmUrl ? `Si necesitas dejar alguna indicación de acceso, puedes hacerlo aquí:\n${confirmUrl}` : `Si hay alguna indicación de acceso, respóndenos por este medio.`,
    `— ${companyName}`
  ].join('\n\n');

  const url24h = buildWhatsAppUrl(phone, msg24h, region?.phonePrefix || '52');
  const url2h = buildWhatsAppUrl(phone, msg2h, region?.phonePrefix || '52');
  const currentConfirm = String(wo?.clientConfirmStatus || '');

  openModal({
    title: `Recordatorios WhatsApp — ${folio}`,
    size: 'md',
    body: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="card" style="padding:12px;background:var(--surface-alt);margin:0;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
            <div>
              <div class="fw-700">${escapeHtml(clientName)}</div>
              <div class="text-xs text-muted">${escapeHtml(branchName || serviceType)} &bull; ${escapeHtml(dateLabel)}</div>
              <div class="text-xs" style="margin-top:4px;">
                <strong>WhatsApp:</strong> ${phone ? `<span class="mono">+${escapeHtml(region?.phonePrefix || '52')} ${escapeHtml(phone)}</span>` : '<span class="text-muted">Sin teléfono registrado (podrás elegir contacto en WhatsApp)</span>'}
              </div>
            </div>
            <div>
              ${currentConfirm === 'Confirmado'
                ? `<span class="badge badge-ok">${icon('check', 11)} Confirmado</span>`
                : currentConfirm === 'Reprogramar'
                  ? `<span class="badge badge-warn">${icon('alert-triangle', 11)} Reprogramar</span>`
                  : '<span class="badge badge-info">Pendiente</span>'}
            </div>
          </div>
          ${linkError ? `<div class="text-xs" style="color:var(--danger);margin-top:6px;">${escapeHtml(linkError)}</div>` : ''}
          ${wo?.clientConfirmNotes ? `<div class="text-xs" style="margin-top:6px;"><strong>Nota del cliente:</strong> ${escapeHtml(wo.clientConfirmNotes)}</div>` : ''}
        </div>

        <div class="card" style="padding:12px;margin:0;border:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div class="fw-700 text-sm">1. Recordatorio 1 día antes (24 h)</div>
            <span class="badge badge-primary">Con botón Confirmar</span>
          </div>
          <p class="text-xs text-muted" style="margin:0 0 8px;white-space:pre-line;line-height:1.45;">${escapeHtml(msg24h)}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="btn btn-sm btn-whatsapp" href="${url24h}" target="_blank" rel="noopener">${icon('message-circle', 14)} Enviar WhatsApp (24 h)</a>
            ${confirmUrl ? `<button type="button" class="btn btn-sm" id="wa-copy-confirm-link">${icon('copy', 14)} Copiar enlace</button>` : ''}
          </div>
        </div>

        <div class="card" style="padding:12px;margin:0;border:1px solid var(--border);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div class="fw-700 text-sm">2. Aviso unas horas antes (~2 h)</div>
            <span class="badge badge-info">En camino próximo</span>
          </div>
          <p class="text-xs text-muted" style="margin:0 0 8px;white-space:pre-line;line-height:1.45;">${escapeHtml(msg2h)}</p>
          <a class="btn btn-sm btn-whatsapp" href="${url2h}" target="_blank" rel="noopener">${icon('message-circle', 14)} Enviar WhatsApp (~2 h)</a>
        </div>
      </div>
    `,
    onMount: (modalEl) => {
      modalEl.querySelector('#wa-copy-confirm-link')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(confirmUrl);
          showToast('Enlace de confirmación copiado.', 'ok');
        } catch {
          showToast('No se pudo copiar automáticamente.', 'warn');
        }
      });
    }
  });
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
            ${sanitizeImageSrc(company.logoDataUrl)
              ? `<img src="${sanitizeImageSrc(company.logoDataUrl)}" alt="${escapeHtml(company.name || '')}" style="max-height:46px;max-width:190px;object-fit:contain;margin:0 auto 10px;display:block;">`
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
