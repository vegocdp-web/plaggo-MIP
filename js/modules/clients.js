import { DEVICE_TYPES, inferZoneScopeForSite, mountCroquisEditor, printStationQRLabelsPDF, SITE_PRESETS } from '../components/croquisEditor.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { renderQRCodeSVG } from '../qr.js';
import { INTERNATIONAL_STANDARDS } from '../regions.js';
import { store } from '../store.js';
import { addDaysISO, escapeHtml, formatDate, formatMoney, todayISO } from '../utils.js';
import { renderClientDocumentsTab, renderClientPortalConfigTab, renderClientRequestsTab } from './clientPortal.js';

let searchTerm = '';
let contractFilter = 'Todos';
let selectedClientId = null;
let detailTab = 'branches';
let selectedCroquisBranchId = null;

function openClientModal(client = null, onSaved = null) {
  const region = store.getRegion();
  const isEdit = Boolean(client);
  const intlSelected = new Set(client?.internationalStandards || []);
  const localSelected = new Set(client?.localStandards || region.defaultLocalStandards);
  const localOptions = Array.from(new Set([...region.defaultLocalStandards, ...(client?.localStandards || [])]));

  openModal({
    title: isEdit ? `Editar Cliente: ${client.businessName}` : `Nuevo Cliente (${region.name})`,
    size: 'lg',
    bodyHtml: `
      <form id="client-form">
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Razón Social *</label>
            <input class="input" name="businessName" required value="${escapeHtml(client?.businessName || '')}" placeholder="Ej. Industria Alimentaria del Sur S.A.">
          </div>
          <div class="form-group">
            <label class="form-label">Identificación Fiscal (${escapeHtml(region.taxIdLabel)}) *</label>
            <input class="input mono" name="taxId" required value="${escapeHtml(client?.taxId || '')}" placeholder="Ingresa ${escapeHtml(region.taxIdLabel)}">
          </div>
          <div class="form-group">
            <label class="form-label">Contacto Principal *</label>
            <input class="input" name="contactName" required value="${escapeHtml(client?.contactName || '')}">
          </div>
          <div class="form-group">
            <label class="form-label">WhatsApp (+${escapeHtml(region.phonePrefix)}) *</label>
            <input class="input" name="whatsapp" required value="${escapeHtml(client?.whatsapp || '')}" placeholder="Teléfono local">
          </div>
          <div class="form-group">
            <label class="form-label">Correo Electrónico</label>
            <input type="email" class="input" name="email" value="${escapeHtml(client?.email || '')}" placeholder="contacto@empresa.com">
          </div>
          <div class="form-group full">
            <label class="form-label">Tipo de Cliente *</label>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <label class="checkbox-chip" style="flex:1;min-width:180px;">
                <input type="radio" name="contractType" value="Bajo contrato" ${(client?.contractType || 'Bajo contrato') === 'Bajo contrato' ? 'checked' : ''}>
                <span><strong>Bajo contrato</strong> (recurrente)</span>
              </label>
              <label class="checkbox-chip" style="flex:1;min-width:180px;">
                <input type="radio" name="contractType" value="Esporádico" ${client?.contractType === 'Esporádico' || client?.contractType === 'Servicio esporádico' ? 'checked' : ''}>
                <span><strong>Esporádico</strong> (un solo servicio)</span>
              </label>
            </div>
          </div>
          <div class="form-group" id="cli-contract-duration-wrap" style="${client?.contractType === 'Esporádico' || client?.contractType === 'Servicio esporádico' ? 'display:none;' : ''}">
            <label class="form-label">Duración del Contrato</label>
            <input class="input" name="contractDuration" value="${escapeHtml(client?.contractDuration || '12 meses')}" placeholder="Ej. 12 meses / 1 año">
          </div>
          <div class="form-group">
            <label class="form-label">Frecuencia de Servicio</label>
            <select class="select" name="frequency">
              ${['semanal', 'quincenal', 'mensual', 'bimestral'].map((f) => `<option value="${f}" ${client?.frequency === f ? 'selected' : ''}>${f.charAt(0).toUpperCase() + f.slice(1)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Próxima Visita Programada</label>
            <input type="date" class="input" name="nextServiceDate" value="${escapeHtml(client?.nextServiceDate || addDaysISO(todayISO(), 15))}">
          </div>
          <div class="form-group">
            <label class="form-label">Sucursal / Planta Principal *</label>
            <input class="input" name="branchName" required value="${escapeHtml(client?.branches?.[0]?.name || 'Matriz / Planta Principal')}" placeholder="Ej. Matriz / Sucursal Centro / Planta Norte">
          </div>
          <div class="form-group">
            <label class="form-label">Dirección Principal *</label>
            <input class="input" name="address" required value="${escapeHtml(client?.address || '')}">
          </div>

          <div class="form-group full">
            <label class="form-label">Bloque 1 — Normativas Internacionales (Disponibles en toda LATAM)</label>
            <div class="checkbox-grid">
              ${INTERNATIONAL_STANDARDS.map((std) => `
                <label class="checkbox-chip">
                  <input type="checkbox" name="intlStandards" value="${escapeHtml(std)}" ${intlSelected.has(std) ? 'checked' : ''}>
                  <span>${escapeHtml(std)}</span>
                </label>
              `).join('')}
            </div>
          </div>

          <div class="form-group full">
            <label class="form-label">Bloque 2 — Normativas Locales (${escapeHtml(region.name)})</label>
            <div class="checkbox-grid">
              ${localOptions.map((std) => `
                <label class="checkbox-chip">
                  <input type="checkbox" name="localStandards" value="${escapeHtml(std)}" ${localSelected.has(std) ? 'checked' : ''}>
                  <span>${escapeHtml(std)}</span>
                </label>
              `).join('')}
            </div>
            ${region.code !== 'MX' ? `
              <input class="input" name="customLocalStd" style="margin-top:8px;" placeholder="Opcional: agregar norma sanitaria local personalizada (ej. Resolución Municipal)">
            ` : ''}
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-client-btn">Guardar Cliente</button>
    `,
    onMount(modalEl) {
      const durationWrap = modalEl.querySelector('#cli-contract-duration-wrap');
      modalEl.querySelectorAll('input[name="contractType"]').forEach((radio) => {
        radio.addEventListener('change', (e) => {
          if (durationWrap) durationWrap.style.display = e.target.value === 'Bajo contrato' ? '' : 'none';
        });
      });
      modalEl.querySelector('#save-client-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#client-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const intl = fd.getAll('intlStandards');
        const local = fd.getAll('localStandards');
        const customLocal = String(fd.get('customLocalStd') || '').trim();
        if (customLocal && !local.includes(customLocal)) local.push(customLocal);

        const branchName = String(fd.get('branchName') || '').trim() || 'Matriz / Planta Principal';
        const address = String(fd.get('address')).trim();
        const updatedBranches = client?.branches?.length
          ? client.branches.map((b, idx) => (idx === 0 ? { ...b, name: branchName, address: b.address || address } : b))
          : undefined;

        store.saveClient({
          ...(client || {}),
          businessName: String(fd.get('businessName')).trim(),
          taxId: String(fd.get('taxId')).trim().toUpperCase(),
          contactName: String(fd.get('contactName')).trim(),
          whatsapp: String(fd.get('whatsapp')).trim(),
          email: String(fd.get('email') || '').trim(),
          contractType: String(fd.get('contractType') || 'Bajo contrato'),
          contractDuration: String(fd.get('contractType')) === 'Bajo contrato' ? String(fd.get('contractDuration') || '').trim() : '',
          frequency: String(fd.get('frequency')),
          nextServiceDate: String(fd.get('nextServiceDate')),
          address,
          branchName,
          ...(updatedBranches ? { branches: updatedBranches } : {}),
          internationalStandards: intl,
          localStandards: local
        });
        closeModal();
        showToast(isEdit ? 'Cliente actualizado.' : 'Cliente registrado correctamente.', 'ok');
        if (onSaved) onSaved();
      });
    }
  });
}

function openAddBranchModal(client, onSaved) {
  openModal({
    title: `Nueva Sucursal / Planta — ${client.businessName}`,
    size: 'sm',
    bodyHtml: `
      <form id="branch-form">
        <div class="form-group">
          <label class="form-label">Nombre de Sucursal / Planta *</label>
          <input class="input" name="name" required placeholder="Ej. Planta Norte / Sucursal Centro">
        </div>
        <div class="form-group">
          <label class="form-label">Domicilio Completo *</label>
          <textarea class="textarea" name="address" required placeholder="Dirección completa para ruta GPS y certificado"></textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-branch-btn">Agregar Sucursal</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#save-branch-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#branch-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        store.addBranch(client.id, {
          name: String(fd.get('name')).trim(),
          address: String(fd.get('address')).trim()
        });
        closeModal();
        showToast('Sucursal agregada.', 'ok');
        onSaved();
      });
    }
  });
}

