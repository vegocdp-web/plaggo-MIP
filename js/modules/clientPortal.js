import { openDocumentPreviewModal } from '../components/documentExporter.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { renderQRCodeSVG } from '../qr.js';
import { getCountryConfig } from '../regions.js';
import { store } from '../store.js';
import {
  deleteCloudClientDocument,
  fetchClientPortalRequests,
  fetchCloudClientDocuments,
  fetchTenantClientPortals,
  fetchTenantClientRequests,
  getSignedClientDocumentUrl,
  sendCloudEmail,
  sendPublicEventEmail,
  submitClientPortalRequest,
  toggleCloudClientDocumentVisibility,
  updateTenantClientRequest,
  uploadAndSaveClientDocument,
  upsertCloudClientPortal
} from '../supabaseClient.js';
import {
  buildWhatsAppUrl,
  encodeVerifyPayload,
  escapeHtml,
  formatDate,
  formatDateTime,
  formatMoney,
  formatTimeShort,
  renderCompanyContactLine,
  renderCompanyDocLogo,
  sanitizeDocUrl,
  sanitizeImageSrc
} from '../utils.js';
import { applyBrandingTheme } from './customization.js';

let portalTab = 'overview';
let portalRequestsLoadedKey = '';
let portalRequestsLoading = false;
let portalsCache = new Map();
let portalsCacheTenantId = '';
let portalsLoaded = false;

const CLIENT_DOC_CATEGORIES = [
  'Factura SAT (PDF)',
  'XML Fiscal (SAT)',
  'Contrato / Póliza',
  'Plano / Croquis',
  'Carta Garantía',
  'Otro Documento'
];

