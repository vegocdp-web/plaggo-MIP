import { icon } from '../icons.js';
import { renderQRCodeSVG } from '../qr.js';
import { store } from '../store.js';
import { compressImageFile, escapeHtml, formatDate, generateId, renderCompanyContactLine, renderCompanyDocLogo, sanitizeImageSrc } from '../utils.js';
import { openDocumentPreviewModal } from './documentExporter.js';
import { showToast } from './modal.js';

export const DEVICE_TYPES = {
  cebadero: {
    key: 'cebadero',
    prefix: 'EC',
    label: 'Estación cebadera (Roedores)',
    shortLabel: 'Cebadero',
    color: '#1d4ed8',
    fillSoft: '#dbeafe',
    defaultArea: 'Perímetro exterior'
  },
  trampa: {
    key: 'trampa',
    prefix: 'TC',
    label: 'Trampa de captura (Roedores)',
    shortLabel: 'Trampa Captura',
    color: '#15803d',
    fillSoft: '#dcfce7',
    defaultArea: 'Perímetro interior'
  },
  uv: {
    key: 'uv',
    prefix: 'UV',
    label: 'Lámpara UV (Voladores)',
    shortLabel: 'Lámpara UV',
    color: '#7c3aed',
    fillSoft: '#f3e8ff',
    defaultArea: 'Área de producción'
  }
};

export const SITE_PRESETS = [
  { label: 'Perímetro exterior', zoneScope: 'Exterior' },
  { label: 'Perímetro interior', zoneScope: 'Interior' },
  { label: 'Área de producción', zoneScope: 'Interior' },
  { label: 'Pasillo', zoneScope: 'Interior' },
  { label: 'Patio', zoneScope: 'Exterior' },
  { label: 'Estacionamiento', zoneScope: 'Exterior' },
  { label: 'Caseta de vigilancia', zoneScope: 'Exterior' },
  { label: 'Cocina', zoneScope: 'Interior' },
  { label: 'Área de comensales', zoneScope: 'Interior' },
  { label: 'Terraza', zoneScope: 'Exterior' },
  { label: 'Panadería', zoneScope: 'Interior' },
  { label: 'Tortillería', zoneScope: 'Interior' },
  { label: 'Verduras', zoneScope: 'Interior' }
];

const SITE_PRESET_MAP = new Map(SITE_PRESETS.map((s) => [s.label, s.zoneScope]));

export function inferZoneScopeForSite(siteLabel = '') {
  if (SITE_PRESET_MAP.has(siteLabel)) return SITE_PRESET_MAP.get(siteLabel);
  const low = String(siteLabel).toLowerCase();
  if (low.includes('exterior') || low.includes('patio') || low.includes('estacionamiento') || low.includes('caseta') || low.includes('terraza')) {
    return 'Exterior';
  }
  return 'Interior';
}

