import { closeModal, openModal, showToast } from '../components/modal.js';
import { createSignaturePad } from '../components/signaturePad.js';
import { icon } from '../icons.js';
import { LATAM_COUNTRIES, REGION_GROUPS } from '../regions.js';
import { ALL_ADMIN_MODULES, ADMIN_PERMISSION_PRESETS, PLAN_TIERS, normalizeAdminPermissions, store } from '../store.js';
import {
  createCloudAdminInvite,
  deleteCloudTechnician,
  fetchCloudTenantAdmins,
  revokeCloudAdminInvite,
  updateCloudTenantAdmin,
  upsertCloudTechnician
} from '../supabaseClient.js';
import { buildWhatsAppUrl, compressLogoFile, escapeHtml, sanitizeImageSrc } from '../utils.js';

let activeTab = 'technicians';
let showInlineTechForm = false;

function openUpgradeSeatModal(quota, _onUpgraded, limitKind = 'tech') {
  const tier = store.getPlanTierInfo();
  const supportWa = String(store.getPlatformSettings()?.support_whatsapp || '522297721891').replace(/\D/g, '') || '522297721891';
  const tenantName = store.getActiveTenant()?.company?.name || 'Mi empresa';
  const waMsg = limitKind === 'admin'
    ? `Hola, en ${tenantName} alcanzamos el límite de administradores de nuestro plan ${tier.label}. Queremos subir de categoría.`
    : `Hola, en ${tenantName} alcanzamos el tope de ${quota.totalSeats} técnicos de nuestro plan ${tier.label}. Queremos subir de categoría.`;

  openModal({
    title: limitKind === 'admin' ? 'Límite de Administradores Alcanzado' : 'Tope de Técnicos del Plan Alcanzado',
    size: 'md',
    bodyHtml: `
      <div style="text-align:center;margin-bottom:12px;">
        <span class="badge badge-warn">${icon('lock', 13)} Plan actual: ${escapeHtml(tier.label)} (${tier.maxAdmins} admins · ${tier.maxTechnicians} técnicos · ${escapeHtml(tier.priceLabel || '')})</span>
      </div>
      <p class="text-sm text-secondary" style="margin-bottom:12px;">
        ${limitKind === 'admin'
          ? `Ya alcanzaste el límite de administradores de tu categoría <strong>${escapeHtml(tier.label)}</strong>. Para agregar más administradores, sube de plan:`
          : `Tu empresa ya cuenta con <strong>${quota.activeCount} de ${quota.totalSeats}</strong> técnicos activos permitidos en <strong>${escapeHtml(tier.label)}</strong>. Los técnicos <em>Inactivos</em> no consumen cupo.`}
      </p>
      <div class="plan-tier-grid">
        ${Object.values(PLAN_TIERS).map((p) => `
          <div class="card" style="padding:12px;margin-bottom:0;${p.id === tier.id ? 'border-color:var(--primary);background:var(--primary-soft);' : 'background:var(--surface-alt);'}">
            <div class="fw-700 text-sm">${escapeHtml(p.label)} ${p.id === tier.id ? '<span class="badge badge-primary" style="font-size:10px;">Actual</span>' : ''}</div>
            <div class="fw-700" style="font-size:16px;color:var(--primary);margin-top:4px;">${escapeHtml(p.priceLabel || '')}</div>
            <div class="text-xs text-secondary" style="margin-top:6px;">&bull; Hasta <strong>${p.maxAdmins} administradores</strong></div>
            <div class="text-xs text-secondary">&bull; Tope de <strong>${p.maxTechnicians} técnicos</strong></div>
          </div>
        `).join('')}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cerrar</button>
      <a class="btn btn-whatsapp" href="https://wa.me/${supportWa}?text=${encodeURIComponent(waMsg)}" target="_blank" rel="noopener">${icon('message-circle', 15)} Solicitar cambio de plan</a>
    `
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
  let newTechPad = null;

  openModal({
    title: `Nuevo Técnico de Campo (${quota.activeCount + 1} de ${quota.totalSeats})`,
    size: 'md',
    bodyHtml: `
      <form id="tech-form">
        <div class="form-grid">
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
          <div class="form-group full">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <label class="form-label" style="margin:0;">Firma Digital del Técnico * (dibuja o sube imagen PNG/JPG)</label>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <label class="btn btn-sm" style="cursor:pointer;">
                  ${icon('image', 13)} Subir Imagen
                  <input type="file" id="new-tech-sig-input" accept="image/*" style="display:none;">
                </label>
                <button type="button" class="btn btn-sm" id="new-tech-sig-clear">Limpiar</button>
              </div>
            </div>
            <div class="sig-box" id="new-tech-sig-box">
              <canvas id="new-tech-sig-canvas" class="sig-canvas"></canvas>
            </div>
            <span class="text-xs text-muted" id="new-tech-sig-status" style="display:block;margin-top:4px;">Quedará registrada para sus múltiples servicios, reportes y certificados. Al darlo de baja, se retirará de la lista activa.</span>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-tech-btn">Guardar Técnico</button>
    `,
    onMount(modalEl) {
      const sigBox = modalEl.querySelector('#new-tech-sig-box');
      const sigStatus = modalEl.querySelector('#new-tech-sig-status');
      const sigCanvas = modalEl.querySelector('#new-tech-sig-canvas');

      newTechPad = createSignaturePad(sigCanvas, {
        initialDataUrl: '',
        onChange: (url) => {
          newTechSig = url;
          if (url && sigBox) sigBox.style.borderColor = '';
        }
      });

      modalEl.querySelector('#new-tech-sig-clear')?.addEventListener('click', () => {
        newTechSig = '';
        newTechPad?.clear();
        if (sigStatus) sigStatus.textContent = 'Firma limpia. Dibuja o sube una imagen PNG/JPG antes de guardar.';
      });

      modalEl.querySelector('#new-tech-sig-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          newTechSig = await compressLogoFile(file, 420, 160);
          newTechPad?.setImage(newTechSig);
          if (sigBox) sigBox.style.borderColor = '';
          if (sigStatus) sigStatus.textContent = `Firma cargada (${file.name}).`;
        } catch (err) {
          showToast(err.message || 'No se pudo leer la firma.', 'danger');
        }
      });

      modalEl.querySelector('#save-tech-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#tech-form');
        if (!form.reportValidity()) return;
        if (!newTechSig) {
          if (sigBox) {
            sigBox.style.borderColor = 'var(--danger)';
            sigBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          showToast('Dibuja o sube la firma digital del técnico para registrarlo.', 'warn', 4500);
          return;
        }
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

function buildInviteUrl(token) {
  const base = `${window.location.origin}${window.location.pathname.replace(/\/index\.html$/i, '/')}`;
  return `${base.endsWith('/') ? base : `${base}/`}#invite=${encodeURIComponent(token)}`;
}

function summarizeAdminPerms(rawPerms, isPrimary = false) {
  if (isPrimary) return 'Titular · Acceso total + gestión de admins';
  const p = normalizeAdminPermissions(rawPerms);
  if (p.fullAccess) return 'Acceso total operativo';
  const mods = p.modules.length;
  const extras = [];
  if (!p.actions.deleteRecords) extras.push('sin eliminar');
  if (!p.actions.manageTechnicians) extras.push('sin editar técnicos');
  return `${mods} módulo${mods === 1 ? '' : 's'}${extras.length ? ` (${extras.join(', ')})` : ''}`;
}

function openInviteLinkModal(invite) {
  const url = buildInviteUrl(invite.token);
  const companyName = store.getActiveTenant()?.company?.name || 'nuestra empresa';
  const waText = `Hola ${invite.name}, te invité como ${invite.roleTitle || 'Administrador'} de ${companyName} en Plaggo MIP. Abre este enlace para crear tu contraseña y entrar:\n${url}`;

  openModal({
    title: 'Invitación de Administrador Lista',
    size: 'md',
    bodyHtml: `
      <div class="alert alert-info" style="margin-bottom:12px;">
        <span class="text-xs">Comparte este enlace privado con <strong>${escapeHtml(invite.name)}</strong> (${escapeHtml(invite.email)}). Al abrirlo creará su contraseña y entrará con los permisos que elegiste.</span>
      </div>
      <div class="form-group">
        <label class="form-label">Enlace de invitación</label>
        <input class="input mono" id="admin-invite-url-inp" readonly value="${escapeHtml(url)}">
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="copy-admin-invite-btn">${icon('copy', 14)} Copiar Enlace</button>
      <a class="btn btn-whatsapp" href="https://wa.me/?text=${encodeURIComponent(waText)}" target="_blank" rel="noopener">${icon('message-circle', 14)} Enviar por WhatsApp</a>
      <button type="button" class="btn btn-primary" data-modal-close>Listo</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#copy-admin-invite-btn')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url);
          showToast('Enlace de invitación copiado.', 'ok');
        } catch (_) {
          modalEl.querySelector('#admin-invite-url-inp')?.select();
          document.execCommand('copy');
          showToast('Enlace copiado.', 'ok');
        }
      });
    }
  });
}

function openAdminPermissionsModal({ existingAdmin = null, onSaved }) {
  const isEdit = Boolean(existingAdmin);
  const adminQuota = store.getAdminQuota();
  const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);

  if (!isEdit && adminQuota.atLimit) {
    openUpgradeSeatModal(store.getTechQuota(), null, 'admin');
    return;
  }

  const initialPerms = normalizeAdminPermissions(existingAdmin?.permissions || { fullAccess: true });

  openModal({
    title: isEdit
      ? `Permisos de ${existingAdmin.name}`
      : `Invitar Administrador (${adminQuota.unlimited ? `${adminQuota.usedCount + 1} · Ilimitados` : `${adminQuota.usedCount + 1} de ${adminQuota.includedSeats}`})`,
    size: 'md',
    bodyHtml: `
      <form id="admin-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Nombre Completo *</label>
            <input class="input" name="name" required ${isEdit ? 'disabled' : ''} value="${escapeHtml(existingAdmin?.name || '')}" placeholder="Ej. Ing. Carlos Mendoza">
          </div>
          <div class="form-group">
            <label class="form-label">Correo Electrónico *</label>
            <input type="email" class="input" name="email" required ${isEdit ? 'disabled' : ''} value="${escapeHtml(existingAdmin?.email || '')}" placeholder="operaciones@empresa.com">
          </div>
          <div class="form-group full">
            <label class="form-label">Cargo / Etiqueta</label>
            <input class="input" name="roleTitle" value="${escapeHtml(existingAdmin?.roleTitle || 'Administrador Operativo')}" placeholder="Ej. Gerente de Operaciones, Calidad, Cobranza...">
          </div>
        </div>

        <div class="card" style="padding:12px;background:var(--surface-alt);margin-bottom:10px;">
          <div class="fw-700 text-sm" style="margin-bottom:8px;">Nivel de acceso y permisos</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
            <button type="button" class="btn btn-sm ${initialPerms.fullAccess ? 'btn-primary' : ''}" data-perm-preset="full">Acceso total</button>
            <button type="button" class="btn btn-sm" data-perm-preset="operations">Operaciones y Calidad</button>
            <button type="button" class="btn btn-sm" data-perm-preset="commercial">Comercial y Cobranza</button>
          </div>

          <label class="checkbox-chip" style="margin-bottom:10px;width:fit-content;">
            <input type="checkbox" id="perm-full-access" ${initialPerms.fullAccess ? 'checked' : ''}>
            <span class="fw-600">Acceso total operativo (todos los módulos y acciones)</span>
          </label>

          <div id="perm-custom-box" style="${initialPerms.fullAccess ? 'opacity:0.55;pointer-events:none;' : ''}">
            <div class="text-xs fw-700 text-muted" style="margin-bottom:6px;text-transform:uppercase;">Módulos visibles en su barra lateral</div>
            <div class="checkbox-grid" style="margin-bottom:12px;">
              ${ALL_ADMIN_MODULES.map((m) => `
                <label class="checkbox-chip">
                  <input type="checkbox" data-perm-mod="${m.id}" ${initialPerms.modules.includes(m.id) ? 'checked' : ''}>
                  <span>${escapeHtml(m.label)}</span>
                </label>
              `).join('')}
            </div>

            <div class="text-xs fw-700 text-muted" style="margin-bottom:6px;text-transform:uppercase;">Acciones permitidas</div>
            <div class="checkbox-grid">
              <label class="checkbox-chip">
                <input type="checkbox" data-perm-act="manageTechnicians" ${initialPerms.actions.manageTechnicians ? 'checked' : ''}>
                <span>Gestionar técnicos</span>
              </label>
              <label class="checkbox-chip">
                <input type="checkbox" data-perm-act="deleteRecords" ${initialPerms.actions.deleteRecords ? 'checked' : ''}>
                <span>Eliminar registros</span>
              </label>
              <label class="checkbox-chip">
                <input type="checkbox" data-perm-act="manageBilling" ${initialPerms.actions.manageBilling ? 'checked' : ''}>
                <span>Facturación y cobranza</span>
              </label>
            </div>
          </div>
          <div class="text-xs text-muted" style="margin-top:8px;">
            Solo el <strong>Administrador Principal</strong> puede dar de alta, editar permisos o dar de baja a otros administradores.
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-admin-btn">${icon('check', 14)} ${isEdit ? 'Guardar Permisos' : (isCloudAdmin ? 'Generar Invitación' : 'Guardar Administrador')}</button>
    `,
    onMount(modalEl) {
      const fullChk = modalEl.querySelector('#perm-full-access');
      const customBox = modalEl.querySelector('#perm-custom-box');

      const syncCustomBox = () => {
        if (!customBox || !fullChk) return;
        customBox.style.opacity = fullChk.checked ? '0.55' : '1';
        customBox.style.pointerEvents = fullChk.checked ? 'none' : 'auto';
      };

      const applyPreset = (presetKey) => {
        const preset = ADMIN_PERMISSION_PRESETS[presetKey]?.permissions;
        if (!preset) return;
        if (fullChk) fullChk.checked = Boolean(preset.fullAccess);
        modalEl.querySelectorAll('[data-perm-mod]').forEach((cb) => {
          cb.checked = preset.modules.includes(cb.dataset.permMod);
        });
        modalEl.querySelectorAll('[data-perm-act]').forEach((cb) => {
          cb.checked = preset.actions?.[cb.dataset.permAct] !== false;
        });
        syncCustomBox();
      };

      fullChk?.addEventListener('change', syncCustomBox);
      modalEl.querySelectorAll('[data-perm-preset]').forEach((btn) => {
        btn.addEventListener('click', () => applyPreset(btn.dataset.permPreset));
      });

      const readPermissions = () => {
        if (fullChk?.checked) {
          return normalizeAdminPermissions({ fullAccess: true });
        }
        const modules = Array.from(modalEl.querySelectorAll('[data-perm-mod]'))
          .filter((cb) => cb.checked)
          .map((cb) => cb.dataset.permMod);
        const actions = {};
        modalEl.querySelectorAll('[data-perm-act]').forEach((cb) => {
          actions[cb.dataset.permAct] = Boolean(cb.checked);
        });
        return normalizeAdminPermissions({
          fullAccess: false,
          modules: modules.length ? modules : ['dashboard'],
          actions
        });
      };

      modalEl.querySelector('#save-admin-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#admin-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const roleTitle = String(fd.get('roleTitle') || 'Administrador Operativo').trim();
        const permissions = readPermissions();
        const btn = e.currentTarget;

        if (isCloudAdmin) {
          btn.disabled = true;
          btn.textContent = isEdit ? 'Guardando...' : 'Creando invitación...';
          if (isEdit) {
            const up = await updateCloudTenantAdmin({
              profileId: existingAdmin.id,
              roleTitle,
              permissions
            });
            if (!up.ok) {
              btn.disabled = false;
              btn.innerHTML = `${icon('check', 14)} Guardar Permisos`;
              showToast(up.error || 'No se pudieron actualizar los permisos.', 'danger');
              return;
            }
            const refreshed = await fetchCloudTenantAdmins();
            if (refreshed?.ok) {
              const t = store.getActiveTenant();
              t.administrators = refreshed.admins.map((a) => ({ ...a, permissions: normalizeAdminPermissions(a.permissions) }));
              t.adminInvites = refreshed.invites || [];
              store.persist();
            }
            closeModal();
            showToast(`Permisos de ${existingAdmin.name} actualizados.`, 'ok');
            onSaved();
            return;
          }

          const invRes = await createCloudAdminInvite({
            fullName: String(fd.get('name')).trim(),
            email: String(fd.get('email')).trim(),
            roleTitle,
            permissions
          });
          if (!invRes.ok) {
            btn.disabled = false;
            btn.innerHTML = `${icon('check', 14)} Generar Invitación`;
            if (invRes.reason === 'ADMIN_LIMIT_REACHED') {
              closeModal();
              openUpgradeSeatModal(store.getTechQuota(), null, 'admin');
              return;
            }
            showToast(invRes.error || 'No se pudo generar la invitación.', 'danger');
            return;
          }
          const refreshed = await fetchCloudTenantAdmins();
          if (refreshed?.ok) {
            const t = store.getActiveTenant();
            t.administrators = refreshed.admins.map((a) => ({ ...a, permissions: normalizeAdminPermissions(a.permissions) }));
            t.adminInvites = refreshed.invites || [];
            store.persist();
          }
          closeModal();
          onSaved();
          openInviteLinkModal(invRes.invite);
          return;
        }

        // Modo demo local
        if (isEdit) {
          Object.assign(existingAdmin, { roleTitle, permissions });
          store.persist();
          closeModal();
          showToast(`Permisos de ${existingAdmin.name} actualizados.`, 'ok');
          onSaved();
          return;
        }
        const res = store.saveAdministrator({
          name: String(fd.get('name')).trim(),
          email: String(fd.get('email')).trim(),
          password: 'admin123',
          roleTitle,
          permissions,
          isPrimary: false,
          status: 'Activo'
        });
        if (!res.ok) {
          closeModal();
          openUpgradeSeatModal(store.getTechQuota(), null, 'admin');
          return;
        }
        closeModal();
        showToast('Administrador registrado en modo local.', 'ok');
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
  const planTier = store.getPlanTierInfo();
  const isPrimaryAdmin = store.isPrimaryAdmin();
  const canManageTechs = store.canPerformAction('manageTechnicians');
  const pendingInvites = (tenant.adminInvites || []).filter((i) => i.status === 'pending');
  const pct = Math.min(100, Math.round((quota.activeCount / Math.max(1, quota.totalSeats)) * 100));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Empresa, País LATAM y Equipo</h2>
        <p class="text-muted text-sm">Plan activo: <strong>${escapeHtml(planTier.label)}</strong> · ${adminQuota.unlimited ? 'Administradores ilimitados' : `Hasta ${adminQuota.includedSeats} administradores`} · Tope de ${quota.totalSeats} técnicos.</p>
      </div>
      <div class="page-header-actions">
        ${canManageTechs ? `<button type="button" class="btn btn-primary" id="add-tech-btn">${icon('user-plus', 15)} Nuevo Técnico</button>` : ''}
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
              <div class="fw-700">Plan ${escapeHtml(planTier.label)} &bull; Técnicos activos: ${quota.activeCount} de ${quota.totalSeats} &bull; Administradores: ${adminQuota.activeCount} de ${adminQuota.unlimited ? 'Ilimitados' : adminQuota.includedSeats}</div>
              <div class="text-xs text-secondary">
                Tope máximo de ${quota.totalSeats} técnico${quota.totalSeats === 1 ? '' : 's'} activo${quota.totalSeats === 1 ? '' : 's'} y ${adminQuota.unlimited ? 'administradores ilimitados' : `${adminQuota.includedSeats} administradores`}. Los usuarios inactivos no consumen cupo.
              </div>
            </div>
            <div>
              ${quota.atLimit
                ? `<button type="button" class="btn btn-sm btn-primary" id="upgrade-seat-direct-btn">${icon('crown', 14)} Subir de categoría</button>`
                : `<span class="badge badge-ok">${quota.totalSeats - quota.activeCount} lugar(es) disponible(s)</span>`}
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
                    ${sanitizeImageSrc(t.signatureDataUrl)
                      ? `<img src="${sanitizeImageSrc(t.signatureDataUrl)}" alt="Firma ${escapeHtml(t.name)}" style="max-height:28px;max-width:92px;object-fit:contain;display:block;background:#fff;border:1px solid var(--border);border-radius:4px;padding:2px 4px;">`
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
            <h3 class="card-title">Administradores (${adminQuota.activeCount} de ${adminQuota.unlimited ? 'Ilimitados' : adminQuota.includedSeats})</h3>
            <p class="text-xs text-muted">
              ${isPrimaryAdmin
                ? 'Como Administrador Principal puedes invitar nuevos administradores y elegir qué módulos y acciones puede usar cada uno.'
                : 'Solo el Administrador Principal de la empresa puede dar de alta, editar permisos o dar de baja administradores.'}
            </p>
          </div>
          ${isPrimaryAdmin ? `<button type="button" class="btn btn-sm btn-primary" id="add-admin-btn">${icon('user-plus', 14)} Invitar Administrador</button>` : '<span class="badge">Solo lectura</span>'}
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Nombre</th><th>Correo</th><th>Cargo</th><th>Permisos</th><th>Estatus</th><th>Acción</th></tr></thead>
            <tbody>
              ${(tenant.administrators || []).map((a) => `
                <tr>
                  <td>
                    <div class="fw-600">${escapeHtml(a.name)}</div>
                    ${a.isPrimary ? '<span class="badge badge-primary" style="font-size:10px;margin-top:2px;">Principal</span>' : ''}
                  </td>
                  <td class="text-xs">${escapeHtml(a.email || '—')}</td>
                  <td>${escapeHtml(a.roleTitle || 'Administrador')}</td>
                  <td class="text-xs text-secondary">${escapeHtml(summarizeAdminPerms(a.permissions, a.isPrimary))}</td>
                  <td><span class="badge ${a.status === 'Activo' ? 'badge-ok' : ''}">${escapeHtml(a.status)}</span></td>
                  <td>
                    ${isPrimaryAdmin && !a.isPrimary ? `
                      <div class="table-actions">
                        <button type="button" class="btn btn-sm btn-primary" data-edit-admin="${a.id}">${icon('sliders', 13)} Permisos</button>
                        <button type="button" class="btn btn-sm" data-toggle-admin="${a.id}">${a.status === 'Activo' ? 'Suspender' : 'Reactivar'}</button>
                      </div>
                    ` : '<span class="text-xs text-muted">Titular</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        ${isPrimaryAdmin && pendingInvites.length > 0 ? `
          <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
            <div class="text-xs fw-700 text-muted" style="margin-bottom:8px;text-transform:uppercase;">Invitaciones pendientes (${pendingInvites.length})</div>
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Invitado</th><th>Correo</th><th>Permisos</th><th>Acción</th></tr></thead>
                <tbody>
                  ${pendingInvites.map((inv) => `
                    <tr>
                      <td class="fw-600">${escapeHtml(inv.name)} <div class="text-xs text-muted">${escapeHtml(inv.roleTitle || 'Administrador')}</div></td>
                      <td class="text-xs">${escapeHtml(inv.email)}</td>
                      <td class="text-xs text-secondary">${escapeHtml(summarizeAdminPerms(inv.permissions, false))}</td>
                      <td>
                        <div class="table-actions">
                          <button type="button" class="btn btn-sm btn-primary" data-show-invite="${inv.id}">${icon('link', 13)} Ver enlace</button>
                          <button type="button" class="btn btn-sm btn-danger" data-revoke-invite="${inv.id}" title="Revocar invitación">${icon('trash', 13)}</button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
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
          <div>
            <h3 class="card-title">1. Datos Generales de la Empresa</h3>
            <p class="text-xs text-muted">Todos los campos con <strong>*</strong> son obligatorios para guardar. Solo <strong>Logotipo</strong> y <strong>Sitio Web</strong> son opcionales.</p>
          </div>
          ${state.tenants.length > 1 ? `
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="text-xs text-muted">Cambiar empresa demo:</span>
              <select class="region-select-pill" id="company-tenant-switch">
                ${state.tenants.map((t) => `<option value="${t.id}" ${t.id === tenant.id ? 'selected' : ''}>${escapeHtml(t.company.name)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
        </div>

        <form id="company-form">
          <div class="form-grid">
            <div class="form-group full">
              <label class="form-label">Logotipo de la Empresa (opcional — se estampa en Cotizaciones, Certificados, Croquis y Auditoría)</label>
              <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:12px 14px;border:1px dashed var(--border-strong);border-radius:var(--radius-sm);background:var(--surface-alt);">
                <div id="company-logo-preview" style="min-width:120px;min-height:56px;max-width:190px;background:#ffffff;border:1px solid var(--border);border-radius:8px;padding:6px 10px;display:grid;place-items:center;">
                  ${sanitizeImageSrc(tenant.company.logoDataUrl)
                    ? `<img src="${sanitizeImageSrc(tenant.company.logoDataUrl)}" alt="Logo empresa" style="max-height:52px;max-width:160px;object-fit:contain;display:block;">`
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
              <label class="form-label">Teléfono de Contacto (+${escapeHtml(region.phonePrefix)}) *</label>
              <input class="input" name="phone" required value="${escapeHtml(tenant.company.phone || '')}" placeholder="Ej. 55 4120 8890">
            </div>
            <div class="form-group">
              <label class="form-label">Correo Electrónico de la Empresa *</label>
              <input type="email" class="input" name="email" required value="${escapeHtml(tenant.company.email || '')}" placeholder="ventas@tuempresa.com">
            </div>
            <div class="form-group">
              <label class="form-label">Sitio Web (opcional)</label>
              <input class="input" name="website" value="${escapeHtml(tenant.company.website || '')}" placeholder="www.tuempresa.com">
            </div>
            <div class="form-group full">
              <label class="form-label">Domicilio de la Empresa *</label>
              <input class="input" name="address" required value="${escapeHtml(tenant.company.address)}">
            </div>
          </div>
          <button type="submit" class="btn btn-primary">${icon('check', 15)} Guardar Datos de Empresa</button>
        </form>
      </div>

      ${(() => {
        const officerComplete = Boolean(
          String(tenant.company.sanitaryOfficer || '').trim() &&
          String(tenant.company.sanitaryOfficerId || '').trim() &&
          String(tenant.company.sanitaryOfficerSignature || '').trim()
        );
        return `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">2. Responsable Técnico / Sanitario</h3>
                <p class="text-xs text-muted">Estos 3 datos son obligatorios y se estampan automáticamente en tus Órdenes de Trabajo y Certificados NOM-256 / LATAM.</p>
              </div>
              <span class="badge ${officerComplete ? 'badge-ok' : 'badge-warn'}">${officerComplete ? 'Completo' : 'Pendiente'}</span>
            </div>

            <form id="sanitary-officer-form">
              <div class="form-grid">
                <div class="form-group">
                  <label class="form-label">Nombre Completo del Responsable Sanitario *</label>
                  <input class="input" name="sanitaryOfficer" required value="${escapeHtml(tenant.company.sanitaryOfficer || '')}" placeholder="Ej. Ing. Javier Vega Mora">
                </div>
                <div class="form-group">
                  <label class="form-label">Cédula / Matrícula Profesional *</label>
                  <input class="input mono" name="sanitaryOfficerId" required value="${escapeHtml(tenant.company.sanitaryOfficerId || '')}" placeholder="Ej. 12345678">
                </div>
                <div class="form-group full">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                    <label class="form-label" style="margin:0;">Firma Digital del Responsable Sanitario * (dibuja o sube imagen PNG/JPG)</label>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <label class="btn btn-sm" style="cursor:pointer;">
                        ${icon('image', 13)} Subir Imagen de Firma
                        <input type="file" id="officer-sig-file-input" accept="image/*" style="display:none;">
                      </label>
                      <button type="button" class="btn btn-sm" id="clear-officer-sig">Limpiar</button>
                    </div>
                  </div>
                  <div class="sig-box" id="officer-sig-box">
                    <canvas id="officer-sig-canvas" class="sig-canvas"></canvas>
                  </div>
                </div>
              </div>
              <button type="submit" class="btn btn-primary">${icon('check', 15)} Guardar Responsable Sanitario</button>
            </form>
          </div>
        `;
      })()}

      ${(() => {
        const activeTechs = tenant.technicians.filter((t) => t.status === 'Activo');
        const showForm = canManageTechs && (showInlineTechForm || activeTechs.length === 0);
        return `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">3. Técnicos Aplicadores (Nombre y Firma)</h3>
                <p class="text-xs text-muted">Ve agregando tus técnicos conforme los necesites. Quedan guardados aquí para que al asignar una Orden o Certificado solo des clic en su nombre. Al darlos de baja se retiran de la lista.</p>
              </div>
              ${canManageTechs ? `
                <button type="button" class="btn btn-sm btn-primary" id="toggle-inline-tech-form-btn">
                  ${icon('user-plus', 14)} ${showForm && activeTechs.length > 0 ? 'Ocultar Formulario' : 'Agregar Técnico'}
                </button>
              ` : ''}
            </div>

            ${showForm ? `
              <div id="inline-tech-form-wrap" style="background:var(--surface-alt);border:1px solid var(--border);border-radius:var(--radius-sm);padding:14px;margin-bottom:16px;">
                <div class="fw-700 text-sm" style="margin-bottom:10px;">Registrar Nuevo Técnico (${quota.activeCount} de ${quota.totalSeats} activos)</div>
                <form id="inline-tech-form">
                  <div class="form-grid">
                    <div class="form-group">
                      <label class="form-label">Nombre Completo del Técnico *</label>
                      <input class="input" name="name" required placeholder="Ej. Téc. Marcos Silva">
                    </div>
                    <div class="form-group">
                      <label class="form-label">Teléfono / WhatsApp (acceso en celular) *</label>
                      <input class="input" name="phone" required placeholder="Ej. 55 1234 5678">
                    </div>
                    <div class="form-group">
                      <label class="form-label">PIN de acceso (mín. 4 caracteres) *</label>
                      <input class="input mono" name="pin" required minlength="4" maxlength="20" placeholder="Ej. 4821">
                    </div>
                    <div class="form-group">
                      <label class="form-label">Zona / Ruta</label>
                      <input class="input" name="zone" value="General" placeholder="Ej. Zona Norte">
                    </div>
                    <div class="form-group full">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                        <label class="form-label" style="margin:0;">Firma Digital del Técnico * (dibuja o sube imagen PNG/JPG)</label>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <label class="btn btn-sm" style="cursor:pointer;">
                            ${icon('image', 13)} Subir Imagen
                            <input type="file" id="inline-tech-sig-input" accept="image/*" style="display:none;">
                          </label>
                          <button type="button" class="btn btn-sm" id="inline-tech-sig-clear">Limpiar</button>
                        </div>
                      </div>
                      <div class="sig-box" id="inline-tech-sig-box">
                        <canvas id="inline-tech-sig-canvas" class="sig-canvas"></canvas>
                      </div>
                      <span class="text-xs text-muted" id="inline-tech-sig-status" style="display:block;margin-top:4px;">Su firma se reutilizará en todos sus reportes y certificados.</span>
                    </div>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="submit" class="btn btn-primary" id="inline-tech-save-btn">${icon('check', 14)} Guardar Técnico en la Lista</button>
                    ${activeTechs.length > 0 ? `<button type="button" class="btn" id="cancel-inline-tech-btn">Cancelar</button>` : ''}
                  </div>
                </form>
              </div>
            ` : ''}

            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr><th>Técnico</th><th>Zona</th><th>Estatus Firma</th><th>Firma Registrada</th><th>Acciones</th></tr>
                </thead>
                <tbody>
                  ${activeTechs.length === 0
                    ? '<tr><td colspan="5" class="text-muted text-sm" style="text-align:center;padding:18px;">Aún no hay técnicos activos registrados.</td></tr>'
                    : activeTechs.map((t) => `
                      <tr>
                        <td class="fw-600">${escapeHtml(t.name)}</td>
                        <td class="text-xs text-secondary">${escapeHtml(t.zone)}</td>
                        <td>
                          <span class="badge ${sanitizeImageSrc(t.signatureDataUrl) ? 'badge-ok' : 'badge-warn'}">${sanitizeImageSrc(t.signatureDataUrl) ? 'Firma lista' : 'Falta firma'}</span>
                        </td>
                        <td>
                          ${sanitizeImageSrc(t.signatureDataUrl)
                            ? `<img src="${sanitizeImageSrc(t.signatureDataUrl)}" alt="Firma ${escapeHtml(t.name)}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;background:#ffffff;border:1px solid var(--border);border-radius:6px;padding:3px 6px;">`
                            : '<span class="text-xs text-muted">Sin firma cargada</span>'}
                        </td>
                        <td>
                          <div class="table-actions">
                            <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                              ${icon('image', 13)} Subir Imagen
                              <input type="file" data-upload-tech-sig="${t.id}" accept="image/*" style="display:none;">
                            </label>
                            <button type="button" class="btn btn-sm" data-tech-sig="${t.id}">${icon('edit', 13)} Dibujar</button>
                            <button type="button" class="btn btn-sm" data-tech-edit="${t.id}" title="Editar nombre, teléfono o PIN">Editar</button>
                            ${t.signatureDataUrl ? `<button type="button" class="btn btn-sm btn-danger" data-clear-tech-sig="${t.id}" title="Quitar firma">${icon('trash', 13)}</button>` : ''}
                            <button type="button" class="btn btn-sm" data-toggle-tech="${t.id}" title="Dar de baja y quitar de la lista activa">Dar de baja</button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      })()}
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

  container.querySelector('#company-add-tech-btn')?.addEventListener('click', () => {
    openNewTechnicianModal(() => renderTeamSettings(container, { navigate }));
  });

  container.querySelector('#add-admin-btn')?.addEventListener('click', () => {
    openAdminPermissionsModal({ onSaved: () => renderTeamSettings(container, { navigate }) });
  });

  container.querySelectorAll('[data-edit-admin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const adm = (tenant.administrators || []).find((a) => a.id === btn.dataset.editAdmin);
      if (adm) openAdminPermissionsModal({ existingAdmin: adm, onSaved: () => renderTeamSettings(container, { navigate }) });
    });
  });

  container.querySelectorAll('[data-show-invite]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inv = pendingInvites.find((i) => i.id === btn.dataset.showInvite);
      if (inv) openInviteLinkModal(inv);
    });
  });

  container.querySelectorAll('[data-revoke-invite]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('¿Revocar esta invitación pendiente?')) return;
      const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
      if (isCloudAdmin) {
        const res = await revokeCloudAdminInvite(btn.dataset.revokeInvite);
        if (!res.ok) {
          showToast(res.error || 'No se pudo revocar la invitación.', 'danger');
          return;
        }
        const refreshed = await fetchCloudTenantAdmins();
        if (refreshed?.ok) {
          tenant.administrators = refreshed.admins.map((a) => ({ ...a, permissions: normalizeAdminPermissions(a.permissions) }));
          tenant.adminInvites = refreshed.invites || [];
          store.persist();
        }
      }
      showToast('Invitación revocada.', 'info');
      renderTeamSettings(container, { navigate });
    });
  });

  container.querySelectorAll('[data-toggle-admin]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const adm = (tenant.administrators || []).find((a) => a.id === btn.dataset.toggleAdmin);
      if (!adm || adm.isPrimary) return;
      const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
      const nextActive = adm.status !== 'Activo';
      if (isCloudAdmin) {
        btn.disabled = true;
        const up = await updateCloudTenantAdmin({ profileId: adm.id, active: nextActive });
        if (!up.ok) {
          btn.disabled = false;
          if (up.reason === 'ADMIN_LIMIT_REACHED') {
            openUpgradeSeatModal(quota, null, 'admin');
            return;
          }
          showToast(up.error || 'No se pudo actualizar el estatus.', 'danger');
          return;
        }
        const refreshed = await fetchCloudTenantAdmins();
        if (refreshed?.ok) {
          tenant.administrators = refreshed.admins.map((a) => ({ ...a, permissions: normalizeAdminPermissions(a.permissions) }));
          tenant.adminInvites = refreshed.invites || [];
          store.persist();
        }
        showToast(`Administrador ${nextActive ? 'reactivado' : 'suspendido'}.`, 'ok');
        renderTeamSettings(container, { navigate });
        return;
      }
      const res = store.toggleAdministratorStatus(btn.dataset.toggleAdmin);
      if (!res.ok && res.reason === 'ADMIN_LIMIT_REACHED') {
        openUpgradeSeatModal(quota, null, 'admin');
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
      const tech = tenant.technicians.find((t) => t.id === techId);
      if (!tech) return;
      try {
        const sigUrl = await compressLogoFile(file, 420, 160);
        const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
        if (isCloudAdmin) {
          const up = await upsertCloudTechnician({
            id: tech.id,
            name: tech.name,
            phone: tech.phone || '',
            email: tech.email || '',
            zone: tech.zone || 'General',
            licenseCode: tech.licenseCode || '',
            status: tech.status || 'Activo',
            signatureDataUrl: sigUrl
          });
          if (!up.ok) {
            showToast(up.error || 'No se pudo guardar la firma en la nube.', 'danger');
            return;
          }
        }
        store.updateTechnicianSignature(techId, sigUrl);
        showToast('Firma del técnico cargada y guardada en la nube.', 'ok');
        renderTeamSettings(container, { navigate });
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la firma.', 'danger');
      }
    });
  });

  container.querySelectorAll('[data-clear-tech-sig]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const techId = btn.dataset.clearTechSig;
      const tech = tenant.technicians.find((t) => t.id === techId);
      if (!tech) return;
      const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
      if (isCloudAdmin) {
        btn.disabled = true;
        const up = await upsertCloudTechnician({
          id: tech.id,
          name: tech.name,
          phone: tech.phone || '',
          email: tech.email || '',
          zone: tech.zone || 'General',
          licenseCode: tech.licenseCode || '',
          status: tech.status || 'Activo',
          signatureDataUrl: ''
        });
        if (!up.ok) {
          btn.disabled = false;
          showToast(up.error || 'No se pudo quitar la firma en la nube.', 'danger');
          return;
        }
      }
      store.updateTechnicianSignature(techId, '');
      showToast('Firma del técnico eliminada.', 'info');
      renderTeamSettings(container, { navigate });
    });
  });

  let officerSigData = tenant.company.sanitaryOfficerSignature || '';
  const officerCanvas = container.querySelector('#officer-sig-canvas');
  const officerSigBox = container.querySelector('#officer-sig-box');
  let officerPad = null;
  if (officerCanvas) {
    officerPad = createSignaturePad(officerCanvas, {
      initialDataUrl: officerSigData,
      onChange: (url) => {
        officerSigData = url;
        if (url && officerSigBox) officerSigBox.style.borderColor = '';
      }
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
        if (officerSigBox) officerSigBox.style.borderColor = '';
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
    const patch = {};
    const fields = ['name', 'taxId', 'sanitaryLicense', 'phone', 'email', 'website', 'address'];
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
    const requiredFields = [
      ['name', 'Razón Social'],
      ['taxId', `Identificación Fiscal (${region.taxIdLabel})`],
      ['sanitaryLicense', region.licenseLabel],
      ['phone', 'Teléfono de Contacto'],
      ['email', 'Correo Electrónico de la Empresa'],
      ['address', 'Domicilio de la Empresa']
    ];
    for (const [key, label] of requiredFields) {
      if (!String(patch[key] || '').trim()) {
        showToast(`Falta llenar: ${label}.`, 'warn', 4500);
        form.querySelector(`[name="${key}"]`)?.focus();
        return;
      }
    }
    store.updateCompanyConfig(patch);
    showToast(`Datos de empresa actualizados: ${patch.name}`, 'ok');
    renderTeamSettings(container, { navigate });
  });

  container.querySelector('#sanitary-officer-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const sanitaryOfficer = String(fd.get('sanitaryOfficer') || '').trim();
    const sanitaryOfficerId = String(fd.get('sanitaryOfficerId') || '').trim();
    if (!sanitaryOfficer) {
      showToast('Falta llenar: Nombre del Responsable Sanitario.', 'warn', 4500);
      form.querySelector('[name="sanitaryOfficer"]')?.focus();
      return;
    }
    if (!sanitaryOfficerId) {
      showToast('Falta llenar: Cédula / Matrícula Profesional.', 'warn', 4500);
      form.querySelector('[name="sanitaryOfficerId"]')?.focus();
      return;
    }
    if (!officerSigData) {
      if (officerSigBox) {
        officerSigBox.style.borderColor = 'var(--danger)';
        officerSigBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToast('Falta la Firma Digital del Responsable Sanitario (dibújala o sube una imagen PNG/JPG).', 'warn', 5000);
      return;
    }
    store.updateCompanyConfig({
      sanitaryOfficer,
      sanitaryOfficerId,
      sanitaryOfficerSignature: officerSigData
    });
    showToast('Responsable Sanitario guardado correctamente.', 'ok');
    renderTeamSettings(container, { navigate });
  });

  container.querySelector('#toggle-inline-tech-form-btn')?.addEventListener('click', () => {
    showInlineTechForm = !showInlineTechForm;
    renderTeamSettings(container, { navigate });
  });

  container.querySelector('#cancel-inline-tech-btn')?.addEventListener('click', () => {
    showInlineTechForm = false;
    renderTeamSettings(container, { navigate });
  });

  let inlineTechSig = '';
  const inlineTechCanvas = container.querySelector('#inline-tech-sig-canvas');
  const inlineTechSigBox = container.querySelector('#inline-tech-sig-box');
  const inlineTechSigStatus = container.querySelector('#inline-tech-sig-status');
  if (inlineTechCanvas) {
    const inlineTechPad = createSignaturePad(inlineTechCanvas, {
      initialDataUrl: '',
      onChange: (url) => {
        inlineTechSig = url;
        if (url && inlineTechSigBox) inlineTechSigBox.style.borderColor = '';
      }
    });
    container.querySelector('#inline-tech-sig-clear')?.addEventListener('click', () => {
      inlineTechSig = '';
      inlineTechPad?.clear();
      if (inlineTechSigStatus) inlineTechSigStatus.textContent = 'Firma limpia. Dibuja o sube una imagen PNG/JPG antes de guardar.';
    });
    container.querySelector('#inline-tech-sig-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        inlineTechSig = await compressLogoFile(file, 420, 160);
        inlineTechPad?.setImage(inlineTechSig);
        if (inlineTechSigBox) inlineTechSigBox.style.borderColor = '';
        if (inlineTechSigStatus) inlineTechSigStatus.textContent = `Firma cargada (${file.name}).`;
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la firma.', 'danger');
      }
    });
  }

  container.querySelector('#inline-tech-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.reportValidity()) return;
    if (!inlineTechSig) {
      if (inlineTechSigBox) {
        inlineTechSigBox.style.borderColor = 'var(--danger)';
        inlineTechSigBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToast('Dibuja o sube la firma digital del técnico para agregarlo.', 'warn', 4500);
      return;
    }
    const currentQuota = store.getTechQuota();
    if (currentQuota.atLimit) {
      openUpgradeSeatModal(currentQuota, () => renderTeamSettings(container, { navigate }));
      return;
    }
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const phone = String(fd.get('phone') || '').trim();
    const pin = String(fd.get('pin') || '').trim();
    const zone = String(fd.get('zone') || '').trim() || 'General';
    const newId = `tech-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isCloudAdmin = Boolean(store.getState().session?.isCloud && !store.getState().session?.isCloudTech);
    const saveBtn = container.querySelector('#inline-tech-save-btn');

    if (isCloudAdmin) {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando en la nube...';
      }
      const up = await upsertCloudTechnician({
        id: newId,
        name,
        phone,
        email: '',
        pin,
        zone,
        status: 'Activo',
        signatureDataUrl: inlineTechSig
      });
      if (!up.ok) {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerHTML = `${icon('check', 14)} Guardar Técnico en la Lista`;
        }
        if (/SEAT_LIMIT_REACHED/i.test(up.error || '')) {
          openUpgradeSeatModal(currentQuota, () => renderTeamSettings(container, { navigate }));
          return;
        }
        showToast(up.error || 'No se pudo guardar el técnico en la nube.', 'danger');
        return;
      }
      tenant.technicians.push(up.technician || {
        id: newId, name, phone, email: '', zone, status: 'Activo', signatureDataUrl: inlineTechSig, hasPin: true
      });
      store.persist();
    } else {
      const res = store.saveTechnician({
        name,
        phone,
        email: '',
        pin: pin || '1234',
        zone,
        status: 'Activo',
        signatureDataUrl: inlineTechSig
      });
      if (!res.ok && res.reason === 'SEAT_LIMIT_REACHED') {
        openUpgradeSeatModal(res.quota, () => renderTeamSettings(container, { navigate }));
        return;
      }
    }
    showInlineTechForm = false;
    showToast(`Técnico "${name}" agregado con su firma y listo para asignarse con un clic.`, 'ok', 4500);
    renderTeamSettings(container, { navigate });
  });
}