function fmtBytes(bytes = 0) {
  const b = Number(bytes || 0);
  if (b <= 0) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

async function openClientDocViewer(doc, { isPortal = false, authCreds = null } = {}) {
  const name = doc.file_name || doc.fileName || 'documento';
  const mime = doc.file_mime || doc.fileMime || '';

  if (!doc.fileDataUrl && doc.file_path) {
    openModal({
      title: doc.title || name,
      size: 'md',
      bodyHtml: `<div class="text-sm text-muted" style="padding:18px 4px;text-align:center;">Generando enlace temporal cifrado...</div>`,
      footerHtml: `<button type="button" class="btn" data-modal-close>Cerrar</button>`
    });
  }

  const rawUrl = await getSignedClientDocumentUrl({ doc, isPortal, authCreds });
  const safeUrl = sanitizeDocUrl(rawUrl);
  const isPdf = /pdf/i.test(mime) || /\.pdf$/i.test(name) || /^data:application\/pdf/i.test(rawUrl);
  const isImg = /^image\//i.test(mime) || /\.(png|jpe?g|webp|gif)$/i.test(name) || /^data:image\//i.test(rawUrl);
  const safeImgUrl = isImg ? sanitizeImageSrc(rawUrl) : '';

  openModal({
    title: doc.title || name,
    size: 'lg',
    bodyHtml: `
      <div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <span class="badge badge-primary">${escapeHtml(doc.category || 'Documento')}</span>
        ${(doc.reference_code || doc.referenceCode) ? `<span class="mono badge">Folio: ${escapeHtml(doc.reference_code || doc.referenceCode)}</span>` : ''}
        <span class="text-xs text-muted">${escapeHtml(name)}</span>
      </div>
      ${doc.notes ? `<div class="text-xs text-secondary" style="margin-bottom:10px;">${escapeHtml(doc.notes)}</div>` : ''}
      ${!safeUrl ? '<div class="alert alert-warn"><span class="text-xs">Archivo no disponible o acceso expirado.</span></div>'
        : isPdf
          ? `<iframe src="${safeUrl}" style="width:100%;height:460px;border:1px solid var(--border);border-radius:8px;background:#fff;"></iframe>`
          : safeImgUrl
            ? `<div style="text-align:center;"><img src="${safeImgUrl}" alt="${escapeHtml(doc.title || name)}" style="max-width:100%;max-height:460px;border-radius:8px;border:1px solid var(--border);object-fit:contain;"></div>`
            : `<div class="alert alert-info"><div class="text-sm">Este archivo (<strong>${escapeHtml(name)}</strong>) no tiene vista previa directa en navegador. Presiona <strong>Descargar Archivo</strong> para abrirlo o guardarlo.</div></div>`}
    `,
    footerHtml: `
      ${safeUrl ? `<a class="btn btn-primary" href="${safeUrl}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(name)}">${icon('download', 15)} Descargar Archivo</a>` : ''}
      <button type="button" class="btn" data-modal-close>Cerrar</button>
    `
  });
}

function getRegionForCompany(company) {
  return getCountryConfig(company?.countryCode || 'MX');
}

function getBasePortalUrl(token) {
  return `${window.location.origin}${window.location.pathname}#portal=${encodeURIComponent(token)}`;
}

function buildPortalCertHTML(cert, data) {
  const company = data.company || {};
  const client = data.client || {};
  const region = getRegionForCompany(company);
  const branch = (client.branches || []).find((b) => b.id === cert.branchId);
  const rep = (data.serviceReports || []).find((r) => r.id === cert.reportId);
  const wo = (data.workOrders || []).find((w) => w.id === cert.workOrderId);
  const isNom256 = region.certificateMode === 'NOM256';
  const allStandards = [...(client.localStandards || []), ...(client.internationalStandards || [])];
  const pestList = [...(cert.pestTargets || []), ...(cert.otherPests ? [cert.otherPests] : [])];
  const startAt = cert.serviceStartAt || rep?.checkIn?.timestamp || '';
  const endAt = cert.serviceEndAt || rep?.checkOut?.timestamp || '';
  const serviceCategory = cert.serviceCategory || 'Control de Plagas';
  const sectorType = cert.sectorType || 'Comercial';
  const verifyToken = cert.verifyToken || encodeVerifyPayload({
    f: cert.folio,
    n: isNom256 ? 'NOM-256-SSA1-2012 (México)' : region.name,
    e: company.name || '',
    l: company.sanitaryLicense || '',
    r: company.taxId || '',
    c: client.businessName || '',
    b: branch?.name || '',
    s: `${serviceCategory} (${sectorType})`,
    p: pestList.join(', ') || 'General',
    i: formatDate(cert.issuedAt, region.locale),
    v: formatDate(cert.nextServiceDate, region.locale),
    o: `${company.sanitaryOfficer || ''}${company.sanitaryOfficerId ? ` (${company.sanitaryOfficerId})` : ''}`,
    t: cert.technicianName || ''
  });
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const verifyUrl = verifyToken ? `${baseUrl}#verify=${encodeURIComponent(verifyToken)}` : cert.folio;
  const qrSvg = renderQRCodeSVG(verifyUrl, 86);

  return `
    <div class="doc-sheet cert-landscape">
      <div class="doc-header">
        <div style="display:flex;align-items:flex-start;gap:12px;min-width:0;flex:1;">
          ${renderCompanyDocLogo(company, 52)}
          <div style="min-width:0;">
            <div class="text-xs fw-700" style="color:var(--primary);">
              ${isNom256
                ? `CERTIFICADO DE ${escapeHtml(serviceCategory.toUpperCase())} — NOM-256-SSA1-2012 (MÉXICO)`
                : `CERTIFICADO OFICIAL DE ${escapeHtml(serviceCategory.toUpperCase())} — ${escapeHtml(region.name.toUpperCase())}`}
            </div>
            <h2 style="margin:2px 0;font-size:16px;">${escapeHtml(company.name || '')}</h2>
            <div class="text-xs text-secondary">${escapeHtml(company.address || '')}</div>
            <div class="text-xs">
              <strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(company.taxId || '—')}</span> &bull;
              <strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono fw-700">${escapeHtml(company.sanitaryLicense || '—')}</span>
              ${renderCompanyContactLine(company, region) ? ` &bull; ${renderCompanyContactLine(company, region)}` : ''}
            </div>
            <div class="text-xs">
              <strong>Responsable Técnico / Sanitario:</strong> ${escapeHtml(company.sanitaryOfficer || '—')} ${company.sanitaryOfficerId ? `(${escapeHtml(company.sanitaryOfficerId)})` : ''}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;flex-shrink:0;">
          <div style="text-align:right;">
            <div class="mono" style="font-size:17px;font-weight:700;color:var(--primary);white-space:nowrap;">${escapeHtml(cert.folio)}</div>
            <div class="text-xs">Expedición: <strong>${formatDate(cert.issuedAt, region.locale)}</strong></div>
            <div class="text-xs">Vigencia / Próximo: <strong>${formatDate(cert.nextServiceDate, region.locale)}</strong></div>
          </div>
          <a href="${escapeHtml(verifyUrl)}" target="_blank" rel="noopener" style="display:inline-block;border:1px solid var(--border);padding:3px;border-radius:6px;text-align:center;text-decoration:none;color:inherit;">
            ${qrSvg}
            <div class="mono" style="font-size:8px;margin-top:1px;">VERIFICAR QR</div>
          </a>
        </div>
      </div>

      <div class="grid-2" style="gap:12px;">
        <div class="doc-section">
          <div class="doc-section-title">1. Datos del Establecimiento</div>
          <div class="text-sm"><strong>Razón Social:</strong> ${escapeHtml(client.businessName || '')}</div>
          <div class="text-sm"><strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(client.taxId || '—')}</span> &bull; <strong>Área:</strong> ${escapeHtml(sectorType)}</div>
          <div class="text-sm"><strong>Sucursal / Planta:</strong> ${escapeHtml(branch?.name || 'Matriz')} &bull; <strong>Contacto:</strong> ${escapeHtml(client.contactName || '—')}</div>
          <div class="text-sm"><strong>Domicilio:</strong> ${escapeHtml(branch?.address || client.address || '—')}</div>
          <div class="text-sm"><strong>Normativas:</strong> ${escapeHtml(allStandards.join(', ') || 'Estándar MIP')}</div>
        </div>
        <div class="doc-section">
          <div class="doc-section-title">2. Alcance del Servicio y Horario</div>
          <div class="text-sm"><strong>Tipo de servicio:</strong> ${escapeHtml(serviceCategory)} &bull; <strong>Fecha:</strong> ${formatDate(cert.issuedAt, region.locale)}</div>
          <div class="text-sm"><strong>Horario en sitio:</strong> <span class="mono">${startAt ? formatTimeShort(startAt, region.locale) : '—'}</span> a <span class="mono">${endAt ? formatTimeShort(endAt, region.locale) : '—'}</span> &bull; <strong>Reingreso:</strong> ${escapeHtml(cert.reentryHours || 2)} h</div>
          <div class="text-sm"><strong>Plagas objetivo:</strong> ${escapeHtml(pestList.join(', ') || 'General')}</div>
          <div class="text-sm"><strong>Áreas tratadas:</strong> ${escapeHtml(cert.areasTreated || wo?.areas || 'Según orden de servicio')}</div>
        </div>
      </div>

      <div class="doc-section">
        <div class="doc-section-title">3. Productos Aplicados (${escapeHtml(region.registryLabel)})</div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Producto</th><th>Laboratorio</th><th>Ingrediente Activo</th><th>${escapeHtml(region.registryLabel)}</th><th>Lote</th><th>Dosis</th><th>Método</th></tr>
            </thead>
            <tbody>
              ${(cert.productsApplied || []).length === 0
                ? '<tr><td colspan="7" class="text-muted text-sm">Control físico / monitoreo sin aplicación química.</td></tr>'
                : (cert.productsApplied || []).map((p) => `
                  <tr>
                    <td class="fw-600">${escapeHtml(p.productName || p.name || '')}</td>
                    <td>${escapeHtml(p.brand || p.lab || '—')}</td>
                    <td>${escapeHtml(p.activeIngredient || '—')}</td>
                    <td class="mono">${escapeHtml(p.registryCode || '—')}</td>
                    <td class="mono">${escapeHtml(p.batch || '—')}</td>
                    <td>${escapeHtml(p.dose || '—')}</td>
                    <td>${escapeHtml(p.method || '—')}</td>
                  </tr>
                `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${cert.observations ? `
        <div class="doc-section">
          <div class="doc-section-title">4. Observaciones y Recomendaciones</div>
          <div class="text-sm">${escapeHtml(cert.observations)}</div>
        </div>
      ` : ''}

      <div class="doc-signatures">
        <div class="doc-sig-box">
          ${sanitizeImageSrc(company.sanitaryOfficerSignature) ? `<img src="${sanitizeImageSrc(company.sanitaryOfficerSignature)}" alt="Firma Responsable">` : '<div style="height:44px;"></div>'}
          <div class="doc-sig-line">${escapeHtml(company.sanitaryOfficer || 'Responsable Técnico')}</div>
        </div>
        <div class="doc-sig-box">
          ${sanitizeImageSrc(cert.technicianSignature || cert.techSignature) ? `<img src="${sanitizeImageSrc(cert.technicianSignature || cert.techSignature)}" alt="Firma Técnico">` : '<div style="height:44px;"></div>'}
          <div class="doc-sig-line">${escapeHtml(cert.technicianName || 'Técnico Aplicador')}</div>
        </div>
        <div class="doc-sig-box">
          ${sanitizeImageSrc(cert.clientSignature) ? `<img src="${sanitizeImageSrc(cert.clientSignature)}" alt="Firma Cliente">` : '<div style="height:44px;"></div>'}
          <div class="doc-sig-line">${escapeHtml(cert.clientSignerName || client.contactName || 'Recibió Cliente')}</div>
        </div>
      </div>
    </div>
  `;
}

function buildPortalReportHTML(rep, data) {
  const company = data.company || {};
  const client = data.client || {};
  const region = getRegionForCompany(company);
  const branch = (client.branches || []).find((b) => b.id === rep.branchId);
  const stations = Array.isArray(rep.stationReadings) ? rep.stationReadings : [];
  const photos = Array.isArray(rep.photos) ? rep.photos : [];
  const used = Array.isArray(rep.productsUsed) ? rep.productsUsed : [];

  return `
    <div class="doc-sheet">
      <div class="doc-header">
        <div style="display:flex;align-items:flex-start;gap:12px;">
          ${renderCompanyDocLogo(company, 50)}
          <div>
            <div class="text-xs fw-700" style="color:var(--primary);">REPORTE TÉCNICO DE SERVICIO EN CAMPO</div>
            <h2 style="margin:2px 0;font-size:16px;">${escapeHtml(company.name || '')}</h2>
            <div class="text-xs text-secondary">${escapeHtml(company.address || '')}</div>
            <div class="text-xs"><strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono">${escapeHtml(company.sanitaryLicense || '—')}</span></div>
          </div>
        </div>
        <div style="text-align:right;">
          <div class="mono" style="font-size:16px;font-weight:700;color:var(--primary);">${escapeHtml(rep.folio || rep.id)}</div>
          <div class="text-xs">Fecha: <strong>${escapeHtml(formatDate(rep.date || rep.checkIn?.timestamp, region.locale))}</strong></div>
          <div class="text-xs">Técnico: <strong>${escapeHtml(rep.technicianName || 'Técnico')}</strong></div>
        </div>
      </div>

      <div class="doc-section">
        <div class="doc-section-title">1. Cliente y Visita</div>
        <div class="text-sm"><strong>Cliente:</strong> ${escapeHtml(client.businessName || '')} &bull; <strong>Sucursal:</strong> ${escapeHtml(branch?.name || 'Matriz')}</div>
        <div class="text-sm"><strong>Entrada:</strong> ${escapeHtml(rep.checkIn?.timestamp ? formatDateTime(rep.checkIn.timestamp, region.locale) : '—')} &bull; <strong>Salida:</strong> ${escapeHtml(rep.checkOut?.timestamp ? formatDateTime(rep.checkOut.timestamp, region.locale) : '—')}</div>
        ${rep.summary || rep.findings ? `<div class="text-sm" style="margin-top:6px;"><strong>Hallazgos / Resumen:</strong> ${escapeHtml(rep.findings || rep.summary)}</div>` : ''}
        ${rep.recommendations ? `<div class="text-sm" style="margin-top:4px;"><strong>Recomendaciones:</strong> ${escapeHtml(rep.recommendations)}</div>` : ''}
      </div>

      ${used.length > 0 ? `
        <div class="doc-section">
          <div class="doc-section-title">2. Productos Aplicados</div>
          <table class="table">
            <thead><tr><th>Producto</th><th>${escapeHtml(region.registryLabel)}</th><th>Dosis / Cantidad</th><th>Método</th></tr></thead>
            <tbody>
              ${used.map((p) => `
                <tr>
                  <td class="fw-600">${escapeHtml(p.productName || p.name || '')}</td>
                  <td class="mono">${escapeHtml(p.registryCode || '—')}</td>
                  <td>${escapeHtml(p.quantity || p.dose || '—')} ${escapeHtml(p.unit || '')}</td>
                  <td>${escapeHtml(p.method || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}

      ${stations.length > 0 ? `
        <div class="doc-section">
          <div class="doc-section-title">3. Revisión de Estaciones y Trampas (${stations.length})</div>
          <table class="table">
            <thead><tr><th>Código</th><th>Tipo</th><th>Área</th><th>Consumo / Actividad</th><th>Notas</th></tr></thead>
            <tbody>
              ${stations.map((s) => `
                <tr>
                  <td class="mono fw-600">${escapeHtml(s.code || s.stationCode || '—')}</td>
                  <td>${escapeHtml(s.type || '—')}</td>
                  <td>${escapeHtml(s.area || '—')}</td>
                  <td>${escapeHtml(s.consumption || s.activity || s.status || 'Sin actividad')}</td>
                  <td>${escapeHtml(s.notes || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}

      ${photos.length > 0 ? `
        <div class="doc-section">
          <div class="doc-section-title">4. Evidencia Fotográfica (${photos.length})</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px;">
            ${photos.map((ph) => {
              const safePh = sanitizeImageSrc(ph.dataUrl);
              return `
              <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;background:#fff;">
                ${safePh ? `<img src="${safePh}" alt="${escapeHtml(ph.caption || 'Evidencia')}" style="width:100%;height:120px;object-fit:cover;display:block;">` : ''}
                ${ph.caption ? `<div style="padding:5px 7px;font-size:10px;">${escapeHtml(ph.caption)}</div>` : ''}
              </div>
            `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <div class="doc-signatures">
        <div class="doc-sig-box">
          ${sanitizeImageSrc(rep.techSignature) ? `<img src="${sanitizeImageSrc(rep.techSignature)}" alt="Firma Técnico">` : '<div style="height:44px;"></div>'}
          <div class="doc-sig-line">${escapeHtml(rep.technicianName || 'Técnico Aplicador')}</div>
        </div>
        <div class="doc-sig-box">
          ${sanitizeImageSrc(rep.clientSignature) ? `<img src="${sanitizeImageSrc(rep.clientSignature)}" alt="Firma Cliente">` : '<div style="height:44px;"></div>'}
          <div class="doc-sig-line">${escapeHtml(rep.clientSignerName || client.contactName || 'Recibió Cliente')}</div>
        </div>
      </div>
    </div>
  `;
}

function openAuditDocViewer(doc) {
  const safeDocUrl = sanitizeDocUrl(doc.fileDataUrl);
  const safeImgUrl = sanitizeImageSrc(doc.fileDataUrl);
  const isPdf = /pdf/i.test(doc.fileMime || '') || /\.pdf$/i.test(doc.fileName || '') || /^data:application\/pdf/i.test(doc.fileDataUrl || '');
  openModal({
    title: doc.title || 'Documento Sanitario',
    size: 'lg',
    bodyHtml: `
      <div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <span class="badge badge-primary">${escapeHtml(doc.category || 'Documento')}</span>
        ${doc.code ? `<span class="mono badge">${escapeHtml(doc.code)}</span>` : ''}
        ${doc.fileName ? `<span class="text-xs text-muted">${escapeHtml(doc.fileName)}</span>` : ''}
      </div>
      ${safeDocUrl ? (
        isPdf
          ? `<iframe src="${safeDocUrl}" style="width:100%;height:460px;border:1px solid var(--border);border-radius:8px;background:#fff;"></iframe>`
          : (safeImgUrl ? `<div style="text-align:center;"><img src="${safeImgUrl}" alt="${escapeHtml(doc.title)}" style="max-width:100%;max-height:460px;border-radius:8px;border:1px solid var(--border);object-fit:contain;"></div>` : '')
      ) : `
        <div class="alert alert-info">
          <div class="text-sm">Este registro no tiene un archivo adjunto cargado todavía. Puedes solicitar una copia directa a tu proveedor.</div>
        </div>
      `}
    `,
    footerHtml: `
      ${safeDocUrl ? `<a class="btn btn-primary" href="${safeDocUrl}" download="${escapeHtml(doc.fileName || `${doc.title || 'documento'}.pdf`)}">${icon('download', 15)} Descargar Archivo</a>` : ''}
      <button type="button" class="btn" data-modal-close>Cerrar</button>
    `
  });
}

function computeClientTrendStats(reports) {
  const levels = { 'Sin actividad': 0, Menor: 0, Moderada: 0, Mayor: 0 };
  const pests = {};
  for (const r of reports || []) {
    for (const s of r.stationReadings || []) {
      const c = String(s.consumption || s.activity || 'Sin actividad');
      if (/mayor|alta/i.test(c)) levels.Mayor += 1;
      else if (/moderad|media/i.test(c)) levels.Moderada += 1;
      else if (/menor|baja/i.test(c)) levels.Menor += 1;
      else levels['Sin actividad'] += 1;
    }
    for (const p of r.pestTargets || []) {
      pests[p] = (pests[p] || 0) + 1;
    }
  }
  const totalReadings = Object.values(levels).reduce((a, b) => a + b, 0);
  return { levels, totalReadings, pests };
}

export function renderClientPortalLoading(root) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="card view-enter login-card" style="text-align:center;padding:34px 24px;">
        <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="brand-login-logo" style="margin:0 auto 12px;">
        <h3 style="margin-bottom:6px;">Cargando Portal del Cliente...</h3>
        <p class="text-sm text-muted">Consultando tus reportes, certificados y Carpeta Sanitaria de forma segura.</p>
      </div>
    </div>
  `;
}

export function renderClientPortalError(root, message, onBack) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="card view-enter login-card" style="text-align:center;padding:30px 24px;">
        <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="brand-login-logo" style="margin:0 auto 10px;">
        <span class="badge badge-danger" style="margin-bottom:10px;">Acceso no disponible</span>
        <h3 style="margin:4px 0 8px;">No se pudo abrir el portal</h3>
        <p class="text-sm text-secondary" style="margin-bottom:18px;">${escapeHtml(message || 'Verifica el enlace o PIN con tu proveedor de control de plagas.')}</p>
        <button type="button" class="btn btn-primary btn-block" id="portal-err-back-btn">Ir al Inicio de Sesión</button>
      </div>
    </div>
  `;
  root.querySelector('#portal-err-back-btn')?.addEventListener('click', () => {
    if (typeof onBack === 'function') onBack();
  });
}

export function renderClientPortalPinGate(root, { companyName = 'Proveedor MIP', clientName = 'Cliente', error = '', onSubmitPin, onBack }) {
  root.innerHTML = `
    <div class="login-shell">
      <div class="card view-enter login-card" style="max-width:410px;">
        <div style="text-align:center;margin-bottom:16px;">
          <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="brand-login-logo" style="margin:0 auto 8px;">
          <span class="badge badge-primary" style="margin-bottom:8px;">${icon('lock', 12)} Portal Privado de Cliente</span>
          <h3 style="margin:4px 0 2px;">${escapeHtml(clientName)}</h3>
          <div class="text-xs text-muted">Documentación emitida por <strong>${escapeHtml(companyName)}</strong></div>
        </div>
        ${error ? `<div class="alert alert-danger" style="margin-bottom:12px;"><span class="text-xs">${escapeHtml(error)}</span></div>` : ''}
        <form id="portal-pin-form">
          <div class="form-group">
            <label class="form-label">PIN de Acceso *</label>
            <input type="password" inputmode="numeric" class="input mono" name="pin" required maxlength="10" placeholder="Ingresa el PIN que te compartió tu proveedor" autofocus>
          </div>
          <button type="submit" class="btn btn-primary btn-lg btn-block" style="margin-top:8px;">Entrar a Mis Documentos</button>
        </form>
        <button type="button" class="btn btn-sm btn-block" id="portal-pin-back" style="margin-top:10px;">Volver a Plaggo MIP</button>
      </div>
    </div>
  `;
  root.querySelector('#portal-pin-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const pin = String(fd.get('pin') || '').trim();
    const btn = e.target.querySelector('button[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Verificando...'; }
    onSubmitPin(pin);
  });
  root.querySelector('#portal-pin-back')?.addEventListener('click', () => {
    if (typeof onBack === 'function') onBack();
  });
}

const REQUEST_TYPE_LABELS = {
  plaga: 'Actividad / Avistamiento de Plaga',
  visita: 'Solicitar Visita / Refuerzo',
  peticion: 'Petición Especial / Comentario'
};

const REQUEST_STATUS_LABELS = {
  nuevo: { label: 'Enviado / Nuevo', badge: 'badge-info' },
  en_atencion: { label: 'En atención', badge: 'badge-warn' },
  resuelto: { label: 'Resuelto', badge: 'badge-ok' }
};

export function renderClientPortalView(root, { data, authMode = 'link', authCreds = null, onExit }) {
  const company = data.company || {};
  const client = data.client || {};
  const portal = data.portal || {};
  const region = getRegionForCompany(company);
  const certs = Array.isArray(data.certificates) ? data.certificates : [];
  const reports = Array.isArray(data.serviceReports) ? data.serviceReports : [];
  const wos = Array.isArray(data.workOrders) ? data.workOrders : [];
  const auditDocs = Array.isArray(data.auditDocuments) ? data.auditDocuments : [];
  const clientDocs = Array.isArray(data.clientDocuments) ? data.clientDocuments : [];
  const clientRequests = Array.isArray(data.clientRequests) ? data.clientRequests : [];
  const quotes = Array.isArray(data.quotes) ? data.quotes : [];
  const invoices = Array.isArray(data.invoices) ? data.invoices : [];
  const branches = Array.isArray(client.branches) ? client.branches : [];
  const showBilling = Boolean(portal.showBilling);
  const showTrends = portal.showTrends !== false;

  const credsKey = `${authCreds?.token || ''}|${authCreds?.email || ''}|${client.id || ''}`;
  if ((authCreds?.token || authCreds?.email) && portalRequestsLoadedKey !== credsKey && !portalRequestsLoading) {
    portalRequestsLoading = true;
    fetchClientPortalRequests(authCreds).then((res) => {
      portalRequestsLoading = false;
      portalRequestsLoadedKey = credsKey;
      if (res?.ok && Array.isArray(res.requests)) {
        data.clientRequests = res.requests;
        renderClientPortalView(root, { data, authMode, authCreds, onExit });
      }
    }).catch(() => {
      portalRequestsLoading = false;
      portalRequestsLoadedKey = credsKey;
    });
  }

  if (portalTab === 'billing' && !showBilling) portalTab = 'overview';
  if (portalTab === 'trends' && !showTrends) portalTab = 'overview';

  applyBrandingTheme(company);

  const waUrl = company.phone
    ? buildWhatsAppUrl(company.phone, `Hola ${company.name || ''}, te escribo desde el Portal de Clientes de ${client.businessName || 'mi empresa'}.`, region.phonePrefix)
    : '';
  const latestCert = certs[0] || null;
  const trends = computeClientTrendStats(reports);
  const totalStations = branches.reduce((s, b) => s + ((b.stations || []).length), 0);

  root.innerHTML = `
    <div style="min-height:100vh;background:var(--bg);padding-bottom:40px;">
      <header style="background:var(--surface);border-bottom:var(--frame-width) solid var(--frame-color);position:sticky;top:0;z-index:20;">
        <div style="max-width:1160px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:12px;min-width:0;">
            ${sanitizeImageSrc(company.logoDataUrl)
              ? `<img src="${sanitizeImageSrc(company.logoDataUrl)}" alt="${escapeHtml(company.name)}" style="width:42px;height:42px;object-fit:contain;border-radius:8px;border:1px solid var(--border);background:#fff;padding:2px;">`
              : `<img src="./assets/plaggo-mark.png" alt="Plaggo MIP" style="width:38px;height:38px;object-fit:contain;">`}
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="fw-700" style="font-size:15px;">${escapeHtml(company.name || 'Proveedor MIP')}</span>
                <span class="badge badge-ok" style="font-size:10px;">Portal de Cliente</span>
              </div>
              <div class="text-xs text-muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                Expediente de: <strong>${escapeHtml(client.businessName || 'Cliente')}</strong>
              </div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="portal-quick-request-btn">${icon('megaphone', 14)} Reportar Plaga / Petición</button>
            ${waUrl ? `<a class="btn btn-whatsapp btn-sm" href="${waUrl}" target="_blank" rel="noopener">${icon('message-circle', 14)} WhatsApp</a>` : ''}
            ${company.email ? `<a class="btn btn-sm" href="mailto:${encodeURIComponent(company.email)}">${icon('mail', 14)} Correo</a>` : ''}
            <button type="button" class="btn btn-sm" id="portal-exit-btn">${authMode === 'credentials' ? 'Cerrar sesión' : 'Salir'}</button>
          </div>
        </div>
      </header>

      <main style="max-width:1160px;margin:0 auto;padding:18px 16px;">
        <div class="card" style="padding:16px;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
            <div>
              <h2 style="margin:0 0 4px;">${escapeHtml(client.businessName || 'Cliente')}</h2>
              <div class="text-xs text-secondary">
                ${client.taxId ? `<strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(client.taxId)}</span> &bull; ` : ''}
                ${client.address ? `${escapeHtml(client.address)} &bull; ` : ''}
                <strong>Sucursales:</strong> ${branches.length || 1} &bull; <strong>Estaciones QR:</strong> ${totalStations}
              </div>
              ${(client.localStandards || []).length > 0 || (client.internationalStandards || []).length > 0 ? `
                <div class="badge-list" style="margin-top:8px;">
                  ${[...(client.localStandards || []), ...(client.internationalStandards || [])].map((s) => `<span class="badge badge-primary">${escapeHtml(s)}</span>`).join('')}
                </div>
              ` : ''}
            </div>
            <div style="text-align:right;">
              <div class="text-xs text-muted">Proveedor certificado</div>
              <div class="text-sm fw-700">${escapeHtml(company.name || '')}</div>
              ${company.sanitaryLicense ? `<div class="mono text-xs text-secondary">${escapeHtml(region.licenseLabel)}: ${escapeHtml(company.sanitaryLicense)}</div>` : ''}
            </div>
          </div>
        </div>

        <div class="tabs">
          <button type="button" class="tab-btn ${portalTab === 'overview' ? 'active' : ''}" data-portal-tab="overview">${icon('layout-dashboard', 14)} Resumen</button>
          <button type="button" class="tab-btn ${portalTab === 'certificates' ? 'active' : ''}" data-portal-tab="certificates">${icon('award', 14)} Certificados (${certs.length})</button>
          <button type="button" class="tab-btn ${portalTab === 'reports' ? 'active' : ''}" data-portal-tab="reports">${icon('clipboard-list', 14)} Reportes (${reports.length})</button>
          <button type="button" class="tab-btn ${portalTab === 'audit' ? 'active' : ''}" data-portal-tab="audit">${icon('folder-check', 14)} Carpeta Sanitaria (${auditDocs.length})</button>
          <button type="button" class="tab-btn ${portalTab === 'clientDocs' ? 'active' : ''}" data-portal-tab="clientDocs">${icon('file-text', 14)} Facturas y Documentos (${clientDocs.length})</button>
          <button type="button" class="tab-btn ${portalTab === 'requests' ? 'active' : ''}" data-portal-tab="requests">${icon('megaphone', 14)} Reportar / Peticiones (${clientRequests.length})</button>
          ${showTrends ? `<button type="button" class="tab-btn ${portalTab === 'trends' ? 'active' : ''}" data-portal-tab="trends">${icon('trending-up', 14)} Tendencias</button>` : ''}
          ${showBilling ? `<button type="button" class="tab-btn ${portalTab === 'billing' ? 'active' : ''}" data-portal-tab="billing">${icon('receipt', 14)} Cotizaciones y Facturas (${quotes.length + invoices.length})</button>` : ''}
        </div>

        ${portalTab === 'overview' ? `
          <div class="grid-4" style="margin-bottom:16px;">
            <div class="kpi-card">
              <div class="kpi-label">Certificados</div>
              <div class="kpi-value" style="color:var(--primary);">${certs.length}</div>
              <div class="kpi-sub">${latestCert ? `Último: ${escapeHtml(formatDate(latestCert.issuedAt, region.locale))}` : 'Sin certificados'}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Reportes de Servicio</div>
              <div class="kpi-value text-ok">${reports.length}</div>
              <div class="kpi-sub">${wos.length} orden(es) registrada(s)</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Carpeta Sanitaria</div>
              <div class="kpi-value">${auditDocs.length}</div>
              <div class="kpi-sub">${clientDocs.length} factura(s) / doc(s)</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Próximo Servicio</div>
              <div class="kpi-value" style="font-size:17px;">${escapeHtml(client.nextServiceDate ? formatDate(client.nextServiceDate, region.locale) : (latestCert?.nextServiceDate ? formatDate(latestCert.nextServiceDate, region.locale) : 'Por programar'))}</div>
              <div class="kpi-sub">Frecuencia: ${escapeHtml(client.frequency || 'mensual')}</div>
            </div>
          </div>

          <div class="grid-2">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Último Certificado Vigente</h3>
                <button type="button" class="btn btn-sm" data-portal-tab="certificates">Ver todos</button>
              </div>
              ${latestCert ? `
                <div class="alert alert-ok">
                  <div>
                    <div class="mono fw-700">${escapeHtml(latestCert.folio)}</div>
                    <div class="text-xs">Emitido: ${escapeHtml(formatDate(latestCert.issuedAt, region.locale))} · Vigencia: <strong>${escapeHtml(formatDate(latestCert.nextServiceDate, region.locale))}</strong></div>
                    <div class="text-xs text-secondary">${escapeHtml(latestCert.serviceCategory || 'Control de Plagas')}</div>
                  </div>
                  <button type="button" class="btn btn-sm btn-primary" data-portal-cert="${escapeHtml(latestCert.id)}">${icon('download', 13)} PDF</button>
                </div>
              ` : '<p class="text-sm text-muted">Aún no hay certificados emitidos para tu empresa.</p>'}
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">Sucursales y Estaciones QR</h3>
              </div>
              ${branches.length === 0 ? '<p class="text-sm text-muted">Sin sucursales registradas.</p>' : branches.map((br) => `
                <div class="alert">
                  <div>
                    <div class="fw-600 text-sm">${escapeHtml(br.name)}</div>
                    <div class="text-xs text-muted">${escapeHtml(br.address || '')}</div>
                  </div>
                  <span class="badge badge-primary">${(br.stations || []).length} estaciones</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${portalTab === 'certificates' ? `
          <div class="card">
            <h3 class="card-title" style="margin-bottom:12px;">Certificados de Servicio (${certs.length})</h3>
            ${certs.length === 0 ? '<p class="text-sm text-muted">Aún no hay certificados disponibles para descargar.</p>' : `
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr><th>Folio</th><th>Expedición</th><th>Vigencia / Próximo</th><th>Servicio / Plagas</th><th>Técnico</th><th>Descargar</th></tr>
                  </thead>
                  <tbody>
                    ${certs.map((cert) => `
                      <tr>
                        <td class="mono fw-700">${escapeHtml(cert.folio)}</td>
                        <td>${escapeHtml(formatDate(cert.issuedAt, region.locale))}</td>
                        <td><span class="badge badge-ok">${escapeHtml(formatDate(cert.nextServiceDate, region.locale))}</span></td>
                        <td>
                          <div class="text-sm fw-600">${escapeHtml(cert.serviceCategory || 'Control de Plagas')}</div>
                          <div class="text-xs text-muted">${escapeHtml((cert.pestTargets || []).join(', ') || 'General')}</div>
                        </td>
                        <td class="text-sm">${escapeHtml(cert.technicianName || '—')}</td>
                        <td>
                          <button type="button" class="btn btn-sm btn-primary" data-portal-cert="${escapeHtml(cert.id)}">${icon('download', 13)} Ver / PDF</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        ` : ''}

        ${portalTab === 'reports' ? `
          <div class="card">
            <h3 class="card-title" style="margin-bottom:12px;">Reportes de Servicio en Campo (${reports.length})</h3>
            ${reports.length === 0 ? '<p class="text-sm text-muted">Aún no hay reportes de visita registrados.</p>' : `
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr><th>Folio</th><th>Fecha</th><th>Técnico</th><th>Estaciones</th><th>Evidencia</th><th>Descargar</th></tr>
                  </thead>
                  <tbody>
                    ${reports.map((rep) => `
                      <tr>
                        <td class="mono fw-700">${escapeHtml(rep.folio || rep.id)}</td>
                        <td>${escapeHtml(formatDate(rep.date || rep.checkIn?.timestamp, region.locale))}</td>
                        <td class="text-sm">${escapeHtml(rep.technicianName || '—')}</td>
                        <td><span class="badge">${(rep.stationReadings || []).length} revisadas</span></td>
                        <td><span class="badge">${(rep.photos || []).length} foto(s)</span></td>
                        <td>
                          <button type="button" class="btn btn-sm btn-primary" data-portal-report="${escapeHtml(rep.id)}">${icon('eye', 13)} Ver / PDF</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        ` : ''}

        ${portalTab === 'audit' ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Carpeta Sanitaria de Cumplimiento</h3>
                <div class="text-xs text-muted">Licencia sanitaria, constancia de responsable sanitario, HDS, fichas técnicas y registros de tu proveedor.</div>
              </div>
            </div>
            ${auditDocs.length === 0 ? '<p class="text-sm text-muted">Tu proveedor aún no ha cargado documentos en la Carpeta Sanitaria.</p>' : `
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr><th>Categoría</th><th>Documento</th><th>Clave / Registro</th><th>Archivo</th><th>Acción</th></tr>
                  </thead>
                  <tbody>
                    ${auditDocs.map((doc) => `
                      <tr>
                        <td><span class="badge badge-info">${escapeHtml(doc.category || 'Documento')}</span></td>
                        <td class="fw-600">${escapeHtml(doc.title || 'Sin título')}</td>
                        <td class="mono text-xs">${escapeHtml(doc.code || '—')}</td>
                        <td class="text-xs text-muted">${escapeHtml(doc.fileName || 'Sin adjunto')}</td>
                        <td>
                          <button type="button" class="btn btn-sm btn-primary" data-portal-audit="${escapeHtml(doc.id)}">${icon('download', 13)} ${doc.fileDataUrl ? 'Ver / Descargar' : 'Detalles'}</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        ` : ''}

        ${portalTab === 'clientDocs' ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Facturas SAT y Documentos de ${escapeHtml(client.businessName || 'tu empresa')}</h3>
                <div class="text-xs text-muted">Aquí puedes ver y descargar tus facturas (PDF y XML), contratos, pólizas y documentos compartidos por tu proveedor.</div>
              </div>
            </div>
            ${clientDocs.length === 0 ? '<p class="text-sm text-muted">Tu proveedor aún no ha cargado facturas o documentos en este apartado.</p>' : `
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr><th>Categoría</th><th>Documento</th><th>Folio / Ref.</th><th>Fecha</th><th>Archivo</th><th>Descargar</th></tr>
                  </thead>
                  <tbody>
                    ${clientDocs.map((doc) => `
                      <tr>
                        <td><span class="badge ${/factura|xml/i.test(doc.category || '') ? 'badge-primary' : 'badge-info'}">${escapeHtml(doc.category || 'Documento')}</span></td>
                        <td>
                          <div class="fw-600">${escapeHtml(doc.title || doc.file_name || 'Documento')}</div>
                          ${doc.notes ? `<div class="text-xs text-muted">${escapeHtml(doc.notes)}</div>` : ''}
                        </td>
                        <td class="mono text-xs">${escapeHtml(doc.reference_code || doc.referenceCode || '—')}</td>
                        <td class="text-sm">${escapeHtml(formatDate(doc.created_at || doc.createdAt, region.locale))}</td>
                        <td class="text-xs text-muted">
                          <div>${escapeHtml(doc.file_name || doc.fileName || '')}</div>
                          ${(doc.file_size || doc.fileSize) ? `<div>${escapeHtml(fmtBytes(doc.file_size || doc.fileSize))}</div>` : ''}
                        </td>
                        <td>
                          <button type="button" class="btn btn-sm btn-primary" data-portal-client-doc="${escapeHtml(doc.id)}">${icon('download', 13)} Ver / Descargar</button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        ` : ''}

        ${portalTab === 'trends' && showTrends ? `
          <div class="grid-2">
            <div class="card">
              <h3 class="card-title" style="margin-bottom:10px;">Actividad / Consumo en Estaciones</h3>
              ${trends.totalReadings === 0 ? '<p class="text-sm text-muted">Aún no hay lecturas de estaciones en tus reportes.</p>' : Object.entries(trends.levels).map(([label, count]) => {
                const pct = Math.round((count / trends.totalReadings) * 100);
                const color = label === 'Mayor' ? 'var(--danger)' : label === 'Moderada' ? 'var(--warn)' : label === 'Menor' ? 'var(--primary)' : 'var(--ok)';
                return `
                  <div style="margin-bottom:10px;">
                    <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                      <span class="fw-600">${escapeHtml(label)}</span>
                      <span class="mono">${count} (${pct}%)</span>
                    </div>
                    <div style="height:10px;border-radius:999px;background:var(--surface-alt);overflow:hidden;">
                      <div style="height:100%;width:${pct}%;background:${color};border-radius:999px;"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
            <div class="card">
              <h3 class="card-title" style="margin-bottom:10px;">Resumen de Visitas</h3>
              <div class="alert"><span>Total de reportes realizados</span><strong>${reports.length}</strong></div>
              <div class="alert"><span>Certificados emitidos</span><strong>${certs.length}</strong></div>
              <div class="alert"><span>Lecturas de estaciones evaluadas</span><strong>${trends.totalReadings}</strong></div>
            </div>
          </div>
        ` : ''}

        ${portalTab === 'billing' && showBilling ? `
          <div class="grid-2">
            <div class="card">
              <h3 class="card-title" style="margin-bottom:10px;">Cotizaciones (${quotes.length})</h3>
              ${quotes.length === 0 ? '<p class="text-sm text-muted">Sin cotizaciones registradas.</p>' : quotes.map((q) => `
                <div class="alert">
                  <div>
                    <div class="mono fw-600">${escapeHtml(q.folio)} · ${escapeHtml(formatMoney(q.total, region))}</div>
                    <div class="text-xs text-muted">${escapeHtml(formatDate(q.date, region.locale))} · ${escapeHtml(q.status || '')}</div>
                  </div>
                </div>
              `).join('')}
            </div>
            <div class="card">
              <h3 class="card-title" style="margin-bottom:10px;">Facturas (${invoices.length})</h3>
              ${invoices.length === 0 ? '<p class="text-sm text-muted">Sin facturas registradas.</p>' : invoices.map((inv) => `
                <div class="alert">
                  <div>
                    <div class="mono fw-600">${escapeHtml(inv.folioFiscal || 'Por emitir')} · ${escapeHtml(formatMoney(inv.total, region))}</div>
                    <div class="text-xs text-muted">Vence: ${escapeHtml(formatDate(inv.dueDate, region.locale))}</div>
                  </div>
                  <span class="badge ${inv.status === 'Cobrado' || inv.status === 'Pagado' ? 'badge-ok' : 'badge-warn'}">${escapeHtml(inv.status || '')}</span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${portalTab === 'requests' ? `
          <div class="grid-2" style="align-items:start;">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title" style="margin:0;">Enviar Reporte de Plaga o Petición</h3>
              </div>
              <p class="text-xs text-muted" style="margin-bottom:12px;">
                Comunica cualquier avistamiento de plaga, solicitud de visita o petición especial directamente al panel de <strong>${escapeHtml(company.name || 'tu proveedor')}</strong>.
              </p>
              <form id="portal-request-form">
                <div class="form-group">
                  <label class="form-label">Tipo de comunicación *</label>
                  <select class="select" name="requestType" required>
                    <option value="plaga">Actividad / Avistamiento de plaga</option>
                    <option value="visita">Solicitar visita o refuerzo</option>
                    <option value="peticion">Petición especial / Comentario</option>
                  </select>
                </div>
                <div class="form-row">
                  <div class="form-group">
                    <label class="form-label">Urgencia *</label>
                    <select class="select" name="urgency" required>
                      <option value="normal">Normal</option>
                      <option value="urgente">Urgente (atención pronta)</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="form-label">Sucursal / Área</label>
                    <select class="select" name="branchName">
                      <option value="">General / Todas</option>
                      ${branches.map((br) => `<option value="${escapeHtml(br.name)}">${escapeHtml(br.name)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label">Tu nombre *</label>
                  <input class="input" name="senderName" required value="${escapeHtml(client.contactName || '')}" placeholder="Ej. Gerente de Sucursal">
                </div>
                <div class="form-group">
                  <label class="form-label">Describe lo ocurrido o tu petición *</label>
                  <textarea class="textarea" name="message" rows="4" required placeholder="Ej. Se detectó actividad de cucaracha en área de cocina / Necesitamos refuerzo el viernes por la mañana..."></textarea>
                </div>
                <button type="submit" class="btn btn-primary btn-block" id="portal-submit-request-btn">${icon('megaphone', 15)} Enviar a ${escapeHtml(company.name || 'Proveedor')}</button>
              </form>
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title" style="margin:0;">Tus Reportes y Peticiones (${clientRequests.length})</h3>
              </div>
              ${clientRequests.length === 0 ? `
                <p class="text-sm text-muted">Aún no has enviado reportes ni peticiones desde el portal.</p>
              ` : `
                <div style="display:flex;flex-direction:column;gap:10px;">
                  ${clientRequests.map((req) => {
                    const st = REQUEST_STATUS_LABELS[req.status] || REQUEST_STATUS_LABELS.nuevo;
                    return `
                      <div class="card" style="padding:12px;background:var(--surface-alt);">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                            <span class="mono fw-700 text-xs">${escapeHtml(req.folio || 'SOL')}</span>
                            <span class="badge ${req.urgency === 'urgente' ? 'badge-danger' : 'badge-primary'}">${req.urgency === 'urgente' ? 'Urgente' : 'Normal'}</span>
                            <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
                          </div>
                          <span class="text-xs text-muted">${req.created_at ? escapeHtml(formatDateTime(req.created_at, region.locale)) : ''}</span>
                        </div>
                        <div class="fw-600 text-xs" style="color:var(--primary);margin-bottom:3px;">
                          ${escapeHtml(REQUEST_TYPE_LABELS[req.request_type] || 'Petición')}
                          ${req.branch_name ? ` · ${escapeHtml(req.branch_name)}` : ''}
                        </div>
                        <div class="text-sm" style="white-space:pre-line;">${escapeHtml(req.message || '')}</div>
                        ${req.sender_name ? `<div class="text-xs text-muted" style="margin-top:4px;">Enviado por: ${escapeHtml(req.sender_name)}</div>` : ''}
                        ${req.provider_notes ? `
                          <div class="alert alert-ok" style="margin-top:8px;margin-bottom:0;padding:8px 10px;">
                            <div class="text-xs"><strong>Respuesta de ${escapeHtml(company.name || 'tu proveedor')}:</strong> ${escapeHtml(req.provider_notes)}</div>
                          </div>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            </div>
          </div>
        ` : ''}
      </main>
    </div>
  `;

  root.querySelector('#portal-exit-btn')?.addEventListener('click', () => {
    portalTab = 'overview';
    portalRequestsLoadedKey = '';
    if (typeof onExit === 'function') onExit();
  });

  root.querySelector('#portal-quick-request-btn')?.addEventListener('click', () => {
    portalTab = 'requests';
    renderClientPortalView(root, { data, authMode, authCreds, onExit });
  });

  root.querySelectorAll('[data-portal-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      portalTab = btn.dataset.portalTab;
      renderClientPortalView(root, { data, authMode, authCreds, onExit });
    });
  });

  root.querySelector('#portal-request-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const submitBtn = root.querySelector('#portal-submit-request-btn');
    const fd = new FormData(form);
    const requestType = String(fd.get('requestType') || 'plaga');
    const urgency = String(fd.get('urgency') || 'normal');
    const branchName = String(fd.get('branchName') || '').trim();
    const senderName = String(fd.get('senderName') || '').trim();
    const message = String(fd.get('message') || '').trim();
    if (!message) return;

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando...';
    }

    if (authCreds?.token || authCreds?.email) {
      const res = await submitClientPortalRequest({
        ...authCreds,
        requestType,
        urgency,
        branchName,
        senderName,
        message
      });
      if (!res?.ok || !res.request) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = `${icon('megaphone', 15)} Enviar a ${escapeHtml(company.name || 'Proveedor')}`;
        }
        showToast(res?.error || 'No se pudo enviar tu reporte. Verifica que el módulo esté activo en Supabase.', 'danger', 5500);
        return;
      }

      data.clientRequests = [res.request, ...(Array.isArray(data.clientRequests) ? data.clientRequests : [])];
      if (res.request?.id) {
        sendPublicEventEmail({
          kind: 'portal_request',
          requestId: res.request.id
        }).catch(() => {});
      }
      showToast(`¡Enviado! Folio ${res.request.folio}. Tu proveedor ya fue notificado.`, 'ok', 5000);
      renderClientPortalView(root, { data, authMode, authCreds, onExit });
      return;
    }

    const tenant = store.getActiveTenant();
    const localReq = {
      id: `req-${Date.now()}`,
      client_id: client.id,
      folio: `SOL-${new Date().getFullYear()}-${String((tenant?.clientRequests?.length || 0) + 1).padStart(3, '0')}`,
      request_type: requestType,
      urgency,
      branch_name: branchName,
      sender_name: senderName,
      message,
      status: 'nuevo',
      provider_notes: '',
      work_order_id: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    if (tenant) {
      tenant.clientRequests = [localReq, ...(tenant.clientRequests || [])];
      store.persist();
    }
    data.clientRequests = [localReq, ...(Array.isArray(data.clientRequests) ? data.clientRequests : [])];
    showToast(`Reporte ${localReq.folio} enviado (Demo local).`, 'ok', 4500);
    renderClientPortalView(root, { data, authMode, authCreds, onExit });
  });

  root.querySelectorAll('[data-portal-cert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cert = certs.find((c) => c.id === btn.dataset.portalCert);
      if (cert) {
        openDocumentPreviewModal({
          title: `Certificado ${cert.folio}`,
          htmlContent: buildPortalCertHTML(cert, data),
          fileName: `Certificado_${cert.folio}_${client.businessName || 'cliente'}.pdf`,
          orientation: 'landscape'
        });
      }
    });
  });

  root.querySelectorAll('[data-portal-report]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = reports.find((r) => r.id === btn.dataset.portalReport);
      if (rep) {
        openDocumentPreviewModal({
          title: `Reporte ${rep.folio || rep.id}`,
          htmlContent: buildPortalReportHTML(rep, data),
          fileName: `Reporte_${rep.folio || rep.id}_${client.businessName || 'cliente'}.pdf`
        });
      }
    });
  });

  root.querySelectorAll('[data-portal-audit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = auditDocs.find((d) => d.id === btn.dataset.portalAudit);
      if (doc) openAuditDocViewer(doc);
    });
  });

  root.querySelectorAll('[data-portal-client-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = clientDocs.find((d) => String(d.id) === String(btn.dataset.portalClientDoc));
      if (doc) openClientDocViewer(doc, { isPortal: true, authCreds });
    });
  });
}

// ============================================================================
// Soporte para vista previa / demo local y configuración dentro de Clientes
// ============================================================================
export function buildLocalClientPortalPayload(clientId) {
  const state = store.getState();
  for (const tenant of state.tenants || []) {
    const client = (tenant.clients || []).find((c) => c.id === clientId);
    if (!client) continue;
    const p = client.portal || {};
    return {
      portal: {
        clientId: client.id,
        clientName: client.businessName,
        showBilling: Boolean(p.showBilling),
        showTrends: p.showTrends !== false,
        requirePin: Boolean(p.requirePin && p.pin)
      },
      company: tenant.company || {},
      client,
      certificates: (tenant.certificates || []).filter((c) => c.clientId === client.id),
      serviceReports: (tenant.serviceReports || []).filter((r) => r.clientId === client.id),
      workOrders: (tenant.workOrders || []).filter((w) => w.clientId === client.id),
      auditDocuments: tenant.auditDocuments || [],
      clientDocuments: (client.documents || []).filter((d) => d.visible_in_portal !== false),
      quotes: p.showBilling ? (tenant.quotes || []).filter((q) => q.clientId === client.id) : [],
      invoices: p.showBilling ? (tenant.invoices || []).filter((i) => i.clientId === client.id) : [],
      clientRequests: (tenant.clientRequests || []).filter((r) => r.client_id === client.id)
    };
  }
  return null;
}

export function findLocalPortalByToken(token) {
  const state = store.getState();
  for (const tenant of state.tenants || []) {
    const client = (tenant.clients || []).find((c) => c.portal?.token === token);
    if (client) return { tenant, client };
  }
  return null;
}

export function findLocalPortalByCredentials(email, password) {
  const clean = String(email || '').trim().toLowerCase();
  const state = store.getState();
  for (const tenant of state.tenants || []) {
    const client = (tenant.clients || []).find(
      (c) => c.portal?.enabled && String(c.portal?.email || '').trim().toLowerCase() === clean && c.portal?.password && String(c.portal.password) === String(password)
    );
    if (client) return { tenant, client };
  }
  return null;
}

function getLocalPortalMeta(client) {
  const p = client.portal || {};
  return {
    client_id: client.id,
    access_token: p.token || '',
    enabled: Boolean(p.enabled),
    require_pin: Boolean(p.requirePin && p.pin),
    has_pin: Boolean(p.pin),
    portal_email: p.email || '',
    has_password: Boolean(p.password),
    show_billing: Boolean(p.showBilling),
    show_trends: p.showTrends !== false,
    access_count: Number(p.accessCount || 0),
    last_accessed_at: p.lastAccessedAt || null
  };
}

function generateLocalToken() {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function renderClientPortalConfigTab(container, client) {
  const sess = store.getState().session;
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const isCloud = Boolean(sess?.isCloud);

  if (isCloud && (!portalsLoaded || portalsCacheTenantId !== sess.tenantId)) {
    container.innerHTML = `<div class="card"><div class="text-sm text-muted">Cargando configuración del Portal de Clientes...</div></div>`;
    const res = await fetchTenantClientPortals();
    portalsCache = new Map();
    portalsCacheTenantId = sess.tenantId;
    portalsLoaded = true;
    if (!res.ok && /client_portal|does not exist|function/i.test(res.error || '')) {
      container.innerHTML = `
        <div class="alert alert-danger">
          <div>
            <strong>Falta ejecutar el script del Portal de Clientes en Supabase</strong>
            <div class="text-xs" style="margin-top:4px;">Abre <strong>Supabase → SQL Editor → + New query</strong>, pega el contenido de <code>supabase/client_portal.sql</code> y presiona <strong>Run</strong>.</div>
          </div>
        </div>
      `;
      return;
    }
    for (const p of res.portals || []) portalsCache.set(p.client_id, p);
  }

  const meta = isCloud ? (portalsCache.get(client.id) || null) : getLocalPortalMeta(client);
  const enabled = meta ? Boolean(meta.enabled) : false;
  const token = meta?.access_token || '';
  const portalUrl = token ? getBasePortalUrl(token) : '';
  const hasPin = Boolean(meta?.has_pin);
  const requirePin = Boolean(meta?.require_pin);
  const portalEmail = meta?.portal_email || client.email || '';
  const hasPassword = Boolean(meta?.has_password);
  const showBilling = Boolean(meta?.show_billing);
  const showTrends = meta ? meta.show_trends !== false : true;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${icon('globe', 16)} Portal Privado del Cliente (Solo Lectura)</h3>
          <div class="text-xs text-muted">Permite que <strong>${escapeHtml(client.businessName)}</strong> entre a revisar y descargar sus reportes, certificados y Carpeta Sanitaria sin consumir cupo de tus 8 usuarios.</div>
        </div>
        <span class="badge ${enabled ? 'badge-ok' : 'badge-warn'}">${enabled ? 'Portal Activo' : 'Sin activar'}</span>
      </div>

      ${!isCloud ? `<div class="alert alert-info" style="margin-bottom:12px;"><span class="text-xs"><strong>Modo Demo Local:</strong> Puedes probar ambas opciones (Enlace+PIN y Correo+Contraseña) en http://localhost:8080/.</span></div>` : ''}

      <form id="client-portal-cfg-form">
        <div class="form-group">
          <label class="checkbox-chip" style="width:fit-content;">
            <input type="checkbox" name="enabled" ${enabled || !meta ? 'checked' : ''}>
            <span><strong>Habilitar Portal de Clientes para ${escapeHtml(client.businessName)}</strong></span>
          </label>
        </div>

        <div class="grid-2" style="margin-top:12px;">
          <div class="card" style="padding:14px;background:var(--surface-alt);">
            <h4 style="margin:0 0 4px;">${icon('link', 14)} Opción A: Enlace Privado + PIN</h4>
            <p class="text-xs text-muted" style="margin-bottom:10px;">El gerente solo abre su link (y PIN si lo activas) para descargar sus documentos al instante.</p>

            ${portalUrl ? `
              <div class="form-group">
                <label class="form-label">Enlace único de este cliente</label>
                <div style="display:flex;gap:6px;">
                  <input class="input mono text-xs" id="portal-url-inp" readonly value="${escapeHtml(portalUrl)}">
                  <button type="button" class="btn btn-sm" id="copy-portal-url-btn" title="Copiar enlace">${icon('copy', 14)}</button>
                </div>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
                <a class="btn btn-sm btn-primary" href="${escapeHtml(portalUrl)}" target="_blank" rel="noopener">${icon('external-link', 13)} Abrir Portal</a>
                <button type="button" class="btn btn-sm" id="regen-portal-token-btn">${icon('refresh-cw', 13)} Regenerar Enlace</button>
              </div>
            ` : `<div class="text-xs text-muted" style="margin-bottom:10px;">Guarda para generar el enlace privado automático de este cliente.</div>`}

            <div class="form-group">
              <label class="checkbox-chip">
                <input type="checkbox" name="requirePin" id="portal-req-pin" ${requirePin ? 'checked' : ''}>
                <span>Proteger enlace con PIN numérico</span>
              </label>
            </div>
            <div class="form-group">
              <label class="form-label">PIN (4 a 6 dígitos) ${hasPin ? '<span class="badge badge-ok">Configurado</span>' : ''}</label>
              <input class="input mono" name="pin" maxlength="8" inputmode="numeric" placeholder="${hasPin ? 'Dejar vacío para conservar PIN actual' : 'Ej. 4821'}">
            </div>
          </div>

          <div class="card" style="padding:14px;background:var(--surface-alt);">
            <h4 style="margin:0 0 4px;">${icon('key', 14)} Opción B: Correo y Contraseña</h4>
            <p class="text-xs text-muted" style="margin-bottom:10px;">El cliente inicia sesión desde <strong>https://plaggo.app</strong> en la pestaña <strong>Portal Cliente</strong>.</p>

            <div class="form-group">
              <label class="form-label">Correo electrónico del cliente</label>
              <input type="email" class="input" name="portalEmail" value="${escapeHtml(portalEmail)}" placeholder="gerente@restaurante.com">
            </div>
            <div class="form-group">
              <label class="form-label">Contraseña (mín. 6 caracteres) ${hasPassword ? '<span class="badge badge-ok">Configurada</span>' : ''}</label>
              <input type="text" class="input mono" name="password" minlength="6" placeholder="${hasPassword ? 'Dejar vacío para conservar contraseña' : 'Ej. Rest2026!'}">
            </div>
            <div class="text-xs text-muted">No consume ninguno de los 8 usuarios operativos de tu empresa.</div>
          </div>
        </div>

        <div class="card" style="padding:12px 14px;margin-top:12px;">
          <div class="text-xs fw-700" style="margin-bottom:8px;">¿Qué módulos puede ver este cliente?</div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <span class="badge badge-ok">✓ Certificados</span>
            <span class="badge badge-ok">✓ Reportes de Servicio</span>
            <span class="badge badge-ok">✓ Carpeta Sanitaria</span>
            <label class="checkbox-chip" style="padding:4px 10px;">
              <input type="checkbox" name="showTrends" ${showTrends ? 'checked' : ''}>
              <span>Tendencias de plagas</span>
            </label>
            <label class="checkbox-chip" style="padding:4px 10px;">
              <input type="checkbox" name="showBilling" ${showBilling ? 'checked' : ''}>
              <span>Cotizaciones y Facturas</span>
            </label>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px;">
          <div class="text-xs text-muted">
            ${meta?.access_count ? `Accesos del cliente: <strong>${meta.access_count}</strong>${meta.last_accessed_at ? ` · Último: ${escapeHtml(formatDateTime(meta.last_accessed_at))}` : ''}` : 'Aún sin visitas registradas.'}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${portalUrl && client.whatsapp ? `<a class="btn btn-whatsapp btn-sm" id="wa-share-portal-btn" href="${buildWhatsAppUrl(client.whatsapp, `Hola ${client.contactName || client.businessName}, aquí tienes acceso a tu Portal de Documentos de ${tenant.company.name} (certificados, reportes y carpeta sanitaria):\n\n${portalUrl}${portalEmail ? `\n\nTambién puedes entrar en https://plaggo.app → Portal Cliente con tu correo: ${portalEmail}` : ''}`, region.phonePrefix)}" target="_blank" rel="noopener">${icon('message-circle', 14)} Enviar por WhatsApp</a>` : ''}
            ${portalUrl && portalEmail && isCloud ? `<button type="button" class="btn btn-sm" id="email-share-portal-btn">${icon('mail', 14)} Enviar por Correo</button>` : ''}
            <button type="submit" class="btn btn-primary" id="save-portal-cfg-btn">${icon('check', 14)} Guardar Portal</button>
          </div>
        </div>
      </form>
    </div>
  `;

  container.querySelector('#copy-portal-url-btn')?.addEventListener('click', async () => {
    const inp = container.querySelector('#portal-url-inp');
    try {
      await navigator.clipboard.writeText(inp.value);
      showToast('Enlace privado copiado al portapapeles.', 'ok');
    } catch {
      inp.select();
      document.execCommand('copy');
      showToast('Enlace copiado.', 'ok');
    }
  });

  const saveConfig = async (regenerateToken = false) => {
    const form = container.querySelector('#client-portal-cfg-form');
    if (!form) return;
    const btn = container.querySelector('#save-portal-cfg-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }

    const isEnabled = Boolean(form.querySelector('[name="enabled"]')?.checked);
    const reqPin = Boolean(form.querySelector('[name="requirePin"]')?.checked);
    const pinVal = String(form.querySelector('[name="pin"]')?.value || '').trim();
    const emailVal = String(form.querySelector('[name="portalEmail"]')?.value || '').trim();
    const passVal = String(form.querySelector('[name="password"]')?.value || '');
    const showTr = Boolean(form.querySelector('[name="showTrends"]')?.checked);
    const showBill = Boolean(form.querySelector('[name="showBilling"]')?.checked);

    if (passVal && passVal.length < 6) {
      if (btn) { btn.disabled = false; btn.innerHTML = `${icon('check', 14)} Guardar Portal`; }
      showToast('La contraseña debe tener al menos 6 caracteres.', 'warn');
      return;
    }

    if (isCloud) {
      const res = await upsertCloudClientPortal({
        clientId: client.id,
        clientName: client.businessName,
        enabled: isEnabled,
        requirePin: reqPin,
        pin: pinVal,
        clearPin: !reqPin && false,
        portalEmail: emailVal,
        password: passVal,
        showBilling: showBill,
        showTrends: showTr,
        regenerateToken
      });
      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.innerHTML = `${icon('check', 14)} Guardar Portal`; }
        showToast(res.error || 'No se pudo guardar el portal.', 'danger');
        return;
      }
      if (res.portal) portalsCache.set(client.id, res.portal);
    } else {
      const prev = client.portal || {};
      client.portal = {
        ...prev,
        enabled: isEnabled,
        token: (!prev.token || regenerateToken) ? generateLocalToken() : prev.token,
        requirePin: reqPin && Boolean(pinVal || prev.pin),
        pin: pinVal || prev.pin || '',
        email: emailVal,
        password: passVal || prev.password || '',
        showBilling: showBill,
        showTrends: showTr
      };
      store.persist();
    }

    showToast(regenerateToken ? 'Nuevo enlace generado. El enlace anterior quedó desactivado.' : 'Portal de cliente guardado y listo.', 'ok');
    renderClientPortalConfigTab(container, client);
  };

  container.querySelector('#client-portal-cfg-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveConfig(false);
  });

  container.querySelector('#regen-portal-token-btn')?.addEventListener('click', () => {
    if (window.confirm('¿Generar un enlace nuevo? El enlace anterior dejará de funcionar de inmediato.')) {
      saveConfig(true);
    }
  });

  container.querySelector('#email-share-portal-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Enviando...';
    const res = await sendCloudEmail({
      to: portalEmail,
      subject: `Acceso a tu Portal de Documentos — ${tenant.company.name}`,
      text: [
        `Hola ${client.contactName || client.businessName},`,
        ``,
        `${tenant.company.name} te compartió acceso a tu Portal de Clientes en Plaggo MIP, donde podrás revisar y descargar tus certificados, reportes de servicio y Carpeta Sanitaria:`,
        ``,
        `Opción 1 — Enlace directo: ${portalUrl}`,
        requirePin ? `(Solicita tu PIN de acceso por WhatsApp por seguridad).` : '',
        hasPassword ? `Opción 2 — Ingreso con usuario en https://plaggo.app → pestaña "Portal Cliente" con tu correo: ${portalEmail}` : '',
        ``,
        `Saludos,\n${tenant.company.name}`
      ].filter(Boolean).join('\n'),
      replyTo: tenant.company.email || '',
      fromName: tenant.company.name || 'Plaggo MIP'
    });
    btn.disabled = false;
    btn.innerHTML = `${icon('mail', 14)} Enviar por Correo`;
    if (res.ok) showToast(`Correo de acceso enviado a ${portalEmail}.`, 'ok');
    else showToast(res.error || 'No se pudo enviar el correo.', 'danger');
  });
}

// ============================================================================
// Pestaña "Facturas y Docs" dentro de Clientes -> Expediente (Proveedor)
// ============================================================================
function openUploadClientDocModal(client, isCloud, tenantId, onUploaded) {
  openModal({
    title: `Subir Factura SAT o Documento — ${client.businessName}`,
    size: 'md',
    bodyHtml: `
      <form id="cli-upload-doc-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Categoría *</label>
            <select class="select" name="category">
              ${CLIENT_DOC_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Folio Fiscal / UUID / Ref.</label>
            <input class="input mono" name="referenceCode" placeholder="Ej. F-1025 o UUID SAT">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Título del documento *</label>
          <input class="input" name="title" required placeholder="Ej. Factura F-1025 Diciembre 2026">
        </div>
        <div class="form-group">
          <label class="form-label">Archivo (PDF, XML, imagen, Office o ZIP) *</label>
          <input type="file" class="input" id="cli-doc-file-inp" required accept=".pdf,.xml,application/pdf,text/xml,application/xml,image/*,.doc,.docx,.xls,.xlsx,.zip">
          <span class="text-xs text-muted">${isCloud ? 'Tamaño máximo: 10 MB por archivo. Se guarda seguro en Supabase Storage.' : 'Modo demo local: máximo 2 MB por archivo.'}</span>
        </div>
        <div class="form-group">
          <label class="form-label">Notas (opcional)</label>
          <textarea class="textarea" name="notes" rows="2" placeholder="Ej. Correspondiente al servicio mensual de diciembre"></textarea>
        </div>
        <div class="form-group">
          <label class="checkbox-chip" style="width:fit-content;">
            <input type="checkbox" name="visibleInPortal" checked>
            <span>Visible para el cliente en su <strong>Portal Cliente</strong></span>
          </label>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="cli-doc-submit-btn">${icon('upload', 15)} Subir Documento</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#cli-doc-submit-btn')?.addEventListener('click', async (e) => {
        const form = modalEl.querySelector('#cli-upload-doc-form');
        if (!form.reportValidity()) return;
        const fileInp = modalEl.querySelector('#cli-doc-file-inp');
        const file = fileInp?.files?.[0] || null;
        if (!file) {
          showToast('Selecciona un archivo PDF, XML o documento.', 'warn');
          return;
        }
        const maxBytes = isCloud ? 10 * 1024 * 1024 : 2 * 1024 * 1024;
        if (file.size > maxBytes) {
          showToast(`El archivo supera ${isCloud ? '10 MB' : '2 MB'}.`, 'warn');
          return;
        }

        const fd = new FormData(form);
        const visibleInPortal = Boolean(form.querySelector('[name="visibleInPortal"]')?.checked);
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Subiendo...';

        if (isCloud) {
          const res = await uploadAndSaveClientDocument({
            tenantId,
            clientId: client.id,
            category: String(fd.get('category') || 'Factura SAT (PDF)'),
            title: String(fd.get('title') || file.name).trim(),
            referenceCode: String(fd.get('referenceCode') || '').trim(),
            notes: String(fd.get('notes') || '').trim(),
            visibleInPortal,
            file
          });
          if (!res.ok) {
            btn.disabled = false;
            btn.innerHTML = `${icon('upload', 15)} Subir Documento`;
            showToast(res.error || 'No se pudo subir el documento.', 'danger');
            return;
          }
          closeModal();
          showToast('Documento subido y disponible para el cliente.', 'ok');
          onUploaded();
        } else {
          const reader = new FileReader();
          reader.onload = () => {
            if (!Array.isArray(client.documents)) client.documents = [];
            client.documents.unshift({
              id: `doc-${Date.now()}`,
              category: String(fd.get('category') || 'Factura SAT (PDF)'),
              title: String(fd.get('title') || file.name).trim(),
              reference_code: String(fd.get('referenceCode') || '').trim(),
              notes: String(fd.get('notes') || '').trim(),
              file_name: file.name,
              file_mime: file.type || '',
              file_size: file.size || 0,
              fileDataUrl: String(reader.result || ''),
              visible_in_portal: visibleInPortal,
              created_at: new Date().toISOString()
            });
            store.persist();
            closeModal();
            showToast('Documento guardado en modo demo local.', 'ok');
            onUploaded();
          };
          reader.onerror = () => {
            btn.disabled = false;
            btn.innerHTML = `${icon('upload', 15)} Subir Documento`;
            showToast('No se pudo leer el archivo.', 'danger');
          };
          reader.readAsDataURL(file);
        }
      });
    }
  });
}

export async function renderClientDocumentsTab(container, client) {
  const sess = store.getState().session;
  const region = store.getRegion();
  const isCloud = Boolean(sess?.isCloud);
  let docs = [];

  if (isCloud) {
    container.innerHTML = `<div class="card"><div class="text-sm text-muted">Cargando facturas y documentos de ${escapeHtml(client.businessName)}...</div></div>`;
    const res = await fetchCloudClientDocuments(client.id);
    if (!res.ok && /client_document|does not exist|function/i.test(res.error || '')) {
      container.innerHTML = `
        <div class="alert alert-danger">
          <div>
            <strong>Falta actualizar el script SQL de Facturas y Documentos en Supabase</strong>
            <div class="text-xs" style="margin-top:4px;">Abre <strong>Supabase → SQL Editor → + New query</strong>, pega el contenido actualizado de <code>supabase/client_portal.sql</code> y presiona <strong>Run</strong>.</div>
          </div>
        </div>
      `;
      return;
    }
    docs = res.documents || [];
  } else {
    docs = Array.isArray(client.documents) ? client.documents : [];
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">${icon('file-text', 16)} Facturas SAT y Documentos de ${escapeHtml(client.businessName)}</h3>
          <div class="text-xs text-muted">Carga aquí las facturas PDF/XML emitidas en el SAT, contratos, pólizas o cualquier archivo exclusivo para que este cliente lo descargue desde su <strong>Portal Cliente</strong>.</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="cli-open-upload-doc-btn">${icon('upload', 14)} Subir Factura / Documento</button>
      </div>

      ${docs.length === 0 ? `
        <div style="padding:24px;text-align:center;color:var(--text-muted);" class="text-sm">
          Aún no has cargado facturas SAT ni documentos adicionales para este cliente. Presiona <strong>Subir Factura / Documento</strong> para comenzar.
        </div>
      ` : `
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Categoría</th><th>Documento</th><th>Folio / Ref.</th><th>Fecha</th><th>Archivo</th><th>Portal Cliente</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              ${docs.map((doc) => {
                const isVis = doc.visible_in_portal !== false;
                return `
                  <tr>
                    <td><span class="badge ${/factura|xml/i.test(doc.category || '') ? 'badge-primary' : 'badge-info'}">${escapeHtml(doc.category || 'Documento')}</span></td>
                    <td>
                      <div class="fw-600">${escapeHtml(doc.title || doc.file_name || 'Documento')}</div>
                      ${doc.notes ? `<div class="text-xs text-muted">${escapeHtml(doc.notes)}</div>` : ''}
                    </td>
                    <td class="mono text-xs">${escapeHtml(doc.reference_code || '—')}</td>
                    <td class="text-sm">${escapeHtml(formatDate(doc.created_at, region.locale))}</td>
                    <td class="text-xs text-muted">
                      <div>${escapeHtml(doc.file_name || '')}</div>
                      ${doc.file_size ? `<div>${escapeHtml(fmtBytes(doc.file_size))}</div>` : ''}
                    </td>
                    <td>
                      <button type="button" class="btn btn-sm ${isVis ? 'btn-ok' : ''}" data-cli-doc-vis="${escapeHtml(doc.id)}" data-next-vis="${isVis ? '0' : '1'}" title="Mostrar u ocultar en el Portal de este cliente">
                        ${isVis ? 'Visible' : 'Oculto'}
                      </button>
                    </td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn btn-sm btn-primary" data-cli-doc-view="${escapeHtml(doc.id)}" title="Ver o descargar">${icon('eye', 13)}</button>
                        <button type="button" class="btn btn-sm btn-danger" data-cli-doc-del="${escapeHtml(doc.id)}" title="Eliminar documento">${icon('trash', 13)}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;

  container.querySelector('#cli-open-upload-doc-btn')?.addEventListener('click', () => {
    openUploadClientDocModal(client, isCloud, sess?.tenantId || '', () => renderClientDocumentsTab(container, client));
  });

  container.querySelectorAll('[data-cli-doc-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = docs.find((d) => String(d.id) === String(btn.dataset.cliDocView));
      if (doc) openClientDocViewer(doc, { isPortal: false });
    });
  });

  container.querySelectorAll('[data-cli-doc-vis]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const docId = btn.dataset.cliDocVis;
      const nextVis = btn.dataset.nextVis === '1';
      if (isCloud) {
        btn.disabled = true;
        const res = await toggleCloudClientDocumentVisibility(docId, nextVis);
        if (!res.ok) {
          btn.disabled = false;
          showToast(res.error || 'No se pudo cambiar la visibilidad.', 'danger');
          return;
        }
      } else {
        const hit = (client.documents || []).find((d) => String(d.id) === String(docId));
        if (hit) hit.visible_in_portal = nextVis;
        store.persist();
      }
      showToast(nextVis ? 'Ahora visible en el Portal Cliente.' : 'Oculto del Portal Cliente.', 'ok');
      renderClientDocumentsTab(container, client);
    });
  });

  container.querySelectorAll('[data-cli-doc-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const docId = btn.dataset.cliDocDel;
      if (!window.confirm('¿Eliminar este documento permanentemente?')) return;
      if (isCloud) {
        btn.disabled = true;
        const res = await deleteCloudClientDocument(docId);
        if (!res.ok) {
          btn.disabled = false;
          showToast(res.error || 'No se pudo eliminar.', 'danger');
          return;
        }
      } else {
        client.documents = (client.documents || []).filter((d) => String(d.id) !== String(docId));
        store.persist();
      }
      showToast('Documento eliminado.', 'ok');
      renderClientDocumentsTab(container, client);
    });
  });
}

export async function renderClientRequestsTab(container, client, { navigate } = {}) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const isCloud = Boolean(store.getState().session?.isCloud);

  container.innerHTML = `<div class="card"><div class="text-sm text-muted">Cargando reportes y peticiones del cliente...</div></div>`;

  let list = [];
  if (isCloud) {
    const res = await fetchTenantClientRequests();
    if (!res?.ok && res?.error) {
      container.innerHTML = `
        <div class="alert alert-danger">
          <div>
            <strong>Falta ejecutar el script de Buzón de Clientes en Supabase</strong>
            <div class="text-xs" style="margin-top:4px;">Abre <strong>Supabase → SQL Editor → + New query</strong>, pega <span class="mono">supabase/client_requests.sql</span> y presiona <strong>Run</strong>.</div>
          </div>
        </div>
      `;
      return;
    }
    if (res?.ok && Array.isArray(res.requests)) {
      tenant.clientRequests = res.requests;
      list = res.requests.filter((r) => r.client_id === client.id);
    }
  } else {
    list = (tenant.clientRequests || []).filter((r) => r.client_id === client.id);
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title" style="margin:0;">Buzón de Reportes y Peticiones (${list.length})</h3>
          <div class="text-xs text-muted">Avisos de plaga, solicitudes de visita y peticiones enviadas por este cliente desde su Portal.</div>
        </div>
      </div>

      ${list.length === 0 ? `
        <div class="alert alert-info" style="margin-bottom:0;">
          <div class="text-xs">Este cliente aún no ha enviado reportes de plagas ni peticiones desde su Portal de Clientes.</div>
        </div>
      ` : `
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${list.map((req) => {
            const st = REQUEST_STATUS_LABELS[req.status] || REQUEST_STATUS_LABELS.nuevo;
            return `
              <div class="card" style="padding:14px;background:var(--surface-alt);">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="mono fw-700">${escapeHtml(req.folio || 'SOL')}</span>
                    <span class="badge ${req.urgency === 'urgente' ? 'badge-danger' : 'badge-primary'}">${req.urgency === 'urgente' ? 'Urgente' : 'Normal'}</span>
                    <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
                    <span class="badge">${escapeHtml(REQUEST_TYPE_LABELS[req.request_type] || 'Petición')}</span>
                    ${req.branch_name ? `<span class="text-xs text-muted">· ${escapeHtml(req.branch_name)}</span>` : ''}
                  </div>
                  <span class="text-xs text-muted">${req.created_at ? escapeHtml(formatDateTime(req.created_at, region.locale)) : ''}</span>
                </div>
                <div class="text-sm" style="white-space:pre-line;margin-bottom:6px;">${escapeHtml(req.message || '')}</div>
                ${req.sender_name ? `<div class="text-xs text-muted" style="margin-bottom:8px;">Reportó: <strong>${escapeHtml(req.sender_name)}</strong></div>` : ''}
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;">
                  <input class="input" style="flex:1;min-width:220px;" data-req-note="${escapeHtml(req.id)}" value="${escapeHtml(req.provider_notes || '')}" placeholder="Escribe una respuesta o nota (el cliente la verá en su portal)">
                  <button type="button" class="btn btn-sm" data-req-save="${escapeHtml(req.id)}" data-req-status="en_atencion">Marcar En Atención</button>
                  <button type="button" class="btn btn-sm btn-primary" data-req-save="${escapeHtml(req.id)}" data-req-status="resuelto">Marcar Resuelto</button>
                  ${typeof navigate === 'function' ? `<button type="button" class="btn btn-sm" data-req-wo="${escapeHtml(req.id)}">${icon('clipboard-list', 13)} Crear OT</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;

  container.querySelectorAll('[data-req-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const reqId = btn.dataset.reqSave;
      const nextStatus = btn.dataset.reqStatus || 'en_atencion';
      const noteInput = container.querySelector(`[data-req-note="${reqId}"]`);
      const providerNotes = String(noteInput?.value || '').trim();
      btn.disabled = true;

      if (isCloud) {
        const res = await updateTenantClientRequest({ requestId: reqId, status: nextStatus, providerNotes });
        if (!res?.ok) {
          btn.disabled = false;
          showToast(res?.error || 'No se pudo actualizar.', 'danger');
          return;
        }
        const idx = (tenant.clientRequests || []).findIndex((r) => String(r.id) === String(reqId));
        if (idx >= 0 && res.request) tenant.clientRequests[idx] = res.request;
      } else {
        const item = (tenant.clientRequests || []).find((r) => String(r.id) === String(reqId));
        if (item) {
          item.status = nextStatus;
          item.provider_notes = providerNotes;
          item.updated_at = new Date().toISOString();
          store.persist();
        }
      }

      showToast('Solicitud actualizada.', 'ok');
      renderClientRequestsTab(container, client, { navigate });
    });
  });

  container.querySelectorAll('[data-req-wo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof navigate === 'function') navigate('workOrders', { openNew: true, prefillClientId: client.id });
    });
  });
}
