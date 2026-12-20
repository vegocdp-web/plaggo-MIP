import { closeModal, openModal, showToast } from '../components/modal.js';
import { createSignaturePad } from '../components/signaturePad.js';
import { icon } from '../icons.js';
import { LATAM_COUNTRIES, REGION_GROUPS } from '../regions.js';
import { store } from '../store.js';
import { deleteCloudTechnician, upsertCloudTechnician } from '../supabaseClient.js';
import { buildWhatsAppUrl, compressLogoFile, escapeHtml } from '../utils.js';

let activeTab = 'technicians';

function openUpgradeSeatModal(quota, onUpgraded) {
  openModal({
    title: 'Límite de Técnicos Activos Alcanzado',
    size: 'sm',
    bodyHtml: `
      <div style="text-align:center;margin-bottom:10px;">
        <span class="badge badge-warn">${icon('lock', 13)} Plan Base: ${quota.includedSeats} técnicos incluidos</span>
      </div>
      <p class="text-sm text-secondary">
        Tu empresa ya cuenta con <strong>${quota.activeCount} de ${quota.totalSeats}</strong> técnicos activos disponibles.
        Los técnicos marcados como <em>Inactivos</em> no consumen cupo, pero para habilitar el técnico activo <strong>#${quota.activeCount + 1}</strong> necesitas agregar un asiento adicional.
      </p>
      <div class="upgrade-price-card">
        <div class="text-xs" style="color:rgba(255,255,255,0.75);">CARGO ADICIONAL POR TÉCNICO EXTRA</div>
        <div style="font-size:26px;font-weight:700;margin:4px 0;">$${quota.extraSeatPriceUsd} USD <span class="text-sm" style="font-weight:400;opacity:0.8;">/ mes por técnico</span></div>
        <div class="text-xs" style="color:#a3e635;">Incluye acceso móvil offline, GPS, escáner QR y reportes ilimitados.</div>
      </div>
      <p class="text-xs text-muted">Simulación de facturación SaaS para pruebas MVP: al confirmar se habilitará inmediatamente el asiento #${quota.totalSeats + 1}.</p>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="confirm-extra-seat-btn">${icon('plus', 15)} Contratar técnico adicional</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#confirm-extra-seat-btn')?.addEventListener('click', () => {
        const nextQuota = store.purchaseExtraTechSeat(1);
        closeModal();
        showToast(`Asiento #${nextQuota.totalSeats} habilitado (+$${nextQuota.extraSeatPriceUsd} USD/mes).`, 'ok', 4500);
        if (onUpgraded) onUpgraded();
      });
    }
  });
}

function openTechSignatureModal(tech, onSaved) {
  let sigData = tech.signatureDataUrl || '';

  openModal({
    title: `Firma Digital — ${tech.name}`,
    size: 'sm',
    bodyHtml: `
      <p class="text-xs text-secondary" style="margin-bottom:10px;">
        Sube una imagen de firma (PNG con fondo transparente o JPG) o dibújala directamente en el recuadro. Se precargará automáticamente en sus Reportes en Campo y Certificados.
      </p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <label class="btn btn-sm btn-primary" style="cursor:pointer;">
          ${icon('image', 14)} Subir Imagen de Firma
          <input type="file" id="modal-tech-sig-file" accept="image/*" style="display:none;">
        </label>
        <button type="button" class="btn btn-sm" id="modal-tech-sig-clear">Limpiar</button>
      </div>
      <div class="sig-box">
        <canvas id="modal-tech-sig-canvas" class="sig-canvas"></canvas>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="modal-tech-sig-save">Guardar Firma</button>
    `,
    onMount(modalEl) {
      const canvas = modalEl.querySelector('#modal-tech-sig-canvas');
      let pad = createSignaturePad(canvas, {
        initialDataUrl: sigData,
        onChange: (url) => { sigData = url; }
      });

      modalEl.querySelector('#modal-tech-sig-clear')?.addEventListener('click', () => {
        sigData = '';
        pad.clear();
      });

      modalEl.querySelector('#modal-tech-sig-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          sigData = await compressLogoFile(file, 420, 160);
          pad.setImage(sigData);
          showToast('Imagen de firma cargada. Pulsa Guardar Firma para confirmar.', 'ok');
        } catch (err) {
          showToast(err.message || 'No se pudo cargar la imagen.', 'danger');
        }
      });

      modalEl.querySelector('#modal-tech-sig-save')?.addEventListener('click', async (e) => {
        const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
        if (isCloudAdmin) {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Guardando...';
          const up = await upsertCloudTechnician({
            id: tech.id,
            name: tech.name,
            phone: tech.phone || '',
            email: tech.email || '',
            zone: tech.zone || 'General',
            licenseCode: tech.licenseCode || '',
            status: tech.status || 'Activo',
            signatureDataUrl: sigData
          });
          if (!up.ok) {
            btn.disabled = false;
            btn.textContent = 'Guardar Firma';
            showToast(up.error || 'No se pudo guardar la firma en la nube.', 'danger');
            return;
          }
        }
        store.updateTechnicianSignature(tech.id, sigData);
        closeModal();
        showToast(sigData ? `Firma de ${tech.name} guardada.` : `Firma de ${tech.name} eliminada.`, 'ok');
        if (onSaved) onSaved();
      });
    }
  });
}

