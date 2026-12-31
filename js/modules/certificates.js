import { getLinkedFolderName, hasLocalFolderSupport, linkLocalBackupFolder, openDocumentPreviewModal, restoreDirHandle, saveDocumentPDF, sendEmailWithOptionalPdf } from '../components/documentExporter.js';
import { closeModal, openModal, printDocument, showToast } from '../components/modal.js';
import { createSignaturePad } from '../components/signaturePad.js';
import { icon } from '../icons.js';
import { renderQRCodeSVG } from '../qr.js';
import { APPLICATION_METHODS, NOM256_PEST_OPTIONS } from '../seedData.js';
import { store } from '../store.js';
import { addDaysISO, buildWhatsAppUrl, EMAIL_PROVIDERS, encodeVerifyPayload, escapeHtml, formatDate, formatDateTime, formatTimeShort, renderCompanyContactLine, renderCompanyDocLogo, sanitizeImageSrc, todayISO } from '../utils.js';

let selectedCertId = null;
let filterClientId = 'Todos';

function buildCertificateHTML(cert) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const client = tenant.clients.find((c) => c.id === cert.clientId);
  const branch = client?.branches.find((b) => b.id === cert.branchId);
  const rep = tenant.serviceReports.find((r) => r.id === cert.reportId);
  const wo = tenant.workOrders.find((w) => w.id === cert.workOrderId);
  const isNom256 = region.certificateMode === 'NOM256';
  const allStandards = [...(client?.localStandards || []), ...(client?.internationalStandards || [])];
  const pestList = [...(cert.pestTargets || []), ...(cert.otherPests ? [cert.otherPests] : []), ...(rep?.otherPests && !cert.otherPests ? [rep.otherPests] : [])];
  const startAt = cert.serviceStartAt || rep?.checkIn?.timestamp || wo?.checkIn?.at || '';
  const endAt = cert.serviceEndAt || rep?.checkOut?.timestamp || wo?.checkOut?.at || '';
  const activitiesLabel = cert.activitiesSummary || (rep?.activitiesExecuted || []).map((a) => a.activity).filter(Boolean).join(', ') || wo?.serviceType || 'Control Integral de Plagas';
  const devCount = cert.devicesCount ?? ((rep?.stationReadings || []).length || (rep?.devicesExecuted || []).length || 0);
  const serviceCategory = cert.serviceCategory || 'Control de Plagas';
  const sectorType = cert.sectorType || 'Comercial';
  const verifyToken = cert.verifyToken || encodeVerifyPayload({
    f: cert.folio,
    n: isNom256 ? 'NOM-256-SSA1-2012 (México)' : region.name,
    e: tenant.company.name,
    l: tenant.company.sanitaryLicense || '',
    r: tenant.company.taxId || '',
    c: client?.businessName || '',
    b: branch?.name || '',
    s: `${serviceCategory} (${sectorType})`,
    p: pestList.join(', ') || 'General',
    i: formatDate(cert.issuedAt, region.locale),
    v: formatDate(cert.nextServiceDate, region.locale),
    o: `${tenant.company.sanitaryOfficer || ''}${tenant.company.sanitaryOfficerId ? ` (${tenant.company.sanitaryOfficerId})` : ''}`,
    t: cert.technicianName || ''
  });
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const verifyUrl = verifyToken ? `${baseUrl}#verify=${encodeURIComponent(verifyToken)}` : cert.folio;
  const qrSvg = renderQRCodeSVG(verifyUrl, 92);

  return `
    <div class="doc-sheet cert-landscape">
      <div class="doc-header">
        <div style="display:flex;align-items:flex-start;gap:12px;min-width:0;flex:1;">
          ${renderCompanyDocLogo(tenant.company, 54)}
          <div style="min-width:0;">
            <div class="text-xs fw-700" style="color:var(--primary);">
              ${isNom256
                ? `CERTIFICADO DE ${escapeHtml(serviceCategory.toUpperCase())} — NOM-256-SSA1-2012 (MÉXICO)`
                : `CERTIFICADO OFICIAL DE ${escapeHtml(serviceCategory.toUpperCase())} — PLANTILLA ESTÁNDAR LATAM (${escapeHtml(region.name.toUpperCase())})`}
            </div>
            <h2 style="margin:2px 0;font-size:16px;">${escapeHtml(tenant.company.name)}</h2>
            <div class="text-xs text-secondary">${escapeHtml(tenant.company.address)}</div>
            <div class="text-xs">
              <strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(tenant.company.taxId)}</span> &bull;
              <strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono fw-700">${escapeHtml(tenant.company.sanitaryLicense)}</span>
              ${renderCompanyContactLine(tenant.company, region) ? ` &bull; ${renderCompanyContactLine(tenant.company, region)}` : ''}
            </div>
            <div class="text-xs">
              <strong>Responsable Técnico / Sanitario:</strong> ${escapeHtml(tenant.company.sanitaryOfficer || '—')} (${escapeHtml(tenant.company.sanitaryOfficerId || '—')})
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-shrink:0;">
          <div style="text-align:right;">
            <div class="mono" style="font-size:17px;font-weight:700;color:var(--primary);white-space:nowrap;">${escapeHtml(cert.folio)}</div>
            <div class="text-xs">Expedición: <strong>${formatDate(cert.issuedAt, region.locale)}</strong></div>
            <div class="text-xs">Vigencia / Próximo: <strong>${formatDate(cert.nextServiceDate, region.locale)}</strong></div>
          </div>
          <a href="${escapeHtml(verifyUrl)}" target="_blank" rel="noopener" title="Abrir página de verificación del certificado" style="display:inline-block;border:1px solid var(--border);padding:3px;border-radius:6px;text-align:center;text-decoration:none;color:inherit;">
            ${qrSvg}
            <div class="mono" style="font-size:8px;margin-top:1px;">VERIFICAR QR</div>
          </a>
        </div>
      </div>

      <div class="grid-2" style="gap:12px;">
        <div class="doc-section">
          <div class="doc-section-title">1. Datos del Establecimiento</div>
          <div class="text-sm"><strong>Razón Social:</strong> ${escapeHtml(client?.businessName || '')}</div>
          <div class="text-sm"><strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(client?.taxId || '')}</span> &bull; <strong>Área:</strong> ${escapeHtml(sectorType)}</div>
          <div class="text-sm"><strong>Sucursal / Planta:</strong> ${escapeHtml(branch?.name || '')} &bull; <strong>Contacto:</strong> ${escapeHtml(client?.contactName || '')}</div>
          <div class="text-sm"><strong>Domicilio tratado:</strong> ${escapeHtml(branch?.address || client?.address || '')}</div>
          <div class="text-sm"><strong>Normativas:</strong> ${escapeHtml(allStandards.join(', ') || 'Estándar MIP')}</div>
        </div>

        <div class="doc-section">
          <div class="doc-section-title">2. Alcance del Servicio y Horario</div>
          <div class="text-sm"><strong>Tipo de servicio:</strong> ${escapeHtml(serviceCategory)} &bull; <strong>Fecha:</strong> ${formatDate(cert.issuedAt, region.locale)}</div>
          <div class="text-sm"><strong>Horario en sitio:</strong> <span class="mono">${startAt ? formatTimeShort(startAt, region.locale) : '—'}</span> a <span class="mono">${endAt ? formatTimeShort(endAt, region.locale) : '—'}</span> &bull; <strong>Reingreso:</strong> ${cert.reentryHours} h</div>
          <div class="text-sm"><strong>Plagas objetivo:</strong> ${escapeHtml(pestList.join(', ') || 'General')}</div>
          <div class="text-sm"><strong>Actividades / Técnicas:</strong> ${escapeHtml(activitiesLabel)}</div>
          <div class="text-sm"><strong>Áreas tratadas:</strong> ${escapeHtml(cert.areasTreated)}${wo || rep || devCount > 0 ? ` &bull; ${wo ? `OT ${escapeHtml(wo.folio)}` : ''}${rep ? ` Rep. ${escapeHtml(rep.folio)}` : ''}${devCount > 0 ? ` (${devCount} disp.)` : ''}` : ''}</div>
        </div>
      </div>

      <div class="doc-section">
        <div class="doc-section-title">3. Productos Aplicados (${escapeHtml(region.registryLabel)})</div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Nombre Comercial</th>
                <th>Laboratorio</th>
                <th>Ingrediente Activo</th>
                <th>${escapeHtml(region.registryLabel)}</th>
                <th>Lote</th>
                <th>Dosis / Cantidad</th>
                <th>Método</th>
              </tr>
            </thead>
            <tbody>
              ${(cert.productsApplied || []).length === 0
                ? '<tr><td colspan="7" class="text-muted">Monitoreo mecánico / físico sin aplicación química.</td></tr>'
                : cert.productsApplied.map((p) => `
                  <tr>
                    <td class="fw-600">${escapeHtml(p.productName || '—')}</td>
                    <td>${escapeHtml(p.brand || p.lab || '—')}</td>
                    <td>${escapeHtml(p.activeIngredient || '—')}</td>
                    <td class="mono text-xs">${escapeHtml(p.registryCode || p.registry || '—')}</td>
                    <td class="mono text-xs">${escapeHtml(p.lot || '—')}</td>
                    <td>${escapeHtml(p.dose || 'Conforme etiqueta')} (${escapeHtml(p.qtyUsed || 'Aplicado')})</td>
                    <td>${escapeHtml(p.method || '—')}</td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="doc-section">
        <div class="doc-section-title">4. Recomendaciones, Seguridad y Leyenda Legal (${escapeHtml(region.authorityName)})</div>
        <p class="text-sm" style="margin:0 0 3px;">${escapeHtml(cert.recommendations)}</p>
        ${isNom256 ? `
          <p class="text-xs" style="margin:0 0 3px;">
            <strong>En caso de intoxicación o exposición accidental:</strong> Acudir de inmediato al servicio médico presentando etiqueta u HDS del producto.
            SINTOX: <strong>800 009 2800</strong> &bull; Empresa: <strong>${escapeHtml(tenant.company.phone ? `+${region.phonePrefix} ${tenant.company.phone}` : tenant.company.name)}</strong>.
          </p>
        ` : ''}
        <p class="text-xs text-muted" style="margin:0;">${escapeHtml(region.latamLegend)}${cert.lastEditedByAdminAt ? ` &bull; Edición: ${formatDateTime(cert.lastEditedByAdminAt, region.locale)}` : ''}</p>
      </div>

      ${(() => {
        const techObj = rep ? tenant.technicians.find((t) => t.id === rep.technicianId) : tenant.technicians.find((t) => t.name === cert.technicianName);
        const safeTechSig = sanitizeImageSrc(cert.techSignature || techObj?.signatureDataUrl || '');
        const safeOfficerSig = sanitizeImageSrc(tenant.company.sanitaryOfficerSignature || '');
        const safeClientSig = sanitizeImageSrc(cert.clientSignature || '');
        return `
          <div class="doc-sigs">
            <div class="doc-sig-box">
              ${safeOfficerSig ? `<img src="${safeOfficerSig}" alt="Firma responsable sanitario">` : '<div style="height:40px;"></div>'}
              <div class="fw-600" style="font-size:11.5px;">${escapeHtml(tenant.company.sanitaryOfficer || 'Responsable Sanitario')}</div>
              <div class="text-xs text-muted">Nombre y Firma del Responsable Sanitario (${escapeHtml(tenant.company.sanitaryOfficerId || region.authorityName)})</div>
            </div>
            <div class="doc-sig-box">
              ${safeTechSig ? `<img src="${safeTechSig}" alt="Firma técnico aplicador">` : '<div style="height:40px;"></div>'}
              <div class="fw-600" style="font-size:11.5px;">${escapeHtml(cert.technicianName || 'Técnico Aplicador')}</div>
              <div class="text-xs text-muted">Nombre y Firma del Técnico Aplicador</div>
            </div>
            <div class="doc-sig-box">
              ${safeClientSig ? `<img src="${safeClientSig}" alt="Firma cliente">` : '<div style="height:40px;"></div>'}
              <div class="fw-600" style="font-size:11.5px;">${escapeHtml(cert.clientSignerName || 'Encargado en Sitio')}</div>
              <div class="text-xs text-muted">${escapeHtml(cert.clientSignerRole || 'Cliente')} &bull; Recibí de Conformidad</div>
            </div>
          </div>
        `;
      })()}
    </div>
  `;
}

const SERVICE_CATEGORIES = ['Control de Plagas', 'Desinfección', 'Control de Plagas y Desinfección'];
const SECTOR_TYPES = ['Comercial', 'Residencial', 'Industrial', 'Institucional'];

function openCertificateModal({ existingCert = null, onSaved } = {}) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const isEdit = Boolean(existingCert);
  const activeTechs = tenant.technicians.filter((t) => t.status === 'Activo');
  const initialClientId = existingCert?.clientId || tenant.clients[0]?.id || '';
  const initialClient = tenant.clients.find((c) => c.id === initialClientId);
  const initialTech = activeTechs.find((t) => t.name === existingCert?.technicianName) || activeTechs[0];
  const today = todayISO();
  const issuedAtVal = existingCert?.issuedAt || today;
  const nextDateVal = existingCert?.nextServiceDate || addDaysISO(today, 30);
  const startVal = existingCert?.serviceStartAt ? formatTimeShort(existingCert.serviceStartAt, region.locale) : '09:00';
  const endVal = existingCert?.serviceEndAt ? formatTimeShort(existingCert.serviceEndAt, region.locale) : '10:30';
  const initialPests = new Set(existingCert?.pestTargets || ['Cucarachas', 'Roedores']);
  const existingProducts = Array.isArray(existingCert?.productsApplied) ? existingCert.productsApplied.slice(0, 5) : [];

  let clientSigData = existingCert?.clientSignature || '';
  let clientSigPad = null;

  openModal({
    title: isEdit
      ? `Editar Certificado ${existingCert.folio}`
      : `Nuevo Certificado (${region.certificateMode === 'NOM256' ? 'NOM-256-SSA1-2012' : region.name})`,
    size: 'xl',
    bodyHtml: `
      <form id="new-cert-form">
        ${isEdit ? '' : `
          <div class="card" style="background:var(--surface-alt);margin-bottom:12px;">
            <div class="form-grid" style="margin-bottom:0;">
              <div class="form-group full" style="margin-bottom:0;">
                <label class="form-label">Precargar datos desde un Reporte de Campo existente (opcional)</label>
                <select class="select" id="nc-report-sel">
                  <option value="">-- Captura manual desde cero --</option>
                  ${(tenant.serviceReports || []).map((r) => {
                    const cli = tenant.clients.find((c) => c.id === r.clientId);
                    return `<option value="${r.id}">${escapeHtml(r.folio)} — ${escapeHtml(cli?.businessName || 'Cliente')} (${formatDate(r.date, region.locale)})</option>`;
                  }).join('')}
                </select>
              </div>
            </div>
          </div>
        `}

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Tipo de Servicio *</label>
            <select class="select" name="serviceCategory" id="nc-service-cat" required>
              ${SERVICE_CATEGORIES.map((sc) => `<option value="${escapeHtml(sc)}" ${(existingCert?.serviceCategory || 'Control de Plagas') === sc ? 'selected' : ''}>${escapeHtml(sc)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Tipo de Área / Sector *</label>
            <select class="select" name="sectorType" id="nc-sector-type" required>
              ${SECTOR_TYPES.map((st) => `<option value="${escapeHtml(st)}" ${(existingCert?.sectorType || 'Comercial') === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Cliente *</label>
            <select class="select" name="clientId" id="nc-client-sel" required>
              ${tenant.clients.map((c) => `<option value="${c.id}" ${c.id === initialClientId ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Sucursal / Planta *</label>
            <select class="select" name="branchId" id="nc-branch-sel" required>
              ${(initialClient?.branches || []).map((b) => `<option value="${b.id}" ${b.id === existingCert?.branchId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Técnico Aplicador * <span class="text-xs text-muted">(clic en el nombre del técnico)</span></label>
            ${(() => {
              const selectedCertTechId = initialTech?.id || '';
              return `
                <select class="select" name="technicianId" id="nc-tech-sel" required style="display:none;">
                  ${activeTechs.map((t) => `<option value="${t.id}" ${t.id === selectedCertTechId ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
                </select>
                <div id="nc-tech-chips" style="display:flex;flex-wrap:wrap;gap:8px;">
                  ${activeTechs.length === 0
                    ? '<span class="text-xs text-warn">No hay técnicos activos. Registra uno en Empresa y Técnicos.</span>'
                    : activeTechs.map((t) => `
                      <button type="button" class="btn btn-sm ${t.id === selectedCertTechId ? 'btn-primary' : ''}" data-pick-nc-tech="${t.id}" style="gap:6px;">
                        ${t.id === selectedCertTechId ? icon('check', 13) : icon('users', 13)} ${escapeHtml(t.name)}${t.signatureDataUrl ? '' : ' (sin firma)'}
                      </button>
                    `).join('')}
                </div>
              `;
            })()}
          </div>
          <div class="form-group">
            <label class="form-label">Fecha de Expedición *</label>
            <input type="date" class="input" name="issuedAt" id="nc-issued-at" value="${escapeHtml(issuedAtVal)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Vigencia / Próximo Servicio *</label>
            <input type="date" class="input" name="nextServiceDate" id="nc-next-date" value="${escapeHtml(nextDateVal)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Tiempo de Reingreso (horas) *</label>
            <input type="number" step="0.5" min="0" class="input" name="reentryHours" id="nc-reentry" value="${Number(existingCert?.reentryHours ?? 2)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Hora de Entrada en Sitio</label>
            <input type="time" class="input" name="startTime" id="nc-start-time" value="${escapeHtml(startVal === '—' ? '09:00' : startVal)}">
          </div>
          <div class="form-group">
            <label class="form-label">Hora de Salida en Sitio</label>
            <input type="time" class="input" name="endTime" id="nc-end-time" value="${escapeHtml(endVal === '—' ? '10:30' : endVal)}">
          </div>
          <div class="form-group full">
            <label class="form-label">Plagas Objetivo (NOM-256)</label>
            <div class="checkbox-grid" style="grid-template-columns:repeat(auto-fill, minmax(145px, 1fr));">
              ${NOM256_PEST_OPTIONS.map((p) => `
                <label class="checkbox-chip">
                  <input type="checkbox" name="pestTargets" value="${escapeHtml(p)}" ${initialPests.has(p) ? 'checked' : ''}>
                  <span>${escapeHtml(p)}</span>
                </label>
              `).join('')}
            </div>
            <input class="input" name="otherPests" id="nc-other-pests" value="${escapeHtml(existingCert?.otherPests || '')}" placeholder="Otras plagas (especificar)..." style="margin-top:6px;">
          </div>
          <div class="form-group">
            <label class="form-label">Actividades / Técnicas Realizadas</label>
            <input class="input" name="activitiesSummary" id="nc-activities" value="${escapeHtml(existingCert?.activitiesSummary || 'Aspersión residual dirigida, Monitoreo de estaciones')}">
          </div>
          <div class="form-group">
            <label class="form-label">Áreas Tratadas *</label>
            <input class="input" name="areasTreated" id="nc-areas" value="${escapeHtml(existingCert?.areasTreated || 'Cocina, almacén y perímetro exterior')}" required>
          </div>
        </div>

        <div class="card" style="background:var(--surface-alt);margin:8px 0 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <span class="fw-700 text-sm">Productos Aplicados (hasta 5)</span>
            <select class="select" id="nc-quick-inv" style="max-width:260px;font-size:12px;">
              <option value="">+ Cargar desde inventario...</option>
              ${tenant.inventory.map((inv) => `<option value="${inv.id}">${escapeHtml(inv.name)}${inv.brand ? ` — ${escapeHtml(inv.brand)}` : ''}</option>`).join('')}
            </select>
          </div>
          <div class="wo-slot-list">
            ${Array.from({ length: 5 }, (_, idx) => {
              const pr = existingProducts[idx];
              return `
                <div class="wo-slot-row" style="grid-template-columns:28px 1.1fr 0.85fr 0.9fr 0.85fr 0.7fr 0.85fr 0.85fr;">
                  <div class="wo-slot-num">${idx + 1}</div>
                  <input class="input" data-nc-name="${idx}" value="${escapeHtml(pr?.productName || '')}" placeholder="Producto">
                  <input class="input" data-nc-lab="${idx}" value="${escapeHtml(pr?.brand || pr?.lab || '')}" placeholder="Laboratorio">
                  <input class="input" data-nc-ing="${idx}" value="${escapeHtml(pr?.activeIngredient || '')}" placeholder="Ing. Activo">
                  <input class="input mono" data-nc-reg="${idx}" value="${escapeHtml(pr?.registryCode || pr?.registry || '')}" placeholder="Registro">
                  <input class="input mono" data-nc-lot="${idx}" value="${escapeHtml(pr?.lot || '')}" placeholder="Lote">
                  <input class="input" data-nc-dose="${idx}" value="${escapeHtml(pr?.dose || '')}" placeholder="Dosis / Cant.">
                  <select class="select" data-nc-method="${idx}">
                    ${APPLICATION_METHODS.map((m) => `<option value="${escapeHtml(m)}" ${(pr?.method || '') === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
                  </select>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Recomendaciones al Establecimiento</label>
            <textarea class="textarea" name="recommendations" id="nc-recs" style="min-height:56px;">${escapeHtml(existingCert?.recommendations || 'Mantener coladeras cubiertas, sellar aberturas bajo puertas y resguardar alimentos en envases herméticos.')}</textarea>
          </div>
          <div class="form-group">
            <label class="form-label">Encargado que Recibe *</label>
            <input class="input" name="clientSignerName" id="nc-signer-name" value="${escapeHtml(existingCert?.clientSignerName || initialClient?.contactName || '')}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Puesto</label>
            <input class="input" name="clientSignerRole" id="nc-signer-role" value="${escapeHtml(existingCert?.clientSignerRole || 'Responsable de Sucursal')}">
          </div>
          <div class="form-group full" style="margin-bottom:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <label class="form-label" style="margin:0;">Firma del Cliente (opcional)</label>
              <button type="button" class="btn btn-sm" id="nc-clear-sig">Limpiar</button>
            </div>
            <div class="sig-box"><canvas id="nc-client-sig" class="sig-canvas"></canvas></div>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="nc-save-btn">${icon('award', 15)} ${isEdit ? 'Guardar Cambios' : 'Generar Certificado'}</button>
    `,
    onMount(modalEl) {
      const cliSel = modalEl.querySelector('#nc-client-sel');
      const brSel = modalEl.querySelector('#nc-branch-sel');
      const sigCanvas = modalEl.querySelector('#nc-client-sig');
      if (sigCanvas) {
        clientSigPad = createSignaturePad(sigCanvas, { initialDataUrl: clientSigData, onChange: (url) => { clientSigData = url; } });
      }
      modalEl.querySelector('#nc-clear-sig')?.addEventListener('click', () => {
        clientSigPad?.clear();
        clientSigData = '';
      });

      const ncTechSel = modalEl.querySelector('#nc-tech-sel');
      const syncNcTechChips = (selectedId) => {
        modalEl.querySelectorAll('[data-pick-nc-tech]').forEach((b) => {
          const isSel = b.dataset.pickNcTech === selectedId;
          b.classList.toggle('btn-primary', isSel);
          const tObj = store.getActiveTenant().technicians.find((t) => t.id === b.dataset.pickNcTech);
          if (tObj) {
            b.innerHTML = `${isSel ? icon('check', 13) : icon('users', 13)} ${escapeHtml(tObj.name)}${tObj.signatureDataUrl ? '' : ' (sin firma)'}`;
          }
        });
      };
      modalEl.querySelectorAll('[data-pick-nc-tech]').forEach((b) => {
        b.addEventListener('click', () => {
          if (ncTechSel) ncTechSel.value = b.dataset.pickNcTech;
          syncNcTechChips(b.dataset.pickNcTech);
        });
      });

      cliSel?.addEventListener('change', (e) => {
        const cli = store.getActiveTenant().clients.find((c) => c.id === e.target.value);
        brSel.innerHTML = (cli?.branches || []).map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
        const sName = modalEl.querySelector('#nc-signer-name');
        if (sName && cli?.contactName) sName.value = cli.contactName;
      });

      modalEl.querySelector('#nc-quick-inv')?.addEventListener('change', (e) => {
        const inv = store.getActiveTenant().inventory.find((i) => i.id === e.target.value);
        if (!inv) return;
        let idx = -1;
        for (let i = 0; i < 5; i += 1) {
          if (!modalEl.querySelector(`[data-nc-name="${i}"]`)?.value.trim()) { idx = i; break; }
        }
        if (idx === -1) { showToast('Ya llenaste las 5 filas de productos.', 'warn'); e.target.value = ''; return; }
        modalEl.querySelector(`[data-nc-name="${idx}"]`).value = inv.name || '';
        modalEl.querySelector(`[data-nc-lab="${idx}"]`).value = inv.brand || '';
        modalEl.querySelector(`[data-nc-ing="${idx}"]`).value = inv.activeIngredient || '';
        modalEl.querySelector(`[data-nc-reg="${idx}"]`).value = inv.registryCode || '';
        modalEl.querySelector(`[data-nc-lot="${idx}"]`).value = inv.lot || '';
        modalEl.querySelector(`[data-nc-dose="${idx}"]`).value = 'Conforme etiqueta';
        e.target.value = '';
      });

      modalEl.querySelector('#nc-report-sel')?.addEventListener('change', (e) => {
        const rep = store.getActiveTenant().serviceReports.find((r) => r.id === e.target.value);
        if (!rep) return;
        cliSel.value = rep.clientId;
        const cli = store.getActiveTenant().clients.find((c) => c.id === rep.clientId);
        brSel.innerHTML = (cli?.branches || []).map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
        if (rep.branchId) brSel.value = rep.branchId;
        if (rep.technicianId && ncTechSel) {
          ncTechSel.value = rep.technicianId;
          syncNcTechChips(rep.technicianId);
        }
        if (rep.areasTreated) modalEl.querySelector('#nc-areas').value = rep.areasTreated;
        if (rep.recommendations) modalEl.querySelector('#nc-recs').value = rep.recommendations;
        if (rep.otherPests) modalEl.querySelector('#nc-other-pests').value = rep.otherPests;
        if (rep.clientSignerName) modalEl.querySelector('#nc-signer-name').value = rep.clientSignerName;
        if (rep.clientSignerRole) modalEl.querySelector('#nc-signer-role').value = rep.clientSignerRole;
        if (rep.reentryHours !== undefined) modalEl.querySelector('#nc-reentry').value = rep.reentryHours;
        if (rep.checkIn?.timestamp) modalEl.querySelector('#nc-start-time').value = formatTimeShort(rep.checkIn.timestamp, region.locale);
        if (rep.checkOut?.timestamp) modalEl.querySelector('#nc-end-time').value = formatTimeShort(rep.checkOut.timestamp, region.locale);
        const acts = (rep.activitiesExecuted || []).map((a) => a.activity).filter(Boolean).join(', ');
        if (acts) modalEl.querySelector('#nc-activities').value = acts;
        const repPests = new Set(rep.pestTargets || []);
        modalEl.querySelectorAll('input[name="pestTargets"]').forEach((chk) => { chk.checked = repPests.has(chk.value); });
        const chems = (rep.chemicalApplications || []).slice(0, 5);
        for (let i = 0; i < 5; i += 1) {
          const c = chems[i];
          modalEl.querySelector(`[data-nc-name="${i}"]`).value = c?.productName || '';
          modalEl.querySelector(`[data-nc-lab="${i}"]`).value = c?.lab || '';
          modalEl.querySelector(`[data-nc-ing="${i}"]`).value = c?.activeIngredient || '';
          modalEl.querySelector(`[data-nc-reg="${i}"]`).value = c?.registry || '';
          modalEl.querySelector(`[data-nc-lot="${i}"]`).value = c?.lot || '';
          modalEl.querySelector(`[data-nc-dose="${i}"]`).value = c ? `${c.dose || ''}${c.qty ? ` (${c.qty} ${c.unit || ''})` : ''}` : '';
        }
        if (rep.clientSignature) clientSigData = rep.clientSignature;
        showToast(`Datos precargados desde ${rep.folio}.`, 'ok');
      });

      modalEl.querySelector('#nc-save-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#new-cert-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const issuedAt = String(fd.get('issuedAt') || today);
        const startT = String(fd.get('startTime') || '');
        const endT = String(fd.get('endTime') || '');
        const repId = modalEl.querySelector('#nc-report-sel')?.value || null;
        const repObj = repId ? store.getActiveTenant().serviceReports.find((r) => r.id === repId) : null;
        const techObj = store.getActiveTenant().technicians.find((t) => t.id === String(fd.get('technicianId')));

        const productsApplied = [];
        for (let i = 0; i < 5; i += 1) {
          const productName = modalEl.querySelector(`[data-nc-name="${i}"]`)?.value.trim() || '';
          if (!productName) continue;
          productsApplied.push({
            productName,
            brand: modalEl.querySelector(`[data-nc-lab="${i}"]`)?.value.trim() || '',
            activeIngredient: modalEl.querySelector(`[data-nc-ing="${i}"]`)?.value.trim() || '',
            registryCode: modalEl.querySelector(`[data-nc-reg="${i}"]`)?.value.trim() || '',
            lot: modalEl.querySelector(`[data-nc-lot="${i}"]`)?.value.trim() || '',
            dose: modalEl.querySelector(`[data-nc-dose="${i}"]`)?.value.trim() || 'Conforme etiqueta',
            qtyUsed: 'Aplicado en sitio',
            method: modalEl.querySelector(`[data-nc-method="${i}"]`)?.value || 'Aspersión dirigida'
          });
        }

        const payload = {
          serviceCategory: String(fd.get('serviceCategory') || 'Control de Plagas'),
          sectorType: String(fd.get('sectorType') || 'Comercial'),
          clientId: String(fd.get('clientId')),
          branchId: String(fd.get('branchId')),
          technicianId: String(fd.get('technicianId')),
          technicianName: techObj?.name || existingCert?.technicianName || 'Técnico Certificado',
          techSignature: techObj?.signatureDataUrl || existingCert?.techSignature || '',
          issuedAt,
          nextServiceDate: String(fd.get('nextServiceDate')),
          serviceStartAt: startT ? `${issuedAt}T${startT}:00` : '',
          serviceEndAt: endT ? `${issuedAt}T${endT}:00` : '',
          reentryHours: Number(fd.get('reentryHours') ?? 2),
          pestTargets: fd.getAll('pestTargets'),
          otherPests: String(fd.get('otherPests') || '').trim(),
          activitiesSummary: String(fd.get('activitiesSummary') || '').trim(),
          areasTreated: String(fd.get('areasTreated') || '').trim(),
          recommendations: String(fd.get('recommendations') || '').trim(),
          productsApplied,
          clientSignerName: String(fd.get('clientSignerName') || '').trim(),
          clientSignerRole: String(fd.get('clientSignerRole') || '').trim(),
          clientSignature: clientSigData
        };

        if (isEdit) {
          const updated = store.updateCertificate(existingCert.id, payload);
          closeModal();
          showToast(`Certificado ${existingCert.folio} actualizado.`, 'ok');
          if (onSaved) onSaved(updated || existingCert);
        } else {
          const cert = store.createCertificate({
            ...payload,
            reportId: repObj?.id || null,
            workOrderId: repObj?.workOrderId || null,
            devicesCount: (repObj?.stationReadings || []).length || 0
          });
          closeModal();
          showToast(`Certificado ${cert.folio} emitido correctamente.`, 'ok');
          if (onSaved) onSaved(cert);
        }
      });
    }
  });
}

function openSendCertificateEmailModal(cert) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const client = tenant.clients.find((c) => c.id === cert.clientId);
  const branch = client?.branches.find((b) => b.id === cert.branchId);
  const savedProvider = tenant.company.emailProvider || 'gmail';

  const defaultSubject = `Certificado de Servicio ${cert.folio} — ${tenant.company.name}`;
  const defaultBody = [
    `Hola ${client?.contactName || ''},`,
    '',
    `Adjuntamos el Certificado de Control de Plagas ${cert.folio} (${region.certificateMode === 'NOM256' ? 'NOM-256-SSA1-2012' : region.authorityName}) correspondiente a ${client?.businessName || ''} (${branch?.name || ''}):`,
    '',
    `Fecha de expedición: ${formatDate(cert.issuedAt, region.locale)}`,
    `Vigencia / Próximo servicio: ${formatDate(cert.nextServiceDate, region.locale)}`,
    `Áreas tratadas: ${cert.areasTreated || '—'}`,
    `Tiempo de reingreso: ${cert.reentryHours} hora(s)`,
    '',
    'Quedamos a tus órdenes para cualquier consulta o auditoría.',
    'Saludos,',
    `${tenant.company.name}`,
    tenant.company.phone ? `Tel: +${region.phonePrefix} ${tenant.company.phone}` : '',
    tenant.company.email ? `Email: ${tenant.company.email}` : ''
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');

  openModal({
    title: `Enviar Certificado ${cert.folio} por Email`,
    size: 'md',
    bodyHtml: `
      <form id="cert-email-form">
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Servidor / App de Correo *</label>
            <select class="select" name="provider" id="cert-email-provider">
              ${EMAIL_PROVIDERS.map((p) => `<option value="${p.id}" ${p.id === savedProvider ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Para (Correo del cliente) *</label>
            <input type="email" class="input" name="to" value="${escapeHtml(client?.email || '')}" placeholder="cliente@empresa.com" required>
          </div>
          <div class="form-group full">
            <label class="form-label">Asunto *</label>
            <input class="input" name="subject" value="${escapeHtml(defaultSubject)}" required>
          </div>
          <div class="form-group full" style="margin-bottom:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <label class="form-label" style="margin:0;">Mensaje</label>
              <button type="button" class="btn btn-sm" id="cert-email-copy-btn">Copiar texto</button>
            </div>
            <textarea class="textarea" name="body" style="min-height:175px;">${escapeHtml(defaultBody)}</textarea>
          </div>
        </div>
        <div class="alert alert-info" style="margin-top:10px;margin-bottom:0;">
          <span>Al abrir tu correo, se descargará automáticamente el PDF <strong>Certificado-${escapeHtml(cert.folio)}.pdf</strong> para que solo lo adjuntes.</span>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="cert-confirm-email-btn">${icon('mail', 15)} Abrir Correo y Descargar PDF</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#cert-email-copy-btn')?.addEventListener('click', async () => {
        const body = modalEl.querySelector('textarea[name="body"]')?.value || '';
        try {
          await navigator.clipboard.writeText(body);
          showToast('Texto copiado al portapapeles.', 'ok');
        } catch {
          showToast('Selecciona y copia el texto del recuadro.', 'info');
        }
      });

      modalEl.querySelector('#cert-confirm-email-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const form = modalEl.querySelector('#cert-email-form');
        if (!form.reportValidity()) return;
        btn.disabled = true;
        btn.textContent = 'Generando PDF y abriendo correo...';
        const fd = new FormData(form);
        const providerId = String(fd.get('provider') || 'gmail');
        const to = String(fd.get('to') || '').trim();
        const subject = String(fd.get('subject') || '').trim();
        const body = String(fd.get('body') || '');
        const provider = EMAIL_PROVIDERS.find((p) => p.id === providerId) || EMAIL_PROVIDERS[0];

        store.updateCompanyConfig({ emailProvider: provider.id });

        const res = await sendEmailWithOptionalPdf({
          provider,
          to,
          subject,
          body,
          htmlContent: buildCertificateHTML(cert),
          fileName: `Certificado-${cert.folio}`,
          category: 'Certificados',
          title: `Certificado ${cert.folio}`,
          clientId: client?.id || null,
          clientName: client?.businessName || 'Cliente'
        });

        if (!res.ok) {
          btn.disabled = false;
          btn.textContent = 'Generar PDF y Enviar';
          return;
        }
        closeModal();
      });
    }
  });
}

export function renderCertificates(container, { navigate, params = {} }) {
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  if (params.certId) selectedCertId = params.certId;
  const activeCert = selectedCertId
    ? tenant.certificates.find((c) => c.id === selectedCertId)
    : tenant.certificates[0];

  const list = tenant.certificates.filter((c) => (filterClientId === 'Todos' ? true : c.clientId === filterClientId));
  const activeClient = activeCert ? tenant.clients.find((c) => c.id === activeCert.clientId) : null;
  const waMsg = activeCert
    ? `Hola ${activeClient?.contactName || ''}, compartimos el resumen de tu Certificado de Servicio (${region.certificateMode === 'NOM256' ? 'NOM-256-SSA1-2012' : region.authorityName}) folio ${activeCert.folio}, vigente al ${formatDate(activeCert.nextServiceDate, region.locale)}.`
    : '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Certificados (${region.certificateMode === 'NOM256' ? 'NOM-256-SSA1-2012' : `Plantilla LATAM — ${escapeHtml(region.name)}`})</h2>
        <p class="text-muted text-sm">Adaptación automática al país activo (${escapeHtml(region.authorityName)} · ${escapeHtml(region.registryLabel)}).</p>
      </div>
      <div class="page-header-actions">
        ${state.role === 'admin' ? `<button class="btn btn-primary" id="new-cert-btn">${icon('plus', 15)} Nuevo Certificado</button>` : ''}
        ${activeCert ? `
          <button class="btn" id="preview-cert-btn">${icon('eye', 15)} Vista Previa</button>
          ${state.role === 'admin' ? `<button class="btn" id="edit-cert-btn">${icon('edit', 15)} Editar Certificado</button>` : ''}
          ${hasLocalFolderSupport() ? `<button class="btn ${getLinkedFolderName() ? 'btn-ok' : ''}" id="cert-link-folder-btn" title="Vincular carpeta de respaldo en tu PC">${icon('folder', 14)} <span id="cert-folder-lbl">${getLinkedFolderName() ? `PC: ${escapeHtml(getLinkedFolderName())}` : 'Carpeta PC'}</span></button>` : ''}
          <a class="btn btn-whatsapp" href="${buildWhatsAppUrl(activeClient?.whatsapp, waMsg, region.phonePrefix)}" target="_blank" rel="noopener">${icon('message-circle', 15)} WhatsApp</a>
          <button class="btn" id="email-cert-btn">${icon('mail', 15)} Email</button>
          <button class="btn" id="print-cert-btn">${icon('printer', 15)} Imprimir</button>
          <button class="btn btn-primary" id="save-cert-pdf-btn">${icon('download', 15)} Guardar PDF</button>
          ${state.role === 'admin' ? `<button class="btn btn-danger" id="del-cert-btn" title="Eliminar certificado">${icon('trash', 15)}</button>` : ''}
        ` : ''}
      </div>
    </div>

    <div class="card">
      <div class="filter-bar" style="margin-bottom:0;">
        <select class="select" id="cert-client-filter">
          <option value="Todos">Todos los clientes</option>
          ${tenant.clients.map((c) => `<option value="${c.id}" ${filterClientId === c.id ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
        </select>
        <div class="badge-list">
          ${list.map((c) => `<button type="button" class="btn btn-sm ${activeCert?.id === c.id ? 'btn-primary' : ''}" data-select-cert="${c.id}">${escapeHtml(c.folio)}</button>`).join('')}
        </div>
      </div>
    </div>

    ${activeCert ? buildCertificateHTML(activeCert) : '<div class="card"><p class="text-muted">Aún no hay certificados emitidos en esta empresa.</p></div>'}
  `;

  container.querySelector('#cert-client-filter')?.addEventListener('change', (e) => {
    filterClientId = e.target.value;
    const first = tenant.certificates.find((c) => filterClientId === 'Todos' || c.clientId === filterClientId);
    selectedCertId = first?.id || null;
    renderCertificates(container, { navigate });
  });
  container.querySelectorAll('[data-select-cert]').forEach((btn) => btn.addEventListener('click', () => { selectedCertId = btn.dataset.selectCert; renderCertificates(container, { navigate }); }));
  restoreDirHandle().then((dir) => {
    const lbl = container.querySelector('#cert-folder-lbl');
    const btn = container.querySelector('#cert-link-folder-btn');
    if (dir && lbl && btn) {
      lbl.textContent = `PC: ${dir.name}`;
      btn.classList.add('btn-ok');
    }
  });
  container.querySelector('#cert-link-folder-btn')?.addEventListener('click', async () => {
    const dir = await linkLocalBackupFolder();
    if (dir) renderCertificates(container, { navigate });
  });
  container.querySelector('#email-cert-btn')?.addEventListener('click', () => { if (activeCert) openSendCertificateEmailModal(activeCert); });
  container.querySelector('#print-cert-btn')?.addEventListener('click', () => { if (activeCert) printDocument(buildCertificateHTML(activeCert), `Certificado-${activeCert.folio}`); });
  container.querySelector('#save-cert-pdf-btn')?.addEventListener('click', async () => {
    if (!activeCert) return;
    await saveDocumentPDF({
      htmlContent: buildCertificateHTML(activeCert),
      fileName: `Certificado-${activeCert.folio}`,
      category: 'Certificados',
      title: `Certificado ${activeCert.folio}`,
      clientId: activeClient?.id || null,
      clientName: activeClient?.businessName || 'Cliente'
    });
  });
  container.querySelector('#preview-cert-btn')?.addEventListener('click', () => {
    if (!activeCert) return;
    openDocumentPreviewModal({
      title: `Vista Previa — Certificado ${activeCert.folio}`,
      fileName: `Certificado-${activeCert.folio}`,
      category: 'Certificados',
      clientId: activeClient?.id || null,
      clientName: activeClient?.businessName || 'Cliente',
      htmlContent: buildCertificateHTML(activeCert)
    });
  });
  container.querySelector('#new-cert-btn')?.addEventListener('click', () => {
    openCertificateModal({
      onSaved(cert) {
        selectedCertId = cert.id;
        filterClientId = 'Todos';
        renderCertificates(container, { navigate });
      }
    });
  });
  container.querySelector('#edit-cert-btn')?.addEventListener('click', () => {
    if (!activeCert) return;
    openCertificateModal({
      existingCert: activeCert,
      onSaved() {
        renderCertificates(container, { navigate });
      }
    });
  });
  container.querySelector('#del-cert-btn')?.addEventListener('click', () => {
    if (!activeCert) return;
    if (window.confirm(`¿Eliminar el certificado ${activeCert.folio}?`)) {
      store.deleteCertificate(activeCert.id);
      selectedCertId = null;
      showToast(`Certificado ${activeCert.folio} eliminado.`, 'info');
      renderCertificates(container, { navigate });
    }
  });
}
