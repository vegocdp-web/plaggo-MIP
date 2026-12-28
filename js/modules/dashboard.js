import { showToast } from '../components/modal.js';
import { openWorkOrderWhatsAppReminderModal, renderClientConfirmBadge } from './serviceConfirmation.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import { updateTenantClientRequest } from '../supabaseClient.js';
import {
  buildGpsMapUrl,
  buildWhatsAppUrl,
  daysBetween,
  escapeHtml,
  formatDate,
  formatDateTime,
  formatMoney,
  formatTimeShort,
  getWorkOrderActivityAlert,
  hasScheduleOverlap,
  sanitizeImageSrc,
  todayISO
} from '../utils.js';

let filterStatus = 'Todas';
let filterTech = 'Todos';
let filterClient = 'Todos';
let activeDashTab = 'summary';
let requestFilter = 'Abiertas';

const REQUEST_TYPE_LABELS = {
  plaga: 'Reporte de Plaga',
  visita: 'Solicitud de Visita',
  peticion: 'Petición Especial'
};

const REQUEST_STATUS_META = {
  nuevo: { label: 'Nueva', badge: 'badge-info' },
  en_atencion: { label: 'En atención', badge: 'badge-warn' },
  resuelto: { label: 'Resuelta', badge: 'badge-ok' }
};

const DONUT_COLORS = ['#66df00', '#0a14a8', '#0ea5e9', '#f59e0b', '#e11d48'];

function statusBadgeClass(status) {
  switch (status) {
    case 'Completada': return 'badge-ok';
    case 'En sitio': return 'badge-primary';
    case 'En camino': return 'badge-warn';
    case 'Cancelada': return 'badge-danger';
    default: return 'badge-info';
  }
}

function statusProgress(status) {
  switch (status) {
    case 'Completada': return { pct: 100, color: '#66df00' };
    case 'En sitio': return { pct: 80, color: '#0a14a8' };
    case 'En camino': return { pct: 55, color: '#f59e0b' };
    case 'Programada': return { pct: 25, color: '#3b82f6' };
    default: return { pct: 0, color: '#cbd5e1' };
  }
}

function renderDonutSVG(segments, total) {
  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;

  if (total === 0) {
    return `<svg viewBox="0 0 140 140" width="146" height="146"><circle cx="70" cy="70" r="${r}" fill="none" stroke="#ececf1" stroke-width="16"></circle></svg>`;
  }

  const arcs = segments.map((seg, idx) => {
    const dash = (seg.value / total) * c;
    const el = `<circle class="donut-arc" data-seg-idx="${idx}" cx="70" cy="70" r="${r}" fill="none" stroke="${seg.color}" stroke-width="16" stroke-dasharray="${dash.toFixed(2)} ${(c - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 70 70)"></circle>`;
    offset += dash;
    return el;
  }).join('');

  return `<svg viewBox="0 0 140 140" width="146" height="146" role="img" aria-label="Distribución de servicios">${arcs}</svg>`;
}

