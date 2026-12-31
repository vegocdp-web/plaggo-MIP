import { openDocumentPreviewModal, saveDocumentPDF } from '../components/documentExporter.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { openWorkOrderWhatsAppReminderModal, renderClientConfirmBadge } from './serviceConfirmation.js';
import { icon } from '../icons.js';
import { APPLICATION_METHODS, NOM256_PEST_OPTIONS, SUPPLY_CATEGORIES, WO_ACTIVITIES } from '../seedData.js';
import { store } from '../store.js';
import {
  buildGoogleMapsUrl,
  buildGpsMapUrl,
  buildWazeUrl,
  buildWhatsAppUrl,
  captureQuickGps,
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatQuantityDisplay,
  formatTimeShort,
  getWorkOrderActivityAlert,
  hasScheduleOverlap,
  renderCompanyContactLine,
  renderCompanyDocLogo,
  sanitizeImageSrc,
  todayISO
} from '../utils.js';

const WO_FLOW = ['Programada', 'En camino', 'En sitio', 'Completada', 'Cancelada'];
const PESTICIDE_TYPES = [
  'Insecticida líquido',
  'Gel para cucaracha',
  'Gel para hormiga',
  'Polvo seco',
  'Regulador de crecimiento (IGR)',
  'Rodenticida',
  'Otro plaguicida'
];
const DEVICE_TYPES = [
  'Estación de cebado (roedores)',
  'Estación de captura viva',
  'Trampa engomada / goma',
  'Lámpara UV (insectos voladores)',
  'Trampa de feromona / monitoreo',
  'Otro dispositivo'
];
let activeWoTab = 'all'; // 'active' | 'all'
let statusFilter = 'Todas';
let techFilter = 'Todos';
let searchQuery = '';

function woBadgeClass(status) {
  switch (status) {
    case 'Completada': return 'badge-ok';
    case 'En sitio': return 'badge-primary';
    case 'En camino': return 'badge-warn';
    case 'Cancelada': return 'badge-danger';
    default: return 'badge-info';
  }
}

