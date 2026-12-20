import { openDocumentPreviewModal, saveDocumentPDF, sendEmailWithOptionalPdf, shareDocumentPDF } from '../components/documentExporter.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { PEST_TYPES } from '../seedData.js';
import { store } from '../store.js';
import { createOrGetQuoteLink, sendCloudEmail } from '../supabaseClient.js';
import {
  addDaysISO,
  buildWhatsAppUrl,
  calcTotals,
  EMAIL_PROVIDERS,
  escapeHtml,
  formatDate,
  formatDateTime,
  formatMoney,
  renderCompanyContactLine,
  renderCompanyDocLogo,
  todayISO
} from '../utils.js';
import { buildQuoteApprovalUrl } from './quoteApproval.js';

function isQuoteConverted(status) {
  return status === 'OT generada' || status === 'Convertida';
}

function displayQuoteStatus(status) {
  return status === 'Convertida' ? 'OT generada' : status;
}

function quoteBadgeClass(status) {
  switch (status) {
    case 'Aprobada': return 'badge-ok';
    case 'OT generada':
    case 'Convertida': return 'badge-primary';
    case 'Enviada': return 'badge-info';
    case 'Rechazada': return 'badge-danger';
    default: return '';
  }
}

const SERVICE_CATEGORIES = [
  'Rastreros y Voladores',
  'Control de Roedores',
  'Equipos y Dispositivos',
  'Servicios Especiales',
  'Paquetes / Igualas'
];

const SERVICE_UNITS = [
  'Servicio / Visita',
  'm²',
  'm lineal',
  'Pieza',
  'Estación',
  'Mensualidad / Iguala',
  'Punto / Área',
  'Hora',
  'Otra'
];

function inferServiceCategory(srv) {
  if (srv.category && SERVICE_CATEGORIES.includes(srv.category)) return srv.category;
  const s = String(srv.name || '').toLowerCase();
  if (s.includes('cebad') || s.includes('roedor') || s.includes('trampa')) return 'Control de Roedores';
  if (s.includes('uv') || s.includes('equipo') || s.includes('cortina')) return 'Equipos y Dispositivos';
  if (s.includes('termit') || s.includes('chinche') || s.includes('ave') || s.includes('desinfec')) return 'Servicios Especiales';
  if (s.includes('paquete') || s.includes('iguala') || s.includes('mensual')) return 'Paquetes / Igualas';
  return 'Rastreros y Voladores';
}

function buildCatalogSelectOptionsHTML(catalog, region) {
  const byCat = new Map();
  for (const cat of SERVICE_CATEGORIES) byCat.set(cat, []);
  for (const s of catalog) {
    const cat = inferServiceCategory(s);
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(s);
  }
  let html = '';
  for (const [cat, list] of byCat.entries()) {
    if (list.length === 0) continue;
    html += `<optgroup label="${escapeHtml(cat)}">${list.map((s) => `<option value="${s.id}">${escapeHtml(s.name)} — ${escapeHtml(s.unit)} (${Number(s.unitPrice) > 0 ? formatMoney(s.unitPrice, region) : 'Precio variable'})</option>`).join('')}</optgroup>`;
  }
  return html;
}

function openCatalogModal(onUpdated) {
  const region = store.getRegion();
  let filterCat = 'Todas';
  let editingId = null;

  function drawBody() {
    const tenant = store.getActiveTenant();
    const editingSrv = editingId ? tenant.serviceCatalog.find((s) => s.id === editingId) : null;
    const filtered = tenant.serviceCatalog.filter((s) => filterCat === 'Todas' || inferServiceCategory(s) === filterCat);
    const editUnitIsPreset = !editingSrv || SERVICE_UNITS.includes(editingSrv.unit);

    return `
      <div class="filter-bar" style="margin-bottom:10px;">
        <select class="select" id="cat-filter-select">
          <option value="Todas" ${filterCat === 'Todas' ? 'selected' : ''}>Categoría: Todas (${tenant.serviceCatalog.length})</option>
          ${SERVICE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${filterCat === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>

      <div class="table-wrap" style="margin-bottom:14px;max-height:260px;overflow-y:auto;">
        <table class="table">
          <thead><tr><th>Categoría</th><th>Servicio y Descripción Técnica</th><th>Unidad</th><th>Precio Base (${escapeHtml(region.currencyCode)})</th><th>Acciones</th></tr></thead>
          <tbody>
            ${filtered.length === 0 ? '<tr><td colspan="5" class="text-muted text-sm">Sin servicios en esta categoría.</td></tr>' : filtered.map((s) => `
              <tr ${editingId === s.id ? 'style="background:var(--primary-soft);"' : ''}>
                <td><span class="badge">${escapeHtml(inferServiceCategory(s))}</span></td>
                <td>
                  <div class="fw-600">${escapeHtml(s.name)}</div>
                  ${s.details ? `<div class="text-xs text-muted" style="margin-top:2px;">${escapeHtml(s.details)}</div>` : ''}
                </td>
                <td><span class="badge badge-info">${escapeHtml(s.unit)}</span></td>
                <td class="fw-600">${formatMoney(s.unitPrice, region)}</td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-sm" data-edit-srv="${s.id}" title="Editar servicio">${icon('edit', 13)}</button>
                    <button type="button" class="btn btn-sm btn-danger" data-del-srv="${s.id}" title="Eliminar servicio">${icon('trash', 13)}</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <form id="catalog-add-form" class="card" style="margin-bottom:0;background:var(--surface-alt);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h4 class="card-title" style="margin:0;">${editingSrv ? `Editar Servicio: ${escapeHtml(editingSrv.name)}` : 'Agregar Nuevo Servicio al Catálogo'}</h4>
          ${editingSrv ? '<button type="button" class="btn btn-sm" id="cat-cancel-edit">Cancelar edición</button>' : ''}
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Categoría *</label>
            <select class="select" name="category">
              ${SERVICE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${(editingSrv ? inferServiceCategory(editingSrv) : 'Rastreros y Voladores') === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Unidad de Cobro *</label>
            <select class="select" name="unitPreset" id="cat-unit-select">
              ${SERVICE_UNITS.map((u) => `<option value="${escapeHtml(u)}" ${(editingSrv ? (editUnitIsPreset ? editingSrv.unit : 'Otra') : 'Servicio / Visita') === u ? 'selected' : ''}>${escapeHtml(u)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" id="cat-unit-custom-wrap" style="${editUnitIsPreset ? 'display:none;' : ''}">
            <label class="form-label">Especificar otra unidad *</label>
            <input class="input" name="unitCustom" id="cat-unit-custom" value="${escapeHtml(!editUnitIsPreset ? (editingSrv?.unit || '') : '')}" placeholder="Ej. Litro / Contenedor / Trampa">
          </div>
          <div class="form-group">
            <label class="form-label">Precio Base (${escapeHtml(region.currencyCode)}) — 0 = Variable</label>
            <input type="number" step="0.01" min="0" class="input" name="unitPrice" value="${editingSrv ? editingSrv.unitPrice : ''}" placeholder="0.00 (variable)">
          </div>
          <div class="form-group full">
            <label class="form-label">Nombre del Servicio *</label>
            <input class="input" name="name" required value="${escapeHtml(editingSrv?.name || '')}" placeholder="Ej. Aspersión residual por m² / Instalación de estación cebadera">
          </div>
          <div class="form-group full">
            <label class="form-label">Descripción técnica predeterminada (se precarga automáticamente al cotizar)</label>
            <textarea class="textarea" name="details" style="min-height:60px;" placeholder="Ej. Incluye inspección, aplicación con piretroide microencapsulado grado urbano y certificado sanitario.">${escapeHtml(editingSrv?.details || '')}</textarea>
          </div>
        </div>
        <button type="submit" class="btn btn-sm btn-primary">${icon(editingSrv ? 'check' : 'plus', 14)} ${editingSrv ? 'Guardar Cambios' : 'Agregar al Catálogo'}</button>
      </form>
    `;
  }

  function mount(modalEl) {
    modalEl.querySelector('#cat-filter-select')?.addEventListener('change', (e) => {
      filterCat = e.target.value;
      modalEl.querySelector('.modal-body').innerHTML = drawBody();
      mount(modalEl);
    });
    modalEl.querySelector('#cat-unit-select')?.addEventListener('change', (e) => {
      const isOther = e.target.value === 'Otra';
      const wrap = modalEl.querySelector('#cat-unit-custom-wrap');
      const inp = modalEl.querySelector('#cat-unit-custom');
      if (wrap) wrap.style.display = isOther ? '' : 'none';
      if (inp) inp.required = isOther;
      if (isOther) inp?.focus();
    });
    modalEl.querySelector('#cat-cancel-edit')?.addEventListener('click', () => {
      editingId = null;
      modalEl.querySelector('.modal-body').innerHTML = drawBody();
      mount(modalEl);
    });
    modalEl.querySelectorAll('[data-edit-srv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingId = btn.dataset.editSrv;
        modalEl.querySelector('.modal-body').innerHTML = drawBody();
        mount(modalEl);
      });
    });
    modalEl.querySelectorAll('[data-del-srv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (editingId === btn.dataset.delSrv) editingId = null;
        store.deleteCatalogService(btn.dataset.delSrv);
        modalEl.querySelector('.modal-body').innerHTML = drawBody();
        mount(modalEl);
        if (onUpdated) onUpdated();
      });
    });
    modalEl.querySelector('#catalog-add-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const unitPreset = String(fd.get('unitPreset') || 'Servicio / Visita');
      const unit = unitPreset === 'Otra' ? String(fd.get('unitCustom') || '').trim() || 'Servicio' : unitPreset;
      store.saveCatalogService({
        ...(editingId ? { id: editingId } : {}),
        category: String(fd.get('category') || 'Rastreros y Voladores'),
        name: String(fd.get('name')).trim(),
        details: String(fd.get('details') || '').trim(),
        unit,
        unitPrice: Number(fd.get('unitPrice') || 0)
      });
      const wasEdit = Boolean(editingId);
      editingId = null;
      modalEl.querySelector('.modal-body').innerHTML = drawBody();
      mount(modalEl);
      showToast(wasEdit ? 'Servicio actualizado en catálogo.' : 'Servicio guardado en catálogo.', 'ok');
      if (onUpdated) onUpdated();
    });
  }

  openModal({
    title: 'Catálogo Editable de Servicios MIP',
    size: 'lg',
    bodyHtml: drawBody(),
    footerHtml: '<button type="button" class="btn" data-modal-close>Cerrar</button>',
    onMount: mount
  });
}