export function renderDashboard(container, { navigate, params = {} }) {
  if (params.tab === 'alerts' || params.tab === 'summary') {
    activeDashTab = params.tab;
    params.tab = null;
  }
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const quota = store.getTechQuota();
  const adminQuota = store.getAdminQuota();
  const today = todayISO();
  const isCloud = Boolean(store.getState().session?.isCloud);
  const allRequests = Array.isArray(tenant.clientRequests) ? tenant.clientRequests : [];
  const openRequests = allRequests.filter((r) => r.status !== 'resuelto');

  const todayWOs = tenant.workOrders.filter((w) => String(w.scheduledAt || '').startsWith(today));
  const pendingWOs = tenant.workOrders.filter((w) => w.status !== 'Completada' && w.status !== 'Cancelada');

  const upcomingClients = tenant.clients.filter((c) => daysBetween(today, c.nextServiceDate) <= 7);
  const lowStockItems = tenant.inventory.filter((i) => i.stock <= i.minStock);
  const expiringItems = tenant.inventory.filter((i) => daysBetween(today, i.expiryDate) <= 30);
  const overdueInvoices = tenant.invoices.filter((f) => f.status === 'Vencido');
  const dueSoonInvoices = tenant.invoices.filter((f) => f.status === 'Por vencer');
  const overdueAmount = overdueInvoices.reduce((s, f) => s + Number(f.total || 0), 0);

  const alertsCount = upcomingClients.length + lowStockItems.length + expiringItems.length + overdueInvoices.length + openRequests.length;
  const filteredRequests = allRequests.filter((r) => {
    if (requestFilter === 'Abiertas') return r.status !== 'resuelto';
    if (requestFilter === 'Urgentes') return r.urgency === 'urgente' && r.status !== 'resuelto';
    if (requestFilter === 'Nuevas') return r.status === 'nuevo';
    if (requestFilter === 'Resueltas') return r.status === 'resuelto';
    return true;
  });

  const filteredAgenda = tenant.workOrders
    .filter((wo) => (filterStatus === 'Todas' ? true : wo.status === filterStatus))
    .filter((wo) => (filterTech === 'Todos' ? true : wo.technicianId === filterTech))
    .filter((wo) => (filterClient === 'Todos' ? true : wo.clientId === filterClient))
    .sort((a, b) => String(b.scheduledAt).localeCompare(String(a.scheduledAt)));

  const clientColorMap = {};
  tenant.clients.forEach((c, idx) => {
    clientColorMap[c.id] = DONUT_COLORS[idx % DONUT_COLORS.length];
  });

  const barItems = tenant.clients.map((c) => {
    const clientWOs = tenant.workOrders.filter((w) => w.clientId === c.id);
    const done = clientWOs.filter((w) => w.status === 'Completada').length;
    const active = clientWOs.filter((w) => w.status !== 'Completada' && w.status !== 'Cancelada').length;
    return {
      label: c.businessName.split(' ').slice(0, 2).join(' '),
      done,
      active,
      total: done + active
    };
  });
  const maxBar = Math.max(1, ...barItems.map((b) => b.total));

  const totalWOsCount = tenant.workOrders.length;
  const rankedClients = tenant.clients
    .map((c, idx) => {
      const count = tenant.workOrders.filter((w) => w.clientId === c.id).length;
      return {
        id: c.id,
        label: c.businessName.split(' ').slice(0, 3).join(' '),
        value: count,
        pct: totalWOsCount > 0 ? Math.round((count / totalWOsCount) * 1000) / 10 : 0,
        color: DONUT_COLORS[idx % DONUT_COLORS.length]
      };
    })
    .sort((a, b) => b.value - a.value);

  const top20Clients = rankedClients.slice(0, 20);
  const lessFrequentClients = rankedClients.length > 20
    ? rankedClients.slice(20)
    : rankedClients.slice(-Math.min(3, rankedClients.length));
  const lessFrequentTotal = lessFrequentClients.reduce((s, c) => s + c.value, 0);

  container.innerHTML = `
    <div class="page-header" style="align-items:center;">
      <div class="dash-header-brand">
        <div class="dash-brand-stack">
          <img src="./assets/plaggo-logo.png" alt="Plaggo MIP" class="dash-brand-logo">
          <div class="brand-slogan">El cerebro digital de tu empresa MIP.</div>
        </div>
        <div class="dash-header-divider dash-company-head">
          ${sanitizeImageSrc(tenant.company.logoDataUrl)
            ? `<img src="${sanitizeImageSrc(tenant.company.logoDataUrl)}" alt="${escapeHtml(tenant.company.name)}" class="dash-company-logo">`
            : `<button type="button" class="dash-company-logo-empty" data-nav="teamSettings" title="Subir logotipo de tu empresa">+ Logo</button>`}
          <div>
            <h2 style="margin:0;">Resumen Operativo — ${escapeHtml(tenant.company.name)}</h2>
            <p class="text-muted text-sm" style="margin:2px 0 0;">${escapeHtml(region.name)} (${escapeHtml(region.currencyCode)} · ${escapeHtml(region.taxName)} ${region.taxRate}%) &bull; Admins: <strong>${adminQuota.activeCount}/${adminQuota.includedSeats}</strong> &bull; Técnicos: <strong>${quota.activeCount} de ${quota.includedSeats} incluidos</strong></p>
          </div>
        </div>
      </div>
      <div class="page-header-actions">
        <button class="btn" data-nav="teamSettings">${icon('users', 15)} Técnicos (${quota.activeCount}/${quota.totalSeats})</button>
        <button class="btn btn-primary" data-nav="quotes">${icon('plus', 15)} Nueva Cotización</button>
      </div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeDashTab === 'summary' ? 'active' : ''}" data-dash-tab="summary">
        ${icon('layout-dashboard', 14)} Resumen y Agenda
      </button>
      <button type="button" class="tab-btn ${activeDashTab === 'alerts' ? 'active' : ''}" data-dash-tab="alerts">
        ${icon('alert-triangle', 14)} Alertas
        ${alertsCount > 0 ? `<span class="badge badge-warn">${alertsCount}</span>` : ''}
      </button>
    </div>

    ${activeDashTab === 'summary' ? `
      <div class="kpi-banner">
        <div class="kpi-banner-item">
          <div class="kpi-banner-label">
            <span>Servicios Hoy</span>
            <span class="kpi-banner-icon">${icon('calendar', 13)}</span>
          </div>
          <div class="kpi-banner-value" data-count="${todayWOs.length}">${todayWOs.length}</div>
          <div class="kpi-banner-sub lime">${pendingWOs.length} activos en curso</div>
        </div>

        <div class="kpi-banner-item">
          <div class="kpi-banner-label">
            <span>Seguimiento (&le; 7d)</span>
            <span class="kpi-banner-icon">${icon('users', 13)}</span>
          </div>
          <div class="kpi-banner-value" data-count="${upcomingClients.length}">${upcomingClients.length}</div>
          <div class="kpi-banner-sub">Clientes recurrentes próximos</div>
        </div>

        <div class="kpi-banner-item">
          <div class="kpi-banner-label">
            <span>Alertas Inventario</span>
            <span class="kpi-banner-icon">${icon('package', 13)}</span>
          </div>
          <div class="kpi-banner-value" data-count="${lowStockItems.length + expiringItems.length}">${lowStockItems.length + expiringItems.length}</div>
          <div class="kpi-banner-sub pink">${lowStockItems.length} stock bajo &bull; ${expiringItems.length} por caducar</div>
        </div>

        <div class="kpi-banner-item">
          <div class="kpi-banner-label">
            <span>Cobranza / Cupo</span>
            <span class="kpi-banner-icon">${icon('receipt', 13)}</span>
          </div>
          <div class="kpi-banner-value">${formatMoney(overdueAmount, region).replace(` ${region.currencyCode}`, '')}</div>
          <div class="kpi-banner-sub ${quota.atLimit ? 'pink' : 'lime'}">${overdueInvoices.length} vencida(s) &bull; Técnicos ${quota.activeCount}/${quota.totalSeats}</div>
        </div>
      </div>

      <div class="dash-charts-grid">
        <div class="card" style="margin-bottom:0;">
          <div class="card-header">
            <div>
              <h3 class="card-title">Top 20 Clientes por Servicios</h3>
              <div class="text-xs text-muted">${totalWOsCount} órdenes totales registradas</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;max-height:240px;overflow-y:auto;padding-right:4px;">
            ${top20Clients.length === 0 ? '<p class="text-muted text-sm">Sin clientes registrados.</p>' : top20Clients.map((c) => `
              <div style="display:grid;grid-template-columns:minmax(110px,1.2fr) minmax(80px,1.4fr) auto;align-items:center;gap:10px;font-size:12px;">
                <div style="display:flex;align-items:center;gap:7px;min-width:0;">
                  <span class="client-dot" style="background:${c.color};"></span>
                  <span class="fw-600" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.label)}</span>
                </div>
                <div class="progress-track" style="max-width:none;">
                  <div class="progress-fill" style="width:${c.pct}%;background:${c.color};"></div>
                </div>
                <div class="tabular text-xs fw-600" style="white-space:nowrap;">${c.value} (${c.pct}%)</div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card" style="margin-bottom:0;">
          <div class="card-header">
            <div>
              <h3 class="card-title">Clientes Menos Frecuentes</h3>
              <div class="text-xs text-muted">${rankedClients.length > 20 ? 'Fuera del Top 20' : 'Menor volumen actual'}</div>
            </div>
            <button type="button" class="btn btn-sm" data-nav="trends">Tendencias</button>
          </div>
          <div class="donut-wrap">
            <div class="donut-svg-box">
              ${renderDonutSVG(lessFrequentClients, lessFrequentTotal)}
              <div class="donut-center">
                <div class="fw-700 tabular" id="donut-center-val" style="font-size:20px;">${lessFrequentTotal}</div>
                <div class="text-xs text-muted" id="donut-center-lbl">Órdenes</div>
              </div>
            </div>
            <div class="donut-legend-list">
              ${lessFrequentClients.map((seg, idx) => `
                <div class="donut-legend-row" data-seg-idx="${idx}">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                    <span class="client-dot" style="background:${seg.color};"></span>
                    <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(seg.label)}</span>
                  </div>
                  <span class="fw-600 tabular">${seg.pct}%</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Agenda Operativa</h3>
          <div class="filter-bar" style="margin-bottom:0;">
            <select class="select" id="dash-filter-status">
              <option value="Todas" ${filterStatus === 'Todas' ? 'selected' : ''}>Estado: Todos</option>
              <option value="Programada" ${filterStatus === 'Programada' ? 'selected' : ''}>Programada</option>
              <option value="En camino" ${filterStatus === 'En camino' ? 'selected' : ''}>En camino</option>
              <option value="En sitio" ${filterStatus === 'En sitio' ? 'selected' : ''}>En sitio</option>
              <option value="Completada" ${filterStatus === 'Completada' ? 'selected' : ''}>Completada</option>
            </select>
            <select class="select" id="dash-filter-tech">
              <option value="Todos" ${filterTech === 'Todos' ? 'selected' : ''}>Técnico: Todos</option>
              ${tenant.technicians.filter((t) => t.status === 'Activo').map((t) => `<option value="${t.id}" ${filterTech === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
            </select>
            <select class="select" id="dash-filter-client">
              <option value="Todos" ${filterClient === 'Todos' ? 'selected' : ''}>Cliente: Todos</option>
              ${tenant.clients.map((c) => `<option value="${c.id}" ${filterClient === c.id ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Cliente / Sucursal</th>
                <th>Folio y Fecha</th>
                <th>Técnico</th>
                <th>Avance</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${filteredAgenda.length === 0 ? '<tr><td colspan="6" class="text-muted">Sin visitas para este filtro.</td></tr>' : filteredAgenda.map((wo) => {
                const cli = tenant.clients.find((c) => c.id === wo.clientId);
                const br = cli?.branches.find((b) => b.id === wo.branchId);
                const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
                const prog = statusProgress(wo.status);
                const overlap = hasScheduleOverlap(tenant.workOrders, wo.technicianId, wo.scheduledAt, wo.id);
                const alertInfo = getWorkOrderActivityAlert(wo);
                const inTime = wo.checkIn?.at ? formatTimeShort(wo.checkIn.at, region.locale) : '';
                const outTime = wo.checkOut?.at ? formatTimeShort(wo.checkOut.at, region.locale) : '';
                const inGpsUrl = buildGpsMapUrl(wo.checkIn?.gps);
                const outGpsUrl = buildGpsMapUrl(wo.checkOut?.gps);
                const waMsg = alertInfo
                  ? `Hola ${tech?.name || ''}, notamos "${alertInfo.label}" en la orden ${wo.folio} (${cli?.businessName || ''}). ¿Cuál es tu estatus actual?`
                  : `Hola ${tech?.name || ''}, ¿cómo vas con la orden ${wo.folio} (${cli?.businessName || ''})? No vemos actualizado tu avance en Plaggo MIP.`;
                return `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:8px;">
                        <span class="client-dot" style="background:${clientColorMap[wo.clientId] || '#3b154c'};"></span>
                        <div>
                          <div class="fw-600">${escapeHtml(cli?.businessName || '—')}</div>
                          <div class="text-xs text-muted">${escapeHtml(br?.name || '')} &bull; ${escapeHtml(wo.serviceType)}</div>
                          ${renderClientConfirmBadge(wo)}
                          ${wo.status !== 'Completada' && wo.status !== 'Cancelada'
                            ? `<div style="margin-top:4px;"><button type="button" class="btn btn-sm btn-whatsapp" style="min-height:24px;padding:2px 8px;font-size:11px;" data-wa-client-wo="${wo.id}" title="Enviar recordatorio 24 h o 2 h por WhatsApp al cliente">${icon('message-circle', 12)} Recordar WA</button></div>`
                            : ''}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="mono fw-600">${escapeHtml(wo.folio)}</div>
                      <div class="text-xs text-muted">${formatDateTime(wo.scheduledAt, region.locale)}</div>
                      ${overlap ? `<span class="badge badge-danger" style="margin-top:3px;">Empalme con ${escapeHtml(overlap.folio)}</span>` : ''}
                    </td>
                    <td class="text-sm">
                      <div>${escapeHtml(tech?.name || 'Sin asignar')}</div>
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
                    <td style="min-width:120px;">
                      <div class="progress-track"><div class="progress-fill" style="width:${prog.pct}%;background:${prog.color};"></div></div>
                    </td>
                    <td><span class="badge ${statusBadgeClass(wo.status)}">${escapeHtml(wo.status)}</span></td>
                    <td style="text-align:right;">
                      ${wo.status !== 'Completada' && wo.status !== 'Cancelada'
                        ? `<button class="btn btn-sm btn-primary" data-open-report="${wo.id}">Llenar Reporte</button>`
                        : `<button class="btn btn-sm" data-open-wo="${wo.id}">Ver OT</button>`}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <div>
            <h3 class="card-title" style="margin:0;">Buzón Global de Solicitudes y Reportes de Clientes (${allRequests.length})</h3>
            <div class="text-xs text-muted">Todos los avisos de plaga, visitas y peticiones enviadas desde el Portal de Clientes en un solo lugar.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${['Abiertas', 'Nuevas', 'Urgentes', 'Todas', 'Resueltas'].map((f) => `
              <button type="button" class="btn btn-sm ${requestFilter === f ? 'btn-primary' : ''}" data-req-filter="${f}">${f}</button>
            `).join('')}
          </div>
        </div>
        ${filteredRequests.length === 0 ? `
          <p class="text-sm text-muted" style="margin-bottom:0;">No hay solicitudes en el filtro "${escapeHtml(requestFilter)}".</p>
        ` : `
          <div style="display:flex;flex-direction:column;gap:10px;">
            ${filteredRequests.slice(0, 25).map((req) => {
              const cli = tenant.clients.find((c) => c.id === req.client_id);
              const st = REQUEST_STATUS_META[req.status] || REQUEST_STATUS_META.nuevo;
              return `
                <div class="card" style="padding:12px;background:var(--surface-alt);">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span class="mono fw-700 text-xs">${escapeHtml(req.folio || 'SOL')}</span>
                      <span class="fw-700 text-sm">${escapeHtml(cli?.businessName || 'Cliente')}</span>
                      <span class="badge ${req.urgency === 'urgente' ? 'badge-danger' : 'badge-primary'}">${req.urgency === 'urgente' ? 'Urgente' : 'Normal'}</span>
                      <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
                      <span class="badge">${escapeHtml(REQUEST_TYPE_LABELS[req.request_type] || 'Petición')}</span>
                      ${req.branch_name ? `<span class="text-xs text-muted">· ${escapeHtml(req.branch_name)}</span>` : ''}
                    </div>
                    <span class="text-xs text-muted">${req.created_at ? escapeHtml(formatDateTime(req.created_at, region.locale)) : ''}</span>
                  </div>
                  <div class="text-sm" style="white-space:pre-line;margin-bottom:8px;">${escapeHtml(req.message || '')}</div>
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <input class="input" style="flex:1;min-width:200px;" data-dash-req-note="${escapeHtml(req.id)}" value="${escapeHtml(req.provider_notes || '')}" placeholder="Respuesta o nota para el cliente...">
                    <button type="button" class="btn btn-sm" data-dash-req-save="${escapeHtml(req.id)}" data-dash-req-status="en_atencion">En atención</button>
                    <button type="button" class="btn btn-sm btn-primary" data-dash-req-save="${escapeHtml(req.id)}" data-dash-req-status="resuelto">Resuelto</button>
                    <button type="button" class="btn btn-sm" data-create-wo-client="${escapeHtml(req.client_id)}">Crear OT</button>
                    <button type="button" class="btn btn-sm" data-open-client-reqs="${escapeHtml(req.client_id)}">Ver cliente</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Seguimiento de Clientes Recurrentes</h3>
            <button class="btn btn-sm" data-nav="clients">Ver clientes</button>
          </div>
          ${upcomingClients.length === 0 ? '<p class="text-muted text-sm">Sin visitas próximas en 7 días.</p>' : upcomingClients.map((c) => {
            const diff = daysBetween(today, c.nextServiceDate);
            return `
              <div class="alert alert-info">
                <div>
                  <div class="fw-600">${escapeHtml(c.businessName)}</div>
                  <div class="text-xs text-secondary">Frecuencia: ${escapeHtml(c.frequency)} &bull; Próxima: ${formatDate(c.nextServiceDate, region.locale)} (${diff < 0 ? `Atrasada ${Math.abs(diff)}d` : `En ${diff}d`})</div>
                </div>
                <button class="btn btn-sm btn-primary" data-create-wo-client="${c.id}">Programar OT</button>
              </div>
            `;
          }).join('')}
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Inventario y Cobranza (${escapeHtml(region.currencyCode)})</h3>
            <button class="btn btn-sm" data-nav="inventory">Ver inventario</button>
          </div>
          ${lowStockItems.map((i) => `
            <div class="alert alert-danger">
              <div>
                <div class="fw-600">Stock bajo: ${escapeHtml(i.name)}</div>
                <div class="text-xs text-secondary">Stock: <strong>${i.stock} ${escapeHtml(i.unit)}</strong> (Mín: ${i.minStock} ${escapeHtml(i.unit)})</div>
              </div>
              <span class="badge badge-danger">Reabastecer</span>
            </div>
          `).join('')}
          ${expiringItems.map((i) => `
            <div class="alert alert-warn">
              <div>
                <div class="fw-600">Próximo a caducar: ${escapeHtml(i.name)}</div>
                <div class="text-xs text-secondary">Lote ${escapeHtml(i.lot)} &bull; Caduca: ${formatDate(i.expiryDate, region.locale)}</div>
              </div>
              <span class="badge badge-warn">Caduca pronto</span>
            </div>
          `).join('')}
          ${overdueInvoices.map((inv) => {
            const cli = tenant.clients.find((c) => c.id === inv.clientId);
            return `
              <div class="alert alert-danger">
                <div>
                  <div class="fw-600">Cobranza vencida: ${escapeHtml(cli?.businessName || 'Cliente')}</div>
                  <div class="text-xs text-secondary">Factura ${escapeHtml(inv.folioFiscal)} &bull; ${formatMoney(inv.total, region)}</div>
                </div>
                <button class="btn btn-sm" data-nav="billing">Cobranza</button>
              </div>
            `;
          }).join('')}
          ${lowStockItems.length + expiringItems.length + overdueInvoices.length === 0 ? '<p class="text-muted text-sm">Sin alertas pendientes.</p>' : ''}
        </div>
      </div>
    `}
  `;

  container.querySelectorAll('[data-dash-tab]').forEach((btn) => {
    btn.addEventListener('click', () => { activeDashTab = btn.dataset.dashTab; renderDashboard(container, { navigate }); });
  });
  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });
  container.querySelector('#dash-filter-status')?.addEventListener('change', (e) => { filterStatus = e.target.value; renderDashboard(container, { navigate }); });
  container.querySelector('#dash-filter-tech')?.addEventListener('change', (e) => { filterTech = e.target.value; renderDashboard(container, { navigate }); });
  container.querySelector('#dash-filter-client')?.addEventListener('change', (e) => { filterClient = e.target.value; renderDashboard(container, { navigate }); });
  container.querySelectorAll('[data-open-report]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('fieldReport', { workOrderId: btn.dataset.openReport }));
  });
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
  container.querySelectorAll('[data-open-wo]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('workOrders', { highlightId: btn.dataset.openWo }));
  });
  container.querySelectorAll('[data-create-wo-client]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('workOrders', { prefillClientId: btn.dataset.createWoClient }));
  });
  container.querySelectorAll('[data-req-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      requestFilter = btn.dataset.reqFilter;
      renderDashboard(container, { navigate });
    });
  });
  container.querySelectorAll('[data-open-client-reqs]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('clients', { clientId: btn.dataset.openClientReqs, detailTab: 'requests' }));
  });
  container.querySelectorAll('[data-dash-req-save]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const reqId = btn.dataset.dashReqSave;
      const nextStatus = btn.dataset.dashReqStatus || 'en_atencion';
      const noteInp = container.querySelector(`[data-dash-req-note="${reqId}"]`);
      const providerNotes = String(noteInp?.value || '').trim();
      btn.disabled = true;

      if (isCloud) {
        const res = await updateTenantClientRequest({ requestId: reqId, status: nextStatus, providerNotes });
        if (!res?.ok) {
          btn.disabled = false;
          showToast(res?.error || 'No se pudo actualizar la solicitud.', 'danger');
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
      renderDashboard(container, { navigate });
    });
  });

  // Conteo animado KPI
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion) {
    container.querySelectorAll('.kpi-banner-value[data-count]').forEach((el) => {
      const target = Number(el.dataset.count || 0);
      if (!Number.isFinite(target) || target <= 0) return;
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 360);
        el.textContent = String(Math.round(target * (1 - Math.pow(1 - t, 3))));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  // Hover interactivo Donut SVG
  const arcs = container.querySelectorAll('.donut-arc');
  const legendRows = container.querySelectorAll('.donut-legend-row[data-seg-idx]');
  const centerVal = container.querySelector('#donut-center-val');
  const centerLbl = container.querySelector('#donut-center-lbl');

  function highlightSegment(idx) {
    const seg = lessFrequentClients[idx];
    arcs.forEach((a) => {
      const match = Number(a.dataset.segIdx) === idx;
      a.classList.toggle('active', match);
      a.classList.toggle('dim', !match);
    });
    legendRows.forEach((r) => r.classList.toggle('active', Number(r.dataset.segIdx) === idx));
    if (seg && centerVal && centerLbl) {
      centerVal.textContent = String(seg.value);
      centerLbl.textContent = `${seg.pct}%`;
    }
  }

  function clearSegment() {
    arcs.forEach((a) => a.classList.remove('active', 'dim'));
    legendRows.forEach((r) => r.classList.remove('active'));
    if (centerVal && centerLbl) {
      centerVal.textContent = String(lessFrequentTotal);
      centerLbl.textContent = 'Órdenes';
    }
  }

  arcs.forEach((a) => {
    a.addEventListener('mouseenter', () => highlightSegment(Number(a.dataset.segIdx)));
    a.addEventListener('mouseleave', clearSegment);
  });
  legendRows.forEach((r) => {
    r.addEventListener('mouseenter', () => highlightSegment(Number(r.dataset.segIdx)));
    r.addEventListener('mouseleave', clearSegment);
  });
}