function openEditTechnicianModal(tech, onSaved) {
  const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
  const region = store.getRegion();

  openModal({
    title: `Acceso y Datos — ${tech.name}`,
    size: 'sm',
    bodyHtml: `
      <form id="edit-tech-form">
        <div class="form-group">
          <label class="form-label">Nombre Completo *</label>
          <input class="input" name="name" required value="${escapeHtml(tech.name)}">
        </div>
        <div class="form-group">
          <label class="form-label">Teléfono / WhatsApp (para entrar desde celular) *</label>
          <input class="input" name="phone" required value="${escapeHtml(tech.phone || '')}" placeholder="Ej. 55 1234 5678">
        </div>
        <div class="form-group">
          <label class="form-label">Correo electrónico (opcional, acceso alternativo)</label>
          <input type="email" class="input" name="email" value="${escapeHtml(tech.email || '')}" placeholder="tecnico@empresa.com">
        </div>
        <div class="form-group">
          <label class="form-label">Nuevo PIN o contraseña (mín. 4 caracteres) ${tech.hasPin || tech.pin ? '<span class="badge badge-ok">Configurado</span>' : '<span class="badge badge-warn">Sin PIN</span>'}</label>
          <input type="text" class="input mono" name="pin" minlength="4" maxlength="20" placeholder="${tech.hasPin ? 'Dejar vacío para conservar el actual' : 'Ej. 4821'}">
          <span class="text-xs text-muted">Si cambias el PIN, cualquier sesión abierta de este técnico se cierra al instante por seguridad.</span>
        </div>
        <div class="form-group">
          <label class="form-label">Zona / Ruta Asignada *</label>
          <input class="input" name="zone" required value="${escapeHtml(tech.zone || 'General')}">
        </div>
      </form>
      ${tech.phone ? `
        <div style="margin-top:8px;padding-top:10px;border-top:1px solid var(--border);">
          <a class="btn btn-whatsapp btn-sm btn-block" target="_blank" rel="noopener"
             href="${buildWhatsAppUrl(tech.phone, `Hola ${tech.name}, tu acceso de técnico en Plaggo MIP ya está activo:\n\n1. Entra a: https://plaggo.app\n2. Toca la pestaña "Técnico"\n3. Ingresa tu teléfono (${tech.phone}${tech.email ? ` o correo ${tech.email}` : ''}) y el PIN que te asignaré.`, region.phonePrefix)}">
            ${icon('message-circle', 14)} Enviar enlace por WhatsApp
          </a>
        </div>
      ` : ''}
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-edit-tech-btn">${icon('check', 14)} Guardar Cambios</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#save-edit-tech-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#edit-tech-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const name = String(fd.get('name')).trim();
        const phone = String(fd.get('phone')).trim();
        const email = String(fd.get('email') || '').trim();
        const pin = String(fd.get('pin') || '').trim();
        const zone = String(fd.get('zone')).trim() || 'General';

        if (isCloudAdmin) {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Guardando...';
          const up = await upsertCloudTechnician({
            id: tech.id,
            name,
            phone,
            email,
            zone,
            licenseCode: tech.licenseCode || '',
            status: tech.status || 'Activo',
            pin,
            signatureDataUrl: null
          });
          if (!up.ok) {
            btn.disabled = false;
            btn.innerHTML = `${icon('check', 14)} Guardar Cambios`;
            showToast(up.error || 'No se pudo actualizar el técnico en la nube.', 'danger');
            return;
          }
          Object.assign(tech, up.technician || { name, phone, email, zone }, pin ? { hasPin: true } : {});
          store.persist();
        } else {
          Object.assign(tech, { name, phone, email, zone, ...(pin ? { pin, hasPin: true } : {}) });
          store.persist();
        }
        closeModal();
        showToast(`Acceso de ${name} actualizado.`, 'ok');
        if (onSaved) onSaved();
      });
    }
  });
}

function openNewTechnicianModal(onSaved) {
  const quota = store.getTechQuota();
  const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
  if (quota.atLimit) {
    openUpgradeSeatModal(quota, () => openNewTechnicianModal(onSaved));
    return;
  }

  let newTechSig = '';

  openModal({
    title: `Nuevo Técnico de Campo (${quota.activeCount + 1} de ${quota.totalSeats})`,
    size: 'sm',
    bodyHtml: `
      <form id="tech-form">
        <div class="form-group">
          <label class="form-label">Nombre Completo *</label>
          <input class="input" name="name" required placeholder="Ej. Téc. Marcos Silva">
        </div>
        <div class="form-group">
          <label class="form-label">Teléfono / WhatsApp (acceso en celular) *</label>
          <input class="input" name="phone" required placeholder="Ej. 55 1234 5678">
        </div>
        <div class="form-group">
          <label class="form-label">Correo electrónico (opcional, acceso alternativo)</label>
          <input type="email" class="input" name="email" placeholder="tecnico@empresa.com">
        </div>
        <div class="form-group">
          <label class="form-label">PIN o contraseña de acceso (mín. 4 caracteres) *</label>
          <input class="input mono" name="pin" required minlength="4" maxlength="20" placeholder="Ej. 4821">
        </div>
        <div class="form-group">
          <label class="form-label">Zona / Ruta Asignada *</label>
          <input class="input" name="zone" required placeholder="Ej. Zona Sur / Industrial">
        </div>
        <div class="form-group">
          <label class="form-label">Estatus Inicial</label>
          <select class="select" name="status">
            <option value="Activo">Activo (consume 1 cupo)</option>
            <option value="Inactivo">Inactivo (no consume cupo)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Firma Digital del Técnico (opcional)</label>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <label class="btn btn-sm" style="cursor:pointer;">
              ${icon('image', 13)} Subir Firma (PNG/JPG)
              <input type="file" id="new-tech-sig-input" accept="image/*" style="display:none;">
            </label>
            <span class="text-xs text-muted" id="new-tech-sig-status">Sin archivo</span>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-tech-btn">Guardar Técnico</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#new-tech-sig-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          newTechSig = await compressLogoFile(file, 420, 160);
          const lbl = modalEl.querySelector('#new-tech-sig-status');
          if (lbl) lbl.textContent = `Firma cargada (${file.name})`;
        } catch (err) {
          showToast(err.message || 'No se pudo leer la firma.', 'danger');
        }
      });

      modalEl.querySelector('#save-tech-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#tech-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const name = String(fd.get('name')).trim();
        const phone = String(fd.get('phone')).trim();
        const email = String(fd.get('email') || '').trim();
        const pin = String(fd.get('pin')).trim();
        const zone = String(fd.get('zone')).trim();
        const status = String(fd.get('status'));
        const newId = `tech-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        if (isCloudAdmin) {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Guardando en la nube...';
          const up = await upsertCloudTechnician({
            id: newId,
            name,
            phone,
            email,
            pin,
            zone,
            status,
            signatureDataUrl: newTechSig
          });
          if (!up.ok) {
            btn.disabled = false;
            btn.textContent = 'Guardar Técnico';
            if (/SEAT_LIMIT_REACHED/i.test(up.error || '')) {
              closeModal();
              openUpgradeSeatModal(quota, onSaved);
              return;
            }
            showToast(up.error || 'No se pudo guardar el técnico en la nube.', 'danger');
            return;
          }
          const tenant = store.getActiveTenant();
          tenant.technicians.push(up.technician || {
            id: newId, name, phone, email, zone, status, signatureDataUrl: newTechSig, hasPin: true
          });
          store.persist();
          closeModal();
          showToast('Técnico creado y listo para iniciar sesión en plaggo.app.', 'ok', 4500);
          onSaved();
          return;
        }

        const res = store.saveTechnician({
          name,
          phone,
          email,
          pin: pin || '1234',
          zone,
          status,
          signatureDataUrl: newTechSig
        });
        if (!res.ok && res.reason === 'SEAT_LIMIT_REACHED') {
          closeModal();
          openUpgradeSeatModal(res.quota, onSaved);
          return;
        }
        closeModal();
        showToast('Técnico registrado correctamente.', 'ok');
        onSaved();
      });
    }
  });
}

function openNewAdminModal(onSaved) {
  const adminQuota = store.getAdminQuota();
  if (adminQuota.atLimit) {
    showToast(`Límite alcanzado: tu plan incluye hasta ${adminQuota.includedSeats} administradores activos.`, 'warn');
    return;
  }

  openModal({
    title: `Nuevo Administrador (${adminQuota.activeCount + 1} de ${adminQuota.includedSeats})`,
    size: 'sm',
    bodyHtml: `
      <form id="admin-form">
        <div class="form-group">
          <label class="form-label">Nombre Completo *</label>
          <input class="input" name="name" required placeholder="Ej. Ing. Carlos Mendoza">
        </div>
        <div class="form-group">
          <label class="form-label">Correo Electrónico *</label>
          <input type="email" class="input" name="email" required placeholder="admin@empresa.com">
        </div>
        <div class="form-group">
          <label class="form-label">Contraseña de acceso *</label>
          <input type="password" class="input" name="password" required minlength="4" value="admin123">
        </div>
        <div class="form-group">
          <label class="form-label">Cargo</label>
          <input class="input" name="roleTitle" value="Administrador Operativo">
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-admin-btn">Guardar Administrador</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#save-admin-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#admin-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const res = store.saveAdministrator({
          name: String(fd.get('name')).trim(),
          email: String(fd.get('email')).trim(),
          password: String(fd.get('password')),
          roleTitle: String(fd.get('roleTitle')).trim(),
          status: 'Activo'
        });
        if (!res.ok) {
          showToast('Se alcanzó el límite de 2 administradores activos.', 'warn');
          return;
        }
        closeModal();
        showToast('Administrador registrado.', 'ok');
        onSaved();
      });
    }
  });
}

