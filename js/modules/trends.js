import { openDocumentPreviewModal } from '../components/documentExporter.js';
import { showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { INTERNATIONAL_STANDARDS } from '../regions.js';
import { PEST_TYPES } from '../seedData.js';
import { store } from '../store.js';
import { escapeHtml, formatDate, generateDemoFindingPhoto, generateId, todayISO, addDaysISO } from '../utils.js';

let filterClientId = 'Todos';
let filterBranchId = 'Todas';
let filterPest = 'Todas';
let filterStandard = 'Todas';
let filterFrom = '';
let filterTo = '';

const PEST_GROUPS = [
  {
    id: 'rodents',
    title: '1. Roedores (Ratón / Rata)',
    subtitle: 'Capturas físicas y niveles de consumo en estaciones de cebado',
    color: '#854d0e',
    warnAt: 2,
    critAt: 4
  },
  {
    id: 'crawling',
    title: '2. Insectos Rastreros',
    subtitle: 'Cucarachas, hormigas, termitas, chinches y arácnidos',
    color: '#ea580c',
    warnAt: 2,
    critAt: 4
  },
  {
    id: 'flying',
    title: '3. Insectos Voladores',
    subtitle: 'Moscas, mosquitos, polillas y monitoreo en lámparas UV',
    color: '#0284c7',
    warnAt: 3,
    critAt: 6
  },
  {
    id: 'birds_other',
    title: '4. Aves y Otras Plagas',
    subtitle: 'Palomas, aves y especies incidentales',
    color: '#16a34a',
    warnAt: 2,
    critAt: 4
  }
];

function classifyStationGroup(st) {
  const txt = `${st.pestType || ''} ${st.code || ''} ${st.notes || ''} ${st.status || ''}`.toLowerCase();
  if (/uv|mosca|mosquito|volador|polilla|palomilla|avispa|zancudo/.test(txt)) return 'flying';
  if (/ave|paloma|p[aá]jaro|murci[eé]lago/.test(txt)) return 'birds_other';
  if (/cucaracha|hormiga|rastrer|chinche|pulga|termita|alacr[aá]n|ara[nñ]a|lepisma/.test(txt)) return 'crawling';
  if (/roedor|rat[ao]?|ceb|consumo/.test(txt)) return 'rodents';
  return 'birds_other';
}

function readingActivityScore(st) {
  const caps = Number(st.captures || 0);
  if (caps > 0) return caps;
  const s = String(st.status || '').toLowerCase();
  if (/actividad mayor|consumo total|consumo alto/.test(s)) return 4;
  if (/actividad moderada|mitad/.test(s)) return 2;
  if (/actividad menor|poco consumo|consumo bajo|da[nñ]ada/.test(s)) return 1;
  return 0;
}

function calcTrendStatus(points) {
  if (points.length < 2) return { label: 'Sin comparativo previo', badge: 'badge-info' };
  const prev = points[points.length - 2].value;
  const curr = points[points.length - 1].value;
  if (prev === 0 && curr === 0) return { label: '0% (Bajo control)', badge: 'badge-ok' };
  if (prev === 0 && curr > 0) return { label: '+100% (Aumento)', badge: 'badge-danger' };
  const pct = Math.round(((curr - prev) / prev) * 100);
  if (pct > 0) return { label: `+${pct}% vs previa`, badge: 'badge-danger' };
  if (pct < 0) return { label: `${pct}% vs previa`, badge: 'badge-ok' };
  return { label: '0% sin cambios', badge: 'badge-info' };
}

function renderThresholdLineChartSVG(points, { lineColor = '#2c1338', warnAt = 2, critAt = 4, height = 185 } = {}) {
  const w = 540;
  const h = height;
  const padL = 34;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxVal = Math.max(critAt + 1, ...points.map((p) => p.value));
  const yFor = (val) => padT + plotH - (val / maxVal) * plotH;
  const xFor = (idx) => (points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW);

  const yWarn = yFor(warnAt);
  const yCrit = yFor(critAt);

  const polyline = points.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.value).toFixed(1)}`).join(' ');
  const dots = points.map((p, i) => {
    const cx = xFor(i).toFixed(1);
    const cy = yFor(p.value).toFixed(1);
    const color = p.value >= critAt ? '#e11d48' : p.value >= warnAt ? '#d97706' : '#16a34a';
    return `
      <circle cx="${cx}" cy="${cy}" r="5" fill="${color}" stroke="#ffffff" stroke-width="2">
        <title>${escapeHtml(p.label)}: ${p.value} registro(s)</title>
      </circle>
      <text x="${cx}" y="${h - 8}" text-anchor="middle" font-size="9.5" fill="#5c5366">${escapeHtml(p.shortDate)}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="${height}" role="img" aria-label="Gráfica de tendencia con umbrales semáforo">
      <line x1="${padL}" y1="${yCrit}" x2="${w - padR}" y2="${yCrit}" stroke="#e11d48" stroke-width="1.2" stroke-dasharray="5 4"/>
      <text x="${w - padR}" y="${yCrit - 4}" text-anchor="end" font-size="9.5" font-weight="600" fill="#e11d48">Crítico (&ge;${critAt})</text>

      <line x1="${padL}" y1="${yWarn}" x2="${w - padR}" y2="${yWarn}" stroke="#d97706" stroke-width="1.2" stroke-dasharray="5 4"/>
      <text x="${w - padR}" y="${yWarn - 4}" text-anchor="end" font-size="9.5" font-weight="600" fill="#b45309">Alerta (&ge;${warnAt})</text>

      <line x1="${padL}" y1="${yFor(0)}" x2="${w - padR}" y2="${yFor(0)}" stroke="#e8e8ee" stroke-width="1"/>
      <text x="${padL - 8}" y="${yFor(0) + 3}" text-anchor="end" font-size="9.5" fill="#8c8496">0</text>
      <text x="${padL - 8}" y="${yWarn + 3}" text-anchor="end" font-size="9.5" fill="#8c8496">${warnAt}</text>
      <text x="${padL - 8}" y="${yCrit + 3}" text-anchor="end" font-size="9.5" fill="#8c8496">${critAt}</text>

      ${points.length > 1 ? `<polyline fill="none" stroke="${lineColor}" stroke-width="2.4" stroke-linejoin="round" points="${polyline}"/>` : ''}
      ${dots}
    </svg>
  `;
}

export function renderTrends(container, { navigate }) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  const selectedClient = filterClientId !== 'Todos' ? tenant.clients.find((c) => c.id === filterClientId) : null;
  const allStandards = Array.from(new Set([...region.defaultLocalStandards, ...INTERNATIONAL_STANDARDS]));

  const reports = tenant.serviceReports
    .filter((r) => (filterClientId === 'Todos' ? true : r.clientId === filterClientId))
    .filter((r) => (filterBranchId === 'Todas' ? true : r.branchId === filterBranchId))
    .filter((r) => (!filterFrom ? true : r.date >= filterFrom))
    .filter((r) => (!filterTo ? true : r.date <= filterTo))
    .filter((r) => {
      if (filterStandard === 'Todas') return true;
      const cli = tenant.clients.find((c) => c.id === r.clientId);
      const stds = [...(cli?.localStandards || []), ...(cli?.internationalStandards || [])];
      return stds.includes(filterStandard);
    })
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const buildPointsFor = (predicate) => reports.map((r) => {
    const readings = (r.stationReadings || []).filter(predicate);
    const value = readings.reduce((s, st) => s + readingActivityScore(st), 0);
    return {
      folio: r.folio,
      date: r.date,
      shortDate: formatDate(r.date, region.locale),
      label: `${r.folio} (${formatDate(r.date, region.locale)})`,
      value,
      totalStations: readings.length
    };
  });

  const allPoints = buildPointsFor((st) => (filterPest === 'Todas' ? true : st.pestType === filterPest));
  const totalActivity = allPoints.reduce((s, p) => s + p.value, 0);
  const totalReadings = reports.reduce((s, r) => s + (r.stationReadings || []).length, 0);
  const overallTrend = calcTrendStatus(allPoints);

  const groupCards = PEST_GROUPS.map((grp) => {
    const pts = buildPointsFor((st) => classifyStationGroup(st) === grp.id);
    const total = pts.reduce((s, p) => s + p.value, 0);
    const trend = calcTrendStatus(pts);
    return { ...grp, pts, total, trend };
  });

  // Bitácora unificada de Acciones Correctivas: fotos de hallazgos + fallas sanitarias/estructurales
  const findings = [];
  for (const r of reports) {
    const cli = tenant.clients.find((c) => c.id === r.clientId);
    for (const p of r.photos || []) {
      findings.push({
        type: 'photo',
        reportId: r.id,
        itemId: p.id,
        reportFolio: r.folio,
        date: r.date,
        clientName: cli?.businessName || '',
        caption: p.caption,
        category: p.category,
        actionStatus: p.actionStatus || 'Abierta'
      });
    }
    for (const sf of r.sanitaryFindings || []) {
      findings.push({
        type: 'sanitary',
        reportId: r.id,
        itemId: null,
        reportFolio: r.folio,
        date: r.date,
        clientName: cli?.businessName || '',
        caption: `${sf.issue}${sf.area ? ` (${sf.area})` : ''}`,
        category: sf.category || 'Sanitaria',
        actionStatus: sf.priority || 'Preventiva'
      });
    }
  }

  const printableSummaryHTML = `
    <div class="doc-sheet">
      <div class="doc-header">
        <div>
          <h2 style="margin:0;">Reporte de Tendencias MIP por Especie (AIB / BRCGS / ISO 22000 / HACCP)</h2>
          <div class="text-xs text-secondary">${escapeHtml(tenant.company.name)} &bull; ${escapeHtml(region.name)}</div>
        </div>
        <div class="text-xs" style="text-align:right;">
          <div>Filtro Plaga: <strong>${escapeHtml(filterPest)}</strong></div>
          <div>Normativa: <strong>${escapeHtml(filterStandard)}</strong></div>
        </div>
      </div>
      <div class="doc-section">
        <div class="doc-section-title">Gráficas de Tendencia por Grupo Biológico</div>
        ${filterPest === 'Todas' ? `
          <div class="grid-2" style="gap:10px;">
            ${groupCards.map((g) => `
              <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px;">
                <div style="font-size:11px;font-weight:700;color:${g.color};">${escapeHtml(g.title)} (${g.total})</div>
                ${reports.length === 0 ? '<p class="text-xs text-muted">Sin datos.</p>' : renderThresholdLineChartSVG(g.pts, { lineColor: g.color, warnAt: g.warnAt, critAt: g.critAt, height: 145 })}
              </div>
            `).join('')}
          </div>
        ` : (reports.length === 0 ? '<p class="text-muted">Sin datos en el rango seleccionado.</p>' : renderThresholdLineChartSVG(allPoints))}
      </div>
      <div class="doc-section">
        <div class="doc-section-title">Bitácora de Acciones Correctivas (${findings.length})</div>
        <table class="table">
          <thead><tr><th>Fecha</th><th>Cliente</th><th>Hallazgo / Condición</th><th>Categoría</th><th>Estatus / Prioridad</th></tr></thead>
          <tbody>
            ${findings.length === 0 ? '<tr><td colspan="5">Sin hallazgos.</td></tr>' : findings.map((f) => `
              <tr><td>${formatDate(f.date, region.locale)}</td><td>${escapeHtml(f.clientName)}</td><td>${escapeHtml(f.caption)}</td><td>${escapeHtml(f.category)}</td><td>${escapeHtml(f.actionStatus)}</td></tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const hasDemoVisits = tenant.serviceReports.some((r) => r.isTrendDemo);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Tendencias MIP y Cumplimiento Internacional</h2>
        <p class="text-muted text-sm">Gráficas separadas por grupo biológico (Roedores, Rastreros, Voladores, Aves) con umbrales AIB / BRCGS / HACCP / ISO 22000.</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn" id="tr-seed-demo-btn">${icon('plus', 15)} Simular 2 Visitas (Prueba)</button>
        ${hasDemoVisits ? `<button type="button" class="btn btn-danger" id="tr-clear-demo-btn">${icon('trash', 15)} Borrar Prueba</button>` : ''}
        <button type="button" class="btn btn-primary" id="print-trends-btn">${icon('printer', 15)} Exportar Resumen Auditoría</button>
      </div>
    </div>

    <div class="card">
      <div class="filter-bar" style="margin-bottom:0;">
        <select class="select" id="tr-client">
          <option value="Todos">Cliente: Todos</option>
          ${tenant.clients.map((c) => `<option value="${c.id}" ${filterClientId === c.id ? 'selected' : ''}>${escapeHtml(c.businessName)}</option>`).join('')}
        </select>
        ${selectedClient ? `
          <select class="select" id="tr-branch">
            <option value="Todas">Sucursal: Todas</option>
            ${selectedClient.branches.map((b) => `<option value="${b.id}" ${filterBranchId === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`).join('')}
          </select>
        ` : ''}
        <select class="select" id="tr-pest">
          <option value="Todas">Vista: 4 Grupos de Especies</option>
          ${PEST_TYPES.map((p) => `<option value="${p}" ${filterPest === p ? 'selected' : ''}>Detalle: ${p}</option>`).join('')}
        </select>
        <select class="select" id="tr-std">
          <option value="Todas">Normativa: Todas</option>
          ${allStandards.map((s) => `<option value="${escapeHtml(s)}" ${filterStandard === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
        </select>
        <input type="date" class="input" id="tr-from" value="${escapeHtml(filterFrom)}" title="Desde">
        <input type="date" class="input" id="tr-to" value="${escapeHtml(filterTo)}" title="Hasta">
      </div>
    </div>

    <div class="grid-3">
      <div class="kpi-card">
        <div class="kpi-label"><span>Visitas Analizadas</span>${icon('calendar', 15)}</div>
        <div class="kpi-value">${reports.length}</div>
        <div class="kpi-sub">${totalReadings} lecturas de estaciones</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>Índice de Actividad</span>${icon('trending-up', 15)}</div>
        <div class="kpi-value ${totalActivity >= 4 ? 'text-danger' : totalActivity >= 2 ? 'text-warn' : 'text-ok'}">${totalActivity}</div>
        <div class="kpi-sub">Capturas + consumo en estaciones</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><span>Tendencia Global</span>${icon('shield-check', 15)}</div>
        <div style="margin-top:6px;"><span class="badge ${overallTrend.badge}">${escapeHtml(overallTrend.label)}</span></div>
        <div class="kpi-sub">Comparativo vs visita previa</div>
      </div>
    </div>

    ${filterPest === 'Todas' ? `
      <div class="grid-2" style="gap:14px;margin-bottom:14px;">
        ${groupCards.map((g) => `
          <div class="card" style="margin-bottom:0;">
            <div class="card-header" style="margin-bottom:6px;">
              <div>
                <h3 class="card-title" style="color:${g.color};margin:0;">${escapeHtml(g.title)}</h3>
                <div class="text-xs text-muted">${escapeHtml(g.subtitle)}</div>
              </div>
              <div style="text-align:right;">
                <span class="badge ${g.trend.badge}">${escapeHtml(g.trend.label)}</span>
                <div class="text-xs text-muted" style="margin-top:2px;">Total: <strong>${g.total}</strong></div>
              </div>
            </div>
            ${reports.length === 0
              ? '<p class="text-muted text-sm">No hay reportes en este rango.</p>'
              : renderThresholdLineChartSVG(g.pts, { lineColor: g.color, warnAt: g.warnAt, critAt: g.critAt })}
          </div>
        `).join('')}
      </div>
    ` : `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Tendencia Detallada: ${escapeHtml(filterPest)}</h3>
            <div class="text-xs text-muted">Verde (&le;1 bajo control) &bull; Amarillo (&ge;2 alerta) &bull; Rojo (&ge;4 acción crítica)</div>
          </div>
          <span class="badge ${overallTrend.badge}">${escapeHtml(overallTrend.label)}</span>
        </div>
        ${allPoints.length === 0 ? '<p class="text-muted text-sm">No hay reportes en este rango de filtros.</p>' : renderThresholdLineChartSVG(allPoints)}
      </div>
    `}

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Bitácora de Acciones Correctivas y Condiciones Sanitarias (${findings.length})</h3>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Fecha</th><th>Cliente / Reporte</th><th>Hallazgo / Falla</th><th>Categoría</th><th>Estatus / Prioridad</th><th></th></tr></thead>
          <tbody>
            ${findings.length === 0 ? '<tr><td colspan="6" class="text-muted">Sin hallazgos registrados para este filtro.</td></tr>' : findings.map((f) => `
              <tr>
                <td>${formatDate(f.date, region.locale)}</td>
                <td><div class="fw-600">${escapeHtml(f.clientName)}</div><div class="text-xs mono text-muted">${escapeHtml(f.reportFolio)}</div></td>
                <td>${escapeHtml(f.caption)}</td>
                <td><span class="badge">${escapeHtml(f.category)}</span></td>
                <td><span class="badge ${f.actionStatus === 'Cerrada' ? 'badge-ok' : /Urgente|Alta/i.test(f.actionStatus) ? 'badge-danger' : 'badge-warn'}">${escapeHtml(f.actionStatus)}</span></td>
                <td>${f.type === 'photo' ? `<button type="button" class="btn btn-sm" data-toggle-finding="${f.reportId}:${f.itemId}">${f.actionStatus === 'Abierta' ? 'Cerrar' : 'Reabrir'}</button>` : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelector('#tr-client')?.addEventListener('change', (e) => { filterClientId = e.target.value; filterBranchId = 'Todas'; renderTrends(container, { navigate }); });
  container.querySelector('#tr-branch')?.addEventListener('change', (e) => { filterBranchId = e.target.value; renderTrends(container, { navigate }); });
  container.querySelector('#tr-pest')?.addEventListener('change', (e) => { filterPest = e.target.value; renderTrends(container, { navigate }); });
  container.querySelector('#tr-std')?.addEventListener('change', (e) => { filterStandard = e.target.value; renderTrends(container, { navigate }); });
  container.querySelector('#tr-from')?.addEventListener('change', (e) => { filterFrom = e.target.value; renderTrends(container, { navigate }); });
  container.querySelector('#tr-to')?.addEventListener('change', (e) => { filterTo = e.target.value; renderTrends(container, { navigate }); });

  container.querySelector('#tr-seed-demo-btn')?.addEventListener('click', () => {
    const cli = tenant.clients[0];
    const br = cli?.branches?.[0];
    const tech = tenant.technicians.find((t) => t.status === 'Activo') || tenant.technicians[0];
    if (!cli || !br || !tech) {
      showToast('Necesitas al menos 1 cliente, sucursal y técnico activo para simular visitas.', 'warn');
      return;
    }

    const d1 = addDaysISO(todayISO(), -15);
    const d2 = todayISO();

    const makeDemoVisit = (dateIso, readings, sanitaryFindings, photos) => {
      const wo = store.saveWorkOrder({
        clientId: cli.id,
        branchId: br.id,
        scheduledAt: `${dateIso}T09:00`,
        technicianId: tech.id,
        serviceType: 'Control Integral de Plagas (Prueba Tendencias)',
        areas: 'Cocina, almacén y perímetro exterior',
        isTrendDemo: true
      });
      const res = store.completeServiceReport({
        workOrderId: wo.id,
        checkIn: { lat: 19.432608, lng: -99.133209, timestamp: `${dateIso}T09:05:00` },
        checkOut: { lat: 19.432608, lng: -99.133209, timestamp: `${dateIso}T10:20:00` },
        infestationFound: 'Medio',
        pestTargets: ['Cucarachas', 'Roedores', 'Moscas'],
        areasTreated: 'Cocina, almacén y perímetro exterior',
        sanitaryFindings,
        stationReadings: readings,
        photos,
        chemicalApplications: [],
        reentryHours: 2,
        recommendations: 'Visita de prueba para validación de gráficas de tendencias.',
        techSignature: tech.signatureDataUrl || '',
        clientSignature: '',
        clientSignerName: cli.contactName || 'Encargado Demo',
        clientSignerRole: 'Gerente de Planta'
      });
      res.report.date = dateIso;
      res.report.isTrendDemo = true;
      store.persist();
    };

    makeDemoVisit(
      d1,
      [
        { stationId: 'd1-ceb', code: 'CEB-01', area: 'Perímetro exterior', status: 'Captura', captures: 3, pestType: 'Roedor', notes: 'Actividad inicial' },
        { stationId: 'd1-tc', code: 'TC-01', area: 'Cocina', status: 'Captura', captures: 4, pestType: 'Cucaracha', notes: 'Trampa goma cocina' },
        { stationId: 'd1-uv', code: 'UV-01', area: 'Almacén', status: 'Captura', captures: 5, pestType: 'Mosca', notes: 'Lámpara UV acceso' },
        { stationId: 'd1-ave', code: 'AVE-01', area: 'Andén', status: 'Captura', captures: 2, pestType: 'Ave', notes: 'Avistamiento en andén' }
      ],
      [
        { categoryId: 'water', category: 'Agua y Humedad', issue: 'Agua encharcada', area: 'Patio', priority: 'Media' },
        { categoryId: 'structure', category: 'Estructuras', issue: 'Grietas en muros', area: 'Almacén', priority: 'Urgente / Crítica' }
      ],
      [
        { id: generateId('ph'), dataUrl: generateDemoFindingPhoto('Grieta en puerta de almacén', 'Almacén'), caption: 'Grieta en puerta de almacén', category: 'Estructural', priority: 'Alta', actionStatus: 'Abierta' }
      ]
    );

    makeDemoVisit(
      d2,
      [
        { stationId: 'd2-ceb', code: 'CEB-01', area: 'Perímetro exterior', status: 'Actividad menor (poco consumo de cebos)', captures: 1, pestType: 'Roedor', notes: 'Disminución tras cebado' },
        { stationId: 'd2-tc', code: 'TC-01', area: 'Cocina', status: 'Captura', captures: 1, pestType: 'Cucaracha', notes: 'Bajo control' },
        { stationId: 'd2-uv', code: 'UV-01', area: 'Almacén', status: 'Captura', captures: 2, pestType: 'Mosca', notes: 'Reducción en UV' },
        { stationId: 'd2-ave', code: 'AVE-01', area: 'Andén', status: 'Sin actividad (sin consumo de cebos)', captures: 0, pestType: 'Ave', notes: 'Sin actividad' }
      ],
      [],
      []
    );

    showToast(`2 visitas de prueba creadas para ${cli.businessName}.`, 'ok', 4500);
    renderTrends(container, { navigate });
  });

  container.querySelector('#tr-clear-demo-btn')?.addEventListener('click', () => {
    const active = store.getActiveTenant();
    const demoReps = active.serviceReports.filter((r) => r.isTrendDemo);
    const demoWoIds = new Set(active.workOrders.filter((w) => w.isTrendDemo).map((w) => w.id));
    for (const r of demoReps) store.deleteServiceReport(r.id);
    for (const woId of demoWoIds) store.deleteWorkOrder(woId);
    active.invoices = active.invoices.filter((inv) => !demoWoIds.has(inv.workOrderId));
    store.persist();
    showToast('Visitas de prueba eliminadas. Tus datos reales están intactos.', 'info');
    renderTrends(container, { navigate });
  });

  container.querySelector('#print-trends-btn')?.addEventListener('click', () => {
    openDocumentPreviewModal({
      title: `Resumen de Tendencias — ${selectedClient?.businessName || 'Todos los clientes'}`,
      fileName: `Tendencias-MIP-${selectedClient?.taxId || 'Auditoria'}`,
      category: 'Tendencias',
      clientId: selectedClient?.id || null,
      clientName: selectedClient?.businessName || 'General',
      htmlContent: printableSummaryHTML
    });
  });

  container.querySelectorAll('[data-toggle-finding]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [repId, phId] = btn.dataset.toggleFinding.split(':');
      store.toggleCorrectiveActionStatus(repId, phId);
      showToast('Estatus de acción correctiva actualizado.', 'ok');
      renderTrends(container, { navigate });
    });
  });
}
