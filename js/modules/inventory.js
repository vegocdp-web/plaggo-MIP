import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { LAB_CATALOG_MEXICO, SUPPLY_CATEGORIES } from '../seedData.js';
import { store } from '../store.js';
import { addDaysISO, daysBetween, escapeHtml, formatDate, todayISO } from '../utils.js';

const MEXICO_LABS = ['Syngenta', 'Envu', 'FMC', 'Tridente', 'Quimix', 'Rivas', 'Allister'];
let activeInvTab = 'stock'; // 'stock' | 'catalog'
let invSearch = '';
let invCatFilter = 'Todas';
let labFilter = 'Todos';
let labSearch = '';

function openProductModal({ existingItem = null, prefill = null, onSaved } = {}) {
  const region = store.getRegion();
  const isEdit = Boolean(existingItem);
  const src = existingItem || prefill || {};
  openModal({
    title: isEdit ? `Editar Producto — ${existingItem.name}` : (prefill ? `Pasar a Mi Inventario — ${prefill.name}` : 'Nuevo Producto / Insumo'),
    size: 'md',
    bodyHtml: `
      <form id="inv-new-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Categoría MIP *</label>
            <select class="select" name="category">
              ${SUPPLY_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${(src.category || 'Insecticidas') === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Marca / Laboratorio</label>
            <input class="input" name="brand" value="${escapeHtml(src.brand || src.lab || '')}" placeholder="Ej. Bayer, Syngenta, Bell, Catchmaster">
          </div>
          <div class="form-group full">
            <label class="form-label">Nombre Comercial *</label>
            <input class="input" name="name" required value="${escapeHtml(src.name || '')}" placeholder="Ej. Temprid SC (Imidacloprid + Betaciflutrina)">
          </div>
          <div class="form-group full">
            <label class="form-label">Ingrediente Activo (o material/especificación)</label>
            <input class="input" name="activeIngredient" value="${escapeHtml(src.activeIngredient || '')}" placeholder="Ej. Imidacloprid 21% + Betaciflutrina 10.5%">
          </div>
          <div class="form-group">
            <label class="form-label">${escapeHtml(region.registryLabel)} (opcional en equipos)</label>
            <input class="input mono" name="registryCode" value="${escapeHtml(src.registryCode || '')}" placeholder="Clave de registro sanitario">
          </div>
          <div class="form-group">
            <label class="form-label">Número de Lote *</label>
            <input class="input mono" name="lot" required value="${escapeHtml(existingItem?.lot || '')}" placeholder="Ej. LOTE-2026-01">
          </div>
          <div class="form-group">
            <label class="form-label">Fecha de Caducidad *</label>
            <input type="date" class="input" name="expiryDate" required value="${escapeHtml(existingItem?.expiryDate || addDaysISO(todayISO(), 365))}">
          </div>
          <div class="form-group">
            <label class="form-label">Unidad de Medida *</label>
            <select class="select" name="unit">
              ${['ml', 'L', 'g', 'kg', 'pzas'].map((u) => `<option value="${u}" ${(src.unit || 'ml') === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">${isEdit ? 'Stock Actual *' : 'Stock Inicial *'}</label>
            <input type="number" step="0.1" min="0" class="input" name="stock" required value="${Number(existingItem?.stock ?? 1000)}">
          </div>
          <div class="form-group">
            <label class="form-label">Stock Mínimo *</label>
            <input type="number" step="0.1" min="0" class="input" name="minStock" required value="${Number(existingItem?.minStock ?? 300)}">
          </div>
        </div>
      </form>
    `,
    footerHtml: `<button type="button" class="btn" data-modal-close>Cancelar</button><button type="button" class="btn btn-primary" id="save-inv-btn">${isEdit ? 'Guardar Cambios' : 'Guardar Producto'}</button>`,
    onMount(modalEl) {
      modalEl.querySelector('#save-inv-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#inv-new-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        store.saveInventoryItem({
          ...(existingItem || {}),
          category: String(fd.get('category') || 'Insecticidas'),
          brand: String(fd.get('brand') || '').trim(),
          name: String(fd.get('name')).trim(),
          activeIngredient: String(fd.get('activeIngredient') || '').trim(),
          registryCode: String(fd.get('registryCode') || '').trim(),
          lot: String(fd.get('lot')).trim(),
          expiryDate: String(fd.get('expiryDate')),
          unit: String(fd.get('unit')),
          stock: Number(fd.get('stock') || 0),
          minStock: Number(fd.get('minStock') || 0)
        });
        closeModal();
        showToast(isEdit ? 'Producto actualizado.' : 'Producto agregado al inventario.', 'ok');
        if (onSaved) onSaved();
      });
    }
  });
}

function openKardexMovementModal(onSaved) {
  const tenant = store.getActiveTenant();
  openModal({
    title: 'Registrar Movimiento de Kardex',
    size: 'sm',
    bodyHtml: `
      <form id="kx-form">
        <div class="form-group">
          <label class="form-label">Producto *</label>
          <select class="select" name="inventoryId" required>
            ${tenant.inventory.map((i) => `<option value="${i.id}">${escapeHtml(i.name)} (${i.stock} ${escapeHtml(i.unit)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Tipo de Movimiento *</label>
          <select class="select" name="type">
            <option value="Entrada">Entrada (Compra / Reposición)</option>
            <option value="Salida">Salida (Merma / Ajuste manual)</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Cantidad *</label>
          <input type="number" step="0.1" min="0.1" class="input" name="qty" required value="500">
        </div>
        <div class="form-group">
          <label class="form-label">Referencia / Factura *</label>
          <input class="input" name="reference" required placeholder="Ej. Compra Factura #8812">
        </div>
      </form>
    `,
    footerHtml: `<button type="button" class="btn" data-modal-close>Cancelar</button><button type="button" class="btn btn-primary" id="save-kx-btn">Registrar</button>`,
    onMount(modalEl) {
      modalEl.querySelector('#save-kx-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#kx-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        store.registerKardexMovement({
          inventoryId: String(fd.get('inventoryId')),
          type: String(fd.get('type')),
          qty: Number(fd.get('qty')),
          reference: String(fd.get('reference')).trim()
        });
        closeModal();
        showToast('Movimiento registrado en Kardex.', 'ok');
        onSaved();
      });
    }
  });
}