export function renderTeamSettings(container, { navigate }) {
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const quota = store.getTechQuota();
  const adminQuota = store.getAdminQuota();
  const pct = Math.min(100, Math.round((quota.activeCount / Math.max(1, quota.totalSeats)) * 100));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Empresa, País LATAM y Técnicos</h2>
        <p class="text-muted text-sm">Configuración multiempresa, motor regional de 19 países y control de cupo de técnicos.</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn btn-primary" id="add-tech-btn">${icon('user-plus', 15)} Nuevo Técnico</button>
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeTab === 'technicians' ? 'active' : ''}" data-st-tab="technicians">
        ${icon('users', 14)} Técnicos y Licencias (${quota.activeCount}/${quota.totalSeats})
      </button>
      <button type="button" class="tab-btn ${activeTab === 'region' ? 'active' : ''}" data-st-tab="region">
        ${icon('globe', 14)} País de Operación (19 LATAM)
      </button>
      <button type="button" class="tab-btn ${activeTab === 'company' ? 'active' : ''}" data-st-tab="company">
        ${icon('settings', 14)} Datos de Empresa y Firma
      </button>
    </div>

    ${activeTab === 'technicians' ? `
      <div class="card">
        <div class="quota-box" style="margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <div>
              <div class="fw-700">Técnicos activos: ${quota.activeCount} de ${quota.includedSeats} incluidos${quota.extraSeats > 0 ? ` (+${quota.extraSeats} extra contratados)` : ''} &bull; Administradores: ${adminQuota.activeCount} de ${adminQuota.includedSeats}</div>
              <div class="text-xs text-secondary">
                Incluye ${adminQuota.includedSeats} Administrador${adminQuota.includedSeats === 1 ? '' : 'es'} + ${quota.includedSeats} técnico${quota.includedSeats === 1 ? '' : 's'} activo${quota.includedSeats === 1 ? '' : 's'} (${adminQuota.includedSeats + quota.includedSeats} usuarios en total). Los usuarios inactivos no consumen cupo.
              </div>
            </div>
            <div>
              ${quota.atLimit
                ? `<button type="button" class="btn btn-sm btn-primary" id="upgrade-seat-direct-btn">${icon('plus', 14)} Ampliar cupo (+$${quota.extraSeatPriceUsd} USD/mes)</button>`
                : `<span class="badge badge-ok">${quota.totalSeats - quota.activeCount} asiento(s) disponible(s)</span>`}
            </div>
          </div>
          <div class="quota-bar">
            <div class="quota-fill ${quota.atLimit ? 'full' : ''}" style="width:${pct}%;"></div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Técnico</th><th>Teléfono</th><th>Zona / Ruta</th><th>Firma Digital</th><th>Estatus</th><th>Cupo</th><th>Acción</th></tr>
            </thead>
            <tbody>
              ${tenant.technicians.map((t) => `
                <tr>
                  <td>
                    <div class="fw-600">${escapeHtml(t.name)}</div>
                    ${t.email ? `<div class="text-xs text-muted">${escapeHtml(t.email)}</div>` : ''}
                  </td>
                  <td>
                    <div>${escapeHtml(t.phone)}</div>
                    <span class="badge ${t.hasPin || t.pin ? 'badge-ok' : 'badge-warn'}" style="font-size:10px;margin-top:2px;">${t.hasPin || t.pin ? 'Acceso nube listo' : 'Falta PIN'}</span>
                  </td>
                  <td>${escapeHtml(t.zone)}</td>
                  <td>
                    ${t.signatureDataUrl
                      ? `<img src="${t.signatureDataUrl}" alt="Firma ${escapeHtml(t.name)}" style="max-height:28px;max-width:92px;object-fit:contain;display:block;background:#fff;border:1px solid var(--border);border-radius:4px;padding:2px 4px;">`
                      : '<span class="text-xs text-muted">Sin firma</span>'}
                  </td>
                  <td><span class="badge ${t.status === 'Activo' ? 'badge-ok' : ''}">${escapeHtml(t.status)}</span></td>
                  <td class="text-xs text-muted">${t.status === 'Activo' ? 'Consume 1 asiento' : 'No consume cupo'}</td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn btn-sm btn-primary" data-tech-edit="${t.id}" title="Configurar acceso, correo, teléfono y PIN">${icon('key', 13)} Acceso / PIN</button>
                      <button type="button" class="btn btn-sm" data-tech-sig="${t.id}" title="Cargar o dibujar firma del técnico">${icon('edit', 13)} Firma</button>
                      <button type="button" class="btn btn-sm" data-toggle-tech="${t.id}">
                        ${t.status === 'Activo' ? 'Dar de baja (Inactivar)' : 'Reactivar'}
                      </button>
                      ${t.status === 'Inactivo' ? `<button type="button" class="btn btn-sm btn-danger" data-del-tech="${t.id}" title="Eliminar técnico dado de baja">${icon('trash', 14)}</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Administradores (${adminQuota.activeCount} de ${adminQuota.includedSeats} incluidos)</h3>
            <p class="text-xs text-muted">Cada empresa puede operar con hasta 2 administradores activos simultáneos.</p>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="add-admin-btn">${icon('user-plus', 14)} Nuevo Administrador</button>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Nombre</th><th>Correo</th><th>Cargo</th><th>Estatus</th><th>Acción</th></tr></thead>
            <tbody>
              ${(tenant.administrators || []).map((a) => `
                <tr>
                  <td class="fw-600">${escapeHtml(a.name)}</td>
                  <td class="text-xs">${escapeHtml(a.email || '—')}</td>
                  <td>${escapeHtml(a.roleTitle || 'Administrador')}</td>
                  <td><span class="badge ${a.status === 'Activo' ? 'badge-ok' : ''}">${escapeHtml(a.status)}</span></td>
                  <td><button type="button" class="btn btn-sm" data-toggle-admin="${a.id}">${a.status === 'Activo' ? 'Inactivar' : 'Reactivar'}</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}

    ${activeTab === 'region' ? `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Motor de Configuración Regional (19 Países de Latinoamérica)</h3>
            <p class="text-xs text-muted">Cambia el país en vivo para adaptar monedas, impuestos, etiquetas fiscales, autoridad sanitaria, WhatsApp y plantilla de certificado.</p>
          </div>
          <span class="badge badge-primary">${escapeHtml(region.name)} (${escapeHtml(region.currencyCode)})</span>
        </div>

        <form id="region-form">
          <div class="form-grid">
            <div class="form-group full">
              <label class="form-label">País de Operación (19 países hispanohablantes — sin Brasil)</label>
              <select class="select" name="countryCode" id="region-country-select">
                ${REGION_GROUPS.map((grp) => `
                  <optgroup label="${escapeHtml(grp)}">
                    ${LATAM_COUNTRIES.filter((c) => c.region === grp).map((c) => `
                      <option value="${c.code}" ${c.code === region.code ? 'selected' : ''}>
                        ${escapeHtml(c.name)} — ${escapeHtml(c.currencyCode)} (${escapeHtml(c.currencySymbol)}) · ${escapeHtml(c.taxName)} ${c.defaultTaxRate}% · ${escapeHtml(c.taxIdLabel)}
                      </option>
                    `).join('')}
                  </optgroup>
                `).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label">Impuesto Local (${escapeHtml(region.taxName)}) % Editable</label>
              <input type="number" step="0.5" min="0" max="40" class="input" name="customTaxRate" value="${region.taxRate}">
            </div>

            <div class="form-group">
              <label class="form-label">Prefijo Internacional WhatsApp</label>
              <input class="input mono" disabled value="+${escapeHtml(region.phonePrefix)} (automático)">
            </div>

            <div class="form-group">
              <label class="form-label">Autoridad Sanitaria (Editable)</label>
              <input class="input" name="customAuthority" value="${escapeHtml(region.authorityName)}">
            </div>

            <div class="form-group">
              <label class="form-label">Etiqueta de Registro de Plaguicidas (Editable)</label>
              <input class="input" name="customRegistryLabel" value="${escapeHtml(region.registryLabel)}">
            </div>

            <div class="form-group full">
              <label class="form-label">Plantilla de Certificado Activa</label>
              <div class="alert alert-info" style="margin-bottom:0;">
                <span>
                  ${region.certificateMode === 'NOM256'
                    ? '<strong>México — NOM-256-SSA1-2012:</strong> Genera certificados oficiales conforme a la norma mexicana, Licencia COFEPRIS y Registro RSCO.'
                    : `<strong>Plantilla Oficial Estándar LATAM (${escapeHtml(region.name)}):</strong> Adapta encabezados a ${escapeHtml(region.authorityName)} y ${escapeHtml(region.registryLabel)} con leyenda legal editable.`}
                </span>
              </div>
            </div>

            <div class="form-group full">
              <label class="form-label">Leyenda Legal del Certificado (Editable por Administrador)</label>
              <textarea class="textarea" name="customLatamLegend">${escapeHtml(region.latamLegend)}</textarea>
            </div>
          </div>

          <button type="submit" class="btn btn-primary">${icon('check', 15)} Guardar Configuración Regional</button>
        </form>
      </div>
    ` : ''}

    ${activeTab === 'company' ? `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Espacio de Empresa (Multi-tenant)</h3>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="text-xs text-muted">Cambiar empresa demo:</span>
            <select class="region-select-pill" id="company-tenant-switch">
              ${state.tenants.map((t) => `<option value="${t.id}" ${t.id === tenant.id ? 'selected' : ''}>${escapeHtml(t.company.name)}</option>`).join('')}
            </select>
          </div>
        </div>

        <form id="company-form">
          <div class="form-grid">
            <div class="form-group full">
              <label class="form-label">Logotipo de la Empresa (se estampa en Cotizaciones, Certificados, Croquis y Auditoría)</label>
              <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 14px;border:1px dashed var(--border-strong);border-radius:var(--radius-sm);background:var(--surface-alt);">
                <div id="company-logo-preview" style="min-width:120px;min-height:56px;max-width:190px;background:#ffffff;border:1px solid var(--border);border-radius:8px;padding:6px 10px;display:grid;place-items:center;">
                  ${tenant.company.logoDataUrl
                    ? `<img src="${tenant.company.logoDataUrl}" alt="Logo empresa" style="max-height:52px;max-width:160px;object-fit:contain;display:block;">`
                    : `<span class="text-xs text-muted">Sin logotipo</span>`}
                </div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                      ${icon('image', 14)} ${tenant.company.logoDataUrl ? 'Cambiar Logotipo' : 'Subir Logotipo (PNG / JPG)'}
                      <input type="file" id="company-logo-input" accept="image/*" style="display:none;">
                    </label>
                    ${tenant.company.logoDataUrl ? `<button type="button" class="btn btn-sm btn-danger" id="company-logo-clear">${icon('trash', 13)} Quitar</button>` : ''}
                  </div>
                  <span class="text-xs text-muted">Recomendado: PNG con fondo transparente o JPG horizontal.</span>
                </div>
              </div>
            </div>
            <div class="form-group full">
              <label class="form-label">Razón Social *</label>
              <input class="input" name="name" required value="${escapeHtml(tenant.company.name)}">
            </div>
            <div class="form-group">
              <label class="form-label">Identificación Fiscal (${escapeHtml(region.taxIdLabel)}) *</label>
              <input class="input mono" name="taxId" required value="${escapeHtml(tenant.company.taxId)}">
            </div>
            <div class="form-group">
              <label class="form-label">${escapeHtml(region.licenseLabel)} *</label>
              <input class="input mono" name="sanitaryLicense" required value="${escapeHtml(tenant.company.sanitaryLicense)}">
            </div>
            <div class="form-group">
              <label class="form-label">Teléfono de Contacto (+${escapeHtml(region.phonePrefix)})</label>
              <input class="input" name="phone" value="${escapeHtml(tenant.company.phone || '')}" placeholder="Ej. 55 4120 8890">
            </div>
            <div class="form-group">
              <label class="form-label">Correo Electrónico de la Empresa</label>
              <input type="email" class="input" name="email" value="${escapeHtml(tenant.company.email || '')}" placeholder="ventas@tuempresa.com">
            </div>
            <div class="form-group">
              <label class="form-label">Sitio Web (opcional)</label>
              <input class="input" name="website" value="${escapeHtml(tenant.company.website || '')}" placeholder="www.tuempresa.com">
            </div>
            <div class="form-group">
              <label class="form-label">Responsable Técnico / Sanitario *</label>
              <input class="input" name="sanitaryOfficer" required value="${escapeHtml(tenant.company.sanitaryOfficer)}">
            </div>
            <div class="form-group">
              <label class="form-label">Cédula / Matrícula Profesional</label>
              <input class="input mono" name="sanitaryOfficerId" value="${escapeHtml(tenant.company.sanitaryOfficerId)}">
            </div>
            <div class="form-group full">
              <label class="form-label">Domicilio de la Empresa</label>
              <input class="input" name="address" value="${escapeHtml(tenant.company.address)}">
            </div>
            <div class="form-group full">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <label class="form-label" style="margin:0;">Firma Digital del Responsable Sanitario (puedes subir imagen PNG/JPG o dibujarla)</label>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <label class="btn btn-sm" style="cursor:pointer;">
                    ${icon('image', 13)} Subir Imagen de Firma
                    <input type="file" id="officer-sig-file-input" accept="image/*" style="display:none;">
                  </label>
                  <button type="button" class="btn btn-sm" id="clear-officer-sig">Limpiar</button>
                </div>
              </div>
              <div class="sig-box">
                <canvas id="officer-sig-canvas" class="sig-canvas"></canvas>
              </div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary">${icon('check', 15)} Guardar Datos de Empresa</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Firmas Digitales de Técnicos</h3>
            <p class="text-xs text-muted">Sube una imagen (PNG/JPG) o dibuja la firma de cada técnico; se precargará automáticamente en sus Reportes y Certificados.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Técnico</th><th>Zona</th><th>Firma Registrada</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              ${tenant.technicians.filter((t) => t.status === 'Activo').map((t) => `
                <tr>
                  <td class="fw-600">${escapeHtml(t.name)}</td>
                  <td class="text-xs text-secondary">${escapeHtml(t.zone)}</td>
                  <td>
                    ${t.signatureDataUrl
                      ? `<img src="${t.signatureDataUrl}" alt="Firma ${escapeHtml(t.name)}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;background:#ffffff;border:1px solid var(--border);border-radius:6px;padding:3px 6px;">`
                      : '<span class="text-xs text-muted">Sin firma cargada</span>'}
                  </td>
                  <td>
                    <div class="table-actions">
                      <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                        ${icon('image', 13)} Subir Imagen
                        <input type="file" data-upload-tech-sig="${t.id}" accept="image/*" style="display:none;">
                      </label>
                      <button type="button" class="btn btn-sm" data-tech-sig="${t.id}">${icon('edit', 13)} Dibujar</button>
                      ${t.signatureDataUrl ? `<button type="button" class="btn btn-sm btn-danger" data-clear-tech-sig="${t.id}" title="Quitar firma">${icon('trash', 13)}</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}
  `;

  container.querySelectorAll('[data-st-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.stTab;
      renderTeamSettings(container, { navigate });
    });
  });

  container.querySelector('#add-tech-btn')?.addEventListener('click', () => {
    openNewTechnicianModal(() => renderTeamSettings(container, { navigate }));
  });

  container.querySelector('#add-admin-btn')?.addEventListener('click', () => {
    openNewAdminModal(() => renderTeamSettings(container, { navigate }));
  });

  container.querySelectorAll('[data-toggle-admin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.toggleAdministratorStatus(btn.dataset.toggleAdmin);
      if (!res.ok && res.reason === 'ADMIN_LIMIT_REACHED') {
        showToast('Límite de 2 administradores activos alcanzado.', 'warn');
        return;
      }
      showToast(`Administrador marcado como ${res.status}.`, 'ok');
      renderTeamSettings(container, { navigate });
    });
  });

  container.querySelector('#upgrade-seat-direct-btn')?.addEventListener('click', () => {
    openUpgradeSeatModal(quota, () => renderTeamSettings(container, { navigate }));
  });

  container.querySelectorAll('[data-tech-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tech = tenant.technicians.find((t) => t.id === btn.dataset.techEdit);
      if (tech) openEditTechnicianModal(tech, () => renderTeamSettings(container, { navigate }));
    });
  });

  container.querySelectorAll('[data-toggle-tech]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tech = tenant.technicians.find((t) => t.id === btn.dataset.toggleTech);
      if (!tech) return;
      const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
      const nextStatus = tech.status === 'Activo' ? 'Inactivo' : 'Activo';

      if (isCloudAdmin) {
        btn.disabled = true;
        const up = await upsertCloudTechnician({
          id: tech.id,
          name: tech.name,
          phone: tech.phone || '',
          email: tech.email || '',
          zone: tech.zone || 'General',
          licenseCode: tech.licenseCode || '',
          status: nextStatus
        });
        if (!up.ok) {
          btn.disabled = false;
          if (/SEAT_LIMIT_REACHED/i.test(up.error || '')) {
            openUpgradeSeatModal(quota, () => renderTeamSettings(container, { navigate }));
            return;
          }
          showToast(up.error || 'No se pudo cambiar el estatus en la nube.', 'danger');
          return;
        }
      }

      const res = store.toggleTechnicianStatus(btn.dataset.toggleTech);
      if (!res.ok && res.reason === 'SEAT_LIMIT_REACHED') {
        openUpgradeSeatModal(res.quota, () => renderTeamSettings(container, { navigate }));
        return;
      }
      showToast(`Técnico marcado como ${res.status}.`, 'ok');
      renderTeamSettings(container, { navigate });
    });
  });

  container.querySelectorAll('[data-del-tech]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('¿Eliminar permanentemente a este técnico dado de baja?')) return;
      const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
      if (isCloudAdmin) {
        btn.disabled = true;
        const del = await deleteCloudTechnician(btn.dataset.delTech);
        if (!del.ok) {
          btn.disabled = false;
          showToast(del.error || 'No se pudo eliminar el técnico de la nube.', 'danger');
          return;
        }
      }
      store.deleteTechnician(btn.dataset.delTech);
      showToast('Técnico eliminado.', 'info');
      renderTeamSettings(container, { navigate });
    });
  });

  container.querySelector('#region-country-select')?.addEventListener('change', (e) => {
    store.setCountry(e.target.value);
    const nextReg = store.getRegion();
    showToast(`País actualizado a ${nextReg.name} (${nextReg.currencyCode} · ${nextReg.taxName} ${nextReg.taxRate}%).`, 'ok');
    navigate('teamSettings');
  });

  container.querySelector('#region-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    store.updateCompanyConfig({
      customTaxRate: Number(fd.get('customTaxRate')),
      customAuthority: String(fd.get('customAuthority')).trim(),
      customRegistryLabel: String(fd.get('customRegistryLabel')).trim(),
      customLatamLegend: String(fd.get('customLatamLegend')).trim()
    });
    showToast('Configuración regional guardada.', 'ok');
    navigate('teamSettings');
  });

  container.querySelector('#company-tenant-switch')?.addEventListener('change', (e) => {
    store.switchTenant(e.target.value);
    showToast(`Espacio cambiado a ${store.getActiveTenant().company.name}.`, 'info');
    navigate('teamSettings');
  });

  container.querySelectorAll('[data-tech-sig]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tech = tenant.technicians.find((t) => t.id === btn.dataset.techSig);
      if (tech) openTechSignatureModal(tech, () => renderTeamSettings(container, { navigate }));
    });
  });

  container.querySelectorAll('[data-upload-tech-sig]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const techId = inp.dataset.uploadTechSig;
      try {
        const sigUrl = await compressLogoFile(file, 420, 160);
        store.updateTechnicianSignature(techId, sigUrl);
        showToast('Firma del técnico cargada correctamente.', 'ok');
        renderTeamSettings(container, { navigate });
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la firma.', 'danger');
      }
    });
  });

  container.querySelectorAll('[data-clear-tech-sig]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.updateTechnicianSignature(btn.dataset.clearTechSig, '');
      showToast('Firma del técnico eliminada.', 'info');
      renderTeamSettings(container, { navigate });
    });
  });

  let officerSigData = tenant.company.sanitaryOfficerSignature || '';
  const officerCanvas = container.querySelector('#officer-sig-canvas');
  let officerPad = null;
  if (officerCanvas) {
    officerPad = createSignaturePad(officerCanvas, {
      initialDataUrl: officerSigData,
      onChange: (url) => { officerSigData = url; }
    });
    container.querySelector('#clear-officer-sig')?.addEventListener('click', () => {
      officerSigData = '';
      officerPad?.clear();
    });
    container.querySelector('#officer-sig-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        officerSigData = await compressLogoFile(file, 420, 160);
        officerPad?.setImage(officerSigData);
        store.updateCompanyConfig({ sanitaryOfficerSignature: officerSigData });
        showToast('Firma del Responsable Sanitario cargada y guardada.', 'ok');
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la firma.', 'danger');
      }
    });
  }

  function readCompanyFormDraft() {
    const form = container.querySelector('#company-form');
    if (!form) return {};
    const fd = new FormData(form);
    const patch = { sanitaryOfficerSignature: officerSigData };
    const fields = ['name', 'taxId', 'sanitaryLicense', 'phone', 'email', 'website', 'sanitaryOfficer', 'sanitaryOfficerId', 'address'];
    for (const key of fields) {
      const val = fd.get(key);
      if (val !== null) patch[key] = String(val).trim();
    }
    return patch;
  }

  container.querySelector('#company-logo-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const logoDataUrl = await compressLogoFile(file, 420, 160);
      store.updateCompanyConfig({ ...readCompanyFormDraft(), logoDataUrl });
      showToast('Logotipo cargado. Ya se estampará en Cotizaciones, Certificados y Croquis.', 'ok');
      renderTeamSettings(container, { navigate });
    } catch (err) {
      showToast(err.message || 'No se pudo cargar el logotipo.', 'danger');
    }
  });

  container.querySelector('#company-logo-clear')?.addEventListener('click', () => {
    store.updateCompanyConfig({ ...readCompanyFormDraft(), logoDataUrl: '' });
    showToast('Logotipo eliminado.', 'info');
    renderTeamSettings(container, { navigate });
  });

  container.querySelector('#company-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.reportValidity()) return;
    const patch = readCompanyFormDraft();
    if (!patch.name) {
      showToast('Escribe la Razón Social de la empresa.', 'warn');
      return;
    }
    store.updateCompanyConfig(patch);
    showToast(`Datos actualizados: ${patch.name}`, 'ok');
    navigate('teamSettings');
  });
}
