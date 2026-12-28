import { buildCroquisPrintSection } from '../components/croquisEditor.js';
import {
  getLinkedFolderName,
  hasLocalFolderSupport,
  linkLocalBackupFolder,
  openDocumentPreviewModal,
  restoreDirHandle,
  saveDocumentPDF
} from '../components/documentExporter.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import { escapeHtml, formatDate, formatDateTime, renderCompanyContactLine, renderCompanyDocLogo, sanitizeDocUrl } from '../utils.js';

function openAddDocumentModal(onSaved, existingDoc = null) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const isEdit = Boolean(existingDoc);
  let fileName = existingDoc?.fileName || '';
  let fileMime = existingDoc?.fileMime || '';
  let fileDataUrl = existingDoc?.fileDataUrl || '';

  openModal({
    title: isEdit ? 'Editar Documento Sanitario' : 'Agregar Documento a Carpeta Sanitaria',
    size: 'sm',
    bodyHtml: `
      <form id="audit-doc-form">
        <div class="form-group">
          <label class="form-label">Categoría *</label>
          <select class="select" name="category">
            ${[
              { val: 'Licencia Sanitaria', label: `Licencia Sanitaria (${region.authorityName})` },
              { val: 'Responsable Sanitario', label: 'Constancia de Responsable Sanitario' },
              { val: 'Hoja de Seguridad (HDS)', label: 'Hoja de Seguridad (HDS)' },
              { val: 'Ficha Técnica', label: 'Ficha Técnica' },
              { val: 'Registro Sanitario', label: region.registryLabel }
            ].map((opt) => `<option value="${escapeHtml(opt.val)}" ${existingDoc?.category === opt.val ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Título del Documento *</label>
          <input class="input" name="title" required value="${escapeHtml(existingDoc?.title || '')}" placeholder="Ej. HDS Biothrine Flow 25">
        </div>
        <div class="form-group">
          <label class="form-label">Clave / Folio / Registro</label>
          <input class="input mono" name="code" value="${escapeHtml(existingDoc?.code || '')}" placeholder="Ej. RSCO-URB-INAC-0119">
        </div>
        <div class="form-group">
          <label class="form-label">Producto Asociado (opcional)</label>
          <select class="select" name="inventoryId">
            <option value="">Documento general de empresa</option>
            ${tenant.inventory.map((i) => `<option value="${i.id}" ${existingDoc?.inventoryId === i.id ? 'selected' : ''}>${escapeHtml(i.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Adjuntar Archivo PDF o Imagen (opcional, máx. 2.5 MB)</label>
          <input type="file" class="input" id="audit-doc-file" accept=".pdf,application/pdf,image/*">
          <div class="text-xs text-muted" id="audit-doc-file-lbl" style="margin-top:4px;">
            ${fileName ? `Adjunto actual: ${escapeHtml(fileName)}` : 'Sin archivo adjunto'}
          </div>
          ${fileDataUrl ? `<button type="button" class="btn btn-sm" id="audit-doc-clear-file" style="margin-top:4px;">Quitar archivo adjunto</button>` : ''}
        </div>
      </form>
    `,
    footerHtml: `<button type="button" class="btn" data-modal-close>Cancelar</button><button type="button" class="btn btn-primary" id="save-doc-btn">${isEdit ? 'Guardar Cambios' : 'Guardar Documento'}</button>`,
    onMount(modalEl) {
      const fileLbl = modalEl.querySelector('#audit-doc-file-lbl');
      modalEl.querySelector('#audit-doc-file')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        if (f.size > 2.5 * 1024 * 1024) {
          showToast('El archivo supera 2.5 MB. Comprímelo para poder guardarlo en el navegador.', 'warn', 5000);
          e.target.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          fileName = f.name;
          fileMime = f.type || 'application/pdf';
          fileDataUrl = String(reader.result || '');
          if (fileLbl) fileLbl.textContent = `Listo para guardar: ${fileName}`;
        };
        reader.readAsDataURL(f);
      });
      modalEl.querySelector('#audit-doc-clear-file')?.addEventListener('click', () => {
        fileName = '';
        fileMime = '';
        fileDataUrl = '';
        if (fileLbl) fileLbl.textContent = 'Sin archivo adjunto';
      });
      modalEl.querySelector('#save-doc-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#audit-doc-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        const payload = {
          category: String(fd.get('category')),
          title: String(fd.get('title')).trim(),
          code: String(fd.get('code')).trim(),
          inventoryId: String(fd.get('inventoryId')) || null,
          fileName,
          fileMime,
          fileDataUrl
        };
        if (isEdit) {
          store.updateAuditDocument(existingDoc.id, payload);
          showToast('Documento sanitario actualizado.', 'ok');
        } else {
          store.addAuditDocument(payload);
          showToast('Documento agregado a la carpeta sanitaria.', 'ok');
        }
        closeModal();
        onSaved();
      });
    }
  });
}