function openAddLabCatalogModal(onSaved) {
  openModal({
    title: 'Agregar Producto al Catálogo por Laboratorio',
    size: 'md',
    bodyHtml: `
      <form id="lab-cat-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Laboratorio *</label>
            <select class="select" name="lab" required>
              ${MEXICO_LABS.map((l) => `<option value="${escapeHtml(l)}" ${labFilter === l ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Categoría *</label>
            <select class="select" name="category">
              ${SUPPLY_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Nombre Comercial *</label>
            <input class="input" name="name" required placeholder="Ej. Demand 10 CS">
          </div>
          <div class="form-group full">
            <label class="form-label">Ingrediente Activo *</label>
            <input class="input" name="activeIngredient" required placeholder="Ej. Lambda-cihalotrina 9.7%">
          </div>
          <div class="form-group">
            <label class="form-label">Registro RSCO (de etiqueta)</label>
            <input class="input mono" name="registryCode" placeholder="RSCO-URB-INAC-...">
          </div>
          <div class="form-group">
            <label class="form-label">Unidad sugerida</label>
            <select class="select" name="unit">
              ${['ml', 'L', 'g', 'kg', 'pzas'].map((u) => `<option value="${u}">${u}</option>`).join('')}
            </select>
          </div>
        </div>
      </form>
    `,
    footerHtml: `<button type="button" class="btn" data-modal-close>Cancelar</button><button type="button" class="btn btn-primary" id="save-lab-cat-btn">Guardar en Catálogo</button>`,
    onMount(modalEl) {
      modalEl.querySelector('#save-lab-cat-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#lab-cat-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        store.saveLabCatalogProduct({
          lab: String(fd.get('lab')),
          category: String(fd.get('category')),
          name: String(fd.get('name')).trim(),
          activeIngredient: String(fd.get('activeIngredient')).trim(),
          registryCode: String(fd.get('registryCode') || '').trim(),
          unit: String(fd.get('unit') || 'ml')
        });
        closeModal();
        showToast('Producto agregado al catálogo por laboratorio.', 'ok');
        if (onSaved) onSaved();
      });
    }
  });
}

export function renderInventory(container) {
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const today = todayISO();
  const isTech = state.role === 'technician';

  const q = invSearch.trim().toLowerCase();
  const kardexList = Array.isArray(tenant.kardex) ? tenant.kardex : [];
  const filteredItems = tenant.inventory
    .filter((i) => (invCatFilter === 'Todas' ? true : (i.category || 'Insecticidas') === invCatFilter))
    .filter((i) => {
      if (!q) return true;
      return (
        String(i.name || '').toLowerCase().includes(q) ||
        String(i.brand || '').toLowerCase().includes(q) ||
        String(i.activeIngredient || '').toLowerCase().includes(q) ||
        String(i.lot || '').toLowerCase().includes(q) ||
        String(i.registryCode || '').toLowerCase().includes(q)
      );
    });

  container.innerHTML = `
    <div class="${isTech ? 'tech-container' : ''}">
      <div class="page-header">
        <div>
          <h2>${isTech ? 'Inventario Asignado' : `Control de Inventarios (${escapeHtml(region.registryLabel)})`}</h2>
          <p class="text-muted text-sm">Descuento automático desde Órdenes de Trabajo y Reportes en Campo, con alertas de stock mínimo y caducidad.</p>
        </div>
        ${!isTech ? `
          <div class="page-header-actions">
            ${activeInvTab === 'catalog'
              ? `<button type="button" class="btn btn-primary" id="new-lab-cat-btn">${icon('plus', 15)} Agregar al Catálogo</button>`
              : `<button type="button" class="btn" id="new-kardex-btn">${icon('refresh-cw', 15)} Entrada / Ajuste</button>
                 <button type="button" class="btn btn-primary" id="new-inv-btn">${icon('plus', 15)} Nuevo Producto</button>`}
          </div>
        ` : ''}
      </div>

      ${!isTech ? `
        <div class="tabs">
          <button type="button" class="tab-btn ${activeInvTab === 'stock' ? 'active' : ''}" data-inv-tab="stock">
            ${icon('package', 14)} Mi Inventario (${tenant.inventory.length})
          </button>
          <button type="button" class="tab-btn ${activeInvTab === 'catalog' ? 'active' : ''}" data-inv-tab="catalog">
            ${icon('book-open', 14)} Catálogo México por Laboratorio (${MEXICO_LABS.length})
          </button>
        </div>
      ` : ''}

      ${activeInvTab === 'catalog' && !isTech ? (() => {
        const overrides = tenant.labCatalogOverrides || {};
        const allCatalog = [...(tenant.labCatalogCustom || []), ...LAB_CATALOG_MEXICO].map((c) => ({
          ...c,
          registryCode: overrides[c.id] !== undefined ? overrides[c.id] : c.registryCode,
        }));
        const ql = labSearch.trim().toLowerCase();
        const catList = allCatalog
          .filter((c) => (labFilter === 'Todos' ? true : c.lab === labFilter))
          .filter((c) => !ql || `${c.lab} ${c.name} ${c.activeIngredient} ${c.registryCode}`.toLowerCase().includes(ql));
        return `
          <div class="card">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
              <button type="button" class="btn btn-sm ${labFilter === 'Todos' ? 'btn-primary' : ''}" data-lab-filter="Todos">Todos (${allCatalog.length})</button>
              ${MEXICO_LABS.map((l) => `<button type="button" class="btn btn-sm ${labFilter === l ? 'btn-primary' : ''}" data-lab-filter="${escapeHtml(l)}">${escapeHtml(l)}</button>`).join('')}
            </div>
            <div class="filter-bar" style="margin-bottom:10px;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <input type="search" class="input" id="lab-search-inp" value="${escapeHtml(labSearch)}" placeholder="Buscar por producto, ingrediente activo o RSCO..." style="min-width:260px;">
                <span class="text-xs text-muted">Verifica siempre el RSCO vigente en la etiqueta física o en COFEPRIS.</span>
              </div>
              <a href="https://tramiteselectronicos02.cofepris.gob.mx/BuscadorPublicoRegistrosSanitarios/BusquedaRegistroSanitario.aspx" target="_blank" rel="noopener noreferrer" class="btn btn-sm">Consultar RSCO COFEPRIS</a>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Laboratorio</th><th>Categoría</th><th>Producto</th><th>Ingrediente Activo</th><th>RSCO</th><th></th></tr></thead>
                <tbody>
                  ${catList.length === 0 ? '<tr><td colspan="6" class="text-muted">Sin productos para este filtro.</td></tr>' : catList.map((c) => `
                    <tr>
                      <td><span class="badge badge-info">${escapeHtml(c.lab)}</span></td>
                      <td class="text-xs">${escapeHtml(c.category)}</td>
                      <td class="fw-600">${escapeHtml(c.name)}</td>
                      <td class="text-xs">${escapeHtml(c.activeIngredient)}</td>
                      <td class="mono text-xs">${c.registryCode ? escapeHtml(c.registryCode) : '<span class="text-muted">Capturar de etiqueta</span>'}</td>
                      <td style="text-align:right;white-space:nowrap;">
                        <button type="button" class="btn btn-sm" data-edit-lab-rsco="${escapeHtml(c.id)}" title="Capturar o actualizar RSCO">Editar RSCO</button>
                        <button type="button" class="btn btn-sm btn-primary" data-add-from-lab="${escapeHtml(c.id)}">${icon('plus', 13)} Pasar a Mi Inventario</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      })() : `

      <div class="card">
        <div class="card-header" style="margin-bottom:10px;">
          <h3 class="card-title" style="margin:0;">Existencias (${filteredItems.length})</h3>
          <div class="filter-bar" style="margin-bottom:0;">
            <input type="search" class="input" id="inv-search-inp" value="${escapeHtml(invSearch)}" placeholder="Buscar producto, marca, lote o RSCO..." style="min-width:220px;">
            <select class="select" id="inv-cat-filter">
              <option value="Todas">Categoría: Todas</option>
              ${SUPPLY_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${invCatFilter === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Producto / Categoría</th>
                <th>${escapeHtml(region.registryLabel)}</th>
                <th>Lote / Caducidad</th>
                <th>Stock Actual</th>
                <th>Estado</th>
                ${!isTech ? '<th>Acciones</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${filteredItems.length === 0 ? `<tr><td colspan="${isTech ? 5 : 6}" class="text-muted">Sin productos para este filtro.</td></tr>` : filteredItems.map((item) => {
                const isLow = item.stock <= item.minStock;
                const isExp = daysBetween(today, item.expiryDate) <= 30;
                return `
                  <tr>
                    <td>
                      <div class="fw-600">${escapeHtml(item.name)}${item.brand ? ` <span class="text-xs text-muted">(${escapeHtml(item.brand)})</span>` : ''}</div>
                      <div class="text-xs text-muted">${escapeHtml(item.category || 'Insecticidas')}${item.activeIngredient ? ` &bull; ${escapeHtml(item.activeIngredient)}` : ''}</div>
                    </td>
                    <td class="mono text-xs">${escapeHtml(item.registryCode || '—')}</td>
                    <td><div class="mono text-xs">${escapeHtml(item.lot)}</div><div class="text-xs ${isExp ? 'text-warn fw-600' : 'text-muted'}">${formatDate(item.expiryDate, region.locale)}</div></td>
                    <td><span class="fw-700 ${isLow ? 'text-danger' : ''}">${item.stock} ${escapeHtml(item.unit)}</span> <span class="text-xs text-muted">(mín ${item.minStock})</span></td>
                    <td>
                      <div class="badge-list">
                        ${isLow ? '<span class="badge badge-danger">Stock bajo</span>' : '<span class="badge badge-ok">Óptimo</span>'}
                        ${isExp ? '<span class="badge badge-warn">Caduca pronto</span>' : ''}
                      </div>
                    </td>
                    ${!isTech ? `
                      <td>
                        <div style="display:flex;gap:6px;">
                          <button type="button" class="btn btn-sm" data-edit-inv="${item.id}" title="Editar producto">${icon('edit', 14)}</button>
                          <button type="button" class="btn btn-sm btn-danger" data-del-inv="${item.id}" title="Eliminar producto">${icon('trash', 14)}</button>
                        </div>
                      </td>
                    ` : ''}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${!isTech ? `
        <div class="card">
          <h3 class="card-title" style="margin-bottom:10px;">Kardex de Movimientos (${kardexList.length})</h3>
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Producto</th><th>Cantidad</th><th>Referencia</th><th>Responsable</th></tr></thead>
              <tbody>
                ${kardexList.length === 0 ? '<tr><td colspan="6" class="text-muted">Sin movimientos aún.</td></tr>' : kardexList.map((k) => `
                  <tr>
                    <td>${formatDate(k.date, region.locale)}</td>
                    <td><span class="badge ${k.type === 'Entrada' ? 'badge-ok' : 'badge-warn'}">${escapeHtml(k.type)}</span></td>
                    <td class="fw-600">${escapeHtml(k.productName)}</td>
                    <td class="fw-600">${k.type === 'Salida' ? '-' : '+'}${k.qty} ${escapeHtml(k.unit)}</td>
                    <td class="mono text-xs">${escapeHtml(k.reference)}</td>
                    <td class="text-xs">${escapeHtml(k.user)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
      `}
    </div>
  `;

  container.querySelector('#inv-search-inp')?.addEventListener('input', (e) => {
    invSearch = e.target.value;
    renderInventory(container);
    const inp = container.querySelector('#inv-search-inp');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });
  container.querySelector('#inv-cat-filter')?.addEventListener('change', (e) => {
    invCatFilter = e.target.value;
    renderInventory(container);
  });

  if (!isTech) {
    container.querySelectorAll('[data-inv-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeInvTab = btn.dataset.invTab;
        renderInventory(container);
      });
    });
    container.querySelectorAll('[data-lab-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        labFilter = btn.dataset.labFilter;
        renderInventory(container);
      });
    });
    container.querySelector('#lab-search-inp')?.addEventListener('input', (e) => {
      labSearch = e.target.value;
      renderInventory(container);
      const inp = container.querySelector('#lab-search-inp');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    container.querySelector('#new-lab-cat-btn')?.addEventListener('click', () => openAddLabCatalogModal(() => renderInventory(container)));
    container.querySelectorAll('[data-edit-lab-rsco]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const activeT = store.getActiveTenant();
        const overrides = activeT.labCatalogOverrides || {};
        const allCatalog = [...(activeT.labCatalogCustom || []), ...LAB_CATALOG_MEXICO];
        const item = allCatalog.find((c) => c.id === btn.dataset.editLabRsco);
        if (!item) return;
        const currentRsco = overrides[item.id] !== undefined ? overrides[item.id] : (item.registryCode || '');
        const nextVal = window.prompt(`Número de registro RSCO para ${item.name} (${item.lab}):`, currentRsco);
        if (nextVal === null) return;
        store.updateLabCatalogRegistry(item.id, nextVal);
        showToast('RSCO actualizado en el catálogo.', 'success');
        renderInventory(container);
      });
    });
    container.querySelectorAll('[data-add-from-lab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const activeT = store.getActiveTenant();
        const overrides = activeT.labCatalogOverrides || {};
        const allCatalog = [...(activeT.labCatalogCustom || []), ...LAB_CATALOG_MEXICO];
        const found = allCatalog.find((c) => c.id === btn.dataset.addFromLab);
        const item = found ? {
          ...found,
          registryCode: overrides[found.id] !== undefined ? overrides[found.id] : found.registryCode,
        } : null;
        if (!item) return;
        openProductModal({
          prefill: item,
          onSaved: () => {
            activeInvTab = 'stock';
            renderInventory(container);
          }
        });
      });
    });
    container.querySelector('#new-inv-btn')?.addEventListener('click', () => openProductModal({ onSaved: () => renderInventory(container) }));
    container.querySelector('#new-kardex-btn')?.addEventListener('click', () => openKardexMovementModal(() => renderInventory(container)));
    container.querySelectorAll('[data-edit-inv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = store.getActiveTenant().inventory.find((i) => i.id === btn.dataset.editInv);
        if (item) openProductModal({ existingItem: item, onSaved: () => renderInventory(container) });
      });
    });
    container.querySelectorAll('[data-del-inv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = store.getActiveTenant().inventory.find((i) => i.id === btn.dataset.delInv);
        if (!item) return;
        if (window.confirm(`¿Eliminar "${item.name}" del inventario?`)) {
          store.deleteInventoryItem(item.id);
          showToast('Producto eliminado del inventario.', 'info');
          renderInventory(container);
        }
      });
    });
  }
}