const ITEM_TYPES = ['Servicio', 'Dispositivo', 'Insumo', 'Mano de obra', 'Otro'];

function openQuoteModal(prefillClientId = null, onSaved = null, existingQuote = null, duplicateFrom = null) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const isEdit = Boolean(existingQuote);
  const seedQuote = existingQuote || duplicateFrom;
  const initialClientId = seedQuote?.clientId || prefillClientId || tenant.clients[0]?.id || '';
  const initialClient = tenant.clients.find((c) => c.id === initialClientId);

  const initialPests = new Set(seedQuote?.pestTargets || ['Rastreros', 'Roedores']);
  let discount = seedQuote?.discount ? { ...seedQuote.discount } : { type: 'none', value: 0 };
  let taxMode = seedQuote?.taxMode || 'add';
  let items = seedQuote
    ? (seedQuote.items || []).map((it) => ({ ...it }))
    : [{ itemType: 'Servicio', name: '', details: '', unit: 'Servicio', qty: 1, unitPrice: 0 }];

  openModal({
    title: isEdit
      ? `Editar Cotización ${existingQuote.folio} (${region.currencyCode} + ${region.taxName} ${region.taxRate}%)`
      : duplicateFrom
        ? `Duplicar Cotización ${duplicateFrom.folio} (${region.currencyCode} + ${region.taxName} ${region.taxRate}%)`
        : `Nueva Cotización (${region.currencyCode} + ${region.taxName} ${region.taxRate}%)`,
    size: 'lg',
    bodyHtml: `
      <form id="quote-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Cliente *</label>
            <select class="select" name="clientId" id="qt-client-select" required>
              ${tenant.clients.map((c) => `<option value="${c.id}" ${c.id === initialClientId ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Sucursal / Planta *</label>
            <select class="select" name="branchId" id="qt-branch-select" required>
              ${(initialClient?.branches || []).map((b) => `<option value="${b.id}" ${b.id === seedQuote?.branchId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Vigencia hasta</label>
            <input type="date" class="input" name="validUntil" value="${escapeHtml(existingQuote?.validUntil || addDaysISO(todayISO(), 15))}">
          </div>
          <div class="form-group">
            <label class="form-label">Estatus</label>
            <select class="select" name="status">
              <option value="Borrador" ${(existingQuote?.status || 'Borrador') === 'Borrador' ? 'selected' : ''}>Borrador (pendiente de enviar)</option>
              <option value="Enviada" ${existingQuote?.status === 'Enviada' ? 'selected' : ''}>Enviada</option>
              <option value="Aprobada" ${existingQuote?.status === 'Aprobada' ? 'selected' : ''}>Aprobada</option>
              <option value="Rechazada" ${existingQuote?.status === 'Rechazada' ? 'selected' : ''}>Rechazada</option>
            </select>
          </div>
        </div>

        <div class="card" style="background:var(--surface-alt);margin:8px 0 10px;">
          <h4 class="card-title" style="margin-bottom:10px;">Alcance y Detalle Técnico del Servicio</h4>
          <div class="form-grid">
            <div class="form-group full">
              <label class="form-label">Plagas a controlar</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                ${PEST_TYPES.map((p) => `
                  <label class="checkbox-chip">
                    <input type="checkbox" name="pestTargets" value="${escapeHtml(p)}" ${initialPests.has(p) ? 'checked' : ''}>
                    <span>${escapeHtml(p)}</span>
                  </label>
                `).join('')}
                <input class="input" name="otherPests" value="${escapeHtml(seedQuote?.otherPests || '')}" placeholder="Otras plagas (ej. Termitas, Chinches, Aves)" style="flex:1;min-width:190px;min-height:34px;">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Frecuencia / Modalidad del Servicio</label>
              <select class="select" name="serviceFrequency">
                ${['Servicio único (Esporádico)', 'Semanal', 'Quincenal', 'Mensual', 'Bimestral'].map((f) => `<option value="${f}" ${(seedQuote?.serviceFrequency || 'Mensual') === f ? 'selected' : ''}>${f}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Áreas a tratar</label>
              <input class="input" name="areas" value="${escapeHtml(seedQuote?.areas || '')}" placeholder="Ej. Cocina, almacén de secos, comensales, perímetro exterior">
            </div>
            <div class="form-group full" style="margin-bottom:0;">
              <label class="form-label">Descripción detallada del servicio (metodología, equipos, insumos, garantía y recomendaciones previas)</label>
              <textarea class="textarea" name="serviceDetails" style="min-height:92px;" placeholder="Ej. Inspección inicial, aspersión residual perimetral e interior en grietas y hendiduras, aplicación de gel en cocina grado alimenticio, instalación y monitoreo de estaciones cebaderas con registro QR y entrega de certificado sanitario.">${escapeHtml(seedQuote?.serviceDetails || '')}</textarea>
            </div>
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Condiciones Comerciales</label>
            <textarea class="textarea" name="conditions">${escapeHtml(seedQuote?.conditions || `Precios expresados en ${region.currencyCode} más ${region.taxName} (${region.taxRate}%). Incluye certificado sanitario (${region.authorityName}).`)}</textarea>
          </div>
        </div>

        <div class="card" style="background:var(--surface-alt);margin-top:8px;">
          <div class="card-header" style="gap:8px;flex-wrap:wrap;">
            <span class="fw-600">Partidas de Servicio / Insumos / Dispositivos</span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-primary" id="qt-add-free-btn">${icon('plus', 14)} Agregar concepto</button>
              <select class="select" id="qt-add-service-select" style="min-width:220px;max-width:300px;">
                ${buildCatalogSelectOptionsHTML(tenant.serviceCatalog, region)}
              </select>
              <button type="button" class="btn btn-sm" id="qt-add-item-btn">${icon('plus', 14)} Del Catálogo</button>
              <button type="button" class="btn btn-sm" id="qt-toggle-inline-cat">${icon('edit', 13)} + Plantilla Catálogo</button>
            </div>
          </div>

          <div id="qt-inline-cat-box" style="display:none;background:var(--surface);border:1px solid var(--border-strong);border-radius:var(--radius-sm);padding:12px;margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span class="fw-600 text-sm">Crear Servicio en Catálogo y Agregar a esta Cotización</span>
              <button type="button" class="btn btn-sm" id="qt-close-inline-cat">${icon('x', 13)}</button>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label">Categoría</label>
                <select class="select" id="qcat-category">
                  ${SERVICE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Unidad de Cobro</label>
                <select class="select" id="qcat-unit">
                  ${SERVICE_UNITS.filter((u) => u !== 'Otra').map((u) => `<option value="${escapeHtml(u)}">${escapeHtml(u)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Nombre del Servicio *</label>
                <input class="input" id="qcat-name" placeholder="Ej. Barrera química por metro lineal">
              </div>
              <div class="form-group">
                <label class="form-label">Precio Base (${escapeHtml(region.currencyCode)}) — 0 = Variable</label>
                <input type="number" step="0.01" min="0" class="input" id="qcat-price" placeholder="0.00 (variable)">
              </div>
              <div class="form-group full" style="margin-bottom:6px;">
                <label class="form-label">Descripción técnica predeterminada (opcional)</label>
                <input class="input" id="qcat-details" placeholder="Ej. Incluye perforación, inyección de termiticida y sellado.">
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="qt-save-inline-cat">${icon('check', 14)} Guardar en Catálogo y Agregar</button>
          </div>

          <datalist id="qt-unit-list">
            <option value="Servicio"><option value="m²"><option value="m lineal"><option value="Pieza"><option value="Estación"><option value="Litro"><option value="Kg"><option value="Visita"><option value="Hora"><option value="Mensualidad">
          </datalist>
          <div id="qt-items-wrap"></div>
          <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <label class="form-label" style="margin:0;">Impuesto:</label>
              <select class="select" id="qt-tax-mode" style="width:auto;min-width:175px;">
                <option value="add" ${taxMode === 'add' ? 'selected' : ''}>Más ${escapeHtml(region.taxName)} (${region.taxRate}%)</option>
                <option value="included" ${taxMode === 'included' ? 'selected' : ''}>${escapeHtml(region.taxName)} incluido (${region.taxRate}%)</option>
                <option value="exempt" ${taxMode === 'exempt' ? 'selected' : ''}>Sin ${escapeHtml(region.taxName)} / Exento (0%)</option>
              </select>
              <label class="form-label" style="margin:0 0 0 6px;">Descuento:</label>
              <select class="select" id="qt-discount-type" style="width:auto;min-width:155px;">
                <option value="none" ${discount.type === 'none' ? 'selected' : ''}>Sin descuento</option>
                <option value="percent" ${discount.type === 'percent' ? 'selected' : ''}>Porcentaje (%)</option>
                <option value="amount" ${discount.type === 'amount' ? 'selected' : ''}>Monto fijo (${escapeHtml(region.currencyCode)})</option>
              </select>
              <input type="number" min="0" step="0.01" class="input" id="qt-discount-val" value="${Number(discount.value || 0)}" style="width:110px;${discount.type === 'none' ? 'display:none;' : ''}" placeholder="0">
            </div>
            <div id="qt-totals-wrap" style="text-align:right;"></div>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="save-quote-btn">Guardar Cotización</button>
    `,
    onMount(modalEl) {
      const clientSel = modalEl.querySelector('#qt-client-select');
      const branchSel = modalEl.querySelector('#qt-branch-select');
      const itemsWrap = modalEl.querySelector('#qt-items-wrap');
      const totalsWrap = modalEl.querySelector('#qt-totals-wrap');

      function renderTotalsOnly() {
        const totals = calcTotals(items, region.taxRate, discount, taxMode);
        const taxLabel = taxMode === 'exempt'
          ? `Sin ${escapeHtml(region.taxName)} (Exento)`
          : taxMode === 'included'
            ? `${escapeHtml(region.taxName)} incluido (${region.taxRate}%)`
            : `${escapeHtml(region.taxName)} (${region.taxRate}%)`;
        totalsWrap.innerHTML = `
          ${totals.discountAmount > 0 ? `
            <div class="text-sm">Subtotal bruto: <strong>${formatMoney(totals.subtotalBeforeDiscount, region)}</strong></div>
            <div class="text-sm text-ok">Descuento${discount.type === 'percent' ? ` (${Number(discount.value)}%)` : ''}: <strong>-${formatMoney(totals.discountAmount, region)}</strong></div>
          ` : ''}
          <div class="text-sm">Subtotal: <strong>${formatMoney(totals.subtotal, region)}</strong></div>
          <div class="text-sm">${taxLabel}: <strong>${formatMoney(totals.tax, region)}</strong></div>
          <div style="font-size:17px;font-weight:700;margin-top:4px;">Total: ${formatMoney(totals.total, region)}</div>
        `;
      }

      function renderItems() {
        itemsWrap.innerHTML = items.length === 0 ? '<p class="text-muted text-sm">Agrega al menos un concepto (usa "+ Agregar concepto" o elige del catálogo).</p>' : `
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Concepto / Tipo</th><th style="width:115px;">Unidad</th><th style="width:82px;">Cant.</th><th style="width:120px;">P. Unitario</th><th>Importe</th><th></th></tr></thead>
              <tbody>
                ${items.map((it, idx) => `
                  <tr>
                    <td>
                      <div style="display:flex;gap:6px;align-items:center;">
                        <select class="select" data-it-type="${idx}" style="width:125px;min-height:34px;padding:4px 8px;font-size:12px;">
                          ${ITEM_TYPES.map((t) => `<option value="${t}" ${(it.itemType || 'Servicio') === t ? 'selected' : ''}>${t}</option>`).join('')}
                        </select>
                        <input class="input" data-it-name="${idx}" value="${escapeHtml(it.name)}" placeholder="Ej. Control de aves / Estación cebadera / Gel..." style="flex:1;">
                      </div>
                      <input class="input text-xs" data-it-details="${idx}" value="${escapeHtml(it.details || '')}" placeholder="Detalle opcional de esta partida (ej. incluye 6 estaciones, malla anti-aves, m²...)" style="margin-top:4px;min-height:30px;padding:4px 10px;font-size:12px;">
                    </td>
                    <td><input class="input" list="qt-unit-list" data-it-unit="${idx}" value="${escapeHtml(it.unit || 'Servicio')}" placeholder="m² / Pieza"></td>
                    <td><input type="number" min="0.01" step="any" class="input" data-it-qty="${idx}" value="${it.qty}"></td>
                    <td><input type="number" min="0" step="0.01" class="input" data-it-price="${idx}" value="${it.unitPrice}"></td>
                    <td class="fw-600" data-it-amount="${idx}">${formatMoney(Number(it.qty) * Number(it.unitPrice), region)}</td>
                    <td><button type="button" class="btn btn-sm btn-danger" data-it-del="${idx}">${icon('trash', 14)}</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;
        renderTotalsOnly();
        itemsWrap.querySelectorAll('[data-it-type]').forEach((sel) => sel.addEventListener('change', (e) => { items[Number(sel.dataset.itType)].itemType = e.target.value; }));
        itemsWrap.querySelectorAll('[data-it-name]').forEach((inp) => inp.addEventListener('input', (e) => { items[Number(inp.dataset.itName)].name = e.target.value; }));
        itemsWrap.querySelectorAll('[data-it-details]').forEach((inp) => inp.addEventListener('input', (e) => { items[Number(inp.dataset.itDetails)].details = e.target.value; }));
        itemsWrap.querySelectorAll('[data-it-unit]').forEach((inp) => inp.addEventListener('input', (e) => { items[Number(inp.dataset.itUnit)].unit = e.target.value; }));
        itemsWrap.querySelectorAll('[data-it-qty]').forEach((inp) => inp.addEventListener('input', (e) => {
          const i = Number(inp.dataset.itQty);
          items[i].qty = Number(e.target.value || 0);
          const amtEl = itemsWrap.querySelector(`[data-it-amount="${i}"]`);
          if (amtEl) amtEl.textContent = formatMoney(Number(items[i].qty) * Number(items[i].unitPrice), region);
          renderTotalsOnly();
        }));
        itemsWrap.querySelectorAll('[data-it-price]').forEach((inp) => inp.addEventListener('input', (e) => {
          const i = Number(inp.dataset.itPrice);
          items[i].unitPrice = Number(e.target.value || 0);
          const amtEl = itemsWrap.querySelector(`[data-it-amount="${i}"]`);
          if (amtEl) amtEl.textContent = formatMoney(Number(items[i].qty) * Number(items[i].unitPrice), region);
          renderTotalsOnly();
        }));
        itemsWrap.querySelectorAll('[data-it-del]').forEach((btn) => btn.addEventListener('click', () => { items.splice(Number(btn.dataset.itDel), 1); renderItems(); }));
      }

      clientSel?.addEventListener('change', (e) => {
        const cli = store.getActiveTenant().clients.find((c) => c.id === e.target.value);
        branchSel.innerHTML = (cli?.branches || []).map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
      });

      modalEl.querySelector('#qt-add-free-btn')?.addEventListener('click', () => {
        items.push({ itemType: 'Servicio', name: '', details: '', unit: 'Servicio', qty: 1, unitPrice: 0 });
        renderItems();
        const lastInput = itemsWrap.querySelector(`[data-it-name="${items.length - 1}"]`);
        lastInput?.focus();
      });

      const taxModeSel = modalEl.querySelector('#qt-tax-mode');
      taxModeSel?.addEventListener('change', (e) => {
        taxMode = e.target.value;
        renderTotalsOnly();
      });

      const discTypeSel = modalEl.querySelector('#qt-discount-type');
      const discValInp = modalEl.querySelector('#qt-discount-val');
      discTypeSel?.addEventListener('change', (e) => {
        discount.type = e.target.value;
        if (discValInp) discValInp.style.display = discount.type === 'none' ? 'none' : '';
        if (discount.type === 'none') discount.value = 0;
        renderTotalsOnly();
      });
      discValInp?.addEventListener('input', (e) => {
        discount.value = Number(e.target.value || 0);
        renderTotalsOnly();
      });

      modalEl.querySelector('#qt-add-item-btn')?.addEventListener('click', () => {
        const srv = store.getActiveTenant().serviceCatalog.find((s) => s.id === modalEl.querySelector('#qt-add-service-select').value);
        if (!srv) return;
        items.push({ serviceId: srv.id, itemType: 'Servicio', name: srv.name, details: srv.details || '', unit: srv.unit, qty: 1, unitPrice: srv.unitPrice });
        renderItems();
      });

      const inlineCatBox = modalEl.querySelector('#qt-inline-cat-box');
      modalEl.querySelector('#qt-toggle-inline-cat')?.addEventListener('click', () => {
        if (!inlineCatBox) return;
        inlineCatBox.style.display = inlineCatBox.style.display === 'none' ? '' : 'none';
        if (inlineCatBox.style.display === '') modalEl.querySelector('#qcat-name')?.focus();
      });
      modalEl.querySelector('#qt-close-inline-cat')?.addEventListener('click', () => {
        if (inlineCatBox) inlineCatBox.style.display = 'none';
      });
      modalEl.querySelector('#qt-save-inline-cat')?.addEventListener('click', () => {
        const name = modalEl.querySelector('#qcat-name')?.value.trim();
        const price = Number(modalEl.querySelector('#qcat-price')?.value || 0);
        const category = modalEl.querySelector('#qcat-category')?.value || 'Rastreros y Voladores';
        const unit = modalEl.querySelector('#qcat-unit')?.value || 'Servicio / Visita';
        const details = modalEl.querySelector('#qcat-details')?.value.trim() || '';
        if (!name) {
          showToast('Escribe el nombre del servicio.', 'warn');
          return;
        }
        store.saveCatalogService({ category, name, unit, unitPrice: price, details });
        const freshCatalog = store.getActiveTenant().serviceCatalog;
        const created = freshCatalog[freshCatalog.length - 1];
        const srvSelect = modalEl.querySelector('#qt-add-service-select');
        if (srvSelect) {
          srvSelect.innerHTML = buildCatalogSelectOptionsHTML(freshCatalog, region);
          if (created) srvSelect.value = created.id;
        }
        if (created) {
          items.push({ serviceId: created.id, name: created.name, details: created.details || '', unit: created.unit, qty: 1, unitPrice: created.unitPrice });
          renderItems();
        }
        modalEl.querySelector('#qcat-name').value = '';
        modalEl.querySelector('#qcat-price').value = '';
        modalEl.querySelector('#qcat-details').value = '';
        if (inlineCatBox) inlineCatBox.style.display = 'none';
        showToast(`"${name}" guardado en el catálogo y agregado a la cotización.`, 'ok');
      });

      modalEl.querySelector('#save-quote-btn')?.addEventListener('click', () => {
        const cleaned = items.filter((it) => String(it.name || '').trim() !== '');
        if (cleaned.length > 0 && cleaned.length !== items.length) {
          items = cleaned;
          renderItems();
        }
        const form = modalEl.querySelector('#quote-form');
        if (!form.reportValidity()) return;
        if (items.length === 0) {
          showToast('Agrega al menos un concepto a la cotización.', 'warn');
          return;
        }
        const emptyName = items.find((it) => !String(it.name || '').trim());
        if (emptyName) {
          showToast('Escribe el concepto de todas las partidas antes de guardar.', 'warn');
          return;
        }
        const fd = new FormData(form);
        store.saveQuote({
          ...(existingQuote || {}),
          clientId: String(fd.get('clientId')),
          branchId: String(fd.get('branchId')),
          validUntil: String(fd.get('validUntil')),
          status: String(fd.get('status')),
          pestTargets: fd.getAll('pestTargets'),
          otherPests: String(fd.get('otherPests') || '').trim(),
          serviceFrequency: String(fd.get('serviceFrequency') || '').trim(),
          areas: String(fd.get('areas') || '').trim(),
          serviceDetails: String(fd.get('serviceDetails') || '').trim(),
          conditions: String(fd.get('conditions')).trim(),
          taxMode,
          discount: discount.type !== 'none' && Number(discount.value) > 0 ? { type: discount.type, value: Number(discount.value) } : null,
          items
        });
        closeModal();
        showToast(isEdit ? 'Cotización actualizada.' : 'Cotización guardada.', 'ok');
        if (onSaved) onSaved();
      });

      renderItems();
    }
  });
}

function buildQuotePrintableHTML(quote) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const client = tenant.clients.find((c) => c.id === quote.clientId);
  const branch = client?.branches.find((b) => b.id === quote.branchId);
  const taxMode = quote.taxMode || 'add';
  const calc = calcTotals(quote.items, region.taxRate, quote.discount || null, taxMode);
  const taxLabel = taxMode === 'exempt'
    ? `Sin ${escapeHtml(region.taxName)} (Exento)`
    : taxMode === 'included'
      ? `${escapeHtml(region.taxName)} incluido (${region.taxRate}%)`
      : `${escapeHtml(region.taxName)} (${region.taxRate}%)`;

  return `
    <div class="doc-sheet">
      <div class="doc-header">
        <div style="display:flex;align-items:flex-start;gap:14px;">
          ${renderCompanyDocLogo(tenant.company, 60)}
          <div>
            <h2 style="margin:0;">${escapeHtml(tenant.company.name)}</h2>
            <div class="text-xs text-secondary">${escapeHtml(tenant.company.address)}</div>
            <div class="text-xs text-secondary">${escapeHtml(region.taxIdLabel)}: <span class="mono">${escapeHtml(tenant.company.taxId)}</span> &bull; ${escapeHtml(region.licenseLabel)}: <strong>${escapeHtml(tenant.company.sanitaryLicense)}</strong></div>
            ${renderCompanyContactLine(tenant.company, region) ? `<div class="text-xs text-secondary">${renderCompanyContactLine(tenant.company, region)}</div>` : ''}
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div class="text-xs text-muted">COTIZACIÓN MIP — ${escapeHtml(region.name.toUpperCase())}</div>
          <div class="mono" style="font-size:18px;font-weight:700;">${escapeHtml(quote.folio)}</div>
          <div class="text-xs">Fecha: ${formatDate(quote.date, region.locale)} &bull; Vigencia: ${formatDate(quote.validUntil, region.locale)}</div>
        </div>
      </div>

      <div class="doc-section">
        <div class="doc-section-title">Datos del Cliente</div>
        <div><strong>${escapeHtml(client?.businessName || '')}</strong> (${escapeHtml(region.taxIdLabel)}: <span class="mono">${escapeHtml(client?.taxId || '')}</span>)</div>
        <div class="text-sm">Sucursal: ${escapeHtml(branch?.name || '')} &bull; ${escapeHtml(branch?.address || '')}</div>
        <div class="text-sm">Contacto: ${escapeHtml(client?.contactName || '')} &bull; +${escapeHtml(region.phonePrefix)} ${escapeHtml(client?.whatsapp || '')}</div>
      </div>

      ${(quote.serviceDetails || quote.areas || quote.serviceFrequency || (quote.pestTargets && quote.pestTargets.length > 0) || quote.otherPests) ? `
        <div class="doc-section">
          <div class="doc-section-title">Alcance y Detalle Técnico del Servicio</div>
          <div class="grid-2" style="gap:6px;margin-bottom:6px;">
            ${((quote.pestTargets && quote.pestTargets.length > 0) || quote.otherPests) ? `<div class="text-sm"><strong>Plagas objetivo:</strong> ${escapeHtml([...(quote.pestTargets || []), ...(quote.otherPests ? [quote.otherPests] : [])].join(', '))}</div>` : ''}
            ${quote.serviceFrequency ? `<div class="text-sm"><strong>Modalidad / Frecuencia:</strong> ${escapeHtml(quote.serviceFrequency)}</div>` : ''}
            ${quote.areas ? `<div class="text-sm" style="grid-column:1 / -1;"><strong>Áreas a tratar:</strong> ${escapeHtml(quote.areas)}</div>` : ''}
          </div>
          ${quote.serviceDetails ? `<p class="text-sm" style="white-space:pre-line;margin:4px 0 0;color:var(--text-secondary);">${escapeHtml(quote.serviceDetails)}</p>` : ''}
        </div>
      ` : ''}

      <div class="doc-section">
        <div class="doc-section-title">Conceptos y Costos</div>
        <table class="table">
          <thead><tr><th>Descripción</th><th>Unidad</th><th>Cant.</th><th>P. Unitario</th><th>Importe</th></tr></thead>
          <tbody>
            ${quote.items.map((it) => `
              <tr>
                <td>
                  <div class="fw-600">${it.itemType ? `<span class="text-xs text-muted">[${escapeHtml(it.itemType)}]</span> ` : ''}${escapeHtml(it.name)}</div>
                  ${it.details ? `<div class="text-xs text-secondary" style="margin-top:2px;">${escapeHtml(it.details)}</div>` : ''}
                </td>
                <td>${escapeHtml(it.unit)}</td>
                <td>${it.qty}</td>
                <td>${formatMoney(it.unitPrice, region)}</td>
                <td class="fw-600">${formatMoney(Number(it.qty) * Number(it.unitPrice), region)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="doc-totals-row" style="display:flex;justify-content:space-between;gap:20px;margin-top:14px;page-break-inside:avoid;break-inside:avoid;">
        <div style="flex:1;">
          <div class="doc-section-title">Condiciones Comerciales</div>
          <p class="text-sm">${escapeHtml(quote.conditions)}</p>
        </div>
        <div style="min-width:250px;text-align:right;border:1px solid var(--border);padding:12px;border-radius:8px;">
          ${calc.discountAmount > 0 ? `
            <div class="text-sm">Subtotal bruto: <strong>${formatMoney(calc.subtotalBeforeDiscount, region)}</strong></div>
            <div class="text-sm text-ok">Descuento${quote.discount?.type === 'percent' ? ` (${Number(quote.discount.value)}%)` : ''}: <strong>-${formatMoney(calc.discountAmount, region)}</strong></div>
          ` : ''}
          <div class="text-sm">Subtotal: <strong>${formatMoney(calc.subtotal, region)}</strong></div>
          <div class="text-sm">${taxLabel}: <strong>${formatMoney(calc.tax, region)}</strong></div>
          <div style="font-size:17px;font-weight:700;margin-top:6px;border-top:1px solid var(--border);padding-top:6px;">Total: ${formatMoney(calc.total, region)}</div>
        </div>
      </div>
    </div>
  `;
}

async function ensureQuoteApprovalUrl(q) {
  const isCloud = Boolean(store.getState().session?.isCloud);
  let token = q.approvalToken || '';

  if (isCloud) {
    const res = await createOrGetQuoteLink(q.id);
    if (!res?.ok || !res.token) {
      return { ok: false, token: '', url: '', error: res?.error || 'No se pudo generar el enlace de aprobación.' };
    }
    token = res.token;
    if (q.approvalToken !== token) {
      q.approvalToken = token;
      store.persist();
    }
  } else if (!token) {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    token = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    q.approvalToken = token;
    store.persist();
  }

  return { ok: true, token, url: buildQuoteApprovalUrl(token), error: '' };
}

function buildQuoteApprovalEmailHtml({ bodyText, approvalUrl, company, folio }) {
  const safeCompany = escapeHtml(company?.name || 'Plaggo MIP');
  const safeFolio = escapeHtml(folio || '');
  const safeUrl = escapeHtml(approvalUrl || '');
  const formattedBody = escapeHtml(String(bodyText || ''))
    .replace(/\r\n/g, '\n')
    .replace(/\n/g, '<br>');

  const ctaBlock = approvalUrl
    ? `
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 18px 0;">
        <tr>
          <td align="center" bgcolor="#001489" style="border-radius:10px;">
            <a href="${safeUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">
              Revisar y Aprobar Cotizaci&oacute;n
            </a>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 12px 0;font-size:12px;color:#475569;line-height:1.5;">
        Si el bot&oacute;n no abre, copia y pega este enlace en tu navegador:<br>
        <a href="${safeUrl}" target="_blank" rel="noopener" style="color:#001489;word-break:break-all;">${safeUrl}</a>
      </p>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f4f6fb;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:#001489;padding:18px 24px;color:#ffffff;">
              <div style="font-size:18px;font-weight:bold;letter-spacing:0.2px;">${safeCompany}</div>
              <div style="font-size:12px;opacity:0.88;margin-top:2px;">Cotizaci&oacute;n ${safeFolio}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:14px;line-height:1.6;color:#1e293b;">
              <div>${formattedBody}</div>
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
              Enviado desde Plaggo MIP${company?.email ? ` &middot; Responde a ${escapeHtml(company.email)}` : ''}.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function openSendQuoteEmailModal(quote, onSent, approvalInfo = { ok: false, url: '', error: '' }) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const client = tenant.clients.find((c) => c.id === quote.clientId);
  const branch = client?.branches.find((b) => b.id === quote.branchId);
  const taxMode = quote.taxMode || 'add';
  const calc = calcTotals(quote.items, region.taxRate, quote.discount || null, taxMode);
  const taxLabel = taxMode === 'exempt'
    ? `Sin ${escapeHtml(region.taxName)} (Exento)`
    : taxMode === 'included'
      ? `${escapeHtml(region.taxName)} incluido (${region.taxRate}%)`
      : `${escapeHtml(region.taxName)} (${region.taxRate}%)`;
  const savedProvider = tenant.company.emailProvider || 'gmail';
  const approvalUrl = approvalInfo?.url || '';

  const itemsLines = (quote.items || [])
    .map((it) => `- ${it.name} (${it.qty} ${it.unit}): ${formatMoney(Number(it.qty) * Number(it.unitPrice), region)}`)
    .join('\n');

  const defaultSubject = `Cotización ${quote.folio} — ${tenant.company.name}`;
  const defaultBody = [
    `Hola ${client?.contactName || ''},`,
    '',
    `Te compartimos la cotización ${quote.folio} para ${client?.businessName || ''} (${branch?.name || ''}):`,
    '',
    itemsLines,
    '',
    `Subtotal: ${formatMoney(calc.subtotal, region)}`,
    `${region.taxName} (${region.taxRate}%): ${formatMoney(calc.tax, region)}`,
    `Total: ${formatMoney(calc.total, region)}`,
    `Vigencia: ${formatDate(quote.validUntil, region.locale)}`,
    '',
    quote.conditions ? `Condiciones: ${quote.conditions}` : '',
    '',
    approvalUrl ? 'Puedes revisar y aprobar esta cotización en línea aquí:' : '',
    approvalUrl || '',
    approvalUrl ? '' : '',
    'Quedamos atentos a tu confirmación para programar el servicio.',
    `Saludos,`,
    `${tenant.company.name}`,
    tenant.company.phone ? `Tel: +${region.phonePrefix} ${tenant.company.phone}` : '',
    tenant.company.email ? `Email: ${tenant.company.email}` : '',
    tenant.company.website || ''
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');

  openModal({
    title: `Enviar Cotización ${quote.folio} por Email`,
    size: 'md',
    bodyHtml: `
      <form id="quote-email-form">
        <div class="form-group">
          <label class="form-label">Servidor / Servicio de Correo *</label>
          <select class="select" name="provider" id="quote-email-provider">
            ${EMAIL_PROVIDERS.map((p) => `<option value="${p.id}" ${p.id === savedProvider ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
          <div class="text-xs text-muted" style="margin-top:3px;">Se guarda tu servidor preferido automáticamente para futuros envíos.</div>
        </div>
        <div class="form-group">
          <label class="form-label">Correo del Cliente (Para) *</label>
          <input type="email" class="input" name="to" required value="${escapeHtml(client?.email || quote.sentTo || '')}" placeholder="cliente@empresa.com">
          ${!client?.email ? '<div class="text-xs text-warn" style="margin-top:3px;">Este cliente aún no tiene correo guardado en su ficha; escríbelo aquí y también puedes agregarlo en Clientes.</div>' : ''}
        </div>
        <div class="form-group">
          <label class="form-label">Asunto *</label>
          <input class="input" name="subject" required value="${escapeHtml(defaultSubject)}">
        </div>
        <div class="form-group">
          <label class="form-label">Mensaje</label>
          <textarea class="textarea" name="body" rows="9" style="min-height:175px;">${escapeHtml(defaultBody)}</textarea>
        </div>
        ${approvalUrl ? `
          <div class="alert alert-ok" style="margin-bottom:8px;">
            <div class="text-xs">
              <strong>Aprobación en línea incluida:</strong> El enlace <span class="mono" style="word-break:break-all;">${escapeHtml(approvalUrl)}</span> ya se agregó al correo. Con <strong>Envío Automático Plaggo MIP</strong> también incluirá el botón visual <strong>"Revisar y Aprobar Cotización"</strong>.
            </div>
          </div>
        ` : (approvalInfo?.error ? `
          <div class="alert alert-warn" style="margin-bottom:8px;">
            <div class="text-xs">
              <strong>Sin enlace de aprobación:</strong> ${escapeHtml(approvalInfo.error)}. Puedes enviar el correo normal o revisar que el script <span class="mono">quote_approval.sql</span> esté ejecutado en Supabase.
            </div>
          </div>
        ` : '')}
        <div class="alert alert-info" style="margin-bottom:0;">
          <div class="text-xs">
            <strong>Archivo PDF:</strong> <span class="mono">Cotizacion-${escapeHtml(quote.folio)}.pdf</span>.
            Al pulsar <strong>Abrir correo + PDF</strong>, el PDF se descarga automáticamente para que solo lo arrastres y envíes (en la versión en la nube saldrá adjunto directo desde el servidor).
          </div>
          <button type="button" class="btn btn-sm" id="email-download-pdf-btn">${icon('download', 13)} PDF</button>
        </div>
      </form>
    `,
    footerHtml: `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%;justify-content:space-between;">
        <button type="button" class="btn btn-sm" id="email-copy-body-btn">Copiar texto</button>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn" data-modal-close>Cancelar</button>
          <button type="button" class="btn btn-primary" id="confirm-send-email-btn">${icon('mail', 15)} Abrir correo + PDF</button>
        </div>
      </div>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#email-download-pdf-btn')?.addEventListener('click', async () => {
        await saveDocumentPDF({
          htmlContent: buildQuotePrintableHTML(quote),
          fileName: `Cotizacion-${quote.folio}`,
          category: 'Cotizaciones',
          title: `Cotización ${quote.folio}`,
          clientId: client?.id || null,
          clientName: client?.businessName || 'Cliente',
          alsoDownloadWhenLinked: true
        });
      });

      modalEl.querySelector('#email-copy-body-btn')?.addEventListener('click', async () => {
        const body = modalEl.querySelector('textarea[name="body"]')?.value || '';
        try {
          await navigator.clipboard.writeText(body);
          showToast('Texto del correo copiado al portapapeles.', 'ok');
        } catch {
          showToast('Selecciona y copia el texto del recuadro.', 'info');
        }
      });

      modalEl.querySelector('#confirm-send-email-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const form = modalEl.querySelector('#quote-email-form');
        if (!form.reportValidity()) return;
        btn.disabled = true;
        btn.textContent = 'Generando PDF y abriendo correo...';
        const fd = new FormData(form);
        const providerId = String(fd.get('provider') || 'gmail');
        const to = String(fd.get('to') || '').trim();
        const subject = String(fd.get('subject') || '').trim();
        const body = String(fd.get('body') || '');
        const provider = EMAIL_PROVIDERS.find((p) => p.id === providerId) || EMAIL_PROVIDERS[0];

        // Guardar preferencia de servidor de correo para esta empresa
        store.updateCompanyConfig({ emailProvider: provider.id });

        const emailHtml = provider.isCloudAuto && approvalUrl
          ? buildQuoteApprovalEmailHtml({ bodyText: body, approvalUrl, company: tenant.company, folio: quote.folio })
          : '';

        const res = await sendEmailWithOptionalPdf({
          provider,
          to,
          subject,
          body,
          html: emailHtml,
          htmlContent: buildQuotePrintableHTML(quote),
          fileName: `Cotizacion-${quote.folio}`,
          category: 'Cotizaciones',
          title: `Cotización ${quote.folio}`,
          clientId: client?.id || null,
          clientName: client?.businessName || 'Cliente'
        });

        if (!res.ok) {
          btn.disabled = false;
          btn.textContent = 'Generar PDF y Enviar';
          return;
        }

        store.markQuoteSent(quote.id, `Email (${provider.isCloudAuto ? 'Automático' : provider.id === 'gmail' ? 'Gmail' : provider.id.startsWith('outlook') ? 'Outlook' : provider.id.toUpperCase()})`, to);
        closeModal();
        if (onSent) onSent();

        if (!res.autoSent) {
          showToast(
            provider.copyFirst
              ? `PDF descargado y texto copiado al portapapeles para pegar en ${provider.label}.`
              : `PDF descargado y ${provider.label} abierto para ${to}. Solo adjunta el archivo descargado.`,
            'ok',
            6000
          );
        }
      });
    }
  });
}

function openConvertToWorkOrderModal(quote, navigate) {
  const tenant = store.getActiveTenant();
  const activeTechs = tenant.technicians.filter((t) => t.status === 'Activo');
  openModal({
    title: `Convertir ${quote.folio} en Orden de Trabajo`,
    size: 'sm',
    bodyHtml: `
      <form id="convert-wo-form">
        <div class="form-group">
          <label class="form-label">Fecha y Hora Programada *</label>
          <input type="datetime-local" class="input" name="scheduledAt" required value="${todayISO()}T10:00">
        </div>
        <div class="form-group">
          <label class="form-label">Técnico Activo Asignado *</label>
          <select class="select" name="technicianId" required>
            ${activeTechs.map((t) => `<option value="${t.id}">${escapeHtml(t.name)} (${escapeHtml(t.zone)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Instrucciones de Acceso</label>
          <textarea class="textarea" name="accessNotes">${escapeHtml(quote.conditions || '')}</textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="confirm-convert-btn">Crear Orden de Trabajo</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#confirm-convert-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#convert-wo-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const wo = store.convertQuoteToWorkOrder(quote.id, {
          scheduledAt: String(fd.get('scheduledAt')),
          technicianId: String(fd.get('technicianId')),
          accessNotes: String(fd.get('accessNotes')).trim()
        });
        closeModal();
        showToast(`OT generada: ${wo.folio}.`, 'ok');
        navigate('workOrders', { highlightId: wo.id });
      });
    }
  });
}