function openAddStationModal(client, branch, onSaved) {
  const suggested = `EST-${String((branch.stations?.length || 0) + 1).padStart(2, '0')}`;
  openModal({
    title: `Nueva Estación / Trampa QR — ${branch.name}`,
    size: 'sm',
    bodyHtml: `
      <form id="station-form">
        <div class="form-group">
          <label class="form-label">Código QR *</label>
          <input class="input mono" name="code" required value="${suggested}">
        </div>
        <div class="form-group">
          <label class="form-label">Tipo de Dispositivo *</label>
          <select class="select" name="type">
            <option value="${DEVICE_TYPES.cebadero.label}">${DEVICE_TYPES.cebadero.label}</option>
            <option value="${DEVICE_TYPES.trampa.label}">${DEVICE_TYPES.trampa.label}</option>
            <option value="${DEVICE_TYPES.uv.label}">${DEVICE_TYPES.uv.label}</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Sitio / Ubicación *</label>
          <select class="select" name="areaPreset" id="st-modal-site-select">
            ${SITE_PRESETS.map((s) => `<option value="${escapeHtml(s.label)}">${escapeHtml(s.label)}</option>`).join('')}
            <option value="__OTRO__">Otro (especificar)</option>
          </select>
        </div>
        <div class="form-group" id="st-modal-custom-wrap" style="display:none;">
          <label class="form-label">Especificar sitio *</label>
          <input class="input" name="areaCustom" id="st-modal-custom-input" placeholder="Ej. Cuarto frío / Andén 2 / Azotea">
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-station-btn">Guardar Estación</button>
    `,
    onMount(modalEl) {
      const siteSel = modalEl.querySelector('#st-modal-site-select');
      const customWrap = modalEl.querySelector('#st-modal-custom-wrap');
      const customInput = modalEl.querySelector('#st-modal-custom-input');
      siteSel?.addEventListener('change', (e) => {
        const isOther = e.target.value === '__OTRO__';
        if (customWrap) customWrap.style.display = isOther ? '' : 'none';
        if (customInput) customInput.required = isOther;
        if (isOther) customInput?.focus();
      });
      modalEl.querySelector('#save-station-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#station-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const preset = String(fd.get('areaPreset') || '');
        const area = preset === '__OTRO__' ? String(fd.get('areaCustom') || '').trim() : preset;
        store.addStation(client.id, branch.id, {
          code: String(fd.get('code')).trim(),
          type: String(fd.get('type')),
          zoneScope: inferZoneScopeForSite(area),
          area
        });
        closeModal();
        showToast('Estación QR registrada.', 'ok');
        onSaved();
      });
    }
  });
}