function buildWorkOrderPrintableHTML(wo) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const cli = tenant.clients.find((c) => c.id === wo.clientId);
  const br = cli?.branches.find((b) => b.id === wo.branchId);
  const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
  const quote = wo.quoteId ? tenant.quotes.find((q) => q.id === wo.quoteId) : null;
  const rep = wo.reportId ? tenant.serviceReports.find((r) => r.id === wo.reportId) : null;
  const cert = rep?.certificateId ? tenant.certificates.find((c) => c.id === rep.certificateId) : null;

  const isNom256 = region.certificateMode === 'NOM256';
  const activePests = new Set(wo.pestTargets || []);
  const activities = Array.isArray(wo.activities) && wo.activities.length > 0
    ? wo.activities
    : [{
        activity: wo.serviceType || 'Servicio MIP Integral',
        area: wo.areas || 'Áreas indicadas',
        pest: [...(wo.pestTargets || []), ...(wo.otherPests ? [wo.otherPests] : [])].join(', ') || 'General',
        notes: ''
      }];
  const planned = Array.isArray(wo.plannedProducts) ? wo.plannedProducts : [];
  const pesticides = Array.isArray(wo.pesticides)
    ? wo.pesticides
    : planned.filter((p) => !/trampa|estaci[oó]n|l[aá]mpara|uv/i.test(`${p.category || ''} ${p.productName || ''}`)).map((p) => ({
        type: p.category || 'Insecticida',
        name: p.productName || '',
        lab: p.brand || '',
        registry: p.registryCode || '',
        dose: [p.dose, p.method].filter(Boolean).join(' · ')
      }));
  const devices = Array.isArray(wo.devices)
    ? wo.devices
    : planned.filter((p) => /trampa|estaci[oó]n|l[aá]mpara|uv/i.test(`${p.category || ''} ${p.productName || ''}`)).map((p) => ({
        type: p.category || 'Dispositivo',
        brand: [p.productName, p.brand].filter(Boolean).join(' — '),
        qty: p.dose || '1',
        area: 'Según croquis',
        notes: p.method || ''
      }));
  const officerSig = sanitizeImageSrc(tenant.company.sanitaryOfficerSignature || '');
  const techSig = sanitizeImageSrc(tech?.signatureDataUrl || '');

  return `
    <div class="nom256-sheet">
      <div class="nom256-head">
        <div style="display:flex;align-items:flex-start;gap:12px;flex:1;">
          ${renderCompanyDocLogo(tenant.company, 56)}
          <div>
            <div style="font-size:10px;font-weight:700;color:var(--cobalt);letter-spacing:0.04em;">
              ${isNom256
                ? 'ORDEN DE TRABAJO Y SERVICIO — NOM-256-SSA1-2012 (MÉXICO)'
                : `ORDEN DE TRABAJO Y SERVICIO MIP — ${escapeHtml(region.name.toUpperCase())}`}
            </div>
            <div style="font-size:15px;font-weight:700;margin:2px 0;">${escapeHtml(tenant.company.name)}</div>
            <div style="font-size:10.5px;color:#334155;">${escapeHtml(tenant.company.address)}</div>
            <div style="font-size:10.5px;color:#334155;">
              <strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(tenant.company.taxId)}</span> &bull;
              <strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono">${escapeHtml(tenant.company.sanitaryLicense)}</span>
            </div>
            <div style="font-size:10.5px;color:#334155;">
              <strong>Responsable Sanitario:</strong> ${escapeHtml(tenant.company.sanitaryOfficer || '—')}${tenant.company.sanitaryOfficerId ? ` (${escapeHtml(tenant.company.sanitaryOfficerId)})` : ''}
            </div>
            ${renderCompanyContactLine(tenant.company, region) ? `<div style="font-size:10.5px;color:#475569;">${renderCompanyContactLine(tenant.company, region)}</div>` : ''}
          </div>
        </div>

        <div class="nom256-folio-box">
          <div class="nom256-folio-top">ORDEN DE TRABAJO</div>
          <div class="nom256-folio-body">
            <div class="mono" style="font-size:16px;font-weight:700;">${escapeHtml(wo.folio)}</div>
            <div style="font-size:10px;margin-top:3px;"><strong>Estatus:</strong> ${escapeHtml(wo.status)}</div>
            <div style="font-size:10px;"><strong>Cita:</strong> ${formatDateTime(wo.scheduledAt, region.locale)}</div>
            ${quote ? `<div style="font-size:9.5px;color:#475569;">Ref: ${escapeHtml(quote.folio)}</div>` : ''}
          </div>
        </div>
      </div>

      <div class="nom256-bar">1. Datos del Establecimiento / Cliente</div>
      <div class="nom256-box">
        <div class="nom256-grid-2">
          <div><strong>Razón Social:</strong> ${escapeHtml(cli?.businessName || '—')}</div>
          <div><strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(cli?.taxId || '—')}</span></div>
          <div><strong>Sucursal / Planta:</strong> ${escapeHtml(br?.name || '—')}</div>
          <div><strong>Contacto / Tel:</strong> ${escapeHtml(cli?.contactName || '—')} (+${escapeHtml(region.phonePrefix)} ${escapeHtml(cli?.whatsapp || '')})</div>
        </div>
        <div style="margin-top:4px;"><strong>Domicilio del servicio:</strong> ${escapeHtml(br?.address || cli?.address || '—')}</div>
      </div>

      <div class="nom256-bar">2. Diagnóstico Previo, Plagas Objetivo y Asignación</div>
      <div class="nom256-box">
        <div class="nom256-grid-3" style="margin-bottom:6px;">
          <div><strong>Técnico asignado:</strong> ${escapeHtml(tech?.name || 'Sin asignar')}</div>
          <div><strong>Nivel de infestación:</strong> ${escapeHtml(wo.infestationLevel || 'Preventivo / Bajo')}</div>
          <div><strong>Tiempo de reingreso:</strong> ${Number(wo.reentryHours ?? 2)} hora(s)</div>
        </div>
        <div class="nom256-checks" style="margin-bottom:5px;">
          <strong>Plagas objetivo:</strong>
          ${NOM256_PEST_OPTIONS.map((p) => {
            const on = activePests.has(p);
            return `<span class="nom256-chk"><span class="nom256-chk-box ${on ? 'on' : ''}">${on ? '&#10003;' : ''}</span>${escapeHtml(p)}</span>`;
          }).join('')}
          ${wo.otherPests ? `<span class="nom256-chk"><span class="nom256-chk-box on">&#10003;</span>Otras: ${escapeHtml(wo.otherPests)}</span>` : ''}
        </div>
        <div><strong>EPP requerido:</strong> ${escapeHtml(wo.eppRequired || 'Overol, guantes de nitrilo, respirador/mascarilla, lentes de seguridad')}</div>
      </div>

      <div class="nom256-bar">3. Actividades Programadas a Ejecutar en Sitio (${activities.length})</div>
      <table class="nom256-table">
        <thead>
          <tr>
            <th style="width:28px;">#</th>
            <th style="width:28%;">Actividad / Técnica MIP</th>
            <th style="width:24%;">Área / Zona</th>
            <th style="width:16%;">Plaga(s)</th>
            <th>Descripción / Instrucción</th>
          </tr>
        </thead>
        <tbody>
          ${activities.map((act, idx) => `
            <tr>
              <td class="mono fw-700">${idx + 1}</td>
              <td class="fw-600">${escapeHtml(act.activity)}</td>
              <td>${escapeHtml(act.area || '—')}</td>
              <td>${escapeHtml(act.pest || 'General')}</td>
              <td>${escapeHtml(act.notes || 'Conforme protocolo MIP y norma vigente')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="nom256-bar">4. Pesticidas Programados: Químicos, Geles y Polvos (${escapeHtml(region.registryLabel)})</div>
      ${pesticides.length > 0 ? `
        <table class="nom256-table">
          <thead>
            <tr>
              <th style="width:28px;">#</th>
              <th>Tipo</th>
              <th>Nombre del Producto</th>
              <th>Laboratorio</th>
              <th>Registro (${escapeHtml(region.registryLabel)})</th>
              <th>Lote</th>
              <th>Dosis / Método</th>
            </tr>
          </thead>
          <tbody>
            ${pesticides.map((p, idx) => `
              <tr>
                <td class="mono fw-700">${idx + 1}</td>
                <td>${escapeHtml(p.type || 'Plaguicida')}</td>
                <td class="fw-600">${escapeHtml(p.name)}</td>
                <td>${escapeHtml(p.lab || '—')}</td>
                <td class="mono" style="font-size:10px;">${escapeHtml(p.registry || '—')}</td>
                <td class="mono" style="font-size:10px;">${escapeHtml(p.lot || '—')}</td>
                <td>${escapeHtml(p.dose || 'Conforme etiqueta')}${formatQuantityDisplay(p.qty, p.unit) ? ` (${escapeHtml(formatQuantityDisplay(p.qty, p.unit))})` : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      ` : `
        <div class="nom256-box">
          <strong>Pesticidas:</strong> ${escapeHtml(wo.suggestedProducts || 'Sin pesticidas programados previamente; según diagnóstico en sitio.')}
        </div>
      `}

      <div class="nom256-bar">5. Dispositivos y Estaciones de Control a Colocar</div>
      ${devices.length > 0 ? `
        <table class="nom256-table">
          <thead>
            <tr>
              <th style="width:28px;">#</th>
              <th>Tipo de Dispositivo</th>
              <th>Marca / Modelo</th>
              <th style="width:52px;">Cant.</th>
              <th>Área / Ubicación</th>
              <th>Observaciones</th>
            </tr>
          </thead>
          <tbody>
            ${devices.map((d, idx) => `
              <tr>
                <td class="mono fw-700">${idx + 1}</td>
                <td class="fw-600">${escapeHtml(d.type || 'Dispositivo')}</td>
                <td>${escapeHtml(d.brand || '—')}</td>
                <td class="mono fw-700">${escapeHtml(String(d.qty || '1'))}</td>
                <td>${escapeHtml(d.area || 'Según croquis')}</td>
                <td>${escapeHtml(d.notes || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      ` : `
        <div class="nom256-box">
          <strong>Dispositivos:</strong> Sin colocación adicional de estaciones o lámparas programada en esta orden.
        </div>
      `}

      <div class="nom256-bar">6. Medidas de Seguridad, Precauciones e Instrucciones (NOM-256-SSA1-2012)</div>
      <div class="nom256-box">
        <div style="margin-bottom:4px;"><strong>Antes de la aplicación:</strong> ${escapeHtml(wo.safetyBefore || wo.safetyMeasures || 'Retirar o cubrir alimentos, utensilios, materias primas y mascotas antes de iniciar.')}</div>
        <div style="margin-bottom:4px;"><strong>Después de la aplicación:</strong> ${escapeHtml(wo.safetyAfter || `Respetar ${Number(wo.reentryHours ?? 2)} hora(s) de reingreso, ventilar áreas cerradas y lavar superficies de contacto.`)}</div>
        ${wo.accessNotes ? `<div style="margin-bottom:4px;white-space:pre-line;"><strong>Instrucciones de acceso / notas:</strong> ${escapeHtml(wo.accessNotes)}</div>` : ''}
        <div class="nom256-grid-2" style="margin-top:6px;padding-top:6px;border-top:1px dashed #cbd5e1;font-size:10.5px;">
          <div>
            <strong>Hora entrada en sitio:</strong> ${wo.checkIn?.at ? `<span class="mono fw-700">${escapeHtml(formatTimeShort(wo.checkIn.at, region.locale))}</span>` : '_____ : _____'}
            &nbsp;&nbsp;
            <strong>Hora salida:</strong> ${wo.checkOut?.at ? `<span class="mono fw-700">${escapeHtml(formatTimeShort(wo.checkOut.at, region.locale))}</span>` : '_____ : _____'}
          </div>
          <div>
            ${rep ? `<strong>Reporte:</strong> <span class="mono">${escapeHtml(rep.folio)}</span>` : '<strong>Reporte:</strong> Pendiente'}
            ${cert ? ` &bull; <strong>Certificado:</strong> <span class="mono">${escapeHtml(cert.folio)}</span>` : ''}
          </div>
        </div>
        <div style="font-size:9.5px;color:#475569;margin-top:5px;">${escapeHtml(region.latamLegend)}</div>
      </div>

      <div class="doc-sigs" style="margin-top:14px;${officerSig ? 'grid-template-columns:repeat(3, 1fr);' : ''}">
        ${officerSig ? `
          <div class="doc-sig-box">
            <img src="${officerSig}" alt="Firma responsable sanitario">
            <div class="fw-600">${escapeHtml(tenant.company.sanitaryOfficer)}</div>
            <div class="text-xs text-muted">Responsable Sanitario (${escapeHtml(tenant.company.sanitaryOfficerId || region.authorityName)})</div>
          </div>
        ` : ''}
        <div class="doc-sig-box">
          ${techSig ? `<img src="${techSig}" alt="Firma técnico">` : '<div style="height:44px;"></div>'}
          <div class="fw-600">${escapeHtml(tech?.name || 'Técnico Asignado')}</div>
          <div class="text-xs text-muted">Técnico Aplicador Responsable</div>
        </div>
        <div class="doc-sig-box">
          <div style="height:44px;"></div>
          <div class="fw-600">${escapeHtml(cli?.contactName || 'Encargado en Sitio')}</div>
          <div class="text-xs text-muted">Recepción y Conformidad del Cliente</div>
        </div>
      </div>
    </div>
  `;
}

function openWorkOrderModal({ existingWo = null, prefillClientId = null, onSaved = null } = {}) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const isEdit = Boolean(existingWo);
  const activeTechs = tenant.technicians.filter((t) => t.status === 'Activo');
  const initialClientId = existingWo?.clientId || prefillClientId || tenant.clients[0]?.id || '';
  const initialClient = tenant.clients.find((c) => c.id === initialClientId);

  const initialPests = new Set(existingWo?.pestTargets || ['Cucarachas', 'Roedores']);
  const existingActivities = isEdit && Array.isArray(existingWo.activities) && existingWo.activities.length > 0
    ? existingWo.activities.slice(0, 5)
    : (isEdit && existingWo.serviceType
      ? [{ activity: existingWo.serviceType, area: existingWo.areas || 'Áreas generales', pest: 'General', notes: '' }]
      : []);

  const legacyPlanned = isEdit && Array.isArray(existingWo.plannedProducts) ? existingWo.plannedProducts : [];
  const existingPesticides = isEdit && Array.isArray(existingWo.pesticides)
    ? existingWo.pesticides.slice(0, 5)
    : legacyPlanned
        .filter((p) => !/trampa|estaci[oó]n|l[aá]mpara|uv/i.test(`${p.category || ''} ${p.productName || ''}`))
        .slice(0, 5)
        .map((p) => ({
          type: p.category || 'Insecticida líquido',
          name: p.productName || '',
          lab: p.brand || '',
          registry: p.registryCode || '',
          lot: p.lot || '',
          dose: [p.dose, p.method].filter(Boolean).join(' · ')
        }));

  const existingDevices = isEdit && Array.isArray(existingWo.devices)
    ? existingWo.devices.slice(0, 5)
    : legacyPlanned
        .filter((p) => /trampa|estaci[oó]n|l[aá]mpara|uv/i.test(`${p.category || ''} ${p.productName || ''}`))
        .slice(0, 5)
        .map((p) => ({
          type: p.category || 'Estación de cebado (roedores)',
          brand: [p.productName, p.brand].filter(Boolean).join(' — '),
          qty: p.dose || '1',
          area: 'Según croquis',
          notes: p.method || ''
        }));

  const activitySlots = Array.from({ length: 5 }, (_, i) => existingActivities[i] || { activity: '', area: '', pest: '', notes: '' });
  const pesticideSlots = Array.from({ length: 5 }, (_, i) => existingPesticides[i] || { inventoryId: '', type: PESTICIDE_TYPES[0], name: '', lab: '', registry: '', lot: '', dose: '', qty: '', unit: '', deductedFromStock: false });
  const deviceSlots = Array.from({ length: 5 }, (_, i) => existingDevices[i] || { type: '', brand: '', qty: '', area: '', notes: '' });

  openModal({
    title: isEdit
      ? `Editar Orden ${existingWo.folio} (${region.certificateMode === 'NOM256' ? 'NOM-256-SSA1-2012' : region.name})`
      : `Nueva Orden de Trabajo (${region.certificateMode === 'NOM256' ? 'NOM-256-SSA1-2012' : region.name})`,
    size: 'xl',
    bodyHtml: `
      <form id="wo-form">
        <div id="wo-overlap-alert"></div>

        <div class="wo-tabs" role="tablist">
          <button type="button" class="wo-tab-btn active" data-wo-tab="general">1. Datos y Diagnóstico</button>
          <button type="button" class="wo-tab-btn" data-wo-tab="activities">2. Actividades <span class="wo-tab-count" id="wo-cnt-act">${existingActivities.length}/5</span></button>
          <button type="button" class="wo-tab-btn" data-wo-tab="pesticides">3. Pesticidas <span class="wo-tab-count" id="wo-cnt-pest">${existingPesticides.length}/5</span></button>
          <button type="button" class="wo-tab-btn" data-wo-tab="devices">4. Dispositivos <span class="wo-tab-count" id="wo-cnt-dev">${existingDevices.length}/5</span></button>
        </div>

        <!-- TAB 1: DATOS GENERALES Y DIAGNÓSTICO NOM-256 -->
        <div class="wo-tab-pane active" data-wo-pane="general">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label">Cliente *</label>
              <select class="select" name="clientId" id="wo-client-sel" required>
                ${tenant.clients.map((c) => `<option value="${c.id}" ${c.id === initialClientId ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Sucursal / Planta *</label>
              <select class="select" name="branchId" id="wo-branch-sel" required>
                ${(initialClient?.branches || []).map((b) => `<option value="${b.id}" ${b.id === existingWo?.branchId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Fecha y Hora Programada *</label>
              <input type="datetime-local" class="input" name="scheduledAt" id="wo-date-inp" required value="${escapeHtml(existingWo?.scheduledAt || `${todayISO()}T09:00`)}">
            </div>
            <div class="form-group full">
              <label class="form-label">Técnico Asignado * <span class="text-xs text-muted">(clic en el nombre del técnico)</span></label>
              ${(() => {
                const selectedWoTechId = existingWo?.technicianId || activeTechs[0]?.id || '';
                return `
                  <select class="select" name="technicianId" id="wo-tech-sel" required style="display:none;">
                    ${activeTechs.map((t) => `<option value="${t.id}" ${t.id === selectedWoTechId ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
                  </select>
                  <div id="wo-tech-chips" style="display:flex;flex-wrap:wrap;gap:8px;">
                    ${activeTechs.length === 0
                      ? '<span class="text-xs text-warn">No hay técnicos activos. Registra uno en Empresa y Técnicos.</span>'
                      : activeTechs.map((t) => `
                        <button type="button" class="btn btn-sm ${t.id === selectedWoTechId ? 'btn-primary' : ''}" data-pick-wo-tech="${t.id}" style="gap:6px;">
                          ${t.id === selectedWoTechId ? icon('check', 13) : icon('users', 13)} ${escapeHtml(t.name)}${t.signatureDataUrl ? '' : ' (sin firma)'}
                        </button>
                      `).join('')}
                  </div>
                `;
              })()}
            </div>
            <div class="form-group">
              <label class="form-label">Cotización Vinculada (opcional)</label>
              <select class="select" name="quoteId" id="wo-quote-sel">
                <option value="">Sin cotización (monto manual)</option>
                ${tenant.quotes.filter((q) => q.clientId === initialClientId).map((q) => `<option value="${q.id}" ${q.id === existingWo?.quoteId ? 'selected' : ''}>${escapeHtml(q.folio)} — ${formatMoney(q.total, region)} (${escapeHtml(q.status)})</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Costo Total del Servicio (${escapeHtml(region.currencyCode)})</label>
              <input type="number" step="0.01" min="0" class="input" name="amountTotal" id="wo-amount-inp" value="${Number(existingWo?.amountTotal ?? 0)}" placeholder="0.00">
            </div>
            <div class="form-group">
              <label class="form-label">Nivel de Infestación / Riesgo</label>
              <select class="select" name="infestationLevel">
                ${['Preventivo / Bajo', 'Bajo', 'Medio', 'Alto (Crítico)'].map((lvl) => `<option value="${lvl}" ${(existingWo?.infestationLevel || 'Preventivo / Bajo') === lvl ? 'selected' : ''}>${lvl}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Tiempo de Reingreso (horas) *</label>
              <input type="number" step="0.5" min="0" class="input" name="reentryHours" required value="${Number(existingWo?.reentryHours ?? 2)}">
            </div>
            <div class="form-group full">
              <label class="form-label">Plagas Objetivo (NOM-256)</label>
              <div class="checkbox-grid" style="grid-template-columns:repeat(auto-fill, minmax(150px, 1fr));">
                ${NOM256_PEST_OPTIONS.map((p) => `
                  <label class="checkbox-chip">
                    <input type="checkbox" name="pestTargets" value="${escapeHtml(p)}" ${initialPests.has(p) ? 'checked' : ''}>
                    <span>${escapeHtml(p)}</span>
                  </label>
                `).join('')}
              </div>
              <input class="input" name="otherPests" value="${escapeHtml(existingWo?.otherPests || '')}" placeholder="Otras plagas (especificar)..." style="margin-top:6px;">
            </div>
            <div class="form-group full">
              <label class="form-label">Equipo de Protección Personal (EPP)</label>
              <input class="input" name="eppRequired" value="${escapeHtml(existingWo?.eppRequired || 'Overol, guantes de nitrilo, mascarilla/respirador, lentes de seguridad y calzado antiderrapante')}">
            </div>
            <div class="form-group">
              <label class="form-label">Medidas ANTES del servicio (Cliente)</label>
              <textarea class="textarea" name="safetyBefore" style="min-height:54px;">${escapeHtml(existingWo?.safetyBefore || 'Retirar o cubrir alimentos, utensilios, materias primas y mascotas antes de iniciar.')}</textarea>
            </div>
            <div class="form-group">
              <label class="form-label">Medidas DESPUÉS del servicio (Cliente)</label>
              <textarea class="textarea" name="safetyAfter" style="min-height:54px;">${escapeHtml(existingWo?.safetyAfter || 'Respetar el tiempo de reingreso, ventilar áreas cerradas durante 30 min y lavar superficies de contacto.')}</textarea>
            </div>
            <div class="form-group full" style="margin-bottom:0;">
              <label class="form-label">Instrucciones de Acceso / Notas Operativas</label>
              <input class="input" name="accessNotes" value="${escapeHtml(existingWo?.accessNotes || '')}" placeholder="Horarios de ingreso, contacto en caseta, registro de proveedor...">
            </div>
          </div>
        </div>

        <!-- TAB 2: HASTA 5 ACTIVIDADES DIFERENTES -->
        <div class="wo-tab-pane" data-wo-pane="activities">
          <div class="text-xs text-muted" style="margin-bottom:10px;">
            Captura hasta <strong>5 actividades diferentes</strong> a realizar en esta misma orden de trabajo (ej. aspersión, gel en cocina, revisión de cebaderos, mantenimiento UV).
          </div>
          <div class="wo-slot-list">
            ${activitySlots.map((slot, idx) => `
              <div class="wo-slot-row wo-slot-activities ${slot.activity ? 'is-filled' : ''}" data-act-row="${idx}">
                <div class="wo-slot-num">${idx + 1}</div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Actividad / Técnica MIP</label>' : ''}
                  <select class="select" data-act-name="${idx}">
                    <option value="">-- Sin actividad --</option>
                    ${WO_ACTIVITIES.map((a) => `<option value="${escapeHtml(a)}" ${slot.activity === a ? 'selected' : ''}>${escapeHtml(a)}</option>`).join('')}
                    ${slot.activity && !WO_ACTIVITIES.includes(slot.activity) ? `<option value="${escapeHtml(slot.activity)}" selected>${escapeHtml(slot.activity)}</option>` : ''}
                  </select>
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Área / Zona a tratar</label>' : ''}
                  <input class="input" data-act-area="${idx}" value="${escapeHtml(slot.area || '')}" placeholder="Ej. Cocina / Perímetro / Almacén">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Plaga objetivo</label>' : ''}
                  <input class="input" data-act-pest="${idx}" value="${escapeHtml(slot.pest || '')}" placeholder="Ej. Cucarachas / Roedores">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Observación / Alcance</label>' : ''}
                  <input class="input" data-act-notes="${idx}" value="${escapeHtml(slot.notes || '')}" placeholder="Ej. Grietas, coladeras, 8 estaciones">
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- TAB 3: HASTA 5 PESTICIDAS (QUÍMICOS, GELES Y POLVOS) -->
        <div class="wo-tab-pane" data-wo-pane="pesticides">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <div class="text-xs text-muted">
              Apartado para hasta <strong>5 pesticidas</strong> (insecticidas, rodenticidas, geles, polvos, IGR). Si cargas desde inventario y anotas <strong>Cant.</strong>, se descuenta en automático en el Kardex.
            </div>
            <div style="min-width:270px;">
              <select class="select" id="wo-quick-inv" style="font-size:12px;">
                <option value="">+ Rellenar siguiente fila desde inventario...</option>
                ${tenant.inventory.map((inv) => `<option value="${inv.id}">${escapeHtml(inv.name)} — Stock: ${inv.stock} ${escapeHtml(inv.unit)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="wo-slot-list">
            ${pesticideSlots.map((slot, idx) => `
              <div class="wo-slot-row wo-slot-pesticides ${slot.name ? 'is-filled' : ''}" data-pest-row="${idx}">
                <div class="wo-slot-num">${idx + 1}</div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Tipo / Formulación</label>' : ''}
                  <select class="select" data-pest-type="${idx}">
                    ${PESTICIDE_TYPES.map((t) => `<option value="${escapeHtml(t)}" ${(slot.type || PESTICIDE_TYPES[0]) === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Nombre del Producto</label>' : ''}
                  <input class="input" data-pest-name="${idx}" value="${escapeHtml(slot.name || '')}" placeholder="Ej. Maxforce Gel / Temprid SC">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Laboratorio</label>' : ''}
                  <input class="input" data-pest-lab="${idx}" value="${escapeHtml(slot.lab || '')}" placeholder="Ej. Bayer / Syngenta / FMC">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? `<label class="form-label">Registro (${escapeHtml(region.registryLabel)})</label>` : ''}
                  <input class="input mono" data-pest-reg="${idx}" value="${escapeHtml(slot.registry || '')}" placeholder="Ej. RSCO-URB-...">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Lote</label>' : ''}
                  <input class="input mono" data-pest-lot="${idx}" value="${escapeHtml(slot.lot || '')}" placeholder="Ej. LOT-2026-A">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Dosis / Método</label>' : ''}
                  <input class="input" data-pest-dose="${idx}" value="${escapeHtml(slot.dose || '')}" placeholder="Ej. 10 ml/L">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Cant. a usar</label>' : ''}
                  <input type="hidden" data-pest-inv-id="${idx}" value="${escapeHtml(slot.inventoryId || '')}">
                  <input type="hidden" data-pest-unit="${idx}" value="${escapeHtml(slot.unit || '')}">
                  <input type="hidden" data-pest-deducted="${idx}" value="${slot.deductedFromStock ? '1' : ''}">
                  <input type="text" class="input" data-pest-qty="${idx}" value="${escapeHtml(String(slot.qty ?? ''))}" placeholder="${escapeHtml(slot.inventoryId && slot.unit ? `Ej. 5 ${slot.unit}` : 'Ej. 2 L / 50 g / 4 pzas')}" ${slot.deductedFromStock ? 'readonly title="Ya descontado del inventario"' : ''}>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- TAB 4: HASTA 5 DISPOSITIVOS A COLOCAR -->
        <div class="wo-tab-pane" data-wo-pane="devices">
          <div class="text-xs text-muted" style="margin-bottom:10px;">
            Apartado para anotar hasta <strong>5 tipos de dispositivos a colocar</strong> (estaciones de cebado, captura viva, trampas engomadas, lámparas UV, etc.).
          </div>
          <div class="wo-slot-list">
            ${deviceSlots.map((slot, idx) => `
              <div class="wo-slot-row wo-slot-devices ${slot.type || slot.brand ? 'is-filled' : ''}" data-dev-row="${idx}">
                <div class="wo-slot-num">${idx + 1}</div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Dispositivo a Colocar</label>' : ''}
                  <select class="select" data-dev-type="${idx}">
                    <option value="">-- Sin dispositivo --</option>
                    ${DEVICE_TYPES.map((d) => `<option value="${escapeHtml(d)}" ${slot.type === d ? 'selected' : ''}>${escapeHtml(d)}</option>`).join('')}
                    ${slot.type && !DEVICE_TYPES.includes(slot.type) ? `<option value="${escapeHtml(slot.type)}" selected>${escapeHtml(slot.type)}</option>` : ''}
                  </select>
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Marca / Modelo</label>' : ''}
                  <input class="input" data-dev-brand="${idx}" value="${escapeHtml(slot.brand || '')}" placeholder="Ej. Bell Protecta / Catchmaster">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Cant.</label>' : ''}
                  <input type="number" min="1" class="input" data-dev-qty="${idx}" value="${escapeHtml(String(slot.qty || ''))}" placeholder="Ej. 6">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Área / Ubicación</label>' : ''}
                  <input class="input" data-dev-area="${idx}" value="${escapeHtml(slot.area || '')}" placeholder="Ej. Perímetro exterior / Cocina">
                </div>
                <div class="form-group" style="margin-bottom:0;">
                  ${idx === 0 ? '<label class="form-label">Observaciones</label>' : ''}
                  <input class="input" data-dev-notes="${idx}" value="${escapeHtml(slot.notes || '')}" placeholder="Ej. Con QR y anclaje">
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn" id="wo-prev-tab" disabled>&larr; Anterior</button>
          <button type="button" class="btn" id="wo-next-tab">Siguiente &rarr;</button>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn" data-modal-close>Cancelar</button>
          <button type="button" class="btn btn-primary" id="save-wo-btn">${isEdit ? 'Guardar Cambios' : 'Crear Orden de Trabajo'}</button>
        </div>
      </div>
    `,
    onMount(modalEl) {
      const tabOrder = ['general', 'activities', 'pesticides', 'devices'];
      let currentTabIdx = 0;

      const clientSel = modalEl.querySelector('#wo-client-sel');
      const branchSel = modalEl.querySelector('#wo-branch-sel');
      const techSel = modalEl.querySelector('#wo-tech-sel');
      const dateInp = modalEl.querySelector('#wo-date-inp');
      const overlapBox = modalEl.querySelector('#wo-overlap-alert');
      const prevBtn = modalEl.querySelector('#wo-prev-tab');
      const nextBtn = modalEl.querySelector('#wo-next-tab');

      function switchTab(tabKey) {
        currentTabIdx = Math.max(0, tabOrder.indexOf(tabKey));
        modalEl.querySelectorAll('[data-wo-tab]').forEach((b) => b.classList.toggle('active', b.dataset.woTab === tabKey));
        modalEl.querySelectorAll('[data-wo-pane]').forEach((p) => p.classList.toggle('active', p.dataset.woPane === tabKey));
        if (prevBtn) prevBtn.disabled = currentTabIdx === 0;
        if (nextBtn) nextBtn.disabled = currentTabIdx === tabOrder.length - 1;
      }

      modalEl.querySelectorAll('[data-wo-tab]').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.dataset.woTab));
      });
      prevBtn?.addEventListener('click', () => {
        if (currentTabIdx > 0) switchTab(tabOrder[currentTabIdx - 1]);
      });
      nextBtn?.addEventListener('click', () => {
        if (currentTabIdx < tabOrder.length - 1) switchTab(tabOrder[currentTabIdx + 1]);
      });

      function refreshCounters() {
        let actCount = 0;
        for (let i = 0; i < 5; i += 1) {
          const val = modalEl.querySelector(`[data-act-name="${i}"]`)?.value || '';
          const filled = Boolean(val.trim());
          if (filled) actCount += 1;
          modalEl.querySelector(`[data-act-row="${i}"]`)?.classList.toggle('is-filled', filled);
        }
        let pestCount = 0;
        for (let i = 0; i < 5; i += 1) {
          const val = modalEl.querySelector(`[data-pest-name="${i}"]`)?.value.trim() || '';
          const filled = Boolean(val);
          if (filled) pestCount += 1;
          modalEl.querySelector(`[data-pest-row="${i}"]`)?.classList.toggle('is-filled', filled);
        }
        let devCount = 0;
        for (let i = 0; i < 5; i += 1) {
          const tp = modalEl.querySelector(`[data-dev-type="${i}"]`)?.value || '';
          const br = modalEl.querySelector(`[data-dev-brand="${i}"]`)?.value.trim() || '';
          const filled = Boolean(tp || br);
          if (filled) devCount += 1;
          modalEl.querySelector(`[data-dev-row="${i}"]`)?.classList.toggle('is-filled', filled);
        }
        const cAct = modalEl.querySelector('#wo-cnt-act');
        const cPest = modalEl.querySelector('#wo-cnt-pest');
        const cDev = modalEl.querySelector('#wo-cnt-dev');
        if (cAct) cAct.textContent = `${actCount}/5`;
        if (cPest) cPest.textContent = `${pestCount}/5`;
        if (cDev) cDev.textContent = `${devCount}/5`;
      }

      modalEl.querySelectorAll('[data-act-name], [data-pest-name], [data-dev-type], [data-dev-brand]').forEach((el) => {
        el.addEventListener('input', refreshCounters);
        el.addEventListener('change', refreshCounters);
      });

      modalEl.querySelector('#wo-quick-inv')?.addEventListener('change', (e) => {
        const inv = store.getActiveTenant().inventory.find((i) => i.id === e.target.value);
        if (!inv) return;
        let targetIdx = -1;
        for (let i = 0; i < 5; i += 1) {
          if (!(modalEl.querySelector(`[data-pest-name="${i}"]`)?.value.trim())) {
            targetIdx = i;
            break;
          }
        }
        if (targetIdx === -1) {
          showToast('Ya llenaste las 5 filas de pesticidas.', 'warn');
          e.target.value = '';
          return;
        }
        const typeSel = modalEl.querySelector(`[data-pest-type="${targetIdx}"]`);
        const nameInp = modalEl.querySelector(`[data-pest-name="${targetIdx}"]`);
        const labInp = modalEl.querySelector(`[data-pest-lab="${targetIdx}"]`);
        const regInp = modalEl.querySelector(`[data-pest-reg="${targetIdx}"]`);
        const lotInp = modalEl.querySelector(`[data-pest-lot="${targetIdx}"]`);
        const invIdInp = modalEl.querySelector(`[data-pest-inv-id="${targetIdx}"]`);
        const unitInp = modalEl.querySelector(`[data-pest-unit="${targetIdx}"]`);
        const qtyInp = modalEl.querySelector(`[data-pest-qty="${targetIdx}"]`);
        if (typeSel && inv.category) {
          const match = PESTICIDE_TYPES.find((t) => t.toLowerCase().includes(inv.category.toLowerCase().slice(0, 6)));
          if (match) typeSel.value = match;
        }
        if (nameInp) nameInp.value = inv.name || '';
        if (labInp) labInp.value = inv.brand || '';
        if (regInp) regInp.value = inv.registryCode || '';
        if (lotInp) lotInp.value = inv.lot || '';
        if (invIdInp) invIdInp.value = inv.id;
        if (unitInp) unitInp.value = inv.unit || '';
        if (qtyInp) {
          qtyInp.placeholder = inv.unit ? `Ej. 5 ${inv.unit}` : 'Ej. 2 L / 50 g / 4 pzas';
          qtyInp.focus();
        }
        e.target.value = '';
        refreshCounters();
        showToast(`${inv.name} agregado en la fila ${targetIdx + 1}.`, 'ok');
      });

      function checkOverlap() {
        const conflict = hasScheduleOverlap(store.getActiveTenant().workOrders, techSel.value, dateInp.value, existingWo?.id || null);
        overlapBox.innerHTML = conflict
          ? `<div class="alert alert-warn"><span><strong>Advertencia de empalme:</strong> Este técnico ya tiene asignada la orden <strong>${escapeHtml(conflict.folio)}</strong> en un horario cercano.</span></div>`
          : '';
      }

      const quoteSel = modalEl.querySelector('#wo-quote-sel');
      const amountInp = modalEl.querySelector('#wo-amount-inp');
      clientSel?.addEventListener('change', (e) => {
        const activeT = store.getActiveTenant();
        const cli = activeT.clients.find((c) => c.id === e.target.value);
        branchSel.innerHTML = (cli?.branches || []).map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
        if (quoteSel) {
          const cliQuotes = activeT.quotes.filter((q) => q.clientId === e.target.value);
          quoteSel.innerHTML = `<option value="">Sin cotización (monto manual)</option>${cliQuotes.map((q) => `<option value="${q.id}">${escapeHtml(q.folio)} — ${formatMoney(q.total, region)} (${escapeHtml(q.status)})</option>`).join('')}`;
        }
      });
      quoteSel?.addEventListener('change', (e) => {
        const q = store.getActiveTenant().quotes.find((item) => item.id === e.target.value);
        if (q && amountInp) amountInp.value = Number(q.total || 0);
      });
      const syncWoTechChips = (selectedId) => {
        modalEl.querySelectorAll('[data-pick-wo-tech]').forEach((b) => {
          const isSel = b.dataset.pickWoTech === selectedId;
          b.classList.toggle('btn-primary', isSel);
          const tObj = store.getActiveTenant().technicians.find((t) => t.id === b.dataset.pickWoTech);
          if (tObj) {
            b.innerHTML = `${isSel ? icon('check', 13) : icon('users', 13)} ${escapeHtml(tObj.name)}${tObj.signatureDataUrl ? '' : ' (sin firma)'}`;
          }
        });
      };
      modalEl.querySelectorAll('[data-pick-wo-tech]').forEach((b) => {
        b.addEventListener('click', () => {
          if (techSel) techSel.value = b.dataset.pickWoTech;
          syncWoTechChips(b.dataset.pickWoTech);
          checkOverlap();
        });
      });
      techSel?.addEventListener('change', checkOverlap);
      dateInp?.addEventListener('change', checkOverlap);
      checkOverlap();
      refreshCounters();

      modalEl.querySelector('#save-wo-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#wo-form');
        if (!form.reportValidity()) {
          switchTab('general');
          return;
        }
        const fd = new FormData(form);

        const activities = [];
        for (let i = 0; i < 5; i += 1) {
          const activity = modalEl.querySelector(`[data-act-name="${i}"]`)?.value.trim() || '';
          const area = modalEl.querySelector(`[data-act-area="${i}"]`)?.value.trim() || '';
          const pest = modalEl.querySelector(`[data-act-pest="${i}"]`)?.value.trim() || '';
          const notes = modalEl.querySelector(`[data-act-notes="${i}"]`)?.value.trim() || '';
          if (activity) {
            activities.push({
              activity,
              area: area || 'Áreas generales',
              pest: pest || 'General',
              notes
            });
          }
        }

        if (activities.length === 0) {
          switchTab('activities');
          showToast('Selecciona al menos 1 actividad en la pestaña "2. Actividades".', 'warn');
          modalEl.querySelector('[data-act-name="0"]')?.focus();
          return;
        }

        const pesticides = [];
        for (let i = 0; i < 5; i += 1) {
          const type = modalEl.querySelector(`[data-pest-type="${i}"]`)?.value || PESTICIDE_TYPES[0];
          const name = modalEl.querySelector(`[data-pest-name="${i}"]`)?.value.trim() || '';
          const lab = modalEl.querySelector(`[data-pest-lab="${i}"]`)?.value.trim() || '';
          const registry = modalEl.querySelector(`[data-pest-reg="${i}"]`)?.value.trim() || '';
          const lot = modalEl.querySelector(`[data-pest-lot="${i}"]`)?.value.trim() || '';
          const dose = modalEl.querySelector(`[data-pest-dose="${i}"]`)?.value.trim() || '';
          const inventoryId = modalEl.querySelector(`[data-pest-inv-id="${i}"]`)?.value.trim() || '';
          const unit = modalEl.querySelector(`[data-pest-unit="${i}"]`)?.value.trim() || '';
          const deductedFromStock = modalEl.querySelector(`[data-pest-deducted="${i}"]`)?.value === '1';
          const qtyRaw = (modalEl.querySelector(`[data-pest-qty="${i}"]`)?.value || '').trim();
          if (name) {
            pesticides.push({ inventoryId: inventoryId || null, type, name, lab, registry, lot, dose, qty: qtyRaw, unit, deductedFromStock });
          }
        }

        const devices = [];
        for (let i = 0; i < 5; i += 1) {
          const type = modalEl.querySelector(`[data-dev-type="${i}"]`)?.value.trim() || '';
          const brand = modalEl.querySelector(`[data-dev-brand="${i}"]`)?.value.trim() || '';
          const qty = modalEl.querySelector(`[data-dev-qty="${i}"]`)?.value.trim() || '';
          const area = modalEl.querySelector(`[data-dev-area="${i}"]`)?.value.trim() || '';
          const notes = modalEl.querySelector(`[data-dev-notes="${i}"]`)?.value.trim() || '';
          if (type || brand) {
            devices.push({
              type: type || 'Dispositivo de control',
              brand,
              qty: qty || '1',
              area: area || 'Según croquis',
              notes
            });
          }
        }

        // Sincronizar plannedProducts para compatibilidad con Reporte en Campo y Ruta del Técnico
        const plannedProducts = [
          ...pesticides.map((p) => ({
            inventoryId: p.inventoryId || null,
            category: p.type,
            productName: p.name,
            brand: p.lab,
            registryCode: p.registry,
            lot: p.lot || '',
            dose: p.dose || 'Conforme etiqueta',
            qty: p.qty || '',
            unit: p.unit || '',
            deductedFromStock: Boolean(p.deductedFromStock),
            method: p.type
          })),
          ...devices.map((d) => ({
            category: d.type,
            productName: d.brand ? `${d.type} (${d.brand})` : d.type,
            brand: d.brand,
            registryCode: 'Equipo / Dispositivo',
            dose: `${d.qty} pza(s)`,
            method: d.area
          }))
        ];

        const uniqueSummary = Array.from(new Set(activities.map((a) => a.activity))).join(' + ');
        const uniqueAreas = Array.from(new Set(activities.map((a) => a.area).filter(Boolean))).join(', ');

        const wo = store.saveWorkOrder({
          ...(existingWo || {}),
          clientId: String(fd.get('clientId')),
          branchId: String(fd.get('branchId')),
          quoteId: String(fd.get('quoteId') || '') || null,
          amountTotal: Number(fd.get('amountTotal') || 0),
          scheduledAt: String(fd.get('scheduledAt')),
          technicianId: String(fd.get('technicianId')),
          infestationLevel: String(fd.get('infestationLevel') || 'Preventivo / Bajo'),
          reentryHours: Number(fd.get('reentryHours') ?? 2),
          pestTargets: fd.getAll('pestTargets'),
          otherPests: String(fd.get('otherPests') || '').trim(),
          eppRequired: String(fd.get('eppRequired') || '').trim(),
          activities,
          pesticides,
          devices,
          serviceType: uniqueSummary || 'Servicio MIP Integral',
          areas: uniqueAreas || 'Áreas indicadas',
          plannedProducts,
          suggestedProducts: pesticides.map((p) => `${p.name}${p.lab ? ` (${p.lab})` : ''}`).join(', ') || 'Según diagnóstico en sitio',
          safetyBefore: String(fd.get('safetyBefore') || '').trim(),
          safetyAfter: String(fd.get('safetyAfter') || '').trim(),
          accessNotes: String(fd.get('accessNotes') || '').trim()
        });
        closeModal();
        showToast(isEdit ? `Orden ${wo.folio} actualizada.` : `Orden ${wo.folio} programada.`, 'ok');
        if (onSaved) onSaved();
      });
    }
  });
}

function renderTechnicianRoute(container, { navigate }) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const activeTechs = tenant.technicians.filter((t) => t.status === 'Activo');
  const activeTech = activeTechs.find((t) => t.id === tenant.currentTechId) || activeTechs[0];

  const myOrders = tenant.workOrders
    .filter((w) => w.technicianId === activeTech?.id && w.status !== 'Cancelada')
    .sort((a, b) => (a.status === 'Completada' ? 1 : -1) - (b.status === 'Completada' ? 1 : -1));

  container.innerHTML = `
    <div class="tech-container">
      <div class="page-header">
        <div>
          <h2>Mi Ruta de Hoy</h2>
          <p class="text-sm text-secondary">Servicios asignados a <strong>${escapeHtml(activeTech?.name || '')}</strong></p>
        </div>
        <div>
          <select class="select" id="tech-profile-switcher" aria-label="Cambiar técnico de prueba">
            ${activeTechs.map((t) => `<option value="${t.id}" ${t.id === activeTech?.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      ${myOrders.length === 0 ? '<div class="card"><p class="text-muted">No tienes órdenes asignadas en tu ruta.</p></div>' : myOrders.map((wo) => {
        const cli = tenant.clients.find((c) => c.id === wo.clientId);
        const br = cli?.branches.find((b) => b.id === wo.branchId);
        const fullAddress = br?.address || cli?.address || '';
        const isDone = wo.status === 'Completada';
        const woActs = Array.isArray(wo.activities) ? wo.activities : [];
        const woProds = Array.isArray(wo.plannedProducts) ? wo.plannedProducts : [];
        return `
          <div class="card">
            <div class="card-header">
              <div>
                <span class="mono fw-700">${escapeHtml(wo.folio)}</span>
                <span class="badge ${woBadgeClass(wo.status)}" style="margin-left:6px;">${escapeHtml(wo.status)}</span>
              </div>
              <span class="text-xs text-muted">${formatDateTime(wo.scheduledAt, region.locale)}</span>
            </div>

            <h3 style="margin-bottom:3px;">${escapeHtml(cli?.businessName || '')}</h3>
            <div class="text-sm fw-600 text-secondary">${escapeHtml(br?.name || '')}</div>
            <div class="text-xs text-muted" style="margin-top:4px;">${icon('map-pin', 13)} ${escapeHtml(fullAddress)}</div>

            <div class="map-links">
              <a class="btn btn-sm" href="${buildGoogleMapsUrl(fullAddress)}" target="_blank" rel="noopener">${icon('navigation', 14)} Abrir Google Maps</a>
              <a class="btn btn-sm" href="${buildWazeUrl(fullAddress)}" target="_blank" rel="noopener">${icon('map-pin', 14)} Abrir Waze</a>
            </div>

            <div class="alert" style="margin-top:10px;margin-bottom:10px;flex-direction:column;gap:6px;">
              ${woActs.length > 0 ? `
                <div class="text-xs fw-700">Actividades programadas (${woActs.length}):</div>
                ${woActs.map((a, idx) => `<div class="text-xs">${idx + 1}. <strong>${escapeHtml(a.activity)}</strong> — ${escapeHtml(a.area)}</div>`).join('')}
              ` : `
                <div class="text-sm fw-600">${escapeHtml(wo.serviceType)}</div>
                <div class="text-xs text-secondary">Áreas: ${escapeHtml(wo.areas)}</div>
              `}
              ${woProds.length > 0 ? `
                <div class="text-xs" style="margin-top:4px;"><strong>Insumos asignados:</strong> ${woProds.map((p) => `${p.productName}${p.brand ? ` (${p.brand})` : ''}`).join(', ')}</div>
              ` : ''}
              ${wo.accessNotes ? `<div class="text-xs"><strong>Acceso:</strong> ${escapeHtml(wo.accessNotes)}</div>` : ''}
              ${wo.checkIn?.at || wo.checkOut?.at ? `
                <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-top:2px;">
                  ${wo.checkIn?.at ? `<span><strong>Check-in:</strong> <span class="mono">${escapeHtml(formatTimeShort(wo.checkIn.at, region.locale))}</span>${buildGpsMapUrl(wo.checkIn.gps) ? ` (<a href="${buildGpsMapUrl(wo.checkIn.gps)}" target="_blank" rel="noopener">GPS</a>)` : ''}</span>` : ''}
                  ${wo.checkOut?.at ? `<span><strong>Check-out:</strong> <span class="mono">${escapeHtml(formatTimeShort(wo.checkOut.at, region.locale))}</span>${buildGpsMapUrl(wo.checkOut.gps) ? ` (<a href="${buildGpsMapUrl(wo.checkOut.gps)}" target="_blank" rel="noopener">GPS</a>)` : ''}</span>` : ''}
                </div>
              ` : ''}
            </div>

            ${!isDone ? `
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${wo.status === 'Programada' ? `<button class="btn btn-sm" data-tech-status="${wo.id}:En camino">${icon('navigation', 14)} En camino</button>` : ''}
                ${wo.status === 'Programada' || wo.status === 'En camino' ? `<button class="btn btn-sm btn-ok" data-tech-status="${wo.id}:En sitio">${icon('map-pin', 14)} Ya llegué a sitio (Check-in)</button>` : ''}
                ${wo.status === 'En sitio' && !wo.checkOut?.at ? `<button class="btn btn-sm btn-warn" data-tech-status="${wo.id}:Completada:checkout">${icon('check-circle', 14)} Me retiro / Finalicé (Check-out)</button>` : ''}
                <button class="btn btn-primary btn-lg btn-block" data-open-field="${wo.id}" style="margin-top:4px;">
                  ${icon('smartphone', 18)} Iniciar Reporte en Campo
                </button>
              </div>
            ` : `
              <button class="btn btn-block" data-open-field="${wo.id}">${icon('eye', 16)} Ver Reporte Completado</button>
            `}
          </div>
        `;
      }).join('')}
    </div>
  `;

  container.querySelector('#tech-profile-switcher')?.addEventListener('change', (e) => {
    store.setCurrentTechnician(e.target.value);
    renderWorkOrders(container, { navigate });
  });
  container.querySelectorAll('[data-tech-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [woId, status, mode] = btn.dataset.techStatus.split(':');
      btn.disabled = true;
      const gps = await captureQuickGps();
      store.updateWorkOrderStatus(woId, status, { gps, isCheckout: mode === 'checkout' });
      const msg = status === 'En sitio'
        ? `Check-in registrado${gps ? ' con GPS' : ''}.`
        : mode === 'checkout'
          ? `Check-out de salida registrado${gps ? ' con GPS' : ''}.`
          : `Estado actualizado a ${status}.`;
      showToast(msg, 'ok');
      renderWorkOrders(container, { navigate });
    });
  });
  container.querySelectorAll('[data-open-field]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('fieldReport', { workOrderId: btn.dataset.openField }));
  });
}

export function renderWorkOrders(container, { navigate, params = {} }) {
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  if (state.role === 'technician') {
    renderTechnicianRoute(container, { navigate });
    return;
  }

  const allOrders = tenant.workOrders || [];
  const activeCount = allOrders.filter((w) => !['Completada', 'Cancelada'].includes(w.status)).length;
  const q = searchQuery.trim().toLowerCase();

  const list = allOrders
    .filter((w) => (activeWoTab === 'active' ? !['Completada', 'Cancelada'].includes(w.status) : true))
    .filter((w) => (statusFilter === 'Todas' ? true : w.status === statusFilter))
    .filter((w) => (techFilter === 'Todos' ? true : w.technicianId === techFilter))
    .filter((w) => {
      if (!q) return true;
      const cli = tenant.clients.find((c) => c.id === w.clientId);
      const tech = tenant.technicians.find((t) => t.id === w.technicianId);
      return (
        String(w.folio || '').toLowerCase().includes(q) ||
        String(w.serviceType || '').toLowerCase().includes(q) ||
        String(cli?.businessName || '').toLowerCase().includes(q) ||
        String(tech?.name || '').toLowerCase().includes(q)
      );
    });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Órdenes de Trabajo (OT) — NOM-256</h2>
        <p class="text-muted text-sm">Órdenes multi-actividad y multi-insumo conforme a la NOM-256-SSA1-2012, con consulta histórica y descarga PDF.</p>
      </div>
      <div class="page-header-actions">
        <button class="btn btn-primary" id="new-wo-btn">${icon('plus', 15)} Nueva OT</button>
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeWoTab === 'all' ? 'active' : ''}" data-wo-tab="all">
        ${icon('clipboard-list', 14)} Órdenes Generadas (${allOrders.length})
      </button>
      <button type="button" class="tab-btn ${activeWoTab === 'active' ? 'active' : ''}" data-wo-tab="active">
        ${icon('navigation', 14)} Activas / En Curso (${activeCount})
      </button>
    </div>

    <div class="card">
      <div class="filter-bar">
        <input type="search" class="input" id="wo-search-input" placeholder="Buscar por folio, cliente, servicio o técnico..." value="${escapeHtml(searchQuery)}" style="min-width:250px;">
        <select class="select" id="wo-filter-status">
          <option value="Todas">Estado: Todos</option>
          ${WO_FLOW.map((st) => `<option value="${st}" ${statusFilter === st ? 'selected' : ''}>${st}</option>`).join('')}
        </select>
        <select class="select" id="wo-filter-tech">
          <option value="Todos">Técnico: Todos</option>
          ${tenant.technicians.filter((t) => t.status === 'Activo').map((t) => `<option value="${t.id}" ${techFilter === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
        </select>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Folio OT</th>
              <th>Programada</th>
              <th>Cliente / Sucursal</th>
              <th>Técnico</th>
              <th>Actividades / Insumos</th>
              <th>Estado</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${list.length === 0 ? '<tr><td colspan="7" class="text-muted">Sin órdenes para este filtro.</td></tr>' : list.map((wo) => {
              const cli = tenant.clients.find((c) => c.id === wo.clientId);
              const br = cli?.branches.find((b) => b.id === wo.branchId);
              const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
              const rep = wo.reportId ? tenant.serviceReports.find((r) => r.id === wo.reportId) : null;
              const overlap = hasScheduleOverlap(tenant.workOrders, wo.technicianId, wo.scheduledAt, wo.id);
              const actCount = Array.isArray(wo.activities) ? wo.activities.length : 0;
              const prodCount = Array.isArray(wo.plannedProducts) ? wo.plannedProducts.length : 0;
              const alertInfo = getWorkOrderActivityAlert(wo);
              const inTime = wo.checkIn?.at ? formatTimeShort(wo.checkIn.at, region.locale) : '';
              const outTime = wo.checkOut?.at ? formatTimeShort(wo.checkOut.at, region.locale) : '';
              const inGpsUrl = buildGpsMapUrl(wo.checkIn?.gps);
              const outGpsUrl = buildGpsMapUrl(wo.checkOut?.gps);
              const waMsg = alertInfo
                ? `Hola ${tech?.name || ''}, notamos "${alertInfo.label}" en la orden ${wo.folio} (${cli?.businessName || ''}). ¿Cuál es tu estatus actual?`
                : `Hola ${tech?.name || ''}, ¿cómo vas con la orden ${wo.folio} (${cli?.businessName || ''})? Recuerda registrar tu llegada y salida en Plaggo MIP.`;
              return `
                <tr ${params.highlightId === wo.id ? 'style="background:var(--primary-soft);"' : ''}>
                  <td class="mono fw-700">${escapeHtml(wo.folio)}</td>
                  <td>
                    ${formatDateTime(wo.scheduledAt, region.locale)}
                    ${overlap ? `<div><span class="badge badge-danger">Empalme: ${escapeHtml(overlap.folio)}</span></div>` : ''}
                  </td>
                  <td>
                    <div class="fw-600">${escapeHtml(cli?.businessName || '—')}</div>
                    <div class="text-xs text-muted">${escapeHtml(br?.name || '')}</div>
                    ${renderClientConfirmBadge(wo)}
                    ${wo.status !== 'Completada' && wo.status !== 'Cancelada'
                      ? `<div style="margin-top:4px;"><button type="button" class="btn btn-sm btn-whatsapp" style="min-height:24px;padding:2px 8px;font-size:11px;" data-wa-client-wo="${wo.id}" title="Enviar recordatorio 24 h o 2 h por WhatsApp al cliente">${icon('message-circle', 12)} Recordar WA</button></div>`
                      : ''}
                  </td>
                  <td class="text-sm">
                    <div class="fw-600">${escapeHtml(tech?.name || 'Sin asignar')}</div>
                    ${inTime || outTime ? `
                      <div class="text-xs text-muted" style="margin-top:2px;">
                        ${inTime ? `Llegó: <span class="mono">${escapeHtml(inTime)}</span>${inGpsUrl ? ` <a href="${inGpsUrl}" target="_blank" rel="noopener">GPS</a>` : ''}` : ''}
                        ${inTime && outTime ? ' &bull; ' : ''}
                        ${outTime ? `Salió: <span class="mono">${escapeHtml(outTime)}</span>${outGpsUrl ? ` <a href="${outGpsUrl}" target="_blank" rel="noopener">GPS</a>` : ''}` : ''}
                      </div>
                    ` : ''}
                    ${alertInfo ? `<div style="margin-top:3px;"><span class="badge ${alertInfo.level === 'danger' ? 'badge-danger' : 'badge-warn'}">${escapeHtml(alertInfo.label)}</span></div>` : ''}
                    ${tech?.phone && wo.status !== 'Completada' && wo.status !== 'Cancelada'
                      ? `<a class="btn btn-sm btn-whatsapp" style="margin-top:4px;min-height:24px;padding:2px 8px;font-size:11px;" href="${buildWhatsAppUrl(tech.phone, waMsg, region.phonePrefix)}" target="_blank" rel="noopener">${icon('message-circle', 12)} WhatsApp</a>`
                      : ''}
                  </td>
                  <td>
                    <div class="text-sm">${escapeHtml(wo.serviceType)}</div>
                    <div class="text-xs text-muted">${actCount > 0 ? `${actCount} actividad(es)` : '1 actividad'} &bull; ${prodCount} insumo(s)</div>
                  </td>
                  <td>
                    <select class="select" data-wo-status="${wo.id}" style="min-height:30px;padding:3px 8px;font-size:12px;">
                      ${WO_FLOW.map((st) => `<option value="${st}" ${wo.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <div class="table-actions">
                      <button class="btn btn-sm" data-view-wo-doc="${wo.id}" title="Consultar formato NOM-256">${icon('eye', 14)} Ver</button>
                      <button class="btn btn-sm" data-dl-wo-pdf="${wo.id}" title="Descargar Orden en PDF">${icon('download', 14)} PDF</button>
                      <button class="btn btn-sm" data-edit-wo="${wo.id}" title="Editar actividades e insumos">${icon('edit', 14)}</button>
                      <button class="btn btn-sm ${wo.status === 'Completada' ? '' : 'btn-primary'}" data-open-report="${wo.id}">
                        ${wo.status === 'Completada' ? 'Ver Reporte' : 'Reporte Campo'}
                      </button>
                      <button class="btn btn-sm btn-danger" data-del-wo="${wo.id}" title="Eliminar orden">${icon('trash', 14)}</button>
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

  container.querySelector('#new-wo-btn')?.addEventListener('click', () => openWorkOrderModal({ prefillClientId: params.prefillClientId || null, onSaved: () => renderWorkOrders(container, { navigate }) }));
  container.querySelectorAll('[data-wo-tab]').forEach((btn) => {
    btn.addEventListener('click', () => { activeWoTab = btn.dataset.woTab; renderWorkOrders(container, { navigate }); });
  });
  container.querySelector('#wo-search-input')?.addEventListener('input', (e) => { searchQuery = e.target.value; renderWorkOrders(container, { navigate }); });
  container.querySelector('#wo-filter-status')?.addEventListener('change', (e) => { statusFilter = e.target.value; renderWorkOrders(container, { navigate }); });
  container.querySelector('#wo-filter-tech')?.addEventListener('change', (e) => { techFilter = e.target.value; renderWorkOrders(container, { navigate }); });
  container.querySelectorAll('[data-wo-status]').forEach((sel) => {
    sel.addEventListener('change', (e) => { store.updateWorkOrderStatus(sel.dataset.woStatus, e.target.value); showToast(`Estado actualizado a ${e.target.value}.`, 'ok'); renderWorkOrders(container, { navigate }); });
  });
  container.querySelectorAll('[data-edit-wo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wo = tenant.workOrders.find((w) => w.id === btn.dataset.editWo);
      if (wo) openWorkOrderModal({ existingWo: wo, onSaved: () => renderWorkOrders(container, { navigate }) });
    });
  });
  container.querySelectorAll('[data-view-wo-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wo = tenant.workOrders.find((w) => w.id === btn.dataset.viewWoDoc);
      if (!wo) return;
      const cli = tenant.clients.find((c) => c.id === wo.clientId);
      openDocumentPreviewModal({
        title: `Orden de Trabajo ${wo.folio} (NOM-256)`,
        fileName: `OrdenTrabajo-${wo.folio}`,
        category: 'Órdenes de Trabajo',
        clientId: cli?.id || null,
        clientName: cli?.businessName || 'Cliente',
        htmlContent: buildWorkOrderPrintableHTML(wo)
      });
    });
  });
  container.querySelectorAll('[data-dl-wo-pdf]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wo = tenant.workOrders.find((w) => w.id === btn.dataset.dlWoPdf);
      if (!wo) return;
      const cli = tenant.clients.find((c) => c.id === wo.clientId);
      await saveDocumentPDF({
        htmlContent: buildWorkOrderPrintableHTML(wo),
        fileName: `OrdenTrabajo-${wo.folio}`,
        category: 'Órdenes de Trabajo',
        title: `Orden de Trabajo ${wo.folio}`,
        clientId: cli?.id || null,
        clientName: cli?.businessName || 'Cliente',
        alsoDownloadWhenLinked: true
      });
    });
  });
  container.querySelectorAll('[data-open-report]').forEach((btn) => btn.addEventListener('click', () => navigate('fieldReport', { workOrderId: btn.dataset.openReport })));
  container.querySelectorAll('[data-wa-client-wo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wo = tenant.workOrders.find((w) => w.id === btn.dataset.waClientWo);
      if (!wo) return;
      const cli = tenant.clients.find((c) => c.id === wo.clientId);
      const br = cli?.branches.find((b) => b.id === wo.branchId);
      const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
      openWorkOrderWhatsAppReminderModal({ wo, cli, br, tech, company: tenant.company, region });
    });
  });
  container.querySelectorAll('[data-del-wo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.confirm('¿Eliminar esta Orden de Trabajo?')) {
        store.deleteWorkOrder(btn.dataset.delWo);
        showToast('Orden eliminada.', 'info');
        renderWorkOrders(container, { navigate });
      }
    });
  });

  if (params.prefillClientId || params.openNew) {
    const cliId = params.prefillClientId || null;
    params.prefillClientId = null;
    params.openNew = false;
    openWorkOrderModal({ prefillClientId: cliId, onSaved: () => renderWorkOrders(container, { navigate }) });
  }
}