export function renderQuotes(container, { navigate, params = {} }) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Cotizaciones (${escapeHtml(region.currencyCode)} · ${escapeHtml(region.taxName)} ${region.taxRate}%)</h2>
        <p class="text-muted text-sm">Calcula impuestos del país activo, envía por WhatsApp (+${escapeHtml(region.phonePrefix)}) y convierte en OT.</p>
      </div>
      <div class="page-header-actions">
        <button class="btn" id="open-catalog-btn">${icon('edit', 15)} Catálogo (${tenant.serviceCatalog.length})</button>
        <button class="btn btn-primary" id="new-quote-btn">${icon('plus', 15)} Nueva Cotización</button>
      </div>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Folio</th>
              <th>Fecha</th>
              <th>Cliente / Sucursal</th>
              <th>Subtotal</th>
              <th>${escapeHtml(region.taxName)} (${region.taxRate}%)</th>
              <th>Total</th>
              <th>Estatus</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${tenant.quotes.map((q) => {
              const cli = tenant.clients.find((c) => c.id === q.clientId);
              const br = cli?.branches.find((b) => b.id === q.branchId);
              const calc = calcTotals(q.items, region.taxRate, q.discount || null, q.taxMode || 'add');
              const waMsg = `Hola ${cli?.contactName || ''}, te enviamos la cotización ${q.folio} de ${tenant.company.name} por ${formatMoney(calc.total, region)} (${region.taxName} ${region.taxRate}% incluido), vigente al ${formatDate(q.validUntil, region.locale)}.`;
              return `
                <tr ${params.highlightId === q.id ? 'style="background:var(--primary-soft);"' : ''}>
                  <td class="mono fw-600">${escapeHtml(q.folio)}</td>
                  <td>${formatDate(q.date, region.locale)}</td>
                  <td>
                    <div class="fw-600">${escapeHtml(cli?.businessName || '—')}</div>
                    <div class="text-xs text-muted">${escapeHtml(br?.name || '')}</div>
                  </td>
                  <td>${formatMoney(calc.subtotal, region)}</td>
                  <td>${formatMoney(calc.tax, region)}</td>
                  <td class="fw-700">${formatMoney(calc.total, region)}</td>
                  <td>
                    <span class="badge ${quoteBadgeClass(q.status)}">${escapeHtml(displayQuoteStatus(q.status))}</span>
                    ${q.sentAt ? `<div class="text-xs text-muted" style="margin-top:3px;">Enviada${q.sentVia ? ` (${escapeHtml(q.sentVia)})` : ''}: ${formatDateTime(q.sentAt, region.locale)}</div>` : ''}
                    ${q.approvedAt ? `<div class="text-xs text-ok" style="margin-top:2px;">Aprobada${q.approvedOnline ? ' en línea' : ''}: ${formatDateTime(q.approvedAt, region.locale)}${q.approvedByName ? ` · ${escapeHtml(q.approvedByName)}` : ''}</div>` : ''}
                    ${q.clientApprovalNotes ? `<div class="text-xs text-secondary" style="margin-top:2px;">💬 ${escapeHtml(q.clientApprovalNotes)}</div>` : ''}
                  </td>
                  <td>
                    <div class="table-actions">
                      <button class="btn btn-sm btn-primary" data-link-qt="${q.id}" title="Generar y enviar enlace para que el cliente apruebe en línea">${icon('link', 14)} Link Aprobar</button>
                      <button class="btn btn-sm" data-preview-qt="${q.id}" title="Ver / Imprimir PDF">${icon('printer', 14)} PDF</button>
                      <button class="btn btn-sm" data-email-qt="${q.id}" title="Enviar por Email">${icon('mail', 14)} Email</button>
                      <button type="button" class="btn btn-sm btn-whatsapp" data-wa-qt="${q.id}" title="Descargar PDF y abrir WhatsApp del cliente">${icon('message-circle', 14)} WA</button>
                      ${!isQuoteConverted(q.status) ? `
                        <button class="btn btn-sm" data-edit-qt="${q.id}" title="Editar cotización">${icon('edit', 14)}</button>
                        ${q.status !== 'Aprobada' ? `<button class="btn btn-sm" data-approve-qt="${q.id}">Aprobar</button>` : ''}
                        ${q.status !== 'Rechazada' ? `<button class="btn btn-sm" data-reject-qt="${q.id}" title="Marcar como rechazada">${icon('x', 14)}</button>` : ''}
                        <button class="btn btn-sm btn-primary" data-convert-qt="${q.id}">${icon('arrow-right', 14)} A OT</button>
                      ` : `<button class="btn btn-sm" data-view-wo="${q.workOrderId}">Ver OT</button>`}
                      <button class="btn btn-sm" data-dup-qt="${q.id}" title="Duplicar como nueva cotización">Duplicar</button>
                      <button class="btn btn-sm btn-danger" data-del-qt="${q.id}" title="Eliminar cotización">${icon('trash', 14)}</button>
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

  container.querySelector('#open-catalog-btn')?.addEventListener('click', () => openCatalogModal(() => renderQuotes(container, { navigate })));
  container.querySelector('#new-quote-btn')?.addEventListener('click', () => openQuoteModal(params.prefillClientId || null, () => renderQuotes(container, { navigate })));
  container.querySelectorAll('[data-link-qt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.linkQt);
      if (!q) return;
      const cli = tenant.clients.find((c) => c.id === q.clientId);
      const calc = calcTotals(q.items, region.taxRate, q.discount || null, q.taxMode || 'add');
      const isCloud = Boolean(store.getState().session?.isCloud);
      btn.disabled = true;
      const linkInfo = await ensureQuoteApprovalUrl(q);
      btn.disabled = false;
      if (!linkInfo.ok || !linkInfo.url) {
        showToast(linkInfo.error || 'No se pudo generar el enlace de aprobación.', 'danger', 5500);
        return;
      }

      const approvalUrl = linkInfo.url;
      const shareText = `Hola ${cli?.contactName || cli?.businessName || ''}, te compartimos la cotización ${q.folio} de ${tenant.company.name} por ${formatMoney(calc.total, region)} (vigente al ${formatDate(q.validUntil, region.locale)}).\n\nPuedes revisarla y aprobarla en línea aquí:\n${approvalUrl}`;
      const waUrl = buildWhatsAppUrl(cli?.whatsapp, shareText, region.phonePrefix);

      openModal({
        title: `Enlace de Aprobación — ${q.folio}`,
        size: 'md',
        bodyHtml: `
          <p class="text-sm text-secondary" style="margin-bottom:10px;">
            Comparte este enlace con <strong>${escapeHtml(cli?.businessName || 'tu cliente')}</strong>. Al presionar <strong>Aprobar Cotización</strong>, el estatus cambiará automáticamente a <strong>Aprobada</strong> en tu sistema.
          </p>
          <div class="form-group">
            <label class="form-label">Enlace único de aprobación</label>
            <div style="display:flex;gap:6px;">
              <input class="input mono text-xs" id="qt-approval-url-inp" readonly value="${escapeHtml(approvalUrl)}">
              <button type="button" class="btn btn-sm" id="qt-copy-approval-btn" title="Copiar enlace">${icon('copy', 14)}</button>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
            <a class="btn btn-sm btn-primary" href="${escapeHtml(approvalUrl)}" target="_blank" rel="noopener">${icon('external-link', 14)} Abrir Vista Previa</a>
            ${cli?.whatsapp ? `<a class="btn btn-sm btn-whatsapp" href="${waUrl}" target="_blank" rel="noopener" id="qt-wa-approval-btn">${icon('message-circle', 14)} Enviar por WhatsApp</a>` : ''}
            ${cli?.email && isCloud ? `<button type="button" class="btn btn-sm" id="qt-email-approval-btn">${icon('mail', 14)} Enviar por Correo</button>` : ''}
          </div>
        `,
        footerHtml: `<button type="button" class="btn" data-modal-close>Cerrar</button>`,
        onMount(modalEl) {
          modalEl.querySelector('#qt-copy-approval-btn')?.addEventListener('click', async () => {
            const inp = modalEl.querySelector('#qt-approval-url-inp');
            try {
              await navigator.clipboard.writeText(inp.value);
              showToast('Enlace de cotización copiado.', 'ok');
            } catch {
              inp.select();
              document.execCommand('copy');
              showToast('Enlace copiado.', 'ok');
            }
          });
          modalEl.querySelector('#qt-wa-approval-btn')?.addEventListener('click', () => {
            store.markQuoteSent(q.id, 'WhatsApp (Link)');
          });
          modalEl.querySelector('#qt-email-approval-btn')?.addEventListener('click', async (e) => {
            const ebtn = e.currentTarget;
            ebtn.disabled = true;
            ebtn.textContent = 'Enviando...';
            const mailText = `${shareText}\n\nSaludos,\n${tenant.company.name}`;
            const mailRes = await sendCloudEmail({
              to: cli.email,
              subject: `Cotización ${q.folio} para aprobación en línea — ${tenant.company.name}`,
              text: mailText,
              html: buildQuoteApprovalEmailHtml({ bodyText: mailText, approvalUrl, company: tenant.company, folio: q.folio }),
              replyTo: tenant.company.email || '',
              fromName: tenant.company.name || 'Plaggo MIP'
            });
            ebtn.disabled = false;
            ebtn.innerHTML = `${icon('mail', 14)} Enviar por Correo`;
            if (mailRes.ok) {
              store.markQuoteSent(q.id, 'Email (Link)');
              showToast(`Enlace enviado por correo a ${cli.email}.`, 'ok');
              closeModal();
              renderQuotes(container, { navigate });
            } else {
              showToast(mailRes.error || 'No se pudo enviar el correo.', 'danger');
            }
          });
        }
      });
    });
  });
  container.querySelectorAll('[data-preview-qt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.previewQt);
      if (!q) return;
      const cli = tenant.clients.find((c) => c.id === q.clientId);
      openDocumentPreviewModal({
        title: `Cotización ${q.folio}`,
        fileName: `Cotizacion-${q.folio}`,
        category: 'Cotizaciones',
        clientId: cli?.id || null,
        clientName: cli?.businessName || 'Cliente',
        htmlContent: buildQuotePrintableHTML(q)
      });
    });
  });
  container.querySelectorAll('[data-email-qt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.emailQt);
      if (!q) return;
      btn.disabled = true;
      const approvalInfo = await ensureQuoteApprovalUrl(q);
      btn.disabled = false;
      openSendQuoteEmailModal(q, () => renderQuotes(container, { navigate }), approvalInfo);
    });
  });
  container.querySelectorAll('[data-edit-qt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.editQt);
      if (q) openQuoteModal(null, () => renderQuotes(container, { navigate }), q);
    });
  });
  container.querySelectorAll('[data-dup-qt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.dupQt);
      if (q) openQuoteModal(q.clientId, () => renderQuotes(container, { navigate }), null, q);
    });
  });
  container.querySelectorAll('[data-wa-qt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.waQt);
      if (!q) return;
      const cli = tenant.clients.find((c) => c.id === q.clientId);
      const calc = calcTotals(q.items, region.taxRate, q.discount || null, q.taxMode || 'add');
      btn.disabled = true;
      const approvalInfo = await ensureQuoteApprovalUrl(q);
      btn.disabled = false;
      const waMsg = [
        `Hola ${cli?.contactName || ''}, te enviamos la cotización ${q.folio} de ${tenant.company.name} por ${formatMoney(calc.total, region)} (${region.taxName} ${region.taxRate}% incluido), vigente al ${formatDate(q.validUntil, region.locale)}.`,
        approvalInfo.ok && approvalInfo.url ? `\n\nPuedes revisarla y aprobarla en línea aquí:\n${approvalInfo.url}` : ''
      ].join('');

      // En celular con Web Share API adjunta el PDF directo; en PC descarga el PDF y abre WhatsApp del cliente
      const waUrl = buildWhatsAppUrl(cli?.whatsapp, waMsg, region.phonePrefix);
      const isMobileShare = Boolean(navigator.canShare && /Android|iPhone|iPad/i.test(navigator.userAgent));

      if (!isMobileShare) {
        window.open(waUrl, '_blank', 'noopener');
      }

      store.markQuoteSent(q.id, 'WhatsApp');
      renderQuotes(container, { navigate });

      const res = await shareDocumentPDF({
        htmlContent: buildQuotePrintableHTML(q),
        fileName: `Cotizacion-${q.folio}`,
        category: 'Cotizaciones',
        title: `Cotización ${q.folio}`,
        text: waMsg,
        clientId: cli?.id || null,
        clientName: cli?.businessName || 'Cliente'
      });

      if (res.ok && !res.sharedNative) {
        showToast(`WhatsApp abierto y PDF "${res.fileName}" descargado: arrástralo al chat para enviarlo.`, 'ok', 6000);
      } else if (res.sharedNative) {
        showToast('PDF compartido directamente.', 'ok');
      }
    });
  });
  container.querySelectorAll('[data-approve-qt]').forEach((btn) => {
    btn.addEventListener('click', () => { store.updateQuoteStatus(btn.dataset.approveQt, 'Aprobada'); showToast('Cotización aprobada y registrada en Facturación.', 'ok'); renderQuotes(container, { navigate }); });
  });
  container.querySelectorAll('[data-reject-qt]').forEach((btn) => {
    btn.addEventListener('click', () => { store.updateQuoteStatus(btn.dataset.rejectQt, 'Rechazada'); showToast('Cotización marcada como rechazada.', 'warn'); renderQuotes(container, { navigate }); });
  });
  container.querySelectorAll('[data-del-qt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.confirm('¿Eliminar esta cotización de manera definitiva?')) {
        store.deleteQuote(btn.dataset.delQt);
        showToast('Cotización eliminada.', 'info');
        renderQuotes(container, { navigate });
      }
    });
  });
  container.querySelectorAll('[data-convert-qt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = tenant.quotes.find((item) => item.id === btn.dataset.convertQt);
      if (q) openConvertToWorkOrderModal(q, navigate);
    });
  });
  container.querySelectorAll('[data-view-wo]').forEach((btn) => btn.addEventListener('click', () => navigate('workOrders', { highlightId: btn.dataset.viewWo })));

  if (params.prefillClientId) {
    const prefill = params.prefillClientId;
    params.prefillClientId = null;
    openQuoteModal(prefill, () => renderQuotes(container, { navigate }));
  }
}