export function renderClients(container, { navigate, params = {} }) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  if (params.clientId) {
    selectedClientId = params.clientId;
    detailTab = params.detailTab || 'branches';
    params.clientId = null;
    params.detailTab = null;
  }

  if (selectedClientId) {
    const client = tenant.clients.find((c) => c.id === selectedClientId);
    if (!client) {
      selectedClientId = null;
    } else {
      const clientQuotes = tenant.quotes.filter((q) => q.clientId === client.id);
      const clientWOs = tenant.workOrders.filter((w) => w.clientId === client.id);
      const clientCerts = tenant.certificates.filter((c) => c.clientId === client.id);
      const clientInvoices = tenant.invoices.filter((i) => i.clientId === client.id);
      const clientReqs = (tenant.clientRequests || []).filter((r) => r.client_id === client.id);
      const openReqsCount = clientReqs.filter((r) => r.status !== 'resuelto').length;

      container.innerHTML = `
        <div class="page-header">
          <div>
            <button class="btn btn-sm" id="back-clients-btn" style="margin-bottom:8px;">&larr; Volver a Clientes</button>
            <h2>${escapeHtml(client.businessName)}</h2>
            <p class="text-sm text-secondary">
              ${escapeHtml(region.taxIdLabel)}: <span class="mono">${escapeHtml(client.taxId)}</span> &bull; Contacto: ${escapeHtml(client.contactName)} &bull; WhatsApp: +${escapeHtml(region.phonePrefix)} ${escapeHtml(client.whatsapp)}${client.email ? ` &bull; Correo: ${escapeHtml(client.email)}` : ''}
            </p>
          </div>
          <div class="page-header-actions">
            <button class="btn" id="edit-this-client">${icon('edit', 15)} Editar</button>
            <button class="btn btn-primary" id="quote-this-client">${icon('file-text', 15)} Cotizar</button>
          </div>
        </div>

        <div class="card">
          <div class="grid-2" style="margin-bottom:10px;">
            <div>
              <div class="text-xs text-muted">Bloque Internacional (LATAM)</div>
              <div class="badge-list" style="margin-top:4px;">
                ${(client.internationalStandards || []).length === 0 ? '<span class="text-xs text-muted">Sin normas internacionales activas</span>' : client.internationalStandards.map((s) => `<span class="badge badge-primary">${escapeHtml(s)}</span>`).join('')}
              </div>
            </div>
            <div>
              <div class="text-xs text-muted">Bloque Local (${escapeHtml(region.name)})</div>
              <div class="badge-list" style="margin-top:4px;">
                ${(client.localStandards || []).length === 0 ? '<span class="text-xs text-muted">Sin normas locales activas</span>' : client.localStandards.map((s) => `<span class="badge badge-ok">${escapeHtml(s)}</span>`).join('')}
              </div>
            </div>
          </div>
          <div class="text-xs text-muted">Modalidad: <strong>${escapeHtml(client.contractType || 'Bajo contrato')}${client.contractType !== 'Esporádico' && client.contractType !== 'Servicio esporádico' && client.contractDuration ? ` (${escapeHtml(client.contractDuration)})` : ''}</strong> &bull; Frecuencia: <strong>${escapeHtml(client.frequency)}</strong> &bull; Próxima visita: <strong>${formatDate(client.nextServiceDate, region.locale)}</strong> &bull; Dirección: ${escapeHtml(client.address)}</div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${detailTab === 'branches' ? 'active' : ''}" data-tab="branches">Sucursales y Estaciones QR (${client.branches.length})</button>
          <button class="tab-btn ${detailTab === 'address' ? 'active' : ''}" data-tab="address">Dirección</button>
          <button class="tab-btn ${detailTab === 'croquis' ? 'active' : ''}" data-tab="croquis">${icon('map', 14)} Croquis de Dispositivos</button>
          <button class="tab-btn ${detailTab === 'history' ? 'active' : ''}" data-tab="history">Expediente (${clientQuotes.length + clientWOs.length + clientCerts.length})</button>
          <button class="tab-btn ${detailTab === 'billing' ? 'active' : ''}" data-tab="billing">Estado de Cuenta (${clientInvoices.length})</button>
          <button class="tab-btn ${detailTab === 'documents' ? 'active' : ''}" data-tab="documents">${icon('upload', 14)} Facturas y Docs</button>
          <button class="tab-btn ${detailTab === 'requests' ? 'active' : ''}" data-tab="requests">${icon('megaphone', 14)} Solicitudes (${openReqsCount > 0 ? `${openReqsCount} nuevas` : clientReqs.length})</button>
          <button class="tab-btn ${detailTab === 'portal' ? 'active' : ''}" data-tab="portal">${icon('globe', 14)} Portal Cliente</button>
        </div>

        ${detailTab === 'address' ? `
          <div class="card">
            <div class="card-header">
              <h3 style="margin:0;">Dirección del Cliente y Sucursales</h3>
              ${client.address ? `<a class="btn btn-sm" href="${escapeHtml(client.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(client.address)}`)}" target="_blank" rel="noopener noreferrer">${icon('map', 14)} Ver en Google Maps</a>` : ''}
            </div>
            <form id="client-address-form">
              <div class="form-grid">
                <div class="form-group full">
                  <label class="form-label">Dirección Principal / Fiscal *</label>
                  <textarea class="textarea" name="address" required style="min-height:70px;" placeholder="Calle, número exterior/interior, colonia, código postal, municipio/alcaldía, estado">${escapeHtml(client.address || '')}</textarea>
                </div>
                <div class="form-group">
                  <label class="form-label">Referencias / Entre calles / Acceso</label>
                  <input class="input" name="addressRef" value="${escapeHtml(client.addressRef || '')}" placeholder="Ej. Portón gris frente a parque, horario 8:00-17:00">
                </div>
                <div class="form-group">
                  <label class="form-label">Enlace Google Maps / Ubicación GPS (opcional)</label>
                  <input class="input" name="mapsUrl" value="${escapeHtml(client.mapsUrl || '')}" placeholder="https://maps.google.com/...">
                </div>
              </div>
              ${client.branches.length > 0 ? `
                <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
                  <h4 style="margin:0 0 10px;">Direcciones por Sucursal / Planta</h4>
                  <div class="form-grid">
                    ${client.branches.map((br) => `
                      <div class="form-group full">
                        <label class="form-label">${escapeHtml(br.name)}</label>
                        <input class="input" data-branch-addr="${br.id}" value="${escapeHtml(br.address || '')}" placeholder="Dirección completa de esta sucursal">
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
              <div style="display:flex;justify-content:flex-end;margin-top:12px;">
                <button type="submit" class="btn btn-primary">${icon('check', 14)} Guardar Dirección</button>
              </div>
            </form>
          </div>
        ` : ''}

        ${detailTab === 'branches' ? `
          <div class="page-header" style="margin-bottom:12px;">
            <h3 style="margin:0;">Sucursales y Estaciones QR</h3>
            <button class="btn btn-sm btn-primary" id="add-branch-btn">${icon('plus', 15)} Agregar Sucursal</button>
          </div>
          ${client.branches.map((br) => `
            <div class="card">
              <div class="card-header">
                <div>
                  <h4 style="margin:0;">${escapeHtml(br.name)}</h4>
                  <div class="text-xs text-muted">${escapeHtml(br.address)}</div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-sm btn-primary" data-open-croquis="${br.id}">${icon('map', 14)} Croquis</button>
                  <button class="btn btn-sm" data-print-branch-qrs="${br.id}">${icon('printer', 14)} Etiquetas QR</button>
                  <button class="btn btn-sm" data-add-station="${br.id}">${icon('qr-code', 14)} Agregar Estación</button>
                </div>
              </div>
              <div class="station-grid">
                ${(br.stations || []).length === 0 ? '<p class="text-muted text-sm">Sin estaciones registradas. Ábrelo en Croquis para colocar dispositivos y generar sus códigos QR.</p>' : br.stations.map((st) => `
                  <div class="station-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                      <div>
                        <div class="mono fw-700">${escapeHtml(st.code)}</div>
                        <div class="text-xs fw-600">${escapeHtml(st.type)}</div>
                        <div class="text-xs text-muted">${escapeHtml(st.area)}</div>
                      </div>
                      <div>${renderQRCodeSVG(st.qrCode || st.code, 52)}</div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          `).join('')}
        ` : ''}

        ${detailTab === 'croquis' ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Croquis de Ubicación de Dispositivos y Códigos QR</h3>
                <div class="text-xs text-muted">Coloca cebaderos, trampas de captura y lámparas UV; cada dispositivo genera su QR automáticamente.</div>
              </div>
              ${client.branches.length > 1 ? `
                <select class="select" id="cli-croquis-branch-select" style="width:auto;min-width:220px;">
                  ${client.branches.map((br) => `<option value="${br.id}" ${(selectedCroquisBranchId || client.branches[0]?.id) === br.id ? 'selected' : ''}>${escapeHtml(br.name)}</option>`).join('')}
                </select>
              ` : `<span class="badge badge-primary">${escapeHtml(client.branches[0]?.name || 'Sucursal')}</span>`}
            </div>
            <div id="client-croquis-host"></div>
          </div>
        ` : ''}

        ${detailTab === 'history' ? `
          <div class="grid-2">
            <div class="card">
              <h4 class="card-title" style="margin-bottom:10px;">Cotizaciones (${clientQuotes.length})</h4>
              ${clientQuotes.length === 0 ? '<p class="text-muted text-sm">Sin cotizaciones.</p>' : clientQuotes.map((q) => `
                <div class="alert">
                  <div>
                    <div class="mono fw-600">${escapeHtml(q.folio)} &bull; ${formatMoney(q.total, region)}</div>
                    <div class="text-xs text-muted">${formatDate(q.date, region.locale)} &bull; ${escapeHtml(q.status === 'Convertida' ? 'OT generada' : q.status)}</div>
                  </div>
                  <button class="btn btn-sm" data-go-quote="${q.id}">Ver</button>
                </div>
              `).join('')}
            </div>
            <div class="card">
              <h4 class="card-title" style="margin-bottom:10px;">Órdenes y Certificados (${clientWOs.length} / ${clientCerts.length})</h4>
              ${clientWOs.map((w) => `
                <div class="alert">
                  <div>
                    <div class="mono fw-600">${escapeHtml(w.folio)} &bull; ${escapeHtml(w.status)}</div>
                    <div class="text-xs text-muted">${escapeHtml(w.serviceType)}</div>
                  </div>
                  <button class="btn btn-sm btn-primary" data-go-report="${w.id}">${w.reportId ? 'Reporte' : 'Llenar'}</button>
                </div>
              `).join('')}
              ${clientCerts.map((cert) => `
                <div class="alert alert-ok">
                  <div>
                    <div class="mono fw-600">${escapeHtml(cert.folio)} &bull; ${formatDate(cert.issuedAt, region.locale)}</div>
                    <div class="text-xs text-secondary">Vigencia: ${formatDate(cert.nextServiceDate, region.locale)}</div>
                  </div>
                  <button class="btn btn-sm btn-primary" data-go-cert="${cert.id}">Certificado</button>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${detailTab === 'billing' ? `
          <div class="card">
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Factura</th><th>Emisión</th><th>Vencimiento</th><th>Total (${escapeHtml(region.currencyCode)})</th><th>Estatus</th></tr></thead>
                <tbody>
                  ${clientInvoices.length === 0 ? '<tr><td colspan="5" class="text-muted">Sin movimientos.</td></tr>' : clientInvoices.map((inv) => `
                    <tr>
                      <td class="mono">${escapeHtml(inv.folioFiscal)}</td>
                      <td>${formatDate(inv.issueDate, region.locale)}</td>
                      <td>${formatDate(inv.dueDate, region.locale)}</td>
                      <td class="fw-600">${formatMoney(inv.total, region)}</td>
                      <td><span class="badge ${inv.status === 'Pagado' ? 'badge-ok' : inv.status === 'Vencido' ? 'badge-danger' : 'badge-warn'}">${escapeHtml(inv.status)}</span></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
        ${detailTab === 'documents' ? `<div id="client-documents-host"></div>` : ''}
        ${detailTab === 'requests' ? `<div id="client-requests-host"></div>` : ''}
        ${detailTab === 'portal' ? `<div id="client-portal-config-host"></div>` : ''}
      `;

      container.querySelector('#back-clients-btn')?.addEventListener('click', () => { selectedClientId = null; renderClients(container, { navigate }); });
      container.querySelector('#edit-this-client')?.addEventListener('click', () => openClientModal(client, () => renderClients(container, { navigate })));
      container.querySelector('#quote-this-client')?.addEventListener('click', () => navigate('quotes', { prefillClientId: client.id }));
      container.querySelector('#add-branch-btn')?.addEventListener('click', () => openAddBranchModal(client, () => renderClients(container, { navigate })));
      container.querySelectorAll('[data-open-croquis]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedCroquisBranchId = btn.dataset.openCroquis;
          detailTab = 'croquis';
          renderClients(container, { navigate });
        });
      });
      container.querySelectorAll('[data-print-branch-qrs]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const br = client.branches.find((b) => b.id === btn.dataset.printBranchQrs);
          if (br) printStationQRLabelsPDF(client, br);
        });
      });
      container.querySelector('#cli-croquis-branch-select')?.addEventListener('change', (e) => {
        selectedCroquisBranchId = e.target.value;
        renderClients(container, { navigate });
      });
      if (detailTab === 'croquis') {
        const activeBranch = client.branches.find((b) => b.id === selectedCroquisBranchId) || client.branches[0];
        const croquisHost = container.querySelector('#client-croquis-host');
        if (activeBranch && croquisHost) {
          selectedCroquisBranchId = activeBranch.id;
          mountCroquisEditor(croquisHost, { clientId: client.id, branchId: activeBranch.id });
        }
      }
      if (detailTab === 'documents') {
        const docsHost = container.querySelector('#client-documents-host');
        if (docsHost) {
          renderClientDocumentsTab(docsHost, client);
        }
      }
      if (detailTab === 'requests') {
        const reqHost = container.querySelector('#client-requests-host');
        if (reqHost) {
          renderClientRequestsTab(reqHost, client, { navigate });
        }
      }
      if (detailTab === 'portal') {
        const portalHost = container.querySelector('#client-portal-config-host');
        if (portalHost) {
          renderClientPortalConfigTab(portalHost, client);
        }
      }
      container.querySelectorAll('[data-add-station]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const br = client.branches.find((b) => b.id === btn.dataset.addStation);
          if (br) openAddStationModal(client, br, () => renderClients(container, { navigate }));
        });
      });
      container.querySelector('#client-address-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const form = e.target;
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const updatedAddress = String(fd.get('address') || '').trim();
        const updatedBranches = client.branches.map((br) => {
          const inp = form.querySelector(`[data-branch-addr="${br.id}"]`);
          return inp ? { ...br, address: inp.value.trim() || updatedAddress } : br;
        });
        store.saveClient({
          ...client,
          address: updatedAddress,
          addressRef: String(fd.get('addressRef') || '').trim(),
          mapsUrl: String(fd.get('mapsUrl') || '').trim(),
          branches: updatedBranches
        });
        showToast('Dirección actualizada.', 'ok');
        renderClients(container, { navigate });
      });
      container.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => { detailTab = btn.dataset.tab; renderClients(container, { navigate }); });
      });
      container.querySelectorAll('[data-go-quote]').forEach((btn) => btn.addEventListener('click', () => navigate('quotes', { highlightId: btn.dataset.goQuote })));
      container.querySelectorAll('[data-go-report]').forEach((btn) => btn.addEventListener('click', () => navigate('fieldReport', { workOrderId: btn.dataset.goReport })));
      container.querySelectorAll('[data-go-cert]').forEach((btn) => btn.addEventListener('click', () => navigate('certificates', { certId: btn.dataset.goCert })));
      return;
    }
  }

  const filtered = tenant.clients.filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch = !q || c.businessName.toLowerCase().includes(q) || c.taxId.toLowerCase().includes(q) || c.contactName.toLowerCase().includes(q) || (c.address || '').toLowerCase().includes(q);
    const cType = c.contractType === 'Servicio esporádico' ? 'Esporádico' : (c.contractType || 'Bajo contrato');
    const matchesContract = contractFilter === 'Todos' || cType === contractFilter;
    return matchesSearch && matchesContract;
  });

  const countContrato = tenant.clients.filter((c) => (c.contractType || 'Bajo contrato') === 'Bajo contrato').length;
  const countEsporadico = tenant.clients.filter((c) => c.contractType === 'Esporádico' || c.contractType === 'Servicio esporádico').length;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Clientes (CRM) y Perfiles Normativos</h2>
        <p class="text-muted text-sm">Datos fiscales (${escapeHtml(region.taxIdLabel)}), múltiples sucursales y cumplimiento internacional/local.</p>
      </div>
      <div class="page-header-actions">
        <button class="btn btn-primary" id="new-client-btn">${icon('plus', 15)} Nuevo Cliente</button>
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${contractFilter === 'Todos' ? 'active' : ''}" data-cli-tab="Todos">Todos (${tenant.clients.length})</button>
      <button type="button" class="tab-btn ${contractFilter === 'Bajo contrato' ? 'active' : ''}" data-cli-tab="Bajo contrato">Bajo contrato (${countContrato})</button>
      <button type="button" class="tab-btn ${contractFilter === 'Esporádico' ? 'active' : ''}" data-cli-tab="Esporádico">Esporádico (${countEsporadico})</button>
    </div>

    <div class="card">
      <div class="filter-bar">
        <input class="input" id="client-search" placeholder="Buscar por razón social, ${escapeHtml(region.taxIdLabel)} o contacto..." value="${escapeHtml(searchTerm)}" style="min-width:260px;">
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Razón Social / ${escapeHtml(region.taxIdLabel)}</th>
              <th>Contacto / WhatsApp</th>
              <th>Correo</th>
              <th>Dirección</th>
              <th>Contrato</th>
              <th>Frecuencia</th>
              <th>Normativas (Intl / Local)</th>
              <th>Sucursales</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.length === 0 ? '<tr><td colspan="9" class="text-muted">Sin clientes registrados.</td></tr>' : filtered.map((c) => {
              const allStds = [...(c.localStandards || []), ...(c.internationalStandards || [])];
              return `
                <tr>
                  <td>
                    <div class="fw-600">${escapeHtml(c.businessName)}</div>
                    <div class="text-xs mono text-muted">${escapeHtml(c.taxId)}</div>
                  </td>
                  <td>
                    <div>${escapeHtml(c.contactName)}</div>
                    <div class="text-xs text-muted">+${escapeHtml(region.phonePrefix)} ${escapeHtml(c.whatsapp)}</div>
                  </td>
                  <td class="text-xs">
                    ${c.email ? `<a href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a>` : '<span class="text-muted">—</span>'}
                  </td>
                  <td class="text-xs" style="max-width:220px;">
                    <div>${escapeHtml(c.address || '—')}</div>
                    ${c.addressRef ? `<div class="text-muted" style="margin-top:2px;">Ref: ${escapeHtml(c.addressRef)}</div>` : ''}
                  </td>
                  <td>
                    <span class="badge ${c.contractType === 'Esporádico' || c.contractType === 'Servicio esporádico' ? '' : 'badge-ok'}">${escapeHtml(c.contractType === 'Servicio esporádico' ? 'Esporádico' : (c.contractType || 'Bajo contrato'))}</span>
                    ${c.contractType !== 'Esporádico' && c.contractType !== 'Servicio esporádico' && c.contractDuration ? `<div class="text-xs text-muted" style="margin-top:3px;">${escapeHtml(c.contractDuration)}</div>` : ''}
                  </td>
                  <td>
                    <span class="badge">${escapeHtml(c.frequency)}</span>
                    <div class="text-xs text-muted" style="margin-top:3px;">Próx: ${formatDate(c.nextServiceDate, region.locale)}</div>
                  </td>
                  <td>
                    <div class="badge-list">
                      ${allStds.slice(0, 3).map((s) => `<span class="badge badge-primary">${escapeHtml(s)}</span>`).join('')}
                      ${allStds.length > 3 ? `<span class="badge">+${allStds.length - 3}</span>` : ''}
                    </div>
                  </td>
                  <td class="text-xs">
                    <div class="fw-600">${escapeHtml(c.branches.map((b) => b.name).join(', ') || 'Matriz')}</div>
                    <div class="text-muted">${c.branches.length} sucursal(es)</div>
                  </td>
                  <td>
                    <div class="table-actions">
                      <button class="btn btn-sm btn-primary" data-open-client="${c.id}">${icon('eye', 14)} Expediente</button>
                      <button class="btn btn-sm" data-edit-client="${c.id}">${icon('edit', 14)}</button>
                      <button class="btn btn-sm btn-danger" data-del-client="${c.id}" title="Eliminar cliente definitivamente">${icon('trash', 14)}</button>
                    </div>
                  </td>
                </tr>
      `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#new-client-btn')?.addEventListener('click', () => openClientModal(null, () => renderClients(container, { navigate })));
  container.querySelectorAll('[data-cli-tab]').forEach((btn) => {
    btn.addEventListener('click', () => { contractFilter = btn.dataset.cliTab; renderClients(container, { navigate }); });
  });
  container.querySelector('#client-search')?.addEventListener('input', (e) => { searchTerm = e.target.value; renderClients(container, { navigate }); });
  container.querySelectorAll('[data-open-client]').forEach((btn) => {
    btn.addEventListener('click', () => { selectedClientId = btn.dataset.openClient; detailTab = 'branches'; renderClients(container, { navigate }); });
  });
  container.querySelectorAll('[data-edit-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const client = tenant.clients.find((c) => c.id === btn.dataset.editClient);
      if (client) openClientModal(client, () => renderClients(container, { navigate }));
    });
  });
  container.querySelectorAll('[data-del-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.confirm('¿Eliminar este cliente de manera definitiva?')) {
        store.deleteClient(btn.dataset.delClient);
        showToast('Cliente eliminado definitivamente.', 'info');
        renderClients(container, { navigate });
      }
    });
  });
}