function openAuditPackageModal() {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  let selectedClientId = tenant.clients[0]?.id || '';

  function buildPackageDocs(clientId) {
    const usedInvIds = new Set();
    for (const rep of tenant.serviceReports) {
      if (rep.clientId === clientId) {
        for (const app of rep.chemicalApplications || []) {
          if (app.inventoryId) usedInvIds.add(app.inventoryId);
        }
      }
    }
    return tenant.auditDocuments.filter((d) => !d.inventoryId || usedInvIds.has(d.inventoryId));
  }

  function drawBody() {
    const docs = buildPackageDocs(selectedClientId);
    const cli = tenant.clients.find((c) => c.id === selectedClientId);
    const branches = cli?.branches || [];
    const cliCerts = tenant.certificates.filter((c) => c.clientId === selectedClientId).slice(0, 10);
    const cliReports = tenant.serviceReports.filter((r) => r.clientId === selectedClientId).slice(0, 10);
    return `
      <div class="form-group">
        <label class="form-label">Seleccionar Cliente para Paquete de Auditoría</label>
        <select class="select" id="pkg-client-select">
          ${tenant.clients.map((c) => `<option value="${c.id}" ${c.id === selectedClientId ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
        </select>
      </div>
      <p class="text-xs text-muted">Se incluyen automáticamente documentos oficiales, HDS/registros de productos aplicados, certificados, reportes recientes y croquis actualizados de dispositivos.</p>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Incluir</th><th>Categoría</th><th>Documento</th><th>Clave / Detalle</th></tr></thead>
          <tbody>
            ${docs.map((d) => `
              <tr>
                <td><input type="checkbox" checked value="${d.id}" class="pkg-doc-chk"></td>
                <td><span class="badge badge-primary">${escapeHtml(d.category)}</span></td>
                <td class="fw-600">${escapeHtml(d.title)}</td>
                <td class="mono text-xs">${escapeHtml(d.code)}</td>
              </tr>
            `).join('')}
            ${cliCerts.map((c) => `
              <tr>
                <td><input type="checkbox" checked value="${c.id}" class="pkg-cert-chk"></td>
                <td><span class="badge badge-info">Certificado</span></td>
                <td class="fw-600">Certificado ${escapeHtml(c.folio)} — ${escapeHtml(c.serviceCategory || 'Control de Plagas')}</td>
                <td class="mono text-xs">${formatDate(c.issuedDate, region.locale)}</td>
              </tr>
            `).join('')}
            ${cliReports.map((r) => `
              <tr>
                <td><input type="checkbox" checked value="${r.id}" class="pkg-rep-chk"></td>
                <td><span class="badge">Reporte MIP</span></td>
                <td class="fw-600">Reporte ${escapeHtml(r.folio)}</td>
                <td class="mono text-xs">${formatDate(r.date, region.locale)}</td>
              </tr>
            `).join('')}
            ${branches.map((br) => `
              <tr>
                <td><input type="checkbox" ${(br.stations?.length || br.croquis?.walls?.length || br.croquis?.backgroundDataUrl) ? 'checked' : ''} value="${br.id}" class="pkg-croquis-chk"></td>
                <td><span class="badge badge-ok">Croquis MIP</span></td>
                <td class="fw-600">Plano de Dispositivos — ${escapeHtml(br.name)}</td>
                <td class="mono text-xs">${(br.stations || []).length} dispositivo(s)</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function mount(modalEl) {
    modalEl.querySelector('#pkg-client-select')?.addEventListener('change', (e) => {
      selectedClientId = e.target.value;
      modalEl.querySelector('.modal-body').innerHTML = drawBody();
      mount(modalEl);
    });
  }

  openModal({
    title: 'Generar Paquete de Auditoría por Cliente',
    size: 'lg',
    bodyHtml: drawBody(),
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cerrar</button>
      <button type="button" class="btn btn-primary" id="print-pkg-btn">${icon('printer', 15)} Descargar / Imprimir Paquete PDF</button>
    `,
    onMount(modalEl) {
      mount(modalEl);
      modalEl.querySelector('#print-pkg-btn')?.addEventListener('click', () => {
        const cli = tenant.clients.find((c) => c.id === selectedClientId);
        const checkedIds = new Set(Array.from(modalEl.querySelectorAll('.pkg-doc-chk:checked')).map((c) => c.value));
        const selectedDocs = tenant.auditDocuments.filter((d) => checkedIds.has(d.id));
        const checkedCertIds = new Set(Array.from(modalEl.querySelectorAll('.pkg-cert-chk:checked')).map((c) => c.value));
        const selectedCerts = tenant.certificates.filter((c) => checkedCertIds.has(c.id));
        const checkedRepIds = new Set(Array.from(modalEl.querySelectorAll('.pkg-rep-chk:checked')).map((c) => c.value));
        const selectedReps = tenant.serviceReports.filter((r) => checkedRepIds.has(r.id));
        const checkedBranchIds = new Set(Array.from(modalEl.querySelectorAll('.pkg-croquis-chk:checked')).map((c) => c.value));
        const selectedBranches = (cli?.branches || []).filter((br) => checkedBranchIds.has(br.id));
        const totalIncluded = selectedDocs.length + selectedCerts.length + selectedReps.length + selectedBranches.length;
        const html = `
          <div class="doc-sheet">
            <div class="doc-header">
              <div style="display:flex;align-items:flex-start;gap:14px;">
                ${renderCompanyDocLogo(tenant.company, 56)}
                <div>
                  <div class="text-xs fw-700" style="color:var(--primary);">PAQUETE DE AUDITORÍA SANITARIA (${escapeHtml(region.authorityName)})</div>
                  <h2 style="margin:4px 0;">${escapeHtml(tenant.company.name)}</h2>
                  <div class="text-xs">${escapeHtml(region.licenseLabel)}: <strong>${escapeHtml(tenant.company.sanitaryLicense)}</strong></div>
                  ${renderCompanyContactLine(tenant.company, region) ? `<div class="text-xs text-secondary">${renderCompanyContactLine(tenant.company, region)}</div>` : ''}
                </div>
              </div>
              <div class="text-xs" style="text-align:right;">
                <div><strong>Cliente:</strong> ${escapeHtml(cli?.businessName || '')}</div>
                <div><strong>${escapeHtml(region.taxIdLabel)}:</strong> ${escapeHtml(cli?.taxId || '')}</div>
              </div>
            </div>
            <div class="doc-section">
              <div class="doc-section-title">Índice de Documentación Oficial Incluida (${totalIncluded})</div>
              <table class="table">
                <thead><tr><th>Categoría</th><th>Documento</th><th>Clave / Registro</th><th>Actualización</th></tr></thead>
                <tbody>
                  ${selectedDocs.map((d) => `
                    <tr><td>${escapeHtml(d.category)}</td><td class="fw-600">${escapeHtml(d.title)}</td><td class="mono text-xs">${escapeHtml(d.code)}</td><td>${formatDate(d.updatedAt, region.locale)}</td></tr>
                  `).join('')}
                  ${selectedCerts.map((c) => `
                    <tr><td>Certificado MIP</td><td class="fw-600">${escapeHtml(c.folio)} — ${escapeHtml(c.serviceCategory || 'Control de Plagas')}</td><td class="mono text-xs">Vigencia: ${formatDate(c.validUntil, region.locale)}</td><td>${formatDate(c.issuedDate, region.locale)}</td></tr>
                  `).join('')}
                  ${selectedReps.map((r) => `
                    <tr><td>Reporte de Campo</td><td class="fw-600">${escapeHtml(r.folio)}</td><td class="mono text-xs">${(r.chemicalApplications || []).length} aplicación(es)</td><td>${formatDate(r.date, region.locale)}</td></tr>
                  `).join('')}
                  ${selectedBranches.map((br) => `
                    <tr><td>Croquis MIP</td><td class="fw-600">Plano de Dispositivos — ${escapeHtml(br.name)}</td><td class="mono text-xs">${(br.stations || []).length} dispositivo(s)</td><td>${formatDate(br.croquis?.updatedAt, region.locale)}</td></tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            ${selectedCerts.length > 0 ? `
              <div class="doc-section">
                <div class="doc-section-title">Resumen de Certificados Emitidos (${selectedCerts.length})</div>
                <table class="table">
                  <thead><tr><th>Folio</th><th>Tipo / Área</th><th>Plagas Controladas</th><th>Emisión</th><th>Vigencia</th></tr></thead>
                  <tbody>
                    ${selectedCerts.map((c) => `
                      <tr>
                        <td class="mono fw-600">${escapeHtml(c.folio)}</td>
                        <td class="text-xs">${escapeHtml(c.serviceCategory || 'Control de Plagas')} (${escapeHtml(c.areaType || 'Comercial')})</td>
                        <td class="text-xs">${escapeHtml(c.pestsControlled || 'General')}</td>
                        <td class="text-xs">${formatDate(c.issuedDate, region.locale)}</td>
                        <td class="text-xs">${formatDate(c.validUntil, region.locale)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : ''}
            ${selectedReps.length > 0 ? `
              <div class="doc-section">
                <div class="doc-section-title">Resumen de Reportes y Productos Aplicados (${selectedReps.length})</div>
                <table class="table">
                  <thead><tr><th>Folio</th><th>Fecha</th><th>Productos / Dosis / Lote</th><th>Observaciones</th></tr></thead>
                  <tbody>
                    ${selectedReps.map((r) => `
                      <tr>
                        <td class="mono fw-600">${escapeHtml(r.folio)}</td>
                        <td class="text-xs">${formatDate(r.date, region.locale)}</td>
                        <td class="text-xs">${(r.chemicalApplications || []).map((a) => `${escapeHtml(a.productName || '')}${a.lot ? ` (Lote ${escapeHtml(a.lot)})` : ''}${a.dose ? ` — ${escapeHtml(a.dose)}` : ''}`).join('<br>') || 'Sin aplicaciones registradas'}</td>
                        <td class="text-xs">${escapeHtml(r.generalNotes || r.recommendations || '—')}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : ''}
            ${selectedBranches.map((br) => buildCroquisPrintSection(cli, br)).join('')}
          </div>
        `;
        closeModal();
        openDocumentPreviewModal({
          title: `Paquete de Auditoría — ${cli?.businessName || 'Cliente'}`,
          fileName: `Paquete-Auditoria-${cli?.taxId || 'Cliente'}`,
          category: 'Paquete de Auditoría',
          clientId: cli?.id || null,
          clientName: cli?.businessName || 'Cliente',
          htmlContent: html
        });
      });
    }
  });
}

let activeAuditTab = 'archive';
let arcSearch = '';
let arcCategory = 'Todos';
let arcClient = 'Todos';
const collapsedArchiveClients = new Set();

export function renderAuditFolder(container) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const archived = tenant.archivedDocuments || [];
  const folderName = getLinkedFolderName();

  const categories = ['Todos', ...Array.from(new Set(archived.map((d) => d.category).filter(Boolean)))];
  const clientNames = ['Todos', ...Array.from(new Set(archived.map((d) => d.clientName || 'General')))];
  const q = arcSearch.trim().toLowerCase();
  const filteredArchived = archived.filter((doc) => {
    const matchCat = arcCategory === 'Todos' || doc.category === arcCategory;
    const matchCli = arcClient === 'Todos' || (doc.clientName || 'General') === arcClient;
    const matchText = !q || `${doc.title || ''} ${doc.fileName || ''} ${doc.clientName || ''} ${doc.category || ''}`.toLowerCase().includes(q);
    return matchCat && matchCli && matchText;
  });

  // Agrupar sin límite de clientes
  const groupedByClient = new Map();
  for (const doc of filteredArchived) {
    const cliObj = doc.clientId ? tenant.clients.find((c) => c.id === doc.clientId) : null;
    const displayName = cliObj?.businessName || doc.clientName || 'General / Sin cliente';
    const key = doc.clientId || `name:${displayName}`;
    if (!groupedByClient.has(key)) {
      groupedByClient.set(key, { key, name: displayName, docs: [] });
    }
    groupedByClient.get(key).docs.push(doc);
  }
  const clientGroups = Array.from(groupedByClient.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const trashItems = store.getTrashItems();
  const TRASH_LABELS = {
    clients: 'Cliente',
    quotes: 'Cotización',
    workOrders: 'Orden de Trabajo',
    serviceReports: 'Reporte en Campo',
    certificates: 'Certificado',
    inventory: 'Inventario',
    invoices: 'Factura',
    auditDocuments: 'Doc. Sanitario / HDS',
    archivedDocuments: 'PDF Archivado'
  };
  const formatRemaining24h = (expiresIso) => {
    const ms = Math.max(0, new Date(expiresIso).getTime() - Date.now());
    const totalMin = Math.floor(ms / 60000);
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return hrs > 0 ? `Quedan ${hrs}h ${mins}m` : `Quedan ${mins}m`;
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Carpeta Sanitaria y Archivo General (${escapeHtml(region.authorityName)})</h2>
        <p class="text-muted text-sm">Archivo central de PDFs generados, respaldo en PC, documentos legales/HDS y paquetes de auditoría.</p>
      </div>
      <div class="page-header-actions">
        ${hasLocalFolderSupport() ? `
          <button type="button" class="btn ${folderName ? 'btn-ok' : ''}" id="audit-link-folder-btn" title="Vincular carpeta independiente en tu computadora para respaldar automáticamente los PDFs">
            ${icon('folder', 15)} <span id="audit-folder-lbl">${folderName ? `Carpeta PC: ${escapeHtml(folderName)}` : 'Vincular Carpeta PC'}</span>
          </button>
        ` : ''}
        <button type="button" class="btn" id="add-audit-doc-btn">${icon('plus', 15)} Subir Documento</button>
        <button type="button" class="btn btn-primary" id="gen-audit-pkg-btn">${icon('folder-check', 15)} Generar Paquete de Auditoría</button>
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeAuditTab === 'archive' ? 'active' : ''}" data-audit-tab="archive">Archivo General de PDFs (${archived.length})</button>
      <button type="button" class="tab-btn ${activeAuditTab === 'legal' ? 'active' : ''}" data-audit-tab="legal">Expediente Legal y HDS (${tenant.auditDocuments.length})</button>
      <button type="button" class="tab-btn ${activeAuditTab === 'trash' ? 'active' : ''}" data-audit-tab="trash">${icon('trash', 14)} Papelera 24 h (${trashItems.length})</button>
    </div>

    ${activeAuditTab === 'archive' ? `
      <div class="card">
        <div class="card-header" style="gap:10px;flex-wrap:wrap;">
          <div>
            <h3 class="card-title">Archivo General de Documentos PDF (${filteredArchived.length}${filteredArchived.length !== archived.length ? ` de ${archived.length}` : ''} · ${clientGroups.length} cliente(s))</h3>
            <div class="text-xs text-muted">Seccionado por cliente sin límite de registros. Copia histórica de Cotizaciones, OT, Reportes, Certificados, Croquis y Paquetes.</div>
          </div>
          ${clientGroups.length > 1 ? `
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-sm" id="arc-expand-all">Expandir todos</button>
              <button type="button" class="btn btn-sm" id="arc-collapse-all">Contraer todos</button>
            </div>
          ` : ''}
        </div>
        <div class="filter-bar" style="margin-bottom:4px;">
          <input type="search" class="input" id="audit-arc-search" value="${escapeHtml(arcSearch)}" placeholder="Buscar por cliente, folio o documento..." style="min-width:240px;">
          <select class="select" id="audit-arc-cat" style="width:auto;min-width:170px;">
            ${categories.map((c) => `<option value="${escapeHtml(c)}" ${arcCategory === c ? 'selected' : ''}>${c === 'Todos' ? 'Todas las categorías' : escapeHtml(c)}</option>`).join('')}
          </select>
          <select class="select" id="audit-arc-client" style="width:auto;min-width:180px;">
            ${clientNames.map((c) => `<option value="${escapeHtml(c)}" ${arcClient === c ? 'selected' : ''}>${c === 'Todos' ? 'Todos los clientes' : escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
      </div>

      ${clientGroups.length === 0 ? `
        <div class="card"><p class="text-muted text-sm" style="margin:0;">Sin documentos PDF para este filtro. Abre cualquier Cotización, OT, Reporte, Certificado o Croquis y pulsa <strong>Guardar PDF</strong>.</p></div>
      ` : clientGroups.map((grp) => {
        const isCollapsed = collapsedArchiveClients.has(grp.key);
        const latestDoc = grp.docs[0];
        return `
          <div class="card">
            <div class="card-header" style="margin-bottom:${isCollapsed ? '0' : '10px'};cursor:pointer;" data-toggle-arc-grp="${escapeHtml(grp.key)}">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                ${icon('folder', 16)}
                <h4 style="margin:0;">${escapeHtml(grp.name)}</h4>
                <span class="badge badge-primary">${grp.docs.length} PDF${grp.docs.length === 1 ? '' : 's'}</span>
                ${latestDoc?.savedAt ? `<span class="text-xs text-muted">Último: ${formatDateTime(latestDoc.savedAt, region.locale)}</span>` : ''}
              </div>
              <button type="button" class="btn btn-sm">${isCollapsed ? 'Mostrar' : 'Ocultar'}</button>
            </div>
            ${isCollapsed ? '' : `
              <div class="table-wrap">
                <table class="table">
                  <thead><tr><th>Tipo</th><th>Documento / Archivo</th><th>Guardado</th><th>Respaldo PC</th><th>Acciones</th></tr></thead>
                  <tbody>
                    ${grp.docs.map((doc) => `
                      <tr>
                        <td><span class="badge badge-info">${escapeHtml(doc.category)}</span></td>
                        <td>
                          <div class="fw-600">${escapeHtml(doc.title)}</div>
                          <div class="mono text-xs text-muted">${escapeHtml(doc.fileName)}</div>
                        </td>
                        <td class="text-xs">
                          <div>${formatDateTime(doc.savedAt, region.locale)}</div>
                          <div class="text-muted">${escapeHtml(doc.savedBy || '')}</div>
                        </td>
                        <td class="text-xs">
                          ${doc.localFolderPath
                            ? `<span class="badge badge-ok" title="${escapeHtml(doc.localFolderPath)}">Guardado en PC</span>`
                            : '<span class="text-muted">Descarga / Interno</span>'}
                        </td>
                        <td>
                          <div class="table-actions">
                            <button type="button" class="btn btn-sm" data-view-arc="${doc.id}">${icon('eye', 13)} Ver</button>
                            <button type="button" class="btn btn-sm btn-primary" data-dl-arc="${doc.id}">${icon('download', 13)} PDF</button>
                            <button type="button" class="btn btn-sm btn-danger" data-del-arc="${doc.id}" title="Eliminar del archivo interno">${icon('trash', 13)}</button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `;
      }).join('')}
    ` : activeAuditTab === 'trash' ? `
      <div class="card">
        <div class="card-header" style="gap:10px;flex-wrap:wrap;">
          <div>
            <h3 class="card-title">Papelera Temporal de 24 Horas (${trashItems.length})</h3>
            <div class="text-xs text-muted">Todo lo que elimines se guarda aquí durante <strong>24 horas</strong> por si necesitas restaurarlo. Pasado ese tiempo se borra de forma definitiva y automática. Solo tu empresa puede ver esta papelera.</div>
          </div>
        </div>
        ${trashItems.length === 0 ? `
          <p class="text-muted text-sm" style="margin:0;">La papelera está vacía. Cuando elimines algún documento o registro, aparecerá aquí durante 24 horas para que puedas recuperarlo.</p>
        ` : `
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Tipo</th><th>Elemento eliminado</th><th>Eliminado</th><th>Tiempo restante</th><th>Acciones</th></tr></thead>
              <tbody>
                ${trashItems.map((item) => `
                  <tr>
                    <td><span class="badge badge-info">${escapeHtml(TRASH_LABELS[item.collection] || item.collection)}</span></td>
                    <td>
                      <div class="fw-600">${escapeHtml(item.label || 'Registro')}</div>
                      <div class="text-xs text-muted">${escapeHtml(item.deletedBy || '')}</div>
                    </td>
                    <td class="text-xs">${formatDateTime(item.deletedAt, region.locale)}</td>
                    <td><span class="badge badge-warn">${escapeHtml(formatRemaining24h(item.expiresAt))}</span></td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn btn-sm btn-ok" data-restore-trash="${escapeHtml(item.id)}">${icon('undo', 13)} Restaurar</button>
                        <button type="button" class="btn btn-sm btn-danger" data-no-suction="1" data-purge-trash="${escapeHtml(item.id)}" title="Eliminar definitivamente ahora">${icon('trash', 13)}</button>
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    ` : `
      <div class="card">
        <div class="grid-2" style="gap:10px;">
          <div><strong>Empresa:</strong> ${escapeHtml(tenant.company.name)}</div>
          <div><strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono fw-700">${escapeHtml(tenant.company.sanitaryLicense)}</span></div>
          <div><strong>Responsable Sanitario:</strong> ${escapeHtml(tenant.company.sanitaryOfficer)}</div>
          <div><strong>ID Profesional:</strong> <span class="mono">${escapeHtml(tenant.company.sanitaryOfficerId)}</span></div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:10px;">Documentos Sanitarios Oficiales (${tenant.auditDocuments.length})</h3>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Categoría</th><th>Documento</th><th>Clave / Registro</th><th>Producto</th><th>Archivo</th><th>Actualización</th><th>Acciones</th></tr></thead>
            <tbody>
              ${tenant.auditDocuments.map((doc) => {
                const prod = doc.inventoryId ? tenant.inventory.find((i) => i.id === doc.inventoryId) : null;
                return `
                  <tr>
                    <td><span class="badge badge-primary">${escapeHtml(doc.category)}</span></td>
                    <td class="fw-600">${icon('folder-check', 14)} ${escapeHtml(doc.title)}</td>
                    <td class="mono text-xs">${escapeHtml(doc.code)}</td>
                    <td>${prod ? escapeHtml(prod.name) : '<span class="text-muted">Empresa</span>'}</td>
                    <td class="text-xs">${doc.fileDataUrl ? `<span class="badge badge-ok" title="${escapeHtml(doc.fileName || 'Adjunto')}">${escapeHtml(doc.fileName || 'PDF adjunto')}</span>` : '<span class="text-muted">Solo registro</span>'}</td>
                    <td>${formatDate(doc.updatedAt, region.locale)}</td>
                    <td>
                      <div class="table-actions">
                        ${doc.fileDataUrl ? `<button type="button" class="btn btn-sm btn-primary" data-dl-audit-doc="${doc.id}" title="Descargar archivo adjunto">${icon('download', 13)} Abrir</button>` : ''}
                        <button type="button" class="btn btn-sm" data-edit-audit-doc="${doc.id}" title="Editar o adjuntar archivo">${icon('edit', 13)}</button>
                        <button type="button" class="btn btn-sm btn-danger" data-del-audit-doc="${doc.id}" title="Eliminar documento">${icon('trash', 13)}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `}
  `;

  restoreDirHandle().then((dir) => {
    const lbl = container.querySelector('#audit-folder-lbl');
    const btn = container.querySelector('#audit-link-folder-btn');
    if (dir && lbl && btn) {
      lbl.textContent = `Carpeta PC: ${dir.name}`;
      btn.classList.add('btn-ok');
    }
  });

  container.querySelectorAll('[data-audit-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeAuditTab = btn.dataset.auditTab;
      renderAuditFolder(container);
    });
  });

  container.querySelector('#audit-arc-search')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart || 0;
    arcSearch = e.target.value;
    renderAuditFolder(container);
    const inp = container.querySelector('#audit-arc-search');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(pos, pos);
    }
  });
  container.querySelector('#audit-arc-cat')?.addEventListener('change', (e) => {
    arcCategory = e.target.value;
    renderAuditFolder(container);
  });
  container.querySelector('#audit-arc-client')?.addEventListener('change', (e) => {
    arcClient = e.target.value;
    renderAuditFolder(container);
  });

  container.querySelector('#arc-expand-all')?.addEventListener('click', () => {
    collapsedArchiveClients.clear();
    renderAuditFolder(container);
  });
  container.querySelector('#arc-collapse-all')?.addEventListener('click', () => {
    clientGroups.forEach((g) => collapsedArchiveClients.add(g.key));
    renderAuditFolder(container);
  });
  container.querySelectorAll('[data-toggle-arc-grp]').forEach((hdr) => {
    hdr.addEventListener('click', () => {
      const k = hdr.dataset.toggleArcGrp;
      if (collapsedArchiveClients.has(k)) collapsedArchiveClients.delete(k);
      else collapsedArchiveClients.add(k);
      renderAuditFolder(container);
    });
  });

  container.querySelector('#audit-link-folder-btn')?.addEventListener('click', async () => {
    const dir = await linkLocalBackupFolder();
    if (dir) renderAuditFolder(container);
  });

  container.querySelectorAll('[data-view-arc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = archived.find((d) => d.id === btn.dataset.viewArc);
      if (!doc) return;
      openDocumentPreviewModal({
        title: doc.title,
        fileName: doc.fileName,
        category: doc.category,
        clientId: doc.clientId,
        clientName: doc.clientName,
        htmlContent: doc.htmlContent,
        onArchived: () => renderAuditFolder(container)
      });
    });
  });

  container.querySelectorAll('[data-dl-arc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const doc = archived.find((d) => d.id === btn.dataset.dlArc);
      if (!doc) return;
      await saveDocumentPDF({
        htmlContent: doc.htmlContent,
        fileName: doc.fileName,
        category: doc.category,
        title: doc.title,
        clientId: doc.clientId,
        clientName: doc.clientName,
        skipArchive: true,
        alsoDownloadWhenLinked: true
      });
    });
  });

  container.querySelectorAll('[data-del-arc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.confirm('¿Eliminar esta copia del archivo interno?')) {
        store.deleteArchivedDocument(btn.dataset.delArc);
        showToast('Documento eliminado del archivo interno.', 'info');
        renderAuditFolder(container);
      }
    });
  });

  container.querySelector('#add-audit-doc-btn')?.addEventListener('click', () => openAddDocumentModal(() => renderAuditFolder(container)));
  container.querySelector('#gen-audit-pkg-btn')?.addEventListener('click', openAuditPackageModal);
  container.querySelectorAll('[data-dl-audit-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = tenant.auditDocuments.find((d) => d.id === btn.dataset.dlAuditDoc);
      if (!doc?.fileDataUrl || !sanitizeDocUrl(doc.fileDataUrl)) return;
      const a = document.createElement('a');
      a.href = doc.fileDataUrl;
      a.download = doc.fileName || `${doc.title}.pdf`;
      a.click();
    });
  });
  container.querySelectorAll('[data-edit-audit-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = tenant.auditDocuments.find((d) => d.id === btn.dataset.editAuditDoc);
      if (doc) openAddDocumentModal(() => renderAuditFolder(container), doc);
    });
  });
  container.querySelectorAll('[data-del-audit-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = tenant.auditDocuments.find((d) => d.id === btn.dataset.delAuditDoc);
      if (!doc) return;
      if (!window.confirm(`¿Eliminar "${doc.title}" de Documentos Sanitarios Oficiales? Podrás recuperarlo en Papelera 24 h.`)) return;
      if (store.deleteAuditDocument(doc.id)) {
        showToast('Movido a Papelera 24 h. Puedes restaurarlo cuando quieras.', 'info');
        renderAuditFolder(container);
      }
    });
  });
  container.querySelectorAll('[data-restore-trash]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.restoreFromTrash(btn.dataset.restoreTrash);
      if (!res?.ok) {
        showToast(res?.error || 'No se pudo restaurar el elemento.', 'warn');
      } else {
        showToast(`Restaurado: ${res.entry?.label || 'Elemento'}.`, 'ok');
      }
      renderAuditFolder(container);
    });
  });
  container.querySelectorAll('[data-purge-trash]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!window.confirm('¿Eliminar este elemento DEFINITIVAMENTE ahora? Ya no podrás recuperarlo.')) return;
      if (store.permanentlyDeleteTrashItem(btn.dataset.purgeTrash)) {
        showToast('Elemento eliminado definitivamente.', 'info');
      }
      renderAuditFolder(container);
    });
  });
}