export const ROOM_TONES = {
  dining: { label: 'Comensales / Salón', fill: '#eff6ff', stroke: '#60a5fa', text: '#1e3a8a', dashed: false },
  kitchen: { label: 'Cocina / Producción', fill: '#fef3c7', stroke: '#d97706', text: '#78350f', dashed: false },
  storage: { label: 'Almacén / Bodega', fill: '#ecfdf5', stroke: '#10b981', text: '#065f46', dashed: false },
  hall: { label: 'Pasillo / Acceso', fill: '#f1f5f9', stroke: '#64748b', text: '#334155', dashed: false },
  bath: { label: 'Baños / Vestidores', fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e', dashed: false },
  office: { label: 'Barra / Oficina', fill: '#f3e8ff', stroke: '#9333ea', text: '#581c87', dashed: false },
  exterior: { label: 'Patio / Exterior', fill: '#f8fafc', stroke: '#475569', text: '#334155', dashed: true }
};

export const CROQUIS_TEMPLATES = {
  restaurante: {
    name: 'Restaurante',
    rooms: [
      { label: 'Patio / Residuos', x: 3, y: 12, w: 14, h: 74, tone: 'exterior' },
      { label: 'Área de Comensales', x: 18, y: 12, w: 34, h: 52, tone: 'dining' },
      { label: 'Barra y Recepción', x: 18, y: 64, w: 34, h: 22, tone: 'office' },
      { label: 'Pasillo', x: 52, y: 12, w: 9, h: 74, tone: 'hall' },
      { label: 'Cocina', x: 61, y: 12, w: 35, h: 40, tone: 'kitchen' },
      { label: 'Almacén', x: 61, y: 52, w: 22, h: 34, tone: 'storage' },
      { label: 'Baños', x: 83, y: 52, w: 13, h: 34, tone: 'bath' }
    ],
    doors: [
      { x: 35, y: 86, orientation: 'h', label: 'Entrada' },
      { x: 52, y: 36, orientation: 'v', label: '' },
      { x: 61, y: 32, orientation: 'v', label: '' },
      { x: 61, y: 68, orientation: 'v', label: '' },
      { x: 89, y: 52, orientation: 'h', label: '' },
      { x: 17, y: 26, orientation: 'v', label: 'Servicio' }
    ],
    walls: [],
    zones: []
  },
  planta: {
    name: 'Planta de Alimentos',
    rooms: [
      { label: 'Andén de Carga', x: 5, y: 18, w: 18, h: 68, tone: 'exterior' },
      { label: 'Almacén MP', x: 23, y: 18, w: 22, h: 42, tone: 'storage' },
      { label: 'Oficinas / Vest.', x: 23, y: 60, w: 22, h: 26, tone: 'office' },
      { label: 'Pasillo Sanitario', x: 45, y: 18, w: 9, h: 68, tone: 'hall' },
      { label: 'Producción', x: 54, y: 18, w: 26, h: 68, tone: 'kitchen' },
      { label: 'Empaque y PT', x: 80, y: 18, w: 15, h: 68, tone: 'dining' }
    ],
    doors: [
      { x: 5, y: 40, orientation: 'v', label: 'Cortina 1' },
      { x: 5, y: 68, orientation: 'v', label: 'Cortina 2' },
      { x: 23, y: 38, orientation: 'v', label: '' },
      { x: 45, y: 46, orientation: 'v', label: '' },
      { x: 54, y: 46, orientation: 'v', label: '' },
      { x: 80, y: 46, orientation: 'v', label: '' }
    ],
    walls: [],
    zones: [{ label: 'Perímetro Externo Norte', x: 50, y: 8 }]
  },
  bodega: {
    name: 'Bodega / Almacén',
    rooms: [
      { label: 'Cortinas de Carga', x: 6, y: 14, w: 16, h: 72, tone: 'exterior' },
      { label: 'Zona Racks A', x: 22, y: 14, w: 50, h: 26, tone: 'storage' },
      { label: 'Pasillo Central', x: 22, y: 40, w: 50, h: 18, tone: 'hall' },
      { label: 'Zona Racks B', x: 22, y: 58, w: 50, h: 28, tone: 'storage' },
      { label: 'Oficina / Control', x: 72, y: 14, w: 22, h: 44, tone: 'office' },
      { label: 'Baños', x: 72, y: 58, w: 22, h: 28, tone: 'bath' }
    ],
    doors: [
      { x: 6, y: 34, orientation: 'v', label: 'Cortina A' },
      { x: 6, y: 64, orientation: 'v', label: 'Cortina B' },
      { x: 22, y: 49, orientation: 'v', label: '' },
      { x: 72, y: 49, orientation: 'v', label: '' }
    ],
    walls: [],
    zones: []
  },
  blanco: {
    name: 'En blanco',
    rooms: [],
    doors: [],
    walls: [],
    zones: []
  }
};

function guessRoomTone(label = '') {
  const s = String(label).toLowerCase();
  if (s.includes('cocina') || s.includes('producc') || s.includes('horno') || s.includes('caliente')) return 'kitchen';
  if (s.includes('almac') || s.includes('bodeg') || s.includes('rack') || s.includes('seco') || s.includes('cámara') || s.includes('camara')) return 'storage';
  if (s.includes('pasillo') || s.includes('corredor') || s.includes('acceso')) return 'hall';
  if (s.includes('baño') || s.includes('bano') || s.includes('sanitar') || s.includes('vestidor')) return 'bath';
  if (s.includes('patio') || s.includes('basura') || s.includes('residuo') || s.includes('exterior') || s.includes('andén') || s.includes('anden') || s.includes('perímetro')) return 'exterior';
  if (s.includes('barra') || s.includes('oficina') || s.includes('recep') || s.includes('caja')) return 'office';
  return 'dining';
}

export function classifyDeviceType(typeStr = '') {
  const s = String(typeStr).toLowerCase();
  if (s.includes('uv') || s.includes('luz') || s.includes('volador')) return DEVICE_TYPES.uv;
  if (s.includes('captura') || s.includes('goma') || s.includes('mecán') || s.includes('mecan') || s.includes('trampa')) return DEVICE_TYPES.trampa;
  return DEVICE_TYPES.cebadero;
}

export function suggestNextCode(stations = [], deviceKey = 'cebadero') {
  const cfg = DEVICE_TYPES[deviceKey] || DEVICE_TYPES.cebadero;
  const pattern = new RegExp(`^${cfg.prefix}-(\\d+)$`, 'i');
  let max = 0;
  for (const st of stations) {
    const m = String(st.code || '').match(pattern);
    if (m) {
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return `${cfg.prefix}-${String(max + 1).padStart(2, '0')}`;
}

export function detectLocationAt(croquis, x, y, fallbackArea = '') {
  const rooms = croquis?.rooms || [];
  if (rooms.length === 0) {
    return {
      zoneScope: String(fallbackArea).toLowerCase().includes('ext') ? 'Exterior' : 'Interior',
      area: fallbackArea || 'Área general'
    };
  }
  const hits = rooms
    .filter((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
    .sort((a, b) => (a.w * a.h) - (b.w * b.h));

  if (hits.length > 0) {
    const rm = hits[0];
    return {
      zoneScope: rm.tone === 'exterior' ? 'Exterior' : 'Interior',
      area: rm.label
    };
  }
  return {
    zoneScope: 'Exterior',
    area: 'Perímetro exterior'
  };
}

function guessDoorOrientation(croquis, x, y) {
  let bestDist = Infinity;
  let orient = 'h';
  for (const r of croquis?.rooms || []) {
    const dTop = Math.abs(y - r.y);
    const dBot = Math.abs(y - (r.y + r.h));
    const dLeft = Math.abs(x - r.x);
    const dRight = Math.abs(x - (r.x + r.w));
    const minH = Math.min(dTop, dBot);
    const minV = Math.min(dLeft, dRight);
    if (x >= r.x - 3 && x <= r.x + r.w + 3 && minH < bestDist) {
      bestDist = minH;
      orient = 'h';
    }
    if (y >= r.y - 3 && y <= r.y + r.h + 3 && minV < bestDist) {
      bestDist = minV;
      orient = 'v';
    }
  }
  return orient;
}

function readingHaloColor(reading) {
  if (!reading) return null;
  if (reading.status === 'Sin actividad') return '#16a34a';
  if (reading.status === 'Consumo bajo') return '#f59e0b';
  return '#dc2626';
}

function renderSymbolSVG(cfg, xPx, yPx, isSelected, haloColor) {
  const selRing = isSelected
    ? `<circle cx="${xPx}" cy="${yPx}" r="22" fill="none" stroke="#111827" stroke-width="2.2" stroke-dasharray="4 3"/>`
    : '';
  const halo = haloColor
    ? `<circle cx="${xPx}" cy="${yPx}" r="18" fill="none" stroke="${haloColor}" stroke-width="3.2" opacity="0.92"/>`
    : '';

  let shape = '';
  if (cfg.key === 'cebadero') {
    shape = `<rect x="${xPx - 12}" y="${yPx - 12}" width="24" height="24" rx="5" fill="${cfg.color}" stroke="#ffffff" stroke-width="2.2"/>
             <circle cx="${xPx}" cy="${yPx}" r="3.5" fill="#ffffff"/>`;
  } else if (cfg.key === 'trampa') {
    shape = `<polygon points="${xPx},${yPx - 14} ${xPx + 14},${yPx + 11} ${xPx - 14},${yPx + 11}" fill="${cfg.color}" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/>
             <circle cx="${xPx}" cy="${yPx + 3}" r="2.8" fill="#ffffff"/>`;
  } else {
    shape = `<circle cx="${xPx}" cy="${yPx}" r="13" fill="${cfg.color}" stroke="#ffffff" stroke-width="2.2"/>
             <path d="M ${xPx - 4} ${yPx + 1} L ${xPx + 1} ${yPx - 6} L ${xPx} ${yPx - 1} L ${xPx + 4} ${yPx - 1} L ${xPx - 1} ${yPx + 6} L ${xPx} ${yPx + 1} Z" fill="#fde047"/>`;
  }

  return `${halo}${selRing}${shape}`;
}

export function renderCroquisSVG(branch, options = {}) {
  const {
    interactive = false,
    selectedStationId = null,
    selectedZoneId = null,
    selectedRoomId = null,
    selectedDoorId = null,
    showSiteLabels = false,
    readings = [],
    draftWall = null,
    draftRoom = null
  } = options;

  const W = 800;
  const H = 500;
  const croquis = branch?.croquis || { backgroundDataUrl: '', rooms: [], doors: [], walls: [], zones: [] };
  const stations = (branch?.stations || []).filter((s) => typeof s.x === 'number' && typeof s.y === 'number');
  const readingByCode = new Map((readings || []).map((r) => [r.code, r]));

  const gridLines = [];
  for (let x = 40; x < W; x += 40) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#e2e8f0" stroke-width="1"/>`);
  }
  for (let y = 40; y < H; y += 40) {
    gridLines.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`);
  }

  // Rooms (drawn areas with soft architectural fills and centered room labels)
  const roomsSvg = (croquis.rooms || []).map((r) => {
    const tone = ROOM_TONES[r.tone] || ROOM_TONES.dining;
    const rx = (r.x / 100) * W;
    const ry = (r.y / 100) * H;
    const rw = (r.w / 100) * W;
    const rh = (r.h / 100) * H;
    const isSel = selectedRoomId === r.id;
    const fontSize = rw < 85 ? 10 : 12;
    return `
      <g class="${interactive ? 'croquis-room-g' : ''}" data-room-id="${escapeHtml(r.id)}">
        <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="6"
          fill="${tone.fill}" fill-opacity="${croquis.backgroundDataUrl ? '0.45' : '0.92'}"
          stroke="${isSel ? '#2563eb' : tone.stroke}" stroke-width="${isSel ? '3' : '2.2'}"
          ${tone.dashed ? 'stroke-dasharray="7 5"' : ''}/>
        <text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 4).toFixed(1)}" text-anchor="middle"
          font-size="${fontSize}" font-weight="700" fill="${tone.text}" opacity="0.88" font-family="system-ui, sans-serif">${escapeHtml(r.label)}</text>
        ${interactive && isSel ? `
          <rect class="croquis-resize-handle" data-room-resize="${escapeHtml(r.id)}"
            x="${(rx + rw - 8).toFixed(1)}" y="${(ry + rh - 8).toFixed(1)}" width="16" height="16" rx="4"
            fill="#2563eb" stroke="#ffffff" stroke-width="2"/>
        ` : ''}
      </g>
    `;
  }).join('');

  const draftRoomSvg = draftRoom ? (() => {
    const rx = (Math.min(draftRoom.x1, draftRoom.x2) / 100) * W;
    const ry = (Math.min(draftRoom.y1, draftRoom.y2) / 100) * H;
    const rw = (Math.abs(draftRoom.x2 - draftRoom.x1) / 100) * W;
    const rh = (Math.abs(draftRoom.y2 - draftRoom.y1) / 100) * H;
    return `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="6"
      fill="rgba(37, 99, 235, 0.12)" stroke="#2563eb" stroke-width="2.2" stroke-dasharray="6 4"/>`;
  })() : '';

  const wallsSvg = (croquis.walls || []).map((w) => `
    <line x1="${(w.x1 / 100) * W}" y1="${(w.y1 / 100) * H}" x2="${(w.x2 / 100) * W}" y2="${(w.y2 / 100) * H}"
      stroke="#1e293b" stroke-width="4.5" stroke-linecap="round"/>
  `).join('');

  const draftWallSvg = draftWall
    ? `<line x1="${(draftWall.x1 / 100) * W}" y1="${(draftWall.y1 / 100) * H}" x2="${(draftWall.x2 / 100) * W}" y2="${(draftWall.y2 / 100) * H}"
        stroke="#2563eb" stroke-width="4" stroke-dasharray="8 6" stroke-linecap="round"/>`
    : '';

  // Doors (architectural door leaf + swing arc)
  const doorsSvg = (croquis.doors || []).map((d) => {
    const dx = (d.x / 100) * W;
    const dy = (d.y / 100) * H;
    const isSel = selectedDoorId === d.id;
    const strokeCol = isSel ? '#2563eb' : '#0f172a';
    const isH = d.orientation !== 'v';
    const doorShape = isH
      ? `<rect x="${(dx - 14).toFixed(1)}" y="${(dy - 4).toFixed(1)}" width="28" height="8" fill="#ffffff"/>
         <line x1="${(dx - 13).toFixed(1)}" y1="${dy.toFixed(1)}" x2="${(dx - 13).toFixed(1)}" y2="${(dy - 18).toFixed(1)}" stroke="${strokeCol}" stroke-width="2.4" stroke-linecap="round"/>
         <path d="M ${(dx - 13).toFixed(1)} ${(dy - 18).toFixed(1)} A 18 18 0 0 1 ${(dx + 13).toFixed(1)} ${dy.toFixed(1)}" fill="none" stroke="${strokeCol}" stroke-width="1.5" stroke-dasharray="3 2"/>`
      : `<rect x="${(dx - 4).toFixed(1)}" y="${(dy - 14).toFixed(1)}" width="8" height="28" fill="#ffffff"/>
         <line x1="${dx.toFixed(1)}" y1="${(dy - 13).toFixed(1)}" x2="${(dx + 18).toFixed(1)}" y2="${(dy - 13).toFixed(1)}" stroke="${strokeCol}" stroke-width="2.4" stroke-linecap="round"/>
         <path d="M ${(dx + 18).toFixed(1)} ${(dy - 13).toFixed(1)} A 18 18 0 0 1 ${dx.toFixed(1)} ${(dy + 13).toFixed(1)}" fill="none" stroke="${strokeCol}" stroke-width="1.5" stroke-dasharray="3 2"/>`;
    const lbl = d.label
      ? `<text x="${dx.toFixed(1)}" y="${(dy + (isH ? 15 : 23)).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#475569" font-family="system-ui, sans-serif">${escapeHtml(d.label)}</text>`
      : '';
    return `
      <g class="${interactive ? 'croquis-door-g' : ''}" data-door-id="${escapeHtml(d.id)}">
        <circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="16" fill="transparent"/>
        ${doorShape}
        ${lbl}
      </g>
    `;
  }).join('');

  const zonesSvg = (croquis.zones || []).map((z) => {
    const zx = (z.x / 100) * W;
    const zy = (z.y / 100) * H;
    const label = String(z.label || 'Área');
    const pillW = Math.max(66, label.length * 7.6 + 18);
    const active = selectedZoneId === z.id;
    return `
      <g class="${interactive ? 'croquis-zone-g' : ''}" data-zone-id="${escapeHtml(z.id)}">
        <rect x="${(zx - pillW / 2).toFixed(1)}" y="${(zy - 13).toFixed(1)}" width="${pillW.toFixed(1)}" height="24" rx="12"
          fill="rgba(255,255,255,0.94)" stroke="${active ? '#2563eb' : '#cbd5e1'}" stroke-width="${active ? '2' : '1'}"/>
        <text x="${zx.toFixed(1)}" y="${(zy + 3).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155" font-family="system-ui, sans-serif">${escapeHtml(label)}</text>
      </g>
    `;
  }).join('');

  const devicesSvg = stations.map((st) => {
    const cfg = classifyDeviceType(st.type);
    const sx = (st.x / 100) * W;
    const sy = (st.y / 100) * H;
    const reading = readingByCode.get(st.code);
    const halo = readingHaloColor(reading);
    const codeText = String(st.code || 'EST');
    const tagW = Math.max(44, codeText.length * 6.8 + 12);
    const siteShort = st.area ? String(st.area).slice(0, 22) : '';
    const siteW = Math.max(54, siteShort.length * 5.8 + 10);
    return `
      <g class="${interactive ? 'croquis-device-g' : ''}" data-station-id="${escapeHtml(st.id)}">
        <title>${escapeHtml(`${st.code} · ${st.type} · ${st.zoneScope || 'Interior'}: ${st.area || 'Sin sitio'}`)}</title>
        ${renderSymbolSVG(cfg, sx, sy, selectedStationId === st.id, halo)}
        <rect x="${(sx - tagW / 2).toFixed(1)}" y="${(sy + 15).toFixed(1)}" width="${tagW.toFixed(1)}" height="17" rx="6"
          fill="#0f172a" opacity="0.92"/>
        <text x="${sx.toFixed(1)}" y="${(sy + 27).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#ffffff" font-family="ui-monospace, monospace">${escapeHtml(codeText)}</text>
        ${showSiteLabels && siteShort ? `
          <rect x="${(sx - siteW / 2).toFixed(1)}" y="${(sy + 33).toFixed(1)}" width="${siteW.toFixed(1)}" height="14" rx="5"
            fill="rgba(255,255,255,0.94)" stroke="#cbd5e1" stroke-width="0.9"/>
          <text x="${sx.toFixed(1)}" y="${(sy + 43).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="600" fill="#334155" font-family="system-ui, sans-serif">${escapeHtml(siteShort)}</text>
        ` : ''}
      </g>
    `;
  }).join('');

  return `
    <svg class="croquis-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Croquis de dispositivos MIP">
      <rect width="${W}" height="${H}" fill="#ffffff"/>
      ${sanitizeImageSrc(croquis.backgroundDataUrl)
        ? `<image href="${sanitizeImageSrc(croquis.backgroundDataUrl)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" opacity="0.92"/>`
        : `<g opacity="0.72">${gridLines.join('')}</g>`}
      ${roomsSvg}
      ${draftRoomSvg}
      ${wallsSvg}
      ${draftWallSvg}
      ${doorsSvg}
      ${zonesSvg}
      ${devicesSvg}
    </svg>
  `;
}

export function buildCroquisPrintSection(client, branch) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const stations = branch?.stations || [];
  const counts = { cebadero: 0, trampa: 0, uv: 0 };
  for (const st of stations) {
    counts[classifyDeviceType(st.type).key] += 1;
  }

  return `
    <div class="doc-section" style="page-break-inside:avoid;">
      <div class="doc-section-title">Croquis de Ubicación de Dispositivos de Control MIP — ${escapeHtml(branch.name)}</div>
      <div class="text-xs text-secondary" style="margin-bottom:8px;">
        <strong>Cliente:</strong> ${escapeHtml(client?.businessName || '')} &bull;
        <strong>Domicilio:</strong> ${escapeHtml(branch.address || client?.address || '')} &bull;
        <strong>Actualizado:</strong> ${formatDate(branch.croquis?.updatedAt, region.locale)} (${escapeHtml(branch.croquis?.updatedBy || tenant.company.sanitaryOfficer)})
      </div>
      <div style="border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;background:#ffffff;">
        ${renderCroquisSVG(branch, { interactive: false, showSiteLabels: true })}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:14px;margin:8px 0 10px;font-size:11px;color:#334155;">
        <span><strong style="color:#1d4ed8;">&#9632; Cebadero Roedores (EC):</strong> ${counts.cebadero}</span>
        <span><strong style="color:#15803d;">&#9650; Trampa de Captura Roedores (TC):</strong> ${counts.trampa}</span>
        <span><strong style="color:#7c3aed;">&#9679; Lámpara UV Voladores (UV):</strong> ${counts.uv}</span>
        <span><strong>Total dispositivos:</strong> ${stations.length}</span>
      </div>
      ${stations.length > 0 ? `
        <table class="table" style="font-size:11px;">
          <thead><tr><th>Código / QR</th><th>Tipo de Dispositivo</th><th>Zona</th><th>Sitio / Ubicación Exacta</th></tr></thead>
          <tbody>
            ${stations.map((st) => `
              <tr>
                <td class="mono fw-700">${escapeHtml(st.code)}</td>
                <td>${escapeHtml(st.type)}</td>
                <td>${escapeHtml(st.zoneScope || 'Interior')}</td>
                <td>${escapeHtml(st.area || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      ` : '<p class="text-xs text-muted">Sin dispositivos registrados en esta sucursal.</p>'}
    </div>
  `;
}

export function printCroquisPDF(client, branch) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const html = `
    <div class="doc-sheet">
      <div class="doc-header">
        <div style="display:flex;align-items:flex-start;gap:14px;">
          ${renderCompanyDocLogo(tenant.company, 54)}
          <div>
            <div class="text-xs fw-700" style="color:var(--primary);">PLANO DE UBICACIÓN DE DISPOSITIVOS MIP (${escapeHtml(region.authorityName)})</div>
            <h2 style="margin:4px 0;">${escapeHtml(tenant.company.name)}</h2>
            <div class="text-xs">${escapeHtml(region.licenseLabel)}: <strong>${escapeHtml(tenant.company.sanitaryLicense)}</strong></div>
            ${renderCompanyContactLine(tenant.company, region) ? `<div class="text-xs text-secondary">${renderCompanyContactLine(tenant.company, region)}</div>` : ''}
          </div>
        </div>
        <div class="text-xs" style="text-align:right;">
          <div><strong>Cliente:</strong> ${escapeHtml(client?.businessName || '')}</div>
          <div><strong>Sucursal:</strong> ${escapeHtml(branch?.name || '')}</div>
          <div><strong>${escapeHtml(region.taxIdLabel)}:</strong> ${escapeHtml(client?.taxId || '')}</div>
        </div>
      </div>
      ${buildCroquisPrintSection(client, branch)}
      <div class="doc-sigs">
        <div class="doc-sig-box">
          <div class="fw-600">${escapeHtml(branch?.croquis?.updatedBy || tenant.company.sanitaryOfficer)}</div>
          <div class="text-xs text-muted">Elaboró / Actualizó Croquis</div>
        </div>
        <div class="doc-sig-box">
          <div class="fw-600">${escapeHtml(client?.contactName || 'Responsable del Establecimiento')}</div>
          <div class="text-xs text-muted">Vo. Bo. Cliente</div>
        </div>
      </div>
    </div>
  `;
  openDocumentPreviewModal({
    title: `Croquis de Dispositivos — ${branch?.name || 'Sucursal'}`,
    fileName: `Croquis-${branch?.name || 'Sucursal'}`,
    category: 'Croquis',
    clientId: client?.id || null,
    clientName: client?.businessName || 'Cliente',
    htmlContent: html
  });
}

export function printStationQRLabelsPDF(client, branch, stationIds = null) {
  const tenant = store.getActiveTenant();
  const allStations = branch?.stations || [];
  const targetStations = Array.isArray(stationIds) && stationIds.length > 0
    ? allStations.filter((s) => stationIds.includes(s.id))
    : allStations;

  if (targetStations.length === 0) {
    showToast('No hay dispositivos con QR para imprimir en esta sucursal.', 'warn');
    return;
  }

  const html = `
    <div class="doc-sheet">
      <div class="doc-header">
        <div style="display:flex;align-items:flex-start;gap:14px;">
          ${renderCompanyDocLogo(tenant.company, 48)}
          <div>
            <div class="text-xs fw-700" style="color:var(--primary);">ETIQUETAS QR PARA DISPOSITIVOS DE CONTROL MIP</div>
            <h2 style="margin:4px 0;">${escapeHtml(client?.businessName || '')} — ${escapeHtml(branch?.name || '')}</h2>
            <div class="text-xs text-secondary">${escapeHtml(tenant.company.name)} &bull; Recorta y pega cada etiqueta en su estación correspondiente.</div>
          </div>
        </div>
        <div class="text-xs" style="text-align:right;">
          <div><strong>Total etiquetas:</strong> ${targetStations.length}</div>
        </div>
      </div>
      <div class="qr-labels-grid">
        ${targetStations.map((st) => {
          const cfg = classifyDeviceType(st.type);
          return `
            <div class="qr-label-card">
              <div class="qr-label-meta fw-600" style="color:${cfg.color};margin-bottom:4px;">${escapeHtml(cfg.shortLabel.toUpperCase())} &bull; ${escapeHtml((st.zoneScope || 'Interior').toUpperCase())}</div>
              <div style="display:flex;justify-content:center;">${renderQRCodeSVG(st.qrCode || st.code, 96)}</div>
              <div class="qr-label-code">${escapeHtml(st.code)}</div>
              <div class="qr-label-meta fw-600">${escapeHtml(st.area || 'Sin sitio')}</div>
              <div class="qr-label-meta" style="margin-top:3px;color:#94a3b8;">${escapeHtml(branch?.name || '')}</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
  openDocumentPreviewModal({
    title: `Etiquetas QR — ${branch?.name || 'Sucursal'}`,
    fileName: `Etiquetas-QR-${branch?.name || 'Sucursal'}`,
    category: 'Etiquetas QR',
    clientId: client?.id || null,
    clientName: client?.businessName || 'Cliente',
    htmlContent: html
  });
}

export function mountCroquisEditor(hostEl, {
  clientId,
  branchId,
  readings = [],
  onStationInspect = null,
  onChanged = null
}) {
  let mode = 'move'; // 'move' | 'room' | 'door' | 'wall' | 'zone' | 'cebadero' | 'trampa' | 'uv'
  let selectedStationId = null;
  let selectedZoneId = null;
  let selectedRoomId = null;
  let selectedDoorId = null;
  let placingStationId = null;
  let placementSite = 'AUTO'; // 'AUTO' | preset label | '__OTRO__'
  let placementCustomSite = '';
  let showSiteLabels = true;
  let dragState = null;

  function resolvePlacementLocation(croquis, x, y, fallbackArea = '') {
    if (placementSite === '__OTRO__') {
      const custom = placementCustomSite.trim();
      if (custom) {
        return { zoneScope: inferZoneScopeForSite(custom), area: custom };
      }
      const typed = window.prompt('Especifica el sitio donde va este dispositivo:', '');
      if (typed && typed.trim()) {
        placementCustomSite = typed.trim();
        return { zoneScope: inferZoneScopeForSite(placementCustomSite), area: placementCustomSite };
      }
      return detectLocationAt(croquis, x, y, fallbackArea);
    }
    if (placementSite && placementSite !== 'AUTO') {
      return { zoneScope: inferZoneScopeForSite(placementSite), area: placementSite };
    }
    return detectLocationAt(croquis, x, y, fallbackArea);
  }

  function getRefs() {
    const tenant = store.getActiveTenant();
    const client = tenant.clients.find((c) => c.id === clientId);
    const branch = client?.branches.find((b) => b.id === branchId);
    return { tenant, client, branch };
  }

  function svgCoordsFromEvent(svgEl, clientX, clientY) {
    const rect = svgEl.getBoundingClientRect();
    const x = Math.max(1, Math.min(99, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(2, Math.min(98, ((clientY - rect.top) / rect.height) * 100));
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }

  function clearSelections() {
    selectedStationId = null;
    selectedZoneId = null;
    selectedRoomId = null;
    selectedDoorId = null;
  }

  function render() {
    const { client, branch } = getRefs();
    if (!client || !branch) {
      hostEl.innerHTML = '<p class="text-muted text-sm">Sucursal no encontrada.</p>';
      return;
    }

    const stations = branch.stations || [];
    const croquis = branch.croquis || { backgroundDataUrl: '', rooms: [], doors: [], walls: [], zones: [] };
    const unplaced = stations.filter((s) => typeof s.x !== 'number' || typeof s.y !== 'number');
    const selectedStation = stations.find((s) => s.id === selectedStationId) || null;
    const selectedZone = (croquis.zones || []).find((z) => z.id === selectedZoneId) || null;
    const selectedRoom = (croquis.rooms || []).find((r) => r.id === selectedRoomId) || null;
    const selectedDoor = (croquis.doors || []).find((d) => d.id === selectedDoorId) || null;

    const counts = { cebadero: 0, trampa: 0, uv: 0 };
    for (const s of stations) counts[classifyDeviceType(s.type).key] += 1;

    const stageModeClass = placingStationId || ['cebadero', 'trampa', 'uv', 'zone', 'door'].includes(mode)
      ? 'mode-place'
      : ['wall', 'room'].includes(mode)
        ? 'mode-wall'
        : 'mode-move';

    const modeHint = placingStationId
      ? 'Toca cualquier punto del plano para ubicar la estación seleccionada (detectará el área automáticamente).'
      : mode === 'room'
        ? 'Arrastra sobre la cuadrícula para dibujar un cuarto o área (ej. Cocina, Comensales, Almacén, Pasillo).'
        : mode === 'door'
          ? 'Toca sobre cualquier borde o muro para colocar una puerta o cortina de carga.'
          : mode === 'wall'
            ? 'Arrastra de un punto a otro para trazar una pared libre o división.'
            : mode === 'zone'
              ? 'Toca en el plano para colocar una etiqueta de texto suelta.'
              : mode === 'cebadero'
                ? 'Toca en el plano para instalar un Cebadero (EC) — detecta automáticamente el cuarto o perímetro y genera su QR.'
                : mode === 'trampa'
                  ? 'Toca en el plano para instalar una Trampa de captura (TC) — detecta automáticamente el sitio y genera su QR.'
                  : mode === 'uv'
                    ? 'Toca en el plano para instalar una Lámpara UV (UV) — detecta automáticamente el sitio y genera su QR.'
                    : 'Arrastra dispositivos, cuartos o puertas para moverlos; toca un cuarto para cambiar su tamaño/nombre o un dispositivo para editar su sitio y ver su QR.';

    hostEl.innerHTML = `
      <div class="croquis-toolbar-stack">
        <!-- Fila 1: Dibujo del lugar y plantillas -->
        <div class="croquis-toolbar-row">
          <span class="croquis-toolbar-label">Plano:</span>
          <input class="input" id="croquis-place-title" value="${escapeHtml(croquis.title || '')}" placeholder="Anotar lugar del plano (ej. Planta baja, Cocina)..." style="width:255px;min-height:30px;padding:3px 10px;font-size:12px;">
          <button type="button" class="btn btn-sm" id="croquis-clear-drawing" title="Limpiar dibujo y dejar lienzo en blanco">Limpiar plano</button>

          <button type="button" class="croquis-tool-btn ${mode === 'move' && !placingStationId ? 'active' : ''}" data-ctool="move">
            ${icon('move', 13)} Mover / Editar
          </button>
          <button type="button" class="croquis-tool-btn ${mode === 'room' ? 'active' : ''}" data-ctool="room">
            ${icon('layout-dashboard', 13)} + Cuarto / Área
          </button>
          <button type="button" class="croquis-tool-btn ${mode === 'door' ? 'active' : ''}" data-ctool="door">
            ${icon('plus', 13)} + Puerta
          </button>
          <button type="button" class="croquis-tool-btn ${mode === 'wall' ? 'active' : ''}" data-ctool="wall">
            ${icon('edit', 13)} Pared
          </button>
          <button type="button" class="croquis-tool-btn ${mode === 'zone' ? 'active' : ''}" data-ctool="zone">
            ${icon('type', 13)} + Etiqueta
          </button>

          <span style="flex:1;"></span>

          ${(croquis.walls?.length || 0) > 0 ? `
            <button type="button" class="btn btn-sm" id="croquis-undo-wall" title="Quitar última pared">${icon('undo', 13)} Deshacer pared</button>
          ` : ''}
          <label class="btn btn-sm" style="cursor:pointer;" title="Subir plano o tomar foto desde el celular">
            ${icon('image', 13)} ${croquis.backgroundDataUrl ? 'Cambiar Foto' : 'Subir / Foto Plano'}
            <input type="file" id="croquis-bg-input" accept="image/*" capture="environment" style="display:none;">
          </label>
          ${croquis.backgroundDataUrl ? `<button type="button" class="btn btn-sm btn-danger" id="croquis-clear-bg">${icon('x', 13)} Quitar foto</button>` : ''}
        </div>

        <!-- Fila 2: Dispositivos MIP, Sitio e impresión -->
        <div class="croquis-toolbar-row">
          <span class="croquis-toolbar-label">Dispositivos:</span>
          <button type="button" class="croquis-tool-btn ${mode === 'cebadero' ? 'active' : ''}" data-ctool="cebadero">
            <span class="croquis-sym-dot cebadero"></span> + Cebadero
          </button>
          <button type="button" class="croquis-tool-btn ${mode === 'trampa' ? 'active' : ''}" data-ctool="trampa">
            <span class="croquis-sym-dot trampa"></span> + Trampa Captura
          </button>
          <button type="button" class="croquis-tool-btn ${mode === 'uv' ? 'active' : ''}" data-ctool="uv">
            <span class="croquis-sym-dot uv"></span> + Lámpara UV
          </button>

          <span class="croquis-toolbar-label" style="margin-left:6px;">Sitio:</span>
          <select class="select" id="croquis-site-select" style="width:auto;min-height:30px;padding:3px 10px;font-size:12px;">
            <option value="AUTO" ${placementSite === 'AUTO' ? 'selected' : ''}>Automático (según área del plano)</option>
            ${SITE_PRESETS.map((s) => `<option value="${escapeHtml(s.label)}" ${placementSite === s.label ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}
            <option value="__OTRO__" ${placementSite === '__OTRO__' ? 'selected' : ''}>Otro (especificar)...</option>
          </select>
          ${placementSite === '__OTRO__' ? `
            <input class="input" id="croquis-site-custom" value="${escapeHtml(placementCustomSite)}" placeholder="Especificar sitio..." style="width:170px;min-height:30px;padding:3px 10px;font-size:12px;">
          ` : ''}

          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-secondary);cursor:pointer;margin-left:4px;">
            <input type="checkbox" id="croquis-show-sites-chk" ${showSiteLabels ? 'checked' : ''}>
            <span>Mostrar sitios</span>
          </label>

          <span style="flex:1;"></span>

          <button type="button" class="btn btn-sm" id="croquis-print-map">${icon('printer', 13)} Croquis PDF</button>
          <button type="button" class="btn btn-sm btn-primary" id="croquis-print-qrs">${icon('qr-code', 13)} Etiquetas QR (${stations.length})</button>
        </div>
      </div>

      <div class="text-xs text-secondary" style="margin-bottom:8px;">
        <strong>Guía:</strong> ${escapeHtml(modeHint)}
      </div>

      ${unplaced.length > 0 ? `
        <div class="croquis-unplaced">
          <span class="fw-600">${unplaced.length} estación(es) sin ubicar en el plano:</span>
          ${unplaced.map((st) => `
            <button type="button" class="btn btn-sm ${placingStationId === st.id ? 'btn-primary' : ''}" data-place-existing="${st.id}">
              Ubicar ${escapeHtml(st.code)}
            </button>
          `).join('')}
          <button type="button" class="btn btn-sm" id="croquis-autoplace-btn">Auto-ubicar todas</button>
        </div>
      ` : ''}

      <div class="croquis-stage ${stageModeClass}" id="croquis-stage">
        ${renderCroquisSVG(branch, {
          interactive: true,
          selectedStationId,
          selectedZoneId,
          selectedRoomId,
          selectedDoorId,
          showSiteLabels,
          readings,
          draftWall: dragState?.kind === 'wall' ? dragState.wall : null,
          draftRoom: dragState?.kind === 'new-room' ? dragState.rect : null
        })}
      </div>

      <div class="croquis-legend">
        <span class="croquis-legend-item"><span class="croquis-sym-dot cebadero"></span> <strong>Cebadero (EC):</strong> ${counts.cebadero}</span>
        <span class="croquis-legend-item"><span class="croquis-sym-dot trampa"></span> <strong>Trampa Captura (TC):</strong> ${counts.trampa}</span>
        <span class="croquis-legend-item"><span class="croquis-sym-dot uv"></span> <strong>Lámpara UV (UV):</strong> ${counts.uv}</span>
        ${readings.length > 0 ? `
          <span class="croquis-legend-item" style="margin-left:auto;">
            <span class="badge badge-ok">Verde: Sin actividad</span>
            <span class="badge badge-warn">Amarillo: Consumo</span>
            <span class="badge badge-danger">Rojo: Captura / Alerta</span>
          </span>
        ` : `<span class="text-xs text-muted" style="margin-left:auto;">Actualizado: ${formatDate(croquis.updatedAt, store.getRegion().locale)}</span>`}
      </div>

      ${selectedRoom ? `
        <div class="alert alert-info" style="margin-top:10px;align-items:center;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;">
            <span class="fw-600 text-xs">Cuarto / Área:</span>
            <input class="input" id="croquis-room-label-input" value="${escapeHtml(selectedRoom.label)}" style="max-width:210px;min-height:32px;">
            <select class="select" id="croquis-room-tone-select" style="width:auto;min-height:32px;">
              ${Object.entries(ROOM_TONES).map(([k, v]) => `<option value="${k}" ${selectedRoom.tone === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm btn-primary" id="croquis-room-save-btn">Guardar área</button>
            <span class="text-xs text-muted">Arrastra el cuadro azul de la esquina para cambiar tamaño.</span>
          </div>
          <button type="button" class="btn btn-sm btn-danger" id="croquis-room-del-btn">${icon('trash', 13)} Eliminar</button>
        </div>
      ` : ''}

      ${selectedDoor ? `
        <div class="alert alert-info" style="margin-top:10px;align-items:center;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;">
            <span class="fw-600 text-xs">Puerta / Acceso:</span>
            <input class="input" id="croquis-door-label-input" value="${escapeHtml(selectedDoor.label || '')}" placeholder="Ej. Entrada / Cortina 1" style="max-width:190px;min-height:32px;">
            <button type="button" class="btn btn-sm" id="croquis-door-rotate-btn">${icon('refresh-cw', 13)} Rotar (${selectedDoor.orientation === 'v' ? 'Vertical' : 'Horizontal'})</button>
            <button type="button" class="btn btn-sm btn-primary" id="croquis-door-save-btn">Guardar</button>
          </div>
          <button type="button" class="btn btn-sm btn-danger" id="croquis-door-del-btn">${icon('trash', 13)} Quitar puerta</button>
        </div>
      ` : ''}

      ${selectedZone ? `
        <div class="alert alert-info" style="margin-top:10px;align-items:center;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;">
            <span class="fw-600 text-xs">Etiqueta:</span>
            <input class="input" id="croquis-zone-label-input" value="${escapeHtml(selectedZone.label)}" style="max-width:240px;min-height:32px;">
            <button type="button" class="btn btn-sm btn-primary" id="croquis-zone-save-btn">Renombrar</button>
          </div>
          <button type="button" class="btn btn-sm btn-danger" id="croquis-zone-del-btn">${icon('trash', 13)} Quitar</button>
        </div>
      ` : ''}

      ${selectedStation ? `
        <div class="croquis-inspector">
          <div class="croquis-qr-preview">
            <div class="text-xs fw-600" style="color:${classifyDeviceType(selectedStation.type).color};margin-bottom:4px;">${escapeHtml(classifyDeviceType(selectedStation.type).shortLabel)}</div>
            ${renderQRCodeSVG(selectedStation.qrCode || selectedStation.code, 108)}
            <div class="mono fw-700" style="margin-top:4px;font-size:13px;">${escapeHtml(selectedStation.code)}</div>
            <button type="button" class="btn btn-sm btn-block" id="croquis-print-one-qr" style="margin-top:8px;">${icon('printer', 13)} Imprimir QR</button>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
              <div class="fw-700">Dispositivo Seleccionado: <span class="mono">${escapeHtml(selectedStation.code)}</span></div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${typeof onStationInspect === 'function' ? `
                  <button type="button" class="btn btn-sm btn-ok" id="croquis-inspect-station">${icon('check', 14)} Registrar lectura</button>
                ` : ''}
                <button type="button" class="btn btn-sm btn-danger" id="croquis-del-station">${icon('trash', 13)} Eliminar</button>
              </div>
            </div>
            <form id="croquis-station-edit-form" class="form-grid">
              <div class="form-group">
                <label class="form-label">Código / QR</label>
                <input class="input mono" name="code" required value="${escapeHtml(selectedStation.code)}">
              </div>
              <div class="form-group">
                <label class="form-label">Tipo de Dispositivo</label>
                <select class="select" name="type">
                  <option value="${DEVICE_TYPES.cebadero.label}" ${classifyDeviceType(selectedStation.type).key === 'cebadero' ? 'selected' : ''}>${DEVICE_TYPES.cebadero.label}</option>
                  <option value="${DEVICE_TYPES.trampa.label}" ${classifyDeviceType(selectedStation.type).key === 'trampa' ? 'selected' : ''}>${DEVICE_TYPES.trampa.label}</option>
                  <option value="${DEVICE_TYPES.uv.label}" ${classifyDeviceType(selectedStation.type).key === 'uv' ? 'selected' : ''}>${DEVICE_TYPES.uv.label}</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Zona (Cordón)</label>
                <select class="select" name="zoneScope" id="croquis-edit-zone-select">
                  <option value="Exterior" ${selectedStation.zoneScope === 'Exterior' ? 'selected' : ''}>Exterior (Perímetro)</option>
                  <option value="Interior" ${selectedStation.zoneScope !== 'Exterior' ? 'selected' : ''}>Interior (Establecimiento)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Sitio / Ubicación *</label>
                <select class="select" name="areaPreset" id="croquis-edit-site-select">
                  ${SITE_PRESETS.map((s) => `<option value="${escapeHtml(s.label)}" ${selectedStation.area === s.label ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}
                  <option value="__OTRO__" ${!SITE_PRESET_MAP.has(selectedStation.area) ? 'selected' : ''}>Otro (especificar)</option>
                </select>
              </div>
              <div class="form-group full" id="croquis-edit-custom-wrap" style="${SITE_PRESET_MAP.has(selectedStation.area) ? 'display:none;' : ''}">
                <label class="form-label">Especificar otro sitio exacto *</label>
                <input class="input" name="areaCustom" id="croquis-edit-site-custom" value="${escapeHtml(!SITE_PRESET_MAP.has(selectedStation.area) ? (selectedStation.area || '') : '')}" placeholder="Ej. Cuarto frío / Debajo de tarja / Azotea">
              </div>
              <div class="form-group full" style="display:flex;justify-content:flex-end;margin-bottom:0;">
                <button type="submit" class="btn btn-primary">Guardar cambios del dispositivo</button>
              </div>
            </form>
          </div>
        </div>
      ` : ''}

      <!-- Tabla resumen de todos los dispositivos y sus sitios exactos -->
      <div class="croquis-devices-table">
        <div style="padding:10px 14px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span class="fw-600 text-sm">Listado de Dispositivos y Sitios (${stations.length})</span>
          <span class="text-xs text-muted">Haz clic en cualquier fila para ubicarlo en el croquis y ver su QR</span>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Código</th>
                <th>Tipo</th>
                <th>Zona</th>
                <th>Sitio / Ubicación Exacta</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${stations.length === 0 ? '<tr><td colspan="5" class="text-muted text-sm">Aún no hay dispositivos. Selecciona + Cebadero, + Trampa Captura o + Lámpara UV y toca el plano.</td></tr>' : stations.map((st) => {
                const cfg = classifyDeviceType(st.type);
                return `
                  <tr class="${selectedStationId === st.id ? 'selected-row' : ''}" data-select-st-row="${st.id}" style="cursor:pointer;">
                    <td class="mono fw-700"><span class="croquis-sym-dot ${cfg.key}" style="margin-right:6px;vertical-align:middle;"></span>${escapeHtml(st.code)}</td>
                    <td class="text-xs">${escapeHtml(cfg.shortLabel)}</td>
                    <td><span class="badge ${st.zoneScope === 'Exterior' ? 'badge-info' : 'badge-primary'}">${escapeHtml(st.zoneScope || 'Interior')}</span></td>
                    <td class="fw-600 text-sm">${escapeHtml(st.area || 'Sin especificar')}</td>
                    <td style="text-align:right;">
                      <button type="button" class="btn btn-sm" data-select-st-row="${st.id}">Ubicar / QR</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    hostEl.querySelector('#croquis-place-title')?.addEventListener('input', (e) => {
      store.updateBranchCroquis(clientId, branchId, { title: e.target.value });
    });

    hostEl.querySelector('#croquis-clear-drawing')?.addEventListener('click', () => {
      const { branch: br } = getRefs();
      const hasDrawing = (br.croquis?.rooms?.length || 0) + (br.croquis?.walls?.length || 0) > 0;
      if (hasDrawing && !window.confirm('¿Limpiar el dibujo actual y dejar el lienzo en blanco? (Tus dispositivos y códigos QR se conservan.)')) {
        return;
      }
      store.updateBranchCroquis(clientId, branchId, {
        rooms: [],
        doors: [],
        walls: [],
        zones: []
      });
      clearSelections();
      mode = 'move';
      showToast('Lienzo en blanco listo para dibujar.', 'ok');
      render();
    });

    // Toolbar actions
    hostEl.querySelectorAll('[data-ctool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.ctool;
        placingStationId = null;
        render();
      });
    });

    hostEl.querySelector('#croquis-site-select')?.addEventListener('change', (e) => {
      placementSite = e.target.value;
      render();
      if (placementSite === '__OTRO__') {
        hostEl.querySelector('#croquis-site-custom')?.focus();
      }
    });

    hostEl.querySelector('#croquis-site-custom')?.addEventListener('input', (e) => {
      placementCustomSite = e.target.value;
    });

    hostEl.querySelector('#croquis-show-sites-chk')?.addEventListener('change', (e) => {
      showSiteLabels = e.target.checked;
      render();
    });

    hostEl.querySelectorAll('[data-select-st-row]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        clearSelections();
        selectedStationId = el.dataset.selectStRow;
        mode = 'move';
        render();
        hostEl.querySelector('#croquis-stage')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    hostEl.querySelectorAll('[data-place-existing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        placingStationId = btn.dataset.placeExisting;
        mode = 'move';
        render();
      });
    });

    hostEl.querySelector('#croquis-autoplace-btn')?.addEventListener('click', () => {
      const { branch: br } = getRefs();
      const missing = (br?.stations || []).filter((s) => typeof s.x !== 'number' || typeof s.y !== 'number');
      missing.forEach((st, idx) => {
        const col = idx % 5;
        const row = Math.floor(idx / 5);
        const x = 14 + col * 17;
        const y = 18 + row * 22;
        const loc = detectLocationAt(br.croquis, x, y, st.area);
        store.updateStation(clientId, branchId, st.id, { x, y, zoneScope: loc.zoneScope, area: st.area || loc.area });
      });
      showToast(`${missing.length} estación(es) ubicadas en el plano.`, 'ok');
      if (onChanged) onChanged();
      render();
    });

    hostEl.querySelector('#croquis-undo-wall')?.addEventListener('click', () => {
      const { branch: br } = getRefs();
      const nextWalls = [...(br.croquis?.walls || [])];
      nextWalls.pop();
      store.updateBranchCroquis(clientId, branchId, { walls: nextWalls });
      render();
    });

    hostEl.querySelector('#croquis-bg-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFile(file, 1100, 0.78);
        store.updateBranchCroquis(clientId, branchId, { backgroundDataUrl: dataUrl });
        showToast('Plano de fondo cargado correctamente.', 'ok');
        render();
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la imagen.', 'danger');
      }
    });

    hostEl.querySelector('#croquis-clear-bg')?.addEventListener('click', () => {
      store.updateBranchCroquis(clientId, branchId, { backgroundDataUrl: '' });
      showToast('Imagen de fondo eliminada; cuadrícula restaurada.', 'info');
      render();
    });

    hostEl.querySelector('#croquis-print-map')?.addEventListener('click', () => {
      const { client: c, branch: br } = getRefs();
      if (c && br) printCroquisPDF(c, br);
    });

    hostEl.querySelector('#croquis-print-qrs')?.addEventListener('click', () => {
      const { client: c, branch: br } = getRefs();
      if (c && br) printStationQRLabelsPDF(c, br);
    });

    // Room edit handlers
    hostEl.querySelector('#croquis-room-save-btn')?.addEventListener('click', () => {
      if (!selectedRoom) return;
      const label = hostEl.querySelector('#croquis-room-label-input')?.value.trim();
      const tone = hostEl.querySelector('#croquis-room-tone-select')?.value || selectedRoom.tone;
      if (!label) return;
      const { branch: br } = getRefs();
      const nextRooms = (br.croquis?.rooms || []).map((r) => (r.id === selectedRoom.id ? { ...r, label, tone } : r));
      store.updateBranchCroquis(clientId, branchId, { rooms: nextRooms });
      showToast('Área actualizada.', 'ok');
      render();
    });

    hostEl.querySelector('#croquis-room-del-btn')?.addEventListener('click', () => {
      if (!selectedRoom) return;
      const { branch: br } = getRefs();
      const nextRooms = (br.croquis?.rooms || []).filter((r) => r.id !== selectedRoom.id);
      store.updateBranchCroquis(clientId, branchId, { rooms: nextRooms });
      selectedRoomId = null;
      render();
    });

    // Door edit handlers
    hostEl.querySelector('#croquis-door-rotate-btn')?.addEventListener('click', () => {
      if (!selectedDoor) return;
      const { branch: br } = getRefs();
      const nextDoors = (br.croquis?.doors || []).map((d) => (d.id === selectedDoor.id ? { ...d, orientation: d.orientation === 'v' ? 'h' : 'v' } : d));
      store.updateBranchCroquis(clientId, branchId, { doors: nextDoors });
      render();
    });

    hostEl.querySelector('#croquis-door-save-btn')?.addEventListener('click', () => {
      if (!selectedDoor) return;
      const label = hostEl.querySelector('#croquis-door-label-input')?.value.trim() || '';
      const { branch: br } = getRefs();
      const nextDoors = (br.croquis?.doors || []).map((d) => (d.id === selectedDoor.id ? { ...d, label } : d));
      store.updateBranchCroquis(clientId, branchId, { doors: nextDoors });
      showToast('Puerta actualizada.', 'ok');
      render();
    });

    hostEl.querySelector('#croquis-door-del-btn')?.addEventListener('click', () => {
      if (!selectedDoor) return;
      const { branch: br } = getRefs();
      const nextDoors = (br.croquis?.doors || []).filter((d) => d.id !== selectedDoor.id);
      store.updateBranchCroquis(clientId, branchId, { doors: nextDoors });
      selectedDoorId = null;
      render();
    });

    // Selected station inspector handlers
    hostEl.querySelector('#croquis-print-one-qr')?.addEventListener('click', () => {
      const { client: c, branch: br } = getRefs();
      if (c && br && selectedStation) printStationQRLabelsPDF(c, br, [selectedStation.id]);
    });

    hostEl.querySelector('#croquis-inspect-station')?.addEventListener('click', () => {
      if (selectedStation && typeof onStationInspect === 'function') {
        onStationInspect(selectedStation);
      }
    });

    hostEl.querySelector('#croquis-del-station')?.addEventListener('click', () => {
      if (!selectedStation) return;
      if (window.confirm(`¿Eliminar el dispositivo ${selectedStation.code} del croquis y de la sucursal?`)) {
        store.deleteStation(clientId, branchId, selectedStation.id);
        selectedStationId = null;
        showToast('Dispositivo eliminado.', 'info');
        if (onChanged) onChanged();
        render();
      }
    });

    hostEl.querySelector('#croquis-edit-site-select')?.addEventListener('change', (e) => {
      const val = e.target.value;
      const customWrap = hostEl.querySelector('#croquis-edit-custom-wrap');
      const customInput = hostEl.querySelector('#croquis-edit-site-custom');
      const zoneSel = hostEl.querySelector('#croquis-edit-zone-select');
      if (customWrap) customWrap.style.display = val === '__OTRO__' ? '' : 'none';
      if (val === '__OTRO__') {
        customInput?.focus();
      } else if (zoneSel && SITE_PRESET_MAP.has(val)) {
        zoneSel.value = SITE_PRESET_MAP.get(val);
      }
    });

    hostEl.querySelector('#croquis-station-edit-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!selectedStation) return;
      const fd = new FormData(e.target);
      const nextCode = String(fd.get('code') || '').trim().toUpperCase();
      if (!nextCode) return;
      const preset = String(fd.get('areaPreset') || '');
      const areaVal = preset === '__OTRO__'
        ? String(fd.get('areaCustom') || '').trim()
        : preset;
      if (!areaVal) {
        showToast('Especifica el sitio del dispositivo.', 'warn');
        return;
      }
      store.updateStation(clientId, branchId, selectedStation.id, {
        code: nextCode,
        qrCode: nextCode,
        type: String(fd.get('type')),
        zoneScope: String(fd.get('zoneScope') || inferZoneScopeForSite(areaVal)),
        area: areaVal
      });
      showToast(`Dispositivo ${nextCode} actualizado (${areaVal}).`, 'ok');
      if (onChanged) onChanged();
      render();
    });

    // Selected zone handlers
    hostEl.querySelector('#croquis-zone-save-btn')?.addEventListener('click', () => {
      if (!selectedZone) return;
      const val = hostEl.querySelector('#croquis-zone-label-input')?.value.trim();
      if (!val) return;
      const { branch: br } = getRefs();
      const nextZones = (br.croquis?.zones || []).map((z) => (z.id === selectedZone.id ? { ...z, label: val } : z));
      store.updateBranchCroquis(clientId, branchId, { zones: nextZones });
      showToast('Etiqueta actualizada.', 'ok');
      render();
    });

    hostEl.querySelector('#croquis-zone-del-btn')?.addEventListener('click', () => {
      if (!selectedZone) return;
      const { branch: br } = getRefs();
      const nextZones = (br.croquis?.zones || []).filter((z) => z.id !== selectedZone.id);
      store.updateBranchCroquis(clientId, branchId, { zones: nextZones });
      selectedZoneId = null;
      render();
    });

    // Pointer interactions on the persistent stage container (Desktop + Touch)
    const stage = hostEl.querySelector('#croquis-stage');
    if (!stage) return;

    stage.addEventListener('pointerdown', (e) => {
      const svgEl = stage.querySelector('svg');
      if (!svgEl) return;
      const pt = svgCoordsFromEvent(svgEl, e.clientX, e.clientY);
      const devG = e.target.closest('[data-station-id]');
      const doorG = e.target.closest('[data-door-id]');
      const zoneG = e.target.closest('[data-zone-id]');
      const resizeHandle = e.target.closest('[data-room-resize]');
      const roomG = e.target.closest('[data-room-id]');

      // 1. Place an unplaced existing station
      if (placingStationId) {
        const { branch: br } = getRefs();
        const existing = br.stations.find((s) => s.id === placingStationId);
        const loc = resolvePlacementLocation(br.croquis, pt.x, pt.y, existing?.area);
        store.updateStation(clientId, branchId, placingStationId, {
          x: pt.x,
          y: pt.y,
          zoneScope: loc.zoneScope,
          area: loc.area
        });
        clearSelections();
        selectedStationId = placingStationId;
        placingStationId = null;
        showToast(`Estación ubicada en ${loc.zoneScope} — ${loc.area}.`, 'ok');
        if (onChanged) onChanged();
        render();
        return;
      }

      // 2. Place a brand-new device (uses selected site or detects room + generates sequential code & QR)
      if (mode === 'cebadero' || mode === 'trampa' || mode === 'uv') {
        const { branch: br } = getRefs();
        const cfg = DEVICE_TYPES[mode];
        const code = suggestNextCode(br.stations || [], mode);
        const loc = resolvePlacementLocation(br.croquis, pt.x, pt.y, cfg.defaultArea);
        const created = store.addStation(clientId, branchId, {
          code,
          qrCode: code,
          type: cfg.label,
          zoneScope: loc.zoneScope,
          area: loc.area,
          x: pt.x,
          y: pt.y
        });
        if (created) {
          clearSelections();
          selectedStationId = created.id;
          showToast(`${cfg.shortLabel} ${code} agregado en ${loc.zoneScope} (${loc.area}) con QR automático.`, 'ok');
          if (onChanged) onChanged();
          render();
        }
        return;
      }

      // 3. Draw a new room rectangle
      if (mode === 'room') {
        stage.setPointerCapture(e.pointerId);
        dragState = {
          kind: 'new-room',
          pointerId: e.pointerId,
          rect: { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }
        };
        return;
      }

      // 4. Place a door on click
      if (mode === 'door') {
        const { branch: br } = getRefs();
        const orientation = guessDoorOrientation(br.croquis, pt.x, pt.y);
        const newDoor = { id: generateId('dr'), x: pt.x, y: pt.y, orientation, label: '' };
        store.updateBranchCroquis(clientId, branchId, { doors: [...(br.croquis?.doors || []), newDoor] });
        clearSelections();
        selectedDoorId = newDoor.id;
        showToast('Puerta agregada. Puedes rotarla o nombrarla abajo.', 'ok');
        render();
        return;
      }

      // 5. Place a zone text label
      if (mode === 'zone') {
        const label = window.prompt('Nombre de la etiqueta (ej. Perímetro Norte, Patio trasero):', 'Perímetro Exterior');
        if (label && label.trim()) {
          const { branch: br } = getRefs();
          const newZone = { id: generateId('zn'), label: label.trim(), x: pt.x, y: pt.y };
          store.updateBranchCroquis(clientId, branchId, { zones: [...(br.croquis?.zones || []), newZone] });
          clearSelections();
          selectedZoneId = newZone.id;
          mode = 'move';
          render();
        }
        return;
      }

      // 6. Draw a wall line
      if (mode === 'wall') {
        stage.setPointerCapture(e.pointerId);
        dragState = {
          kind: 'wall',
          pointerId: e.pointerId,
          wall: { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }
        };
        return;
      }

      // 7. Resize selected room via bottom-right handle
      if (resizeHandle) {
        const rmId = resizeHandle.dataset.roomResize;
        const { branch: br } = getRefs();
        const rm = (br.croquis?.rooms || []).find((r) => r.id === rmId);
        if (rm) {
          stage.setPointerCapture(e.pointerId);
          dragState = { kind: 'resize-room', id: rmId, pointerId: e.pointerId, moved: false };
        }
        return;
      }

      // 8. Move / select an existing device (top priority above rooms)
      if (devG) {
        const stId = devG.dataset.stationId;
        clearSelections();
        selectedStationId = stId;
        stage.setPointerCapture(e.pointerId);
        dragState = { kind: 'station', id: stId, pointerId: e.pointerId, moved: false, startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
        return;
      }

      // 9. Move / select an existing door
      if (doorG) {
        const dId = doorG.dataset.doorId;
        clearSelections();
        selectedDoorId = dId;
        stage.setPointerCapture(e.pointerId);
        dragState = { kind: 'door', id: dId, pointerId: e.pointerId, moved: false, startX: pt.x, startY: pt.y };
        return;
      }

      // 10. Move / select an existing zone label
      if (zoneG) {
        const zId = zoneG.dataset.zoneId;
        clearSelections();
        selectedZoneId = zId;
        stage.setPointerCapture(e.pointerId);
        dragState = { kind: 'zone', id: zId, pointerId: e.pointerId, moved: false, startX: pt.x, startY: pt.y };
        return;
      }

      // 11. Move / select an existing room
      if (roomG) {
        const rmId = roomG.dataset.roomId;
        const { branch: br } = getRefs();
        const rm = (br.croquis?.rooms || []).find((r) => r.id === rmId);
        if (rm) {
          clearSelections();
          selectedRoomId = rmId;
          stage.setPointerCapture(e.pointerId);
          dragState = {
            kind: 'move-room',
            id: rmId,
            pointerId: e.pointerId,
            moved: false,
            startX: pt.x,
            startY: pt.y,
            origX: rm.x,
            origY: rm.y
          };
        }
        return;
      }

      // Tap empty area clears selection
      if (selectedStationId || selectedZoneId || selectedRoomId || selectedDoorId) {
        clearSelections();
        render();
      }
    });

    stage.addEventListener('pointermove', (e) => {
      if (!dragState || dragState.pointerId !== e.pointerId) return;
      const svgEl = stage.querySelector('svg');
      if (!svgEl) return;
      const pt = svgCoordsFromEvent(svgEl, e.clientX, e.clientY);
      const { branch: br } = getRefs();

      if (dragState.kind === 'new-room') {
        dragState.rect.x2 = pt.x;
        dragState.rect.y2 = pt.y;
        stage.innerHTML = renderCroquisSVG(br, {
          interactive: true,
          selectedStationId,
          selectedZoneId,
          selectedRoomId,
          selectedDoorId,
          showSiteLabels,
          readings,
          draftRoom: dragState.rect
        });
        return;
      }

      if (dragState.kind === 'wall') {
        let x2 = pt.x;
        let y2 = pt.y;
        if (Math.abs(x2 - dragState.wall.x1) < 2.2) x2 = dragState.wall.x1;
        if (Math.abs(y2 - dragState.wall.y1) < 2.8) y2 = dragState.wall.y1;
        dragState.wall.x2 = x2;
        dragState.wall.y2 = y2;
        stage.innerHTML = renderCroquisSVG(br, {
          interactive: true,
          selectedStationId,
          selectedZoneId,
          selectedRoomId,
          selectedDoorId,
          showSiteLabels,
          readings,
          draftWall: dragState.wall
        });
        return;
      }

      if (dragState.kind === 'resize-room') {
        const rm = (br.croquis?.rooms || []).find((r) => r.id === dragState.id);
        if (rm) {
          rm.w = Math.max(8, Math.min(98 - rm.x, Math.round((pt.x - rm.x) * 10) / 10));
          rm.h = Math.max(10, Math.min(96 - rm.y, Math.round((pt.y - rm.y) * 10) / 10));
          dragState.moved = true;
        }
      } else if (dragState.kind === 'move-room') {
        const dx = pt.x - dragState.startX;
        const dy = pt.y - dragState.startY;
        if (Math.hypot(dx, dy) > 0.8) dragState.moved = true;
        const rm = (br.croquis?.rooms || []).find((r) => r.id === dragState.id);
        if (rm) {
          rm.x = Math.max(1, Math.min(99 - rm.w, Math.round((dragState.origX + dx) * 10) / 10));
          rm.y = Math.max(2, Math.min(98 - rm.h, Math.round((dragState.origY + dy) * 10) / 10));
        }
      } else if (dragState.kind === 'station') {
        if (Math.hypot(pt.x - dragState.startX, pt.y - dragState.startY) > 0.8) dragState.moved = true;
        dragState.curX = pt.x;
        dragState.curY = pt.y;
        const st = br.stations.find((s) => s.id === dragState.id);
        if (st) {
          st.x = pt.x;
          st.y = pt.y;
        }
      } else if (dragState.kind === 'door') {
        if (Math.hypot(pt.x - dragState.startX, pt.y - dragState.startY) > 0.8) dragState.moved = true;
        const dr = (br.croquis?.doors || []).find((d) => d.id === dragState.id);
        if (dr) {
          dr.x = pt.x;
          dr.y = pt.y;
        }
      } else if (dragState.kind === 'zone') {
        if (Math.hypot(pt.x - dragState.startX, pt.y - dragState.startY) > 0.8) dragState.moved = true;
        const z = (br.croquis?.zones || []).find((item) => item.id === dragState.id);
        if (z) {
          z.x = pt.x;
          z.y = pt.y;
        }
      }

      stage.innerHTML = renderCroquisSVG(br, {
        interactive: true,
        selectedStationId,
        selectedZoneId,
        selectedRoomId,
        selectedDoorId,
        showSiteLabels,
        readings
      });
    });

    const finishDrag = (e) => {
      if (!dragState || dragState.pointerId !== e.pointerId) return;
      const finished = dragState;
      dragState = null;
      const { branch: br } = getRefs();

      if (finished.kind === 'new-room') {
        const x = Math.min(finished.rect.x1, finished.rect.x2);
        const y = Math.min(finished.rect.y1, finished.rect.y2);
        const w = Math.abs(finished.rect.x2 - finished.rect.x1);
        const h = Math.abs(finished.rect.y2 - finished.rect.y1);
        if (w >= 6 && h >= 6) {
          const label = window.prompt('Nombre del cuarto o área (ej. Cocina, Comensales, Almacén, Pasillo, Baños):', 'Cocina');
          if (label && label.trim()) {
            const clean = label.trim();
            const newRoom = {
              id: generateId('rm'),
              label: clean,
              x: Math.round(x * 10) / 10,
              y: Math.round(y * 10) / 10,
              w: Math.round(w * 10) / 10,
              h: Math.round(h * 10) / 10,
              tone: guessRoomTone(clean)
            };
            store.updateBranchCroquis(clientId, branchId, { rooms: [...(br.croquis?.rooms || []), newRoom] });
            clearSelections();
            selectedRoomId = newRoom.id;
            showToast(`Área "${clean}" agregada al croquis.`, 'ok');
          }
        }
        render();
        return;
      }

      if (finished.kind === 'wall') {
        const len = Math.hypot(finished.wall.x2 - finished.wall.x1, finished.wall.y2 - finished.wall.y1);
        if (len >= 3) {
          store.updateBranchCroquis(clientId, branchId, { walls: [...(br.croquis?.walls || []), { id: generateId('wl'), ...finished.wall }] });
        }
        render();
        return;
      }

      if (finished.kind === 'station') {
        if (finished.moved) {
          const patch = { x: finished.curX, y: finished.curY };
          const curSt = br.stations.find((s) => s.id === finished.id);
          const rooms = br.croquis?.rooms || [];
          const hitRoom = rooms
            .filter((r) => finished.curX >= r.x && finished.curX <= r.x + r.w && finished.curY >= r.y && finished.curY <= r.y + r.h)
            .sort((a, b) => (a.w * a.h) - (b.w * b.h))[0];
          if (hitRoom) {
            patch.zoneScope = hitRoom.tone === 'exterior' ? 'Exterior' : 'Interior';
            patch.area = hitRoom.label;
            showToast(`Ubicación actualizada: ${patch.zoneScope} — ${patch.area}`, 'info');
          } else if (!curSt?.area) {
            patch.zoneScope = 'Exterior';
            patch.area = 'Perímetro exterior';
          }
          store.updateStation(clientId, branchId, finished.id, patch);
          if (onChanged) onChanged();
        }
        render();
        return;
      }

      if (finished.kind === 'move-room' || finished.kind === 'resize-room') {
        if (finished.moved) {
          store.updateBranchCroquis(clientId, branchId, { rooms: [...(br.croquis?.rooms || [])] });
        }
        render();
        return;
      }

      if (finished.kind === 'door') {
        if (finished.moved) {
          store.updateBranchCroquis(clientId, branchId, { doors: [...(br.croquis?.doors || [])] });
        }
        render();
        return;
      }

      if (finished.kind === 'zone') {
        if (finished.moved) {
          store.updateBranchCroquis(clientId, branchId, { zones: [...(br.croquis?.zones || [])] });
        }
        render();
      }
    };

    stage.addEventListener('pointerup', finishDrag);
    stage.addEventListener('pointercancel', finishDrag);
  }

  render();
}
