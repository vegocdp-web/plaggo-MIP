import { mountCroquisEditor, printStationQRLabelsPDF, renderCroquisSVG } from '../components/croquisEditor.js';
import { openDocumentPreviewModal, saveDocumentPDF, sendEmailWithOptionalPdf } from '../components/documentExporter.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { createSignaturePad } from '../components/signaturePad.js';
import { icon } from '../icons.js';
import { APPLICATION_METHODS, NOM256_PEST_OPTIONS, PEST_TYPES, WO_ACTIVITIES } from '../seedData.js';
import { store } from '../store.js';
import {
  buildGpsMapUrl,
  buildWhatsAppUrl,
  compressImageFile,
  compressLogoFile,
  EMAIL_PROVIDERS,
  escapeHtml,
  formatDate,
  formatQuantityDisplay,
  formatTimeShort,
  generateDemoFindingPhoto,
  generateId,
  renderCompanyContactLine,
  renderCompanyDocLogo,
  sanitizeImageSrc
} from '../utils.js';

const SANITARY_CATEGORIES = [
  {
    id: 'water',
    label: '1. Agua y Humedad',
    items: [
      'Agua encharcada',
      'Agujeros con agua',
      'Objetos con agua',
      'Goteras de tuberías de agua potable',
      'Goteras de agua de aires acondicionados',
      'Coladeras abiertas o rotas',
      'Registros de cañería abiertos o rotos'
    ]
  },
  {
    id: 'structure',
    label: '2. Estructuras',
    items: [
      'Grietas en muros',
      'Agujeros o huecos en muros',
      'Falta de mosquiteros',
      'Falta de guardapolvos en puertas',
      'Pisos levantados'
    ]
  },
  {
    id: 'order',
    label: '3. Orden y Almacenamiento',
    items: [
      'Acumulación de objetos',
      'Mal almacenaje / desorden',
      'Objetos tirados por todos lados'
    ]
  },
  {
    id: 'cleaning',
    label: '4. Limpieza y Saneamiento',
    items: [
      'Suciedad en muebles de cocina',
      'Suciedad en pisos',
      'Acumulación de grasas',
      'Cuarto de basura sucio'
    ]
  }
];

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

let activeWorkOrderId = null;
let editingReportId = null;
let viewMode = 'list'; // 'list' | 'form'
let reportSearch = '';
let draft = null;
let editWorkOpen = false;
let qrToolsOpen = false;
let scannerOpen = false;
let croquisOpen = false;
let activeQrStream = null;
let qrScanRaf = 0;

function stopQrCameraScanner() {
  if (qrScanRaf) {
    cancelAnimationFrame(qrScanRaf);
    qrScanRaf = 0;
  }
  if (activeQrStream) {
    try {
      activeQrStream.getTracks().forEach((t) => t.stop());
    } catch {
      // Ignorar al liberar cámara
    }
    activeQrStream = null;
  }
}

function startQrCameraScanner(container, { stations, onDetected }) {
  stopQrCameraScanner();
  const video = container.querySelector('#qr-camera-video');
  const statusEl = container.querySelector('#qr-camera-status');
  if (!video) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    if (statusEl) statusEl.textContent = 'Este navegador no permite cámara en vivo. Usa "Tomar foto del QR" o elige la estación abajo.';
    return;
  }

  let stopped = false;
  let lastUnknownToastAt = 0;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const hasNativeDetector = typeof window.BarcodeDetector === 'function';
  const detector = hasNativeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;

  const tryDecodeValue = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return false;
    const hit = stations.find((st) =>
      String(st.code || '').trim().toLowerCase() === clean.toLowerCase() ||
      String(st.qrCode || '').trim().toLowerCase() === clean.toLowerCase()
    );
    if (hit) {
      stopped = true;
      stopQrCameraScanner();
      onDetected(hit);
      return true;
    }
    const now = Date.now();
    if (now - lastUnknownToastAt > 2400) {
      lastUnknownToastAt = now;
      showToast(`QR "${clean}" leído, pero no pertenece a las estaciones de esta sucursal.`, 'warn', 3500);
    }
    return false;
  };

  navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false
  }).then((stream) => {
    if (stopped || !scannerOpen || !document.body.contains(video)) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    activeQrStream = stream;
    video.srcObject = stream;
    video.play().catch(() => {});
    if (statusEl) statusEl.textContent = 'Cámara activa: apunta al código QR de la estación o lámpara.';

    let busy = false;
    const scanLoop = async () => {
      if (stopped || !scannerOpen || !document.body.contains(video)) return;
      if (!busy && video.readyState >= 2 && video.videoWidth > 0) {
        busy = true;
        try {
          if (detector) {
            const codes = await detector.detect(video);
            for (const c of codes || []) {
              if (tryDecodeValue(c.rawValue)) return;
            }
          }
          if (typeof window.jsQR === 'function' && ctx) {
            const w = Math.min(640, video.videoWidth);
            const h = Math.round((video.videoHeight / video.videoWidth) * w);
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(video, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const qr = window.jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
            if (qr?.data && tryDecodeValue(qr.data)) return;
          }
        } catch {
          // Continuar escaneando en el siguiente frame
        } finally {
          busy = false;
        }
      }
      qrScanRaf = requestAnimationFrame(scanLoop);
    };
    qrScanRaf = requestAnimationFrame(scanLoop);
  }).catch(() => {
    if (statusEl) {
      statusEl.textContent = 'No se pudo abrir la cámara (revisa permisos en Ajustes / Safari) o usa "Tomar foto del QR".';
    }
  });
}
let selectedStationCode = '';
let techPad = null;
let clientPad = null;

function initDraftForWorkOrder(wo) {
  const tenant = store.getActiveTenant();
  const client = tenant.clients.find((c) => c.id === wo.clientId);
  const branch = client?.branches.find((b) => b.id === wo.branchId);
  const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
  const stations = branch?.stations || [];

  selectedStationCode = stations[0]?.code || '';
  editWorkOpen = false;
  qrToolsOpen = false;
  scannerOpen = false;
  croquisOpen = false;

  const woActs = Array.isArray(wo.activities) && wo.activities.length > 0
    ? wo.activities.slice(0, 5).map((a) => ({
        done: true,
        activity: a.activity || '',
        area: a.area || '',
        pest: a.pest || '',
        notes: a.notes || ''
      }))
    : (wo.serviceType ? [{ done: true, activity: wo.serviceType, area: wo.areas || 'Áreas generales', pest: 'General', notes: '' }] : []);

  const woPests = Array.isArray(wo.pesticides) && wo.pesticides.length > 0
    ? wo.pesticides.slice(0, 5)
    : (Array.isArray(wo.plannedProducts)
      ? wo.plannedProducts
          .filter((p) => !/trampa|estaci[oó]n|l[aá]mpara|uv/i.test(`${p.category || ''} ${p.productName || ''}`))
          .slice(0, 5)
          .map((p) => ({
            inventoryId: p.inventoryId || '',
            type: p.category || PESTICIDE_TYPES[0],
            name: p.productName || '',
            lab: p.brand || '',
            registry: p.registryCode || '',
            dose: p.dose || '',
            qty: ''
          }))
      : []);

  const woDevs = Array.isArray(wo.devices) && wo.devices.length > 0
    ? wo.devices.slice(0, 5).map((d) => ({ ...d, status: 'Colocado / Revisado' }))
    : [];

  draft = {
    workOrderId: wo.id,
    confirmPlanned: true,
    checkIn: wo.checkIn?.at ? {
      lat: wo.checkIn.gps?.lat ?? null,
      lng: wo.checkIn.gps?.lng ?? null,
      timestamp: wo.checkIn.at,
      simulated: false
    } : null,
    checkOut: wo.checkOut?.at ? {
      lat: wo.checkOut.gps?.lat ?? null,
      lng: wo.checkOut.gps?.lng ?? null,
      timestamp: wo.checkOut.at,
      simulated: false
    } : null,
    infestationFound: wo.infestationLevel || 'Preventivo / Bajo',
    pestTargets: Array.isArray(wo.pestTargets) && wo.pestTargets.length > 0 ? [...wo.pestTargets] : ['Cucarachas', 'Roedores'],
    otherPestsEnabled: Boolean(wo.otherPests),
    otherPests: wo.otherPests || '',
    areasTreated: wo.areas || '',
    sanitaryState: {
      water: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' },
      structure: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' },
      order: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' },
      cleaning: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' }
    },
    sanitaryNotes: '',
    activities: Array.from({ length: 5 }, (_, i) => woActs[i] || { done: false, activity: '', area: '', pest: '', notes: '' }),
    pesticides: Array.from({ length: 5 }, (_, i) => {
      const p = woPests[i];
      if (!p) return { inventoryId: '', type: PESTICIDE_TYPES[0], name: '', lab: '', registry: '', lot: '', dose: '', qty: '', unit: '', method: 'Aspersión dirigida' };
      const invMatch = tenant.inventory.find((inv) => inv.id === p.inventoryId || inv.name.toLowerCase() === String(p.name || '').toLowerCase());
      return {
        inventoryId: invMatch?.id || p.inventoryId || '',
        type: p.type || PESTICIDE_TYPES[0],
        name: p.name || '',
        lab: p.lab || invMatch?.brand || '',
        registry: p.registry || invMatch?.registryCode || '',
        lot: p.lot || invMatch?.lot || '',
        dose: p.dose || 'Conforme etiqueta',
        qty: p.qty || '',
        unit: invMatch?.unit || p.unit || '',
        deductedFromStock: Boolean(p.deductedFromStock),
        method: p.method || APPLICATION_METHODS[0]
      };
    }),
    devices: Array.from({ length: 5 }, (_, i) => woDevs[i] || { type: '', brand: '', qty: '', area: '', status: 'Colocado / Revisado', notes: '' }),
    stationReadings: [],
    includeCroquis: true,
    devicePhotos: [],
    photos: [],
    reentryHours: Number(wo.reentryHours ?? 2),
    recommendations: wo.safetyAfter || 'Mantener coladeras cubiertas, sellar aberturas bajo puertas y resguardar alimentos en envases herméticos.',
    techSignature: tech?.signatureDataUrl || '',
    clientSignature: '',
    clientSignerName: client?.contactName || '',
    clientSignerRole: 'Encargado / Gerente en sitio'
  };
}

function initDraftFromExistingReport(wo, rep) {
  const tenant = store.getActiveTenant();
  const client = tenant.clients.find((c) => c.id === wo?.clientId);
  const branch = client?.branches.find((b) => b.id === wo?.branchId);
  const tech = tenant.technicians.find((t) => t.id === rep.technicianId);
  const stations = branch?.stations || [];

  selectedStationCode = stations[0]?.code || '';
  editWorkOpen = false;
  qrToolsOpen = false;
  scannerOpen = false;
  croquisOpen = false;

  const sanitaryState = {
    water: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' },
    structure: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' },
    order: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' },
    cleaning: { hasIssue: false, selected: [], other: '', area: '', priority: 'Preventiva' }
  };
  for (const f of rep.sanitaryFindings || []) {
    const cat = SANITARY_CATEGORIES.find((c) => c.id === f.categoryId) || SANITARY_CATEGORIES[0];
    const st = sanitaryState[cat.id];
    st.hasIssue = true;
    if (f.area && f.area !== 'General') st.area = f.area;
    if (f.priority) st.priority = f.priority;
    if (cat.items.includes(f.issue)) {
      if (!st.selected.includes(f.issue)) st.selected.push(f.issue);
    } else if (f.issue) {
      st.other = st.other ? `${st.other}, ${f.issue}` : f.issue;
    }
  }

  const acts = Array.isArray(rep.activitiesExecuted) ? rep.activitiesExecuted.slice(0, 5) : [];
  const chems = Array.isArray(rep.chemicalApplications) ? rep.chemicalApplications.slice(0, 5) : [];
  const devs = Array.isArray(rep.devicesExecuted) ? rep.devicesExecuted.slice(0, 5) : [];

  draft = {
    workOrderId: rep.workOrderId,
    confirmPlanned: true,
    checkIn: rep.checkIn || null,
    checkOut: rep.checkOut || null,
    infestationFound: rep.infestationFound || 'Preventivo / Bajo',
    pestTargets: Array.isArray(rep.pestTargets) ? [...rep.pestTargets] : ['Cucarachas', 'Roedores'],
    otherPestsEnabled: Boolean(rep.otherPests),
    otherPests: rep.otherPests || '',
    areasTreated: rep.areasTreated || wo?.areas || '',
    sanitaryState,
    sanitaryNotes: rep.sanitaryNotes || '',
    activities: Array.from({ length: 5 }, (_, i) => acts[i] ? { ...acts[i], done: true } : { done: false, activity: '', area: '', pest: '', notes: '' }),
    pesticides: Array.from({ length: 5 }, (_, i) => {
      const c = chems[i];
      if (!c) return { inventoryId: '', type: PESTICIDE_TYPES[0], name: '', lab: '', registry: '', lot: '', dose: '', qty: '', unit: '', method: 'Aspersión dirigida' };
      return {
        inventoryId: c.inventoryId || '',
        type: c.type || PESTICIDE_TYPES[0],
        name: c.productName || '',
        lab: c.lab || '',
        registry: c.registry || '',
        lot: c.lot || '',
        dose: c.dose || '',
        qty: c.qty || '',
        unit: c.unit || '',
        method: c.method || APPLICATION_METHODS[0]
      };
    }),
    devices: Array.from({ length: 5 }, (_, i) => devs[i] ? { ...devs[i] } : { type: '', brand: '', qty: '', area: '', status: 'Colocado / Revisado', notes: '' }),
    stationReadings: Array.isArray(rep.stationReadings) ? rep.stationReadings.map((r) => ({ ...r })) : [],
    includeCroquis: rep.includeCroquis !== false,
    devicePhotos: Array.isArray(rep.devicePhotos) ? rep.devicePhotos.map((p) => ({ ...p })) : [],
    photos: Array.isArray(rep.photos) ? rep.photos.map((p) => ({ ...p })) : [],
    reentryHours: Number(rep.reentryHours ?? 2),
    recommendations: rep.recommendations || '',
    techSignature: rep.techSignature || tech?.signatureDataUrl || '',
    clientSignature: rep.clientSignature || '',
    clientSignerName: rep.clientSignerName || client?.contactName || '',
    clientSignerRole: rep.clientSignerRole || 'Encargado / Gerente en sitio'
  };
}

function captureGPS(which, woId, onDone) {
  const apply = (lat, lng, simulated, msg) => {
    const timestamp = new Date().toISOString();
    draft[which] = { lat, lng, timestamp, simulated };
    store.updateWorkOrderStatus(woId, which === 'checkIn' ? 'En sitio' : 'En camino', {
      gps: lat !== null ? { lat, lng } : null,
      isCheckout: which === 'checkOut'
    });
    if (which === 'checkOut') {
      const wo = store.getActiveTenant().workOrders.find((w) => w.id === woId);
      if (wo && wo.status !== 'Completada') wo.status = 'En sitio';
      store.persist();
    }
    showToast(msg, simulated ? 'info' : 'ok');
    onDone();
  };

  if (!navigator.geolocation) {
    apply(19.432608, -99.133209, true, `${which === 'checkIn' ? 'Llegada' : 'Salida'} registrada (sin GPS del navegador).`);
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => apply(
      Number(pos.coords.latitude.toFixed(6)),
      Number(pos.coords.longitude.toFixed(6)),
      false,
      `${which === 'checkIn' ? 'Check-in' : 'Check-out'} registrado con GPS.`
    ),
    () => apply(null, null, true, `${which === 'checkIn' ? 'Llegada' : 'Salida'} registrada (sin permiso GPS).`),
    { enableHighAccuracy: true, timeout: 3500, maximumAge: 0 }
  );
}

export function buildFieldReportPrintableHTML(wo, report) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const cli = tenant.clients.find((c) => c.id === wo.clientId);
  const br = cli?.branches.find((b) => b.id === wo.branchId);
  const tech = tenant.technicians.find((t) => t.id === report.technicianId);
  const isNom256 = region.certificateMode === 'NOM256';
  const activePests = new Set(report.pestTargets || []);
  const activities = Array.isArray(report.activitiesExecuted) && report.activitiesExecuted.length > 0
    ? report.activitiesExecuted
    : [{ activity: wo.serviceType || 'Servicio MIP', area: report.areasTreated || wo.areas || 'Áreas generales', pest: 'General', notes: '' }];
  const chems = Array.isArray(report.chemicalApplications) ? report.chemicalApplications : [];
  const devs = Array.isArray(report.devicesExecuted) ? report.devicesExecuted : [];
  const readings = Array.isArray(report.stationReadings) ? report.stationReadings : [];
  const devicePhotos = Array.isArray(report.devicePhotos) ? report.devicePhotos : [];
  const photos = Array.isArray(report.photos) ? report.photos : [];
  const findings = Array.isArray(report.sanitaryFindings) ? report.sanitaryFindings : [];
  const showCroquis = report.includeCroquis !== false && br && (br.stations?.length > 0 || br.croquis?.backgroundDataUrl || br.croquis?.rooms?.length > 0);
  const officerSig = sanitizeImageSrc(tenant.company.sanitaryOfficerSignature || '');
  const safeRepTechSig = sanitizeImageSrc(report.techSignature || '');
  const safeRepClientSig = sanitizeImageSrc(report.clientSignature || '');

  return `
    <div class="nom256-sheet">
      <div class="nom256-head">
        <div style="display:flex;align-items:flex-start;gap:12px;flex:1;">
          ${renderCompanyDocLogo(tenant.company, 56)}
          <div>
            <div style="font-size:10px;font-weight:700;color:var(--cobalt);letter-spacing:0.04em;">
              ${isNom256
                ? 'REPORTE DE SERVICIO EN CAMPO — NOM-256-SSA1-2012 (MÉXICO)'
                : `REPORTE TÉCNICO DE SERVICIO MIP — ${escapeHtml(region.name.toUpperCase())}`}
            </div>
            <div style="font-size:15px;font-weight:700;margin:2px 0;">${escapeHtml(tenant.company.name)}</div>
            <div style="font-size:10.5px;color:#334155;">${escapeHtml(tenant.company.address)}</div>
            <div style="font-size:10.5px;color:#334155;">
              <strong>${escapeHtml(region.taxIdLabel)}:</strong> <span class="mono">${escapeHtml(tenant.company.taxId)}</span> &bull;
              <strong>${escapeHtml(region.licenseLabel)}:</strong> <span class="mono">${escapeHtml(tenant.company.sanitaryLicense)}</span>
            </div>
            ${renderCompanyContactLine(tenant.company, region) ? `<div style="font-size:10.5px;color:#475569;">${renderCompanyContactLine(tenant.company, region)}</div>` : ''}
          </div>
        </div>
        <div class="nom256-folio-box">
          <div class="nom256-folio-top">REPORTE DE CAMPO</div>
          <div class="nom256-folio-body">
            <div class="mono" style="font-size:16px;font-weight:700;">${escapeHtml(report.folio)}</div>
            <div style="font-size:10px;margin-top:3px;"><strong>OT Ref:</strong> <span class="mono">${escapeHtml(wo.folio)}</span></div>
            <div style="font-size:10px;"><strong>Fecha:</strong> ${formatDate(report.date, region.locale)}</div>
          </div>
        </div>
      </div>

      <div class="nom256-bar">1. Cliente, Técnico y Registro de Llegada / Salida</div>
      <div class="nom256-box">
        <div class="nom256-grid-2">
          <div><strong>Razón Social:</strong> ${escapeHtml(cli?.businessName || '—')}</div>
          <div><strong>Sucursal / Planta:</strong> ${escapeHtml(br?.name || '—')}</div>
          <div><strong>Técnico Ejecutor:</strong> ${escapeHtml(tech?.name || '—')}</div>
          <div><strong>Horario en Sitio:</strong> Entrada <span class="mono">${escapeHtml(formatTimeShort(report.checkIn?.timestamp, region.locale))}</span> &bull; Salida <span class="mono">${escapeHtml(formatTimeShort(report.checkOut?.timestamp, region.locale))}</span></div>
        </div>
        <div style="margin-top:4px;"><strong>Domicilio:</strong> ${escapeHtml(br?.address || cli?.address || '—')}</div>
      </div>

      <div class="nom256-bar">2. Diagnóstico en Sitio, Plagas y Condiciones Sanitarias</div>
      <div class="nom256-box">
        <div class="nom256-grid-3" style="margin-bottom:5px;">
          <div><strong>Infestación encontrada:</strong> ${escapeHtml(report.infestationFound || 'Preventivo / Bajo')}</div>
          <div><strong>Tiempo de reingreso:</strong> ${Number(report.reentryHours ?? 2)} hora(s)</div>
          <div><strong>Áreas tratadas:</strong> ${escapeHtml(report.areasTreated || wo.areas || '—')}</div>
        </div>
        <div class="nom256-checks" style="margin-bottom:5px;">
          <strong>Plagas:</strong>
          ${NOM256_PEST_OPTIONS.map((p) => {
            const on = activePests.has(p);
            return `<span class="nom256-chk"><span class="nom256-chk-box ${on ? 'on' : ''}">${on ? '&#10003;' : ''}</span>${escapeHtml(p)}</span>`;
          }).join('')}
          ${report.otherPests ? `<span class="nom256-chk"><span class="nom256-chk-box on">&#10003;</span>Otro: ${escapeHtml(report.otherPests)}</span>` : ''}
        </div>
        ${findings.length > 0 ? `
          <table class="nom256-table" style="margin-top:6px;">
            <thead><tr><th style="width:28px;">#</th><th>Rubro</th><th>Condición / Falla a mejorar</th><th>Área / Ubicación</th><th>Prioridad</th></tr></thead>
            <tbody>
              ${findings.map((f, idx) => `
                <tr>
                  <td class="mono fw-700">${idx + 1}</td>
                  <td>${escapeHtml(f.category)}</td>
                  <td class="fw-600">${escapeHtml(f.issue)}</td>
                  <td>${escapeHtml(f.area || 'General')}</td>
                  <td>${escapeHtml(f.priority || 'Preventiva')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : '<div><strong>Condiciones sanitarias y estructurales:</strong> Sin novedades / Conforme a norma.</div>'}
        ${report.sanitaryNotes ? `<div style="white-space:pre-line;margin-top:4px;"><strong>Observaciones adicionales:</strong> ${escapeHtml(report.sanitaryNotes)}</div>` : ''}
      </div>

      <div class="nom256-bar">3. Actividades Ejecutadas (${activities.length})</div>
      <table class="nom256-table">
        <thead><tr><th style="width:28px;">#</th><th>Actividad</th><th>Área</th><th>Plaga</th><th>Observaciones</th></tr></thead>
        <tbody>
          ${activities.map((a, idx) => `
            <tr>
              <td class="mono fw-700">${idx + 1}</td>
              <td class="fw-600">${escapeHtml(a.activity)}</td>
              <td>${escapeHtml(a.area || '—')}</td>
              <td>${escapeHtml(a.pest || 'General')}</td>
              <td>${escapeHtml(a.notes || 'Ejecutada conforme protocolo')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="nom256-bar">4. Pesticidas Aplicados (${chems.length})</div>
      ${chems.length > 0 ? `
        <table class="nom256-table">
          <thead><tr><th>#</th><th>Tipo</th><th>Producto</th><th>Laboratorio</th><th>Registro</th><th>Lote</th><th>Dosis / Cant. Real</th></tr></thead>
          <tbody>
            ${chems.map((c, idx) => `
              <tr>
                <td class="mono fw-700">${idx + 1}</td>
                <td>${escapeHtml(c.type || c.method || 'Plaguicida')}</td>
                <td class="fw-600">${escapeHtml(c.productName)}</td>
                <td>${escapeHtml(c.lab || '—')}</td>
                <td class="mono" style="font-size:10px;">${escapeHtml(c.registry || '—')}</td>
                <td class="mono" style="font-size:10px;">${escapeHtml(c.lot || '—')}</td>
                <td>${escapeHtml(c.dose || '')}${formatQuantityDisplay(c.qty, c.unit) ? ` (${escapeHtml(formatQuantityDisplay(c.qty, c.unit))})` : ''}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      ` : '<div class="nom256-box">Sin aplicación química registrada en este servicio.</div>'}

      ${devs.length > 0 || readings.length > 0 || showCroquis || devicePhotos.length > 0 ? `
        <div class="nom256-bar">5. Dispositivos, Estaciones QR, Croquis e Imágenes de Dispositivos</div>
        ${devs.length > 0 ? `
          <table class="nom256-table" style="margin-bottom:6px;">
            <thead><tr><th>#</th><th>Dispositivo</th><th>Marca / Modelo</th><th>Cant.</th><th>Ubicación</th><th>Estatus</th></tr></thead>
            <tbody>
              ${devs.map((d, idx) => `
                <tr>
                  <td class="mono fw-700">${idx + 1}</td>
                  <td class="fw-600">${escapeHtml(d.type)}</td>
                  <td>${escapeHtml(d.brand || '—')}</td>
                  <td class="mono fw-700">${escapeHtml(String(d.qty || '1'))}</td>
                  <td>${escapeHtml(d.area || '—')}</td>
                  <td>${escapeHtml(d.status || 'Revisado')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}
        ${readings.length > 0 ? `
          <table class="nom256-table" style="margin-bottom:6px;">
            <thead><tr><th style="width:28px;">#</th><th>Estación</th><th>Área</th><th>Estado / Actividad</th><th>Capturas / Especie</th><th>Observaciones</th></tr></thead>
            <tbody>
              ${readings.map((r, idx) => `
                <tr>
                  <td class="mono fw-700">${idx + 1}</td>
                  <td class="mono fw-700">${escapeHtml(r.code)}</td>
                  <td>${escapeHtml(r.area || '—')}</td>
                  <td class="fw-600">${escapeHtml(r.status)}</td>
                  <td>${r.captures > 0 ? `${r.captures} (${escapeHtml(r.pestType || '')})` : '—'}</td>
                  <td>${escapeHtml(r.notes || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : ''}
        ${showCroquis ? `
          <div class="nom256-box" style="margin-bottom:6px;">
            <div style="font-size:10px;font-weight:700;margin-bottom:4px;">Croquis de Ubicación de Estaciones${br.croquis?.title ? ` — ${escapeHtml(br.croquis.title)}` : ''} (${br.stations?.length || 0} dispositivos):</div>
            <div style="border:1px solid #cbd5e1;background:#fff;padding:4px;overflow:hidden;">
              ${renderCroquisSVG(br, { interactive: false, showSiteLabels: true, readings })}
            </div>
          </div>
        ` : ''}
        ${devicePhotos.length > 0 ? `
          <div class="nom256-box">
            <div style="font-size:10px;font-weight:700;margin-bottom:4px;">Evidencia Fotográfica de Dispositivos Revisados (${devicePhotos.length}):</div>
            <div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;">
              ${devicePhotos.slice(0, 6).map((p) => {
                const safeDevPh = sanitizeImageSrc(p.dataUrl);
                return `
                <div style="border:1px solid #cbd5e1;padding:4px;">
                  ${safeDevPh ? `<img src="${safeDevPh}" alt="${escapeHtml(p.caption)}" style="width:100%;height:78px;object-fit:cover;display:block;">` : ''}
                  <div style="font-size:9px;margin-top:3px;"><strong>${escapeHtml(p.stationCode ? `${p.stationCode} · ` : '')}${escapeHtml(p.deviceType || 'Dispositivo')}:</strong> ${escapeHtml(p.caption)}</div>
                </div>
              `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      ` : ''}

      <div class="nom256-bar">6. Recomendaciones y Evidencia Fotográfica de Fallas en General</div>
      <div class="nom256-box">
        <div><strong>Recomendaciones al cliente:</strong> ${escapeHtml(report.recommendations || '—')}</div>
        ${photos.length > 0 ? `
          <div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;margin-top:8px;">
            ${photos.slice(0, 6).map((p) => {
              const safePh = sanitizeImageSrc(p.dataUrl);
              return `
              <div style="border:1px solid #cbd5e1;padding:4px;">
                ${safePh ? `<img src="${safePh}" alt="${escapeHtml(p.caption)}" style="width:100%;height:78px;object-fit:cover;display:block;">` : ''}
                <div style="font-size:9px;margin-top:3px;"><strong>${escapeHtml(p.category)}:</strong> ${escapeHtml(p.caption)}</div>
              </div>
            `;
            }).join('')}
          </div>
        ` : ''}
      </div>

      <div style="margin-top:10px;padding:9px 12px;border:1.5px solid #0a14a8;border-left:4px solid #0a14a8;border-radius:6px;background:#eef2ff;color:#0f172a;font-size:10.5px;line-height:1.45;">
        <strong>Aviso importante para el cliente:</strong> Para garantizar la efectividad del servicio y prevenir futuras infestaciones, es indispensable corregir en tiempo y forma las observaciones indicadas en este reporte (fallas estructurales, de orden y de limpieza). Estas acciones complementan directamente los tratamientos realizados.
      </div>

      <div class="doc-sigs" style="margin-top:14px;${officerSig ? 'grid-template-columns:repeat(3, 1fr);' : ''}">
        ${officerSig ? `
          <div class="doc-sig-box">
            <img src="${officerSig}" alt="Firma responsable sanitario">
            <div class="fw-600">${escapeHtml(tenant.company.sanitaryOfficer)}</div>
            <div class="text-xs text-muted">Responsable Sanitario</div>
          </div>
        ` : ''}
        <div class="doc-sig-box">
          ${safeRepTechSig ? `<img src="${safeRepTechSig}" alt="Firma técnico">` : '<div style="height:44px;"></div>'}
          <div class="fw-600">${escapeHtml(tech?.name || 'Técnico')}</div>
          <div class="text-xs text-muted">Técnico Aplicador</div>
        </div>
        <div class="doc-sig-box">
          ${safeRepClientSig ? `<img src="${safeRepClientSig}" alt="Firma cliente">` : '<div style="height:44px;"></div>'}
          <div class="fw-600">${escapeHtml(report.clientSignerName || 'Cliente')}</div>
          <div class="text-xs text-muted">${escapeHtml(report.clientSignerRole || 'Recepción en sitio')}</div>
        </div>
      </div>
    </div>
  `;
}

function openSendReportEmailModal(wo, report) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const client = tenant.clients.find((c) => c.id === report.clientId);
  const branch = client?.branches.find((b) => b.id === report.branchId);
  const savedProvider = tenant.company.emailProvider || 'gmail';

  const defaultSubject = `Reporte de Servicio ${report.folio} — ${tenant.company.name}`;
  const cert = report.certificateId ? tenant.certificates.find((c) => c.id === report.certificateId) : null;
  const defaultBody = [
    `Hola ${client?.contactName || ''},`,
    '',
    `Compartimos el Reporte de Servicio en Campo ${report.folio} (OT ${wo?.folio || '—'}) para ${client?.businessName || ''} (${branch?.name || ''}):`,
    '',
    `Fecha: ${formatDate(report.date, region.locale)}`,
    `Horario en sitio: ${formatTimeShort(report.checkIn?.timestamp, region.locale)} a ${formatTimeShort(report.checkOut?.timestamp, region.locale)}`,
    `Áreas tratadas: ${report.areasTreated || wo?.areas || '—'}`,
    cert ? `Certificado emitido: ${cert.folio} (Próximo servicio: ${formatDate(cert.nextServiceDate, region.locale)})` : '',
    `Recomendaciones: ${report.recommendations || '—'}`,
    '',
    'Quedamos a tus órdenes para cualquier duda.',
    'Saludos,',
    `${tenant.company.name}`,
    tenant.company.phone ? `Tel: +${region.phonePrefix} ${tenant.company.phone}` : '',
    tenant.company.email ? `Email: ${tenant.company.email}` : ''
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');

  openModal({
    title: `Enviar Reporte ${report.folio} por Email`,
    size: 'md',
    bodyHtml: `
      <form id="rep-email-form">
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Servidor / App de Correo *</label>
            <select class="select" name="provider">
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
              <button type="button" class="btn btn-sm" id="rep-email-copy-btn">Copiar texto</button>
            </div>
            <textarea class="textarea" name="body" style="min-height:175px;">${escapeHtml(defaultBody)}</textarea>
          </div>
        </div>
        <div class="alert alert-info" style="margin-top:10px;margin-bottom:0;">
          <span>Al abrir tu correo, se descargará automáticamente el PDF <strong>Reporte-${escapeHtml(report.folio)}.pdf</strong> para que solo lo adjuntes.</span>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="rep-confirm-email-btn">${icon('mail', 15)} Abrir Correo y Descargar PDF</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#rep-email-copy-btn')?.addEventListener('click', async () => {
        const body = modalEl.querySelector('textarea[name="body"]')?.value || '';
        try {
          await navigator.clipboard.writeText(body);
          showToast('Texto copiado al portapapeles.', 'ok');
        } catch {
          showToast('Selecciona y copia el texto del recuadro.', 'info');
        }
      });

      modalEl.querySelector('#rep-confirm-email-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const form = modalEl.querySelector('#rep-email-form');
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
          htmlContent: buildFieldReportPrintableHTML(wo, report),
          fileName: `Reporte-${report.folio}`,
          category: 'Reportes de Campo',
          title: `Reporte ${report.folio} — ${client?.businessName || ''}`,
          clientId: client?.id || null,
          clientName: client?.businessName || 'General'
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

function renderCompletedReportView(container, wo, report, { navigate }) {
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const client = tenant.clients.find((c) => c.id === wo.clientId);
  const branch = client?.branches.find((b) => b.id === wo.branchId);
  const tech = tenant.technicians.find((t) => t.id === report.technicianId);

  const openPreview = () => openDocumentPreviewModal({
    title: `Reporte ${report.folio} — ${client?.businessName || ''}`,
    fileName: `Reporte-${report.folio}`,
    category: 'Reportes de Campo',
    clientId: client?.id || null,
    clientName: client?.businessName || 'General',
    htmlContent: buildFieldReportPrintableHTML(wo, report)
  });

  container.innerHTML = `
    <div class="tech-container" style="max-width:980px;">
      <div class="page-header">
        <div>
          <button class="btn btn-sm" id="back-wo-btn" style="margin-bottom:8px;">&larr; Volver al Registro de Reportes</button>
          <h2>Reporte <span class="mono">${escapeHtml(report.folio)}</span></h2>
          <p class="text-sm text-secondary">${escapeHtml(client?.businessName || '')} &bull; ${escapeHtml(branch?.name || '')}</p>
        </div>
        <div class="page-header-actions">
          <span class="badge badge-ok">Completado</span>
          <button class="btn" id="edit-rep-btn">${icon('edit', 15)} Editar</button>
          <button class="btn" id="email-rep-btn">${icon('mail', 15)} Email</button>
          <button class="btn btn-whatsapp" id="wa-rep-btn">${icon('message-circle', 15)} WA</button>
          <button class="btn" id="open-rep-pdf-btn">${icon('eye', 15)} Ver / Imprimir PDF</button>
          <button class="btn btn-primary" id="save-rep-pdf-btn">${icon('download', 15)} Guardar PDF</button>
          ${state.role === 'admin' && report.certificateId ? `<button class="btn btn-ok" id="open-rep-cert">${icon('award', 15)} Ver Certificado</button>` : ''}
        </div>
      </div>

      <div class="card">
        <div class="grid-3">
          <div><div class="text-xs text-muted">Técnico</div><div class="fw-600">${escapeHtml(tech?.name || '')}</div></div>
          <div><div class="text-xs text-muted">Check-in / Check-out</div><div class="text-xs mono">In: ${formatTimeShort(report.checkIn?.timestamp, region.locale)} &bull; Out: ${formatTimeShort(report.checkOut?.timestamp, region.locale)}</div></div>
          <div><div class="text-xs text-muted">Infestación / Reingreso</div><div class="text-xs fw-600">${escapeHtml(report.infestationFound || 'Preventivo')} (${Number(report.reentryHours ?? 2)} h)</div></div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:10px;">Pesticidas Aplicados (${(report.chemicalApplications || []).length})</h3>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Producto</th><th>Laboratorio</th><th>Registro</th><th>Lote</th><th>Dosis / Cant.</th></tr></thead>
            <tbody>
              ${(report.chemicalApplications || []).length === 0 ? '<tr><td colspan="5" class="text-muted">Sin aplicación química.</td></tr>' : report.chemicalApplications.map((a) => `
                <tr>
                  <td class="fw-600">${escapeHtml(a.productName)}</td>
                  <td>${escapeHtml(a.lab || '—')}</td>
                  <td class="mono">${escapeHtml(a.registry || '—')}</td>
                  <td class="mono">${escapeHtml(a.lot || '—')}</td>
                  <td>${escapeHtml(a.dose || '')}${formatQuantityDisplay(a.qty, a.unit) ? ` (${escapeHtml(formatQuantityDisplay(a.qty, a.unit))})` : ''}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:10px;">Estaciones QR (${(report.stationReadings || []).length})</h3>
        <div class="station-grid">
          ${(report.stationReadings || []).length === 0 ? '<p class="text-xs text-muted">Sin lecturas de estaciones QR.</p>' : report.stationReadings.map((r) => `
            <div class="station-card done">
              <div class="mono fw-700">${escapeHtml(r.code)} &bull; ${escapeHtml(r.status)}</div>
              <div class="text-xs text-muted">${escapeHtml(r.area)}</div>
              ${r.captures > 0 ? `<div class="text-xs text-danger fw-600">Capturas: ${r.captures} (${escapeHtml(r.pestType)})</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title" style="margin:0;">Fotos del Reporte (${(report.devicePhotos || []).length + (report.photos || []).length})</h3>
          <span class="text-xs text-muted">Puedes eliminar cualquier foto subida por error.</span>
        </div>
        ${((report.devicePhotos || []).length + (report.photos || []).length) === 0
          ? '<p class="text-xs text-muted" style="margin:0;">Este reporte no tiene fotos adjuntas.</p>'
          : `
            <div class="photo-grid">
              ${(report.devicePhotos || []).map((p, idx) => {
                const safeImg = sanitizeImageSrc(p.dataUrl);
                return `
                  <div class="photo-card">
                    ${safeImg ? `<img src="${safeImg}" alt="Foto dispositivo ${idx + 1}">` : ''}
                    <div class="photo-card-body">
                      <div class="text-xs fw-600" style="margin-bottom:4px;">${escapeHtml(p.stationCode ? `${p.stationCode} · ` : '')}${escapeHtml(p.deviceType || 'Dispositivo')}</div>
                      <div class="text-xs text-muted" style="margin-bottom:6px;">${escapeHtml(p.caption || 'Sin descripción')}</div>
                      <button type="button" class="btn btn-sm btn-danger btn-block allow-tech-delete" data-comp-del-dev-photo="${idx}">${icon('trash', 13)} Eliminar foto</button>
                    </div>
                  </div>
                `;
              }).join('')}
              ${(report.photos || []).map((p, idx) => {
                const safeImg = sanitizeImageSrc(p.dataUrl);
                return `
                  <div class="photo-card">
                    ${safeImg ? `<img src="${safeImg}" alt="Foto falla ${idx + 1}">` : ''}
                    <div class="photo-card-body">
                      <div class="text-xs fw-600" style="margin-bottom:4px;">${escapeHtml(p.category || 'Falla general')}</div>
                      <div class="text-xs text-muted" style="margin-bottom:6px;">${escapeHtml(p.caption || 'Sin descripción')}</div>
                      <button type="button" class="btn btn-sm btn-danger btn-block allow-tech-delete" data-comp-del-photo="${idx}">${icon('trash', 13)} Eliminar foto</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
      </div>

      <div class="alert alert-info" style="margin-top:4px;font-size:12.5px;line-height:1.45;">
        <div><strong>Aviso importante para el cliente:</strong> Para garantizar la efectividad del servicio y prevenir futuras infestaciones, es indispensable corregir en tiempo y forma las observaciones indicadas en este reporte (fallas estructurales, de orden y de limpieza). Estas acciones complementan directamente los tratamientos realizados.</div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-comp-del-dev-photo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!window.confirm('¿Eliminar esta foto del reporte?')) return;
      const nextDevPhotos = (report.devicePhotos || []).filter((_, i) => i !== Number(btn.dataset.compDelDevPhoto));
      const updated = store.updateServiceReport(report.id, { ...report, devicePhotos: nextDevPhotos });
      showToast('Foto eliminada del reporte.', 'info');
      renderCompletedReportView(container, wo, updated || { ...report, devicePhotos: nextDevPhotos }, { navigate });
    });
  });

  container.querySelectorAll('[data-comp-del-photo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!window.confirm('¿Eliminar esta foto del reporte?')) return;
      const nextPhotos = (report.photos || []).filter((_, i) => i !== Number(btn.dataset.compDelPhoto));
      const updated = store.updateServiceReport(report.id, { ...report, photos: nextPhotos });
      showToast('Foto eliminada del reporte.', 'info');
      renderCompletedReportView(container, wo, updated || { ...report, photos: nextPhotos }, { navigate });
    });
  });

  container.querySelector('#back-wo-btn')?.addEventListener('click', () => {
    viewMode = 'list';
    editingReportId = null;
    activeWorkOrderId = null;
    renderFieldReport(container, { navigate });
  });
  container.querySelector('#edit-rep-btn')?.addEventListener('click', () => {
    editingReportId = report.id;
    activeWorkOrderId = wo.id;
    viewMode = 'form';
    initDraftFromExistingReport(wo, report);
    renderFieldReport(container, { navigate });
  });
  container.querySelector('#email-rep-btn')?.addEventListener('click', () => openSendReportEmailModal(wo, report));
  container.querySelector('#wa-rep-btn')?.addEventListener('click', () => {
    const cert = report.certificateId ? tenant.certificates.find((c) => c.id === report.certificateId) : null;
    const msg = [
      `Hola ${client?.contactName || ''}, te compartimos el resumen del servicio realizado en ${client?.businessName || ''} (${branch?.name || ''}):`,
      `• Reporte: ${report.folio} (${formatDate(report.date, region.locale)})`,
      cert ? `• Certificado: ${cert.folio} (Vigencia al ${formatDate(cert.nextServiceDate, region.locale)})` : '',
      `• Áreas: ${report.areasTreated || wo?.areas || 'General'}`,
      `Saludos, ${tenant.company.name}`
    ].filter(Boolean).join('\n');
    window.open(buildWhatsAppUrl(client?.whatsapp, msg, region.phonePrefix), '_blank', 'noopener');
  });
  container.querySelector('#open-rep-pdf-btn')?.addEventListener('click', openPreview);
  container.querySelector('#save-rep-pdf-btn')?.addEventListener('click', () => saveDocumentPDF({
    htmlContent: buildFieldReportPrintableHTML(wo, report),
    fileName: `Reporte-${report.folio}`,
    category: 'Reportes de Campo',
    title: `Reporte ${report.folio} — ${client?.businessName || ''}`,
    clientId: client?.id || null,
    clientName: client?.businessName || 'General'
  }));
  container.querySelector('#open-rep-cert')?.addEventListener('click', () => navigate('certificates', { certId: report.certificateId }));
}

function renderReportsRegistry(container, { navigate }) {
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  const pendingOrders = (state.role === 'technician'
    ? tenant.workOrders.filter((w) => w.technicianId === tenant.currentTechId)
    : tenant.workOrders)
    .filter((w) => !w.reportId && w.status !== 'Cancelada');

  const q = reportSearch.trim().toLowerCase();
  const reports = (tenant.serviceReports || []).filter((r) => {
    if (state.role === 'technician' && r.technicianId !== tenant.currentTechId) return false;
    if (!q) return true;
    const cli = tenant.clients.find((c) => c.id === r.clientId);
    const tech = tenant.technicians.find((t) => t.id === r.technicianId);
    const wo = tenant.workOrders.find((w) => w.id === r.workOrderId);
    return (
      String(r.folio || '').toLowerCase().includes(q) ||
      String(wo?.folio || '').toLowerCase().includes(q) ||
      String(cli?.businessName || '').toLowerCase().includes(q) ||
      String(tech?.name || '').toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Reportes de Servicio en Campo</h2>
        <p class="text-muted text-sm">Registro histórico de reportes realizados, descarga PDF NOM-256 y captura de nuevos reportes.</p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn btn-primary" id="fr-new-report-btn">${icon('plus', 15)} Nuevo Reporte</button>
      </div>
    </div>

    ${pendingOrders.length > 0 ? `
      <div class="card" style="margin-bottom:14px;">
        <div class="card-header">
          <h3 class="card-title">Órdenes Pendientes de Reporte (${pendingOrders.length})</h3>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Folio OT</th><th>Cliente / Sucursal</th><th>Técnico</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              ${pendingOrders.map((wo) => {
                const cli = tenant.clients.find((c) => c.id === wo.clientId);
                const br = cli?.branches.find((b) => b.id === wo.branchId);
                const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
                return `
                  <tr>
                    <td class="mono fw-700">${escapeHtml(wo.folio)}</td>
                    <td>
                      <div class="fw-600">${escapeHtml(cli?.businessName || '—')}</div>
                      <div class="text-xs text-muted">${escapeHtml(br?.name || '')}</div>
                    </td>
                    <td class="text-sm">${escapeHtml(tech?.name || 'Sin asignar')}</td>
                    <td><span class="badge badge-info">${escapeHtml(wo.status)}</span></td>
                    <td style="text-align:right;">
                      <button type="button" class="btn btn-sm btn-primary" data-start-report="${wo.id}">${icon('smartphone', 14)} Llenar Reporte</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Registro de Reportes Realizados (${reports.length})</h3>
        <input type="search" class="input" id="fr-search-reports" placeholder="Buscar por folio, OT, cliente o técnico..." value="${escapeHtml(reportSearch)}" style="max-width:300px;">
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Folio Reporte</th>
              <th>Fecha</th>
              <th>OT Ref.</th>
              <th>Cliente / Sucursal</th>
              <th>Técnico</th>
              <th>Entrada / Salida</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${reports.length === 0 ? '<tr><td colspan="7" class="text-muted">Aún no hay reportes registrados.</td></tr>' : reports.map((r) => {
              const cli = tenant.clients.find((c) => c.id === r.clientId);
              const br = cli?.branches.find((b) => b.id === r.branchId);
              const tech = tenant.technicians.find((t) => t.id === r.technicianId);
              const wo = tenant.workOrders.find((w) => w.id === r.workOrderId);
              return `
                <tr>
                  <td class="mono fw-700">${escapeHtml(r.folio)}</td>
                  <td class="text-xs">${formatDate(r.date, region.locale)}</td>
                  <td class="mono text-xs">${escapeHtml(wo?.folio || '—')}</td>
                  <td>
                    <div class="fw-600">${escapeHtml(cli?.businessName || '—')}</div>
                    <div class="text-xs text-muted">${escapeHtml(br?.name || '')}</div>
                  </td>
                  <td class="text-sm">${escapeHtml(tech?.name || '—')}</td>
                  <td class="text-xs mono">${formatTimeShort(r.checkIn?.timestamp, region.locale)} - ${formatTimeShort(r.checkOut?.timestamp, region.locale)}</td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-sm" data-view-rep="${r.id}">${icon('eye', 14)} Ver</button>
                      <button type="button" class="btn btn-sm" data-edit-rep="${r.id}">${icon('edit', 14)} Editar</button>
                      <button type="button" class="btn btn-sm" data-email-rep="${r.id}">${icon('mail', 14)} Email</button>
                      <button type="button" class="btn btn-sm btn-primary" data-pdf-rep="${r.id}">${icon('download', 14)} PDF</button>
                      ${r.certificateId && state.role === 'admin' ? `<button type="button" class="btn btn-sm btn-ok" data-cert-rep="${r.certificateId}">${icon('award', 14)}</button>` : ''}
                      <button type="button" class="btn btn-sm btn-danger" data-del-rep="${r.id}" title="Eliminar reporte erróneo">${icon('trash', 14)}</button>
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

  container.querySelector('#fr-new-report-btn')?.addEventListener('click', () => {
    if (pendingOrders.length === 0) {
      showToast('No hay órdenes de trabajo pendientes de reporte. Crea primero una OT en Órdenes de Trabajo.', 'warn');
      return;
    }
    activeWorkOrderId = pendingOrders[0].id;
    viewMode = 'form';
    draft = null;
    renderFieldReport(container, { navigate });
  });

  container.querySelector('#fr-search-reports')?.addEventListener('input', (e) => {
    reportSearch = e.target.value;
    renderReportsRegistry(container, { navigate });
    const inp = container.querySelector('#fr-search-reports');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    }
  });

  container.querySelectorAll('[data-start-report]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeWorkOrderId = btn.dataset.startReport;
      viewMode = 'form';
      draft = null;
      renderFieldReport(container, { navigate });
    });
  });

  container.querySelectorAll('[data-view-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = store.getActiveTenant().serviceReports.find((r) => r.id === btn.dataset.viewRep);
      if (!rep) return;
      editingReportId = null;
      activeWorkOrderId = rep.workOrderId;
      viewMode = 'form';
      renderFieldReport(container, { navigate, params: { workOrderId: rep.workOrderId } });
    });
  });

  container.querySelectorAll('[data-edit-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = store.getActiveTenant().serviceReports.find((r) => r.id === btn.dataset.editRep);
      if (!rep) return;
      const wo = store.getActiveTenant().workOrders.find((w) => w.id === rep.workOrderId);
      if (!wo) return;
      editingReportId = rep.id;
      activeWorkOrderId = wo.id;
      viewMode = 'form';
      initDraftFromExistingReport(wo, rep);
      renderFieldReport(container, { navigate });
    });
  });

  container.querySelectorAll('[data-email-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = store.getActiveTenant().serviceReports.find((r) => r.id === btn.dataset.emailRep);
      if (!rep) return;
      const wo = store.getActiveTenant().workOrders.find((w) => w.id === rep.workOrderId) || { folio: '—', clientId: rep.clientId, branchId: rep.branchId };
      openSendReportEmailModal(wo, rep);
    });
  });

  container.querySelectorAll('[data-pdf-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = store.getActiveTenant().serviceReports.find((r) => r.id === btn.dataset.pdfRep);
      if (!rep) return;
      const wo = store.getActiveTenant().workOrders.find((w) => w.id === rep.workOrderId) || { folio: '—', clientId: rep.clientId, branchId: rep.branchId };
      const cli = store.getActiveTenant().clients.find((c) => c.id === rep.clientId);
      openDocumentPreviewModal({
        title: `Reporte ${rep.folio} — ${cli?.businessName || ''}`,
        fileName: `Reporte-${rep.folio}`,
        category: 'Reportes de Campo',
        clientId: cli?.id || null,
        clientName: cli?.businessName || 'General',
        htmlContent: buildFieldReportPrintableHTML(wo, rep)
      });
    });
  });

  container.querySelectorAll('[data-cert-rep]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('certificates', { certId: btn.dataset.certRep }));
  });

  container.querySelectorAll('[data-del-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rep = store.getActiveTenant().serviceReports.find((r) => r.id === btn.dataset.delRep);
      if (!rep) return;
      if (window.confirm(`¿Eliminar el reporte ${rep.folio}? Si fue un error, la Orden de Trabajo quedará disponible para volver a reportarse.`)) {
        store.deleteServiceReport(rep.id);
        showToast(`Reporte ${rep.folio} eliminado.`, 'info');
        renderReportsRegistry(container, { navigate });
      }
    });
  });
}

export function renderFieldReport(container, { navigate, params = {} }) {
  stopQrCameraScanner();
  const state = store.getState();
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  if (params.workOrderId) {
    activeWorkOrderId = params.workOrderId;
    viewMode = 'form';
  }

  if (viewMode === 'list') {
    renderReportsRegistry(container, { navigate });
    return;
  }

  const availableOrders = state.role === 'technician'
    ? tenant.workOrders.filter((w) => w.technicianId === tenant.currentTechId && w.status !== 'Cancelada')
    : tenant.workOrders.filter((w) => w.status !== 'Cancelada');

  if (!activeWorkOrderId || !tenant.workOrders.some((w) => w.id === activeWorkOrderId)) {
    const firstOpen = availableOrders.find((w) => w.status !== 'Completada') || availableOrders[0];
    activeWorkOrderId = firstOpen?.id || null;
    draft = null;
  }

  const wo = tenant.workOrders.find((w) => w.id === activeWorkOrderId);
  if (!wo) {
    container.innerHTML = `<div class="tech-container"><div class="card"><h3>Sin Órdenes disponibles</h3><button class="btn btn-primary" id="go-wo-btn">Ir a Órdenes</button></div></div>`;
    container.querySelector('#go-wo-btn')?.addEventListener('click', () => navigate('workOrders'));
    return;
  }

  if (wo.reportId && !editingReportId) {
    const completedRep = tenant.serviceReports.find((r) => r.id === wo.reportId);
    if (completedRep) {
      renderCompletedReportView(container, wo, completedRep, { navigate });
      return;
    }
  }

  if (!draft || draft.workOrderId !== wo.id) {
    initDraftForWorkOrder(wo);
  }

  const client = tenant.clients.find((c) => c.id === wo.clientId);
  const branch = client?.branches.find((b) => b.id === wo.branchId);
  const stations = branch?.stations || [];
  const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
  const currentStation = stations.find((s) => s.code === selectedStationCode) || stations[0];

  const actsPreview = draft.activities.filter((a) => a.activity);
  const pestsPreview = draft.pesticides.filter((p) => p.name.trim());
  const devsPreview = draft.devices.filter((d) => d.type || d.brand.trim());

  container.innerHTML = `
    <div class="tech-container" style="max-width:980px;">
      <div class="page-header">
        <div>
          <button type="button" class="btn btn-sm" id="fr-back-registry-btn" style="margin-bottom:6px;">&larr; Registro de Reportes</button>
          <h2>${editingReportId ? 'Editar Reporte de Servicio' : 'Reporte Exprés de Servicio'}</h2>
          <p class="text-xs text-secondary">OT <strong class="mono">${escapeHtml(wo.folio)}</strong> &bull; ${escapeHtml(client?.businessName || '')} (${escapeHtml(branch?.name || '')})</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          ${!editingReportId ? `
            <button type="button" class="btn btn-sm btn-primary" id="fr-quick-fill-btn" title="Llena en 1 clic Check-in, rutina estándar y estaciones sin actividad">
              ${icon('check', 14)} Llenado Rápido (30 seg)
            </button>
          ` : ''}
          ${editingReportId ? '' : `
            <select class="select" id="fr-wo-selector">
              ${availableOrders.filter((o) => !o.reportId).map((o) => {
                const c = tenant.clients.find((x) => x.id === o.clientId);
                return `<option value="${o.id}" ${o.id === wo.id ? 'selected' : ''}>${escapeHtml(o.folio)} — ${escapeHtml(c?.businessName || '')}</option>`;
              }).join('')}
            </select>
          `}
        </div>
      </div>

      <!-- 1. LLEGADA / SALIDA Y DIAGNÓSTICO RÁPIDO -->
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <h3 class="card-title" style="margin:0;">1. Llegada, Salida y Diagnóstico</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${draft.checkIn ? 'btn-ok' : 'btn-primary'}" id="btn-checkin">
              ${icon('map-pin', 14)} ${draft.checkIn ? `Check-in: ${formatTimeShort(draft.checkIn.timestamp, region.locale)}` : 'Marcar Llegada (Check-in)'}
            </button>
            <button type="button" class="btn btn-sm ${draft.checkOut ? 'btn-ok' : ''}" id="btn-checkout">
              ${icon('check-circle', 14)} ${draft.checkOut ? `Check-out: ${formatTimeShort(draft.checkOut.timestamp, region.locale)}` : 'Marcar Salida'}
            </button>
          </div>
        </div>

        <div class="form-grid" style="margin-bottom:8px;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Infestación encontrada</label>
            <select class="select" id="fr-infestation">
              ${['Preventivo / Bajo', 'Bajo', 'Medio', 'Alto (Crítico)'].map((lvl) => `<option value="${lvl}" ${draft.infestationFound === lvl ? 'selected' : ''}>${lvl}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Áreas tratadas</label>
            <input class="input" id="fr-areas" value="${escapeHtml(draft.areasTreated)}" placeholder="Ej. Cocina, almacén, perímetro">
          </div>
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Plagas detectadas</label>
          <div class="checkbox-grid" style="grid-template-columns:repeat(auto-fill, minmax(145px, 1fr));">
            ${NOM256_PEST_OPTIONS.map((p) => `
              <label class="checkbox-chip">
                <input type="checkbox" data-fr-pest="${escapeHtml(p)}" ${draft.pestTargets.includes(p) ? 'checked' : ''}>
                <span>${escapeHtml(p)}</span>
              </label>
            `).join('')}
            <label class="checkbox-chip">
              <input type="checkbox" id="fr-other-pest-chk" ${draft.otherPestsEnabled ? 'checked' : ''}>
              <span>Otro (especificar)</span>
            </label>
          </div>
          <input class="input" id="fr-other-pests" value="${escapeHtml(draft.otherPests)}" placeholder="Especifica otra(s) plaga(s)..." style="margin-top:6px;${draft.otherPestsEnabled ? '' : 'display:none;'}">
        </div>
      </div>

      <!-- 2. CONFIRMAR ACTIVIDADES, PESTICIDAS Y DISPOSITIVOS DE LA OT -->
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <h3 class="card-title" style="margin:0;">2. Trabajo Realizado (desde OT ${escapeHtml(wo.folio)})</h3>
          <button type="button" class="btn btn-sm ${editWorkOpen ? 'btn-primary' : ''}" id="toggle-edit-work-btn">
            ${icon('edit', 14)} ${editWorkOpen ? 'Ocultar edición' : 'Editar / Agregar extra'}
          </button>
        </div>

        <div class="alert" style="margin-bottom:8px;flex-direction:column;gap:4px;">
          <div class="text-xs"><strong>Actividades (${actsPreview.length}):</strong> ${actsPreview.length ? actsPreview.map((a) => `${escapeHtml(a.activity)} (${escapeHtml(a.area || 'General')})`).join(' · ') : 'Ninguna'}</div>
          <div class="text-xs"><strong>Pesticidas (${pestsPreview.length}):</strong> ${pestsPreview.length ? pestsPreview.map((p) => `${escapeHtml(p.name)}${p.lab ? ` [${escapeHtml(p.lab)}]` : ''}${formatQuantityDisplay(p.qty, p.unit) ? ` — ${escapeHtml(formatQuantityDisplay(p.qty, p.unit))}` : ''}`).join(' · ') : 'Ninguno'}</div>
          <div class="text-xs"><strong>Dispositivos (${devsPreview.length}):</strong> ${devsPreview.length ? devsPreview.map((d) => `${escapeHtml(d.type || d.brand)} (${escapeHtml(String(d.qty || '1'))})`).join(' · ') : 'Ninguno'}</div>
        </div>

        <label class="checkbox-chip" style="width:fit-content;">
          <input type="checkbox" id="fr-confirm-planned" ${draft.confirmPlanned ? 'checked' : ''}>
          <span><strong>Confirmo que se realizó conforme a lo programado en la OT</strong></span>
        </label>

        ${editWorkOpen ? `
          <div style="margin-top:12px;border-top:1px solid var(--border);padding-top:12px;">
            <div class="text-xs fw-700" style="margin-bottom:6px;">Actividades (hasta 5)</div>
            <div class="wo-slot-list" style="margin-bottom:12px;">
              ${draft.activities.map((a, idx) => `
                <div class="wo-slot-row wo-slot-activities ${a.activity ? 'is-filled' : ''}">
                  <div class="wo-slot-num">${idx + 1}</div>
                  <select class="select" data-fr-act-name="${idx}">
                    <option value="">-- Sin actividad --</option>
                    ${WO_ACTIVITIES.map((opt) => `<option value="${escapeHtml(opt)}" ${a.activity === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                    ${a.activity && !WO_ACTIVITIES.includes(a.activity) ? `<option value="${escapeHtml(a.activity)}" selected>${escapeHtml(a.activity)}</option>` : ''}
                  </select>
                  <input class="input" data-fr-act-area="${idx}" value="${escapeHtml(a.area)}" placeholder="Área">
                  <input class="input" data-fr-act-pest="${idx}" value="${escapeHtml(a.pest)}" placeholder="Plaga">
                  <input class="input" data-fr-act-notes="${idx}" value="${escapeHtml(a.notes)}" placeholder="Observación">
                </div>
              `).join('')}
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <span class="text-xs fw-700">Pesticidas aplicados (hasta 5)</span>
              <select class="select" id="fr-quick-inv" style="max-width:260px;font-size:12px;">
                <option value="">+ Cargar desde inventario...</option>
                ${(tenant.inventory || []).length === 0
                  ? '<option value="" disabled>(Sin productos en Inventario todavía)</option>'
                  : tenant.inventory.map((inv) => `<option value="${inv.id}">${escapeHtml(inv.name)} (${inv.stock} ${escapeHtml(inv.unit)})</option>`).join('')}
              </select>
            </div>
            <div class="wo-slot-list" style="margin-bottom:12px;">
              ${draft.pesticides.map((p, idx) => `
                <div class="wo-slot-row wo-slot-pesticides ${p.name ? 'is-filled' : ''}">
                  <div class="wo-slot-num">${idx + 1}</div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Tipo</span>
                    <select class="select" data-fr-pest-type="${idx}">
                      ${PESTICIDE_TYPES.map((t) => `<option value="${escapeHtml(t)}" ${p.type === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Producto</span>
                    <input class="input" data-fr-pest-name="${idx}" value="${escapeHtml(p.name)}" placeholder="Nombre producto">
                  </div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Laboratorio</span>
                    <input class="input" data-fr-pest-lab="${idx}" value="${escapeHtml(p.lab)}" placeholder="Laboratorio">
                  </div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Registro</span>
                    <input class="input mono" data-fr-pest-reg="${idx}" value="${escapeHtml(p.registry)}" placeholder="RSCO / Reg.">
                  </div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Lote</span>
                    <input class="input mono" data-fr-pest-lot="${idx}" value="${escapeHtml(p.lot || '')}" placeholder="Lote">
                  </div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Dosis</span>
                    <input class="input" data-fr-pest-dose="${idx}" value="${escapeHtml(p.dose)}" placeholder="Dosis">
                  </div>
                  <div class="wo-slot-field">
                    <span class="wo-slot-lbl">Cant.</span>
                    <input type="text" class="input" data-fr-pest-qty="${idx}" value="${escapeHtml(String(p.qty ?? ''))}" placeholder="Ej. 2 L / 50 g / 4 pzas">
                  </div>
                </div>
              `).join('')}
            </div>

            <div class="text-xs fw-700" style="margin-bottom:6px;">Dispositivos (hasta 5)</div>
            <div class="wo-slot-list">
              ${draft.devices.map((d, idx) => `
                <div class="wo-slot-row wo-slot-devices ${d.type || d.brand ? 'is-filled' : ''}">
                  <div class="wo-slot-num">${idx + 1}</div>
                  <select class="select" data-fr-dev-type="${idx}">
                    <option value="">-- Sin dispositivo --</option>
                    ${DEVICE_TYPES.map((t) => `<option value="${escapeHtml(t)}" ${d.type === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
                    ${d.type && !DEVICE_TYPES.includes(d.type) ? `<option value="${escapeHtml(d.type)}" selected>${escapeHtml(d.type)}</option>` : ''}
                  </select>
                  <input class="input" data-fr-dev-brand="${idx}" value="${escapeHtml(d.brand)}" placeholder="Marca">
                  <input type="number" min="1" class="input" data-fr-dev-qty="${idx}" value="${escapeHtml(String(d.qty || ''))}" placeholder="Cant.">
                  <input class="input" data-fr-dev-area="${idx}" value="${escapeHtml(d.area)}" placeholder="Ubicación">
                  <input class="input" data-fr-dev-status="${idx}" value="${escapeHtml(d.status || 'Colocado / Revisado')}" placeholder="Estatus">
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- 3. CONDICIONES SANITARIAS Y ESTRUCTURALES (SEMAFORIZADO RÁPIDO) -->
      <div class="card">
        <h3 class="card-title" style="margin-bottom:8px;">3. Condiciones Sanitarias y Estructurales</h3>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:8px;">
          ${SANITARY_CATEGORIES.map((cat) => {
            const st = draft.sanitaryState[cat.id];
            return `
              <div style="border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px 10px;background:${st.hasIssue ? 'var(--surface)' : 'var(--surface-alt)'};">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span class="fw-600 text-sm">${escapeHtml(cat.label)}</span>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-sm ${!st.hasIssue ? 'btn-ok' : ''}" data-san-mode="${cat.id}:ok">Sin novedad</button>
                    <button type="button" class="btn btn-sm ${st.hasIssue ? 'btn-warn' : ''}" data-san-mode="${cat.id}:issue">Con falla</button>
                  </div>
                </div>
                ${st.hasIssue ? `
                  <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);">
                    <div class="checkbox-grid" style="grid-template-columns:repeat(auto-fill, minmax(200px, 1fr));margin-bottom:8px;">
                      ${cat.items.map((item) => `
                        <label class="checkbox-chip">
                          <input type="checkbox" data-san-pick="${cat.id}:${escapeHtml(item)}" ${st.selected.includes(item) ? 'checked' : ''}>
                          <span>${escapeHtml(item)}</span>
                        </label>
                      `).join('')}
                    </div>
                    <div class="form-grid" style="margin-bottom:0;">
                      <input class="input" data-san-other="${cat.id}" value="${escapeHtml(st.other)}" placeholder="Otro (especificar falla en este rubro)...">
                      <input class="input" data-san-area="${cat.id}" value="${escapeHtml(st.area)}" placeholder="Área / Ubicación (ej. Cocina, Almacén)">
                      <select class="select" data-san-prio="${cat.id}">
                        ${['Preventiva', 'Media', 'Urgente / Crítica'].map((pr) => `<option value="${pr}" ${st.priority === pr ? 'selected' : ''}>Prioridad: ${pr}</option>`).join('')}
                      </select>
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
        <input class="input" id="fr-sanitary-notes" value="${escapeHtml(draft.sanitaryNotes)}" placeholder="Nota adicional de condiciones a mejorar (opcional)...">
      </div>

      <!-- 4. DISPOSITIVOS REVISADOS, CROQUIS Y FOTOS DE DISPOSITIVOS -->
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <h3 class="card-title" style="margin:0;">4. Dispositivos Revisados, Estaciones QR (${draft.stationReadings.length}/${stations.length}) y Croquis</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${qrToolsOpen ? 'btn-primary' : ''}" id="toggle-qr-tools-btn">${icon('qr-code', 14)} ${qrToolsOpen ? 'Ocultar QR / Croquis' : 'QR / Croquis'}</button>
            <label class="btn btn-sm btn-primary" style="cursor:pointer;">
              ${icon('camera', 14)} Subir Foto / Galería
              <input type="file" id="fr-dev-photo-input" accept="image/*" multiple style="display:none;">
            </label>
            <button type="button" class="btn btn-sm" id="fr-demo-dev-photo-btn">${icon('plus', 14)} Prueba Dispositivo</button>
          </div>
        </div>

        ${stations.length > 0 ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <button type="button" class="btn btn-sm btn-ok" data-mark-all="Sin actividad (sin consumo de cebos)">Sin actividad: no hay consumo</button>
            <button type="button" class="btn btn-sm" data-mark-all="Actividad menor (poco consumo de cebos)" style="border-color:#0ea5e9;color:#0369a1;">Actividad menor: poco consumo</button>
            <button type="button" class="btn btn-sm btn-warn" data-mark-all="Actividad moderada (consumo mitad de cebos)">Actividad moderada: mitad</button>
            <button type="button" class="btn btn-sm btn-danger" data-mark-all="Actividad mayor (total consumo de cebos)">Actividad mayor: consumo total</button>
          </div>
        ` : ''}

        <label class="checkbox-chip" style="width:fit-content;margin-bottom:8px;">
          <input type="checkbox" id="fr-include-croquis" ${draft.includeCroquis ? 'checked' : ''}>
          <span>Incluir croquis de ubicación de estaciones en el reporte PDF (${stations.length} estación/es)</span>
        </label>

        ${qrToolsOpen ? `
          <div style="margin-top:10px;border-top:1px solid var(--border);padding-top:10px;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <button type="button" class="btn btn-sm btn-primary" id="toggle-qr-scanner">${icon('qr-code', 14)} ${scannerOpen ? 'Ocultar Escáner' : 'Escáner QR'}</button>
              <button type="button" class="btn btn-sm ${croquisOpen ? 'btn-primary' : ''}" id="toggle-croquis-btn">${icon('map', 14)} ${croquisOpen ? 'Ocultar Croquis' : 'Ver / Editar Croquis'}</button>
              <button type="button" class="btn btn-sm" id="fr-print-qrs-btn">${icon('printer', 14)} Etiquetas QR (${stations.length})</button>
            </div>
            ${croquisOpen ? `<div class="card" style="background:var(--surface-alt);margin-bottom:8px;" id="fr-croquis-host"></div>` : ''}
            ${scannerOpen ? `
              <div class="qr-scanner-box" style="margin-bottom:8px;">
                <div style="position:relative;width:100%;max-width:340px;margin:0 auto 10px;border-radius:12px;overflow:hidden;background:#0f172a;aspect-ratio:4/3;">
                  <video id="qr-camera-video" autoplay playsinline muted style="width:100%;height:100%;object-fit:cover;display:block;"></video>
                  <div class="qr-reticle" style="position:absolute;inset:14%;pointer-events:none;background:transparent;"><div class="qr-scan-line"></div></div>
                </div>
                <div id="qr-camera-status" class="text-xs" style="color:#e2e8f0;margin-bottom:8px;">Iniciando cámara trasera...</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-bottom:6px;">
                  <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                    ${icon('camera', 13)} Tomar foto del QR
                    <input type="file" accept="image/*" capture="environment" id="qr-photo-fallback" style="display:none;">
                  </label>
                  ${stations.map((st) => `<button type="button" class="btn btn-sm ${selectedStationCode === st.code ? 'btn-ok' : ''}" data-sim-scan="${escapeHtml(st.code)}">${escapeHtml(st.code)}</button>`).join('')}
                </div>
              </div>
            ` : ''}
            ${stations.length > 0 ? `
              <div class="form-grid" style="margin-bottom:8px;">
                <select class="select" id="qr-station-select">
                  ${stations.map((st) => `<option value="${escapeHtml(st.code)}" ${st.code === selectedStationCode ? 'selected' : ''}>${escapeHtml(st.code)} — ${escapeHtml(st.type)} (${escapeHtml(st.area)})</option>`).join('')}
                </select>
                <select class="select" id="qr-status-select">
                  <option value="Sin actividad (sin consumo de cebos)">Sin actividad (no hay consumo de cebos)</option>
                  <option value="Actividad menor (poco consumo de cebos)">Actividad menor (poco consumo de cebos)</option>
                  <option value="Actividad moderada (consumo mitad de cebos)">Actividad moderada (se consumió mitad de cebos)</option>
                  <option value="Actividad mayor (total consumo de cebos)">Actividad mayor (total consumo de cebos)</option>
                  <option value="Captura">Captura</option>
                  <option value="Trampa dañada">Trampa dañada</option>
                </select>
                <input type="number" min="0" class="input" id="qr-captures-input" value="0" placeholder="Capturas">
                <select class="select" id="qr-pest-select">${PEST_TYPES.map((p) => `<option value="${p}">${p}</option>`).join('')}</select>
                <input class="input" id="qr-notes-input" placeholder="Observación (${escapeHtml(currentStation?.area || '')})">
                <button type="button" class="btn btn-primary" id="add-station-reading-btn">${icon('check', 14)} Guardar lectura</button>
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${draft.stationReadings.length > 0 ? `
          <div class="station-grid" style="margin-top:10px;">
            ${draft.stationReadings.map((r, idx) => `
              <div class="station-card done">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                  <span class="mono fw-700">${escapeHtml(r.code)}</span>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <label class="btn btn-sm" style="cursor:pointer;padding:2px 6px;min-height:24px;font-size:11px;" title="Subir foto de esta estación">
                      ${icon('camera', 12)} + Foto
                      <input type="file" accept="image/*" multiple data-station-photo="${escapeHtml(r.code)}" style="display:none;">
                    </label>
                    <button type="button" class="btn btn-sm btn-danger allow-tech-delete" data-del-reading="${idx}">${icon('trash', 13)}</button>
                  </div>
                </div>
                <div class="badge ${/Captura|Actividad mayor|Consumo alto|dañada/i.test(r.status) ? 'badge-danger' : /^Sin actividad/i.test(r.status) ? 'badge-ok' : 'badge-warn'}" style="margin-top:4px;">
                  ${escapeHtml(r.status)} ${r.captures > 0 ? `(${r.captures} ${escapeHtml(r.pestType)})` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${draft.devicePhotos.length > 0 ? `
          <div style="margin-top:12px;">
            <div class="text-xs fw-700" style="margin-bottom:6px;">Imágenes de Estaciones y Dispositivos Revisados (${draft.devicePhotos.length})</div>
            <div class="photo-grid">
              ${draft.devicePhotos.map((p, idx) => {
                const safeDevImg = sanitizeImageSrc(p.dataUrl);
                return `
                <div class="photo-card">
                  ${safeDevImg ? `<img src="${safeDevImg}" alt="Dispositivo ${idx + 1}">` : ''}
                  <div class="photo-card-body">
                    <input class="input" data-dev-photo-caption="${idx}" value="${escapeHtml(p.caption)}" placeholder="Ej. Cebadero CEB-01 limpio" style="margin-bottom:6px;">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <select class="select" data-dev-photo-station="${idx}" style="flex:1;min-width:95px;">
                        <option value="">Estación: General</option>
                        ${stations.map((st) => `<option value="${escapeHtml(st.code)}" ${p.stationCode === st.code ? 'selected' : ''}>${escapeHtml(st.code)}</option>`).join('')}
                      </select>
                      <select class="select" data-dev-photo-type="${idx}" style="flex:1;min-width:110px;">
                        ${['Cebadero', 'Trampa de captura', 'Lámpara UV', 'Estación / Otro'].map((t) => `<option value="${t}" ${p.deviceType === t ? 'selected' : ''}>${t}</option>`).join('')}
                      </select>
                      <button type="button" class="btn btn-sm btn-danger allow-tech-delete" data-del-dev-photo="${idx}" style="width:100%;margin-top:4px;">${icon('trash', 13)} Eliminar foto</button>
                    </div>
                  </div>
                </div>
              `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- 5. IMÁGENES DE FALLAS EN GENERAL -->
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <h3 class="card-title" style="margin:0;">5. Imágenes de Fallas en General (${draft.photos.length})</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <label class="btn btn-sm btn-primary" style="cursor:pointer;" title="Tomar foto con la cámara del celular">
              ${icon('camera', 14)} Tomar Foto
              <input type="file" id="fr-photo-camera-input" accept="image/*" capture="environment" multiple style="display:none;">
            </label>
            <label class="btn btn-sm btn-primary" style="cursor:pointer;" title="Elegir fotos guardadas en la galería del celular o computadora">
              ${icon('image', 14)} Subir de Galería
              <input type="file" id="fr-photo-input" accept="image/*" multiple style="display:none;">
            </label>
            <button type="button" class="btn btn-sm" id="fr-demo-photo-btn">${icon('plus', 14)} Prueba Falla</button>
          </div>
        </div>

        ${draft.photos.length > 0 ? `
          <div class="photo-grid" style="margin-top:10px;">
            ${draft.photos.map((p, idx) => {
              const safeEvImg = sanitizeImageSrc(p.dataUrl);
              return `
              <div class="photo-card">
                ${safeEvImg ? `<img src="${safeEvImg}" alt="Evidencia ${idx + 1}">` : ''}
                <div class="photo-card-body">
                  <input class="input" data-photo-caption="${idx}" value="${escapeHtml(p.caption)}" style="margin-bottom:6px;">
                  <div style="display:flex;gap:6px;">
                    <select class="select" data-photo-cat="${idx}">
                      ${['Estructural', 'Limpieza / Saneamiento', 'Almacenamiento', 'Operativa'].map((c) => `<option value="${c}" ${p.category === c ? 'selected' : ''}>${c}</option>`).join('')}
                    </select>
                    <button type="button" class="btn btn-sm btn-danger allow-tech-delete" data-del-photo="${idx}" style="width:100%;margin-top:4px;">${icon('trash', 13)} Eliminar foto</button>
                  </div>
                </div>
              </div>
            `;
            }).join('')}
          </div>
        ` : '<div class="text-xs text-muted" style="margin-top:6px;">Opcional: agrega fotos de grietas, humedad, coladeras u otras fallas detectadas.</div>'}
      </div>

      <!-- 6. CIERRE Y FIRMAS -->
      <div class="card">
        <h3 class="card-title" style="margin-bottom:8px;">6. Cierre y Firmas</h3>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Reingreso (horas)</label>
            <input type="number" step="0.5" min="0" class="input" id="fr-reentry" value="${draft.reentryHours}">
          </div>
          <div class="form-group">
            <label class="form-label">Encargado del Cliente (opcional)</label>
            <input class="input" id="fr-signer-name" value="${escapeHtml(draft.clientSignerName)}" placeholder="Dejar vacío si no hay personal en sitio">
          </div>
          <div class="form-group">
            <label class="form-label">Puesto del Encargado (opcional)</label>
            <input class="input" id="fr-signer-role" value="${escapeHtml(draft.clientSignerRole)}" placeholder="Ej. Encargado / Gerente">
          </div>
          <div class="form-group full">
            <label class="form-label">Recomendaciones Post-Servicio</label>
            <input class="input" id="fr-recommendations" value="${escapeHtml(draft.recommendations)}">
          </div>
        </div>

        <div class="grid-2" style="margin-top:6px;">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <label class="form-label" style="margin:0;">Firma del Técnico (opcional) ${draft.techSignature ? '<span class="badge badge-ok">Precargada</span>' : ''}</label>
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                <label class="btn btn-sm" style="cursor:pointer;" title="Subir firma digitalizada (foto PNG/JPG desde celular o computadora)">
                  ${icon('image', 13)} Subir Firma
                  <input type="file" id="fr-tech-sig-upload" accept="image/*" style="display:none;">
                </label>
                ${tech?.signatureDataUrl ? `<button type="button" class="btn btn-sm" id="fr-reload-tech-sig" title="Precargar la firma guardada del técnico asignado">Precargar</button>` : ''}
                <button type="button" class="btn btn-sm" id="clear-tech-sig">Limpiar</button>
              </div>
            </div>
            <div class="sig-box"><canvas id="tech-sig-canvas" class="sig-canvas"></canvas></div>
            <div class="text-xs text-muted" style="margin-top:4px;">Se precarga automáticamente al elegir al técnico asignado. También puedes dibujarla o subir una foto de tu firma.</div>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <label class="form-label" style="margin:0;">Firma del Cliente (opcional)</label>
              <button type="button" class="btn btn-sm" id="clear-client-sig">Limpiar</button>
            </div>
            <div class="sig-box"><canvas id="client-sig-canvas" class="sig-canvas"></canvas></div>
            <div class="text-xs text-muted" style="margin-top:4px;">Si no hay personal en sitio para recibir el servicio, puedes dejar este espacio vacío y enviar el reporte.</div>
          </div>
        </div>

        <button type="button" class="btn btn-ok btn-lg btn-block" id="submit-field-report-btn" style="margin-top:14px;">
          ${icon('shield-check', 19)} ${editingReportId ? 'Guardar Cambios del Reporte' : 'Finalizar Reporte, Generar PDF NOM-256 y Certificado'}
        </button>
      </div>
    </div>
  `;

  container.querySelector('#fr-back-registry-btn')?.addEventListener('click', () => {
    viewMode = 'list';
    editingReportId = null;
    draft = null;
    activeWorkOrderId = null;
    renderFieldReport(container, { navigate });
  });
  container.querySelector('#fr-wo-selector')?.addEventListener('change', (e) => {
    activeWorkOrderId = e.target.value;
    draft = null;
    renderFieldReport(container, { navigate });
  });

  // 1. Check-in / Check-out y Diagnóstico
  container.querySelector('#btn-checkin')?.addEventListener('click', () => captureGPS('checkIn', wo.id, () => renderFieldReport(container, { navigate })));
  container.querySelector('#btn-checkout')?.addEventListener('click', () => captureGPS('checkOut', wo.id, () => renderFieldReport(container, { navigate })));
  container.querySelector('#fr-infestation')?.addEventListener('change', (e) => { draft.infestationFound = e.target.value; });
  container.querySelector('#fr-areas')?.addEventListener('input', (e) => { draft.areasTreated = e.target.value; });
  container.querySelectorAll('[data-fr-pest]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const p = chk.dataset.frPest;
      if (chk.checked && !draft.pestTargets.includes(p)) draft.pestTargets.push(p);
      else if (!chk.checked) draft.pestTargets = draft.pestTargets.filter((x) => x !== p);
    });
  });
  const otherPestChk = container.querySelector('#fr-other-pest-chk');
  const otherPestInp = container.querySelector('#fr-other-pests');
  otherPestChk?.addEventListener('change', () => {
    draft.otherPestsEnabled = otherPestChk.checked;
    if (otherPestInp) {
      otherPestInp.style.display = otherPestChk.checked ? '' : 'none';
      if (otherPestChk.checked) otherPestInp.focus();
      else {
        otherPestInp.value = '';
        draft.otherPests = '';
      }
    }
  });
  otherPestInp?.addEventListener('input', (e) => { draft.otherPests = e.target.value; });

  // 2. Confirmar / Editar OT
  container.querySelector('#toggle-edit-work-btn')?.addEventListener('click', () => {
    editWorkOpen = !editWorkOpen;
    renderFieldReport(container, { navigate });
  });
  container.querySelector('#fr-confirm-planned')?.addEventListener('change', (e) => {
    draft.confirmPlanned = e.target.checked;
  });

  container.querySelector('#fr-quick-fill-btn')?.addEventListener('click', () => {
    if (!draft.checkIn) {
      draft.checkIn = {
        timestamp: new Date().toISOString(),
        lat: branch?.lat || 19.4326,
        lng: branch?.lng || -99.1332,
        gpsNote: 'Check-in rápido en sitio'
      };
    }
    draft.confirmPlanned = true;
    for (const cat of SANITARY_CATEGORIES) {
      for (const item of cat.items) {
        if (!draft.sanitaryState[item.id]?.status) {
          draft.sanitaryState[item.id] = { status: 'Bueno', priority: 'Baja' };
        }
      }
    }
    if (!String(draft.recommendations || '').trim()) {
      draft.recommendations = 'Servicio preventivo ejecutado conforme a programa MIP. Mantener limpieza y hermeticidad en accesos.';
    }
    if (stations.length > 0 && draft.stationReadings.length === 0) {
      draft.stationReadings = stations.map((st) => ({
        stationId: st.id || st.code,
        code: st.code,
        area: st.area || '',
        status: 'Sin actividad (no hay consumo de cebos)',
        captures: 0,
        pestType: PEST_TYPES[0],
        notes: 'Sin actividad (llenado rápido)'
      }));
    }
    showToast('¡Llenado rápido aplicado! Solo pide firma y presiona Finalizar Reporte.', 'ok', 4500);
    renderFieldReport(container, { navigate });
  });

  if (editWorkOpen) {
    for (let i = 0; i < 5; i += 1) {
      container.querySelector(`[data-fr-act-name="${i}"]`)?.addEventListener('change', (e) => {
        draft.activities[i].activity = e.target.value;
        draft.activities[i].done = Boolean(e.target.value);
      });
      container.querySelector(`[data-fr-act-area="${i}"]`)?.addEventListener('input', (e) => { draft.activities[i].area = e.target.value; });
      container.querySelector(`[data-fr-act-pest="${i}"]`)?.addEventListener('input', (e) => { draft.activities[i].pest = e.target.value; });
      container.querySelector(`[data-fr-act-notes="${i}"]`)?.addEventListener('input', (e) => { draft.activities[i].notes = e.target.value; });

      container.querySelector(`[data-fr-pest-type="${i}"]`)?.addEventListener('change', (e) => { draft.pesticides[i].type = e.target.value; });
      container.querySelector(`[data-fr-pest-name="${i}"]`)?.addEventListener('input', (e) => { draft.pesticides[i].name = e.target.value; });
      container.querySelector(`[data-fr-pest-lab="${i}"]`)?.addEventListener('input', (e) => { draft.pesticides[i].lab = e.target.value; });
      container.querySelector(`[data-fr-pest-reg="${i}"]`)?.addEventListener('input', (e) => { draft.pesticides[i].registry = e.target.value; });
      container.querySelector(`[data-fr-pest-lot="${i}"]`)?.addEventListener('input', (e) => { draft.pesticides[i].lot = e.target.value; });
      container.querySelector(`[data-fr-pest-dose="${i}"]`)?.addEventListener('input', (e) => { draft.pesticides[i].dose = e.target.value; });
      container.querySelector(`[data-fr-pest-qty="${i}"]`)?.addEventListener('input', (e) => { draft.pesticides[i].qty = e.target.value; });

      container.querySelector(`[data-fr-dev-type="${i}"]`)?.addEventListener('change', (e) => { draft.devices[i].type = e.target.value; });
      container.querySelector(`[data-fr-dev-brand="${i}"]`)?.addEventListener('input', (e) => { draft.devices[i].brand = e.target.value; });
      container.querySelector(`[data-fr-dev-qty="${i}"]`)?.addEventListener('input', (e) => { draft.devices[i].qty = e.target.value; });
      container.querySelector(`[data-fr-dev-area="${i}"]`)?.addEventListener('input', (e) => { draft.devices[i].area = e.target.value; });
      container.querySelector(`[data-fr-dev-status="${i}"]`)?.addEventListener('input', (e) => { draft.devices[i].status = e.target.value; });
    }
    container.querySelector('#fr-quick-inv')?.addEventListener('change', (e) => {
      const inv = tenant.inventory.find((x) => x.id === e.target.value);
      if (!inv) return;
      const idx = draft.pesticides.findIndex((p) => !p.name.trim());
      if (idx === -1) {
        showToast('Ya llenaste los 5 espacios de pesticidas.', 'warn');
        e.target.value = '';
        return;
      }
      const typeMatch = PESTICIDE_TYPES.find((t) => inv.category && t.toLowerCase().includes(inv.category.toLowerCase().slice(0, 6)));
      draft.pesticides[idx] = {
        inventoryId: inv.id,
        type: typeMatch || PESTICIDE_TYPES[0],
        name: inv.name,
        lab: inv.brand || '',
        registry: inv.registryCode || '',
        lot: inv.lot || '',
        dose: 'Conforme etiqueta',
        qty: '1',
        unit: inv.unit || 'ml',
        method: APPLICATION_METHODS[0]
      };
      showToast(`${inv.name} cargado en fila ${idx + 1}.`, 'ok');
      renderFieldReport(container, { navigate });
    });
  }

  // 3. Condiciones Sanitarias Semaforizadas
  container.querySelectorAll('[data-san-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [catId, mode] = btn.dataset.sanMode.split(':');
      draft.sanitaryState[catId].hasIssue = mode === 'issue';
      renderFieldReport(container, { navigate });
    });
  });
  container.querySelectorAll('[data-san-pick]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const idx = chk.dataset.sanPick.indexOf(':');
      const catId = chk.dataset.sanPick.slice(0, idx);
      const item = chk.dataset.sanPick.slice(idx + 1);
      const st = draft.sanitaryState[catId];
      if (chk.checked && !st.selected.includes(item)) st.selected.push(item);
      else if (!chk.checked) st.selected = st.selected.filter((x) => x !== item);
    });
  });
  container.querySelectorAll('[data-san-other]').forEach((inp) => inp.addEventListener('input', (e) => { draft.sanitaryState[inp.dataset.sanOther].other = e.target.value; }));
  container.querySelectorAll('[data-san-area]').forEach((inp) => inp.addEventListener('input', (e) => { draft.sanitaryState[inp.dataset.sanArea].area = e.target.value; }));
  container.querySelectorAll('[data-san-prio]').forEach((sel) => sel.addEventListener('change', (e) => { draft.sanitaryState[sel.dataset.sanPrio].priority = e.target.value; }));
  container.querySelector('#fr-sanitary-notes')?.addEventListener('input', (e) => { draft.sanitaryNotes = e.target.value; });

  // 4. Estaciones QR y Fotos
  container.querySelectorAll('[data-mark-all]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const statusLabel = btn.dataset.markAll;
      draft.stationReadings = stations.map((st) => ({
        stationId: st.id || st.code,
        code: st.code,
        area: st.area || '',
        status: statusLabel,
        captures: 0,
        pestType: PEST_TYPES[0],
        notes: statusLabel
      }));
      showToast(`${stations.length} estación(es) marcadas: "${statusLabel}".`, 'ok');
      renderFieldReport(container, { navigate });
    });
  });
  container.querySelector('#toggle-qr-tools-btn')?.addEventListener('click', () => {
    qrToolsOpen = !qrToolsOpen;
    if (!qrToolsOpen) {
      scannerOpen = false;
      stopQrCameraScanner();
    }
    renderFieldReport(container, { navigate });
  });
  container.querySelector('#toggle-qr-scanner')?.addEventListener('click', () => {
    scannerOpen = !scannerOpen;
    if (!scannerOpen) stopQrCameraScanner();
    renderFieldReport(container, { navigate });
  });
  container.querySelector('#toggle-croquis-btn')?.addEventListener('click', () => { croquisOpen = !croquisOpen; renderFieldReport(container, { navigate }); });
  container.querySelector('#fr-print-qrs-btn')?.addEventListener('click', () => { if (client && branch) printStationQRLabelsPDF(client, branch); });

  if (qrToolsOpen && scannerOpen) {
    startQrCameraScanner(container, {
      stations,
      onDetected(hit) {
        selectedStationCode = hit.code;
        scannerOpen = false;
        showToast(`QR leído: ${hit.code} — ${hit.type || 'Estación'}`, 'ok', 4000);
        renderFieldReport(container, { navigate });
      }
    });

    container.querySelector('#qr-photo-fallback')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        try {
          const w = Math.min(1000, img.naturalWidth || 800);
          const h = Math.round(((img.naturalHeight || 800) / (img.naturalWidth || 800)) * w);
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const cctx = c.getContext('2d');
          cctx.drawImage(img, 0, 0, w, h);
          const data = cctx.getImageData(0, 0, w, h);
          const qr = typeof window.jsQR === 'function' ? window.jsQR(data.data, w, h) : null;
          if (!qr?.data) {
            showToast('No se detectó un código QR claro en la foto. Intenta acercarte más.', 'warn', 4000);
            return;
          }
          const clean = String(qr.data).trim();
          const hit = stations.find((st) =>
            String(st.code || '').trim().toLowerCase() === clean.toLowerCase() ||
            String(st.qrCode || '').trim().toLowerCase() === clean.toLowerCase()
          );
          if (hit) {
            selectedStationCode = hit.code;
            scannerOpen = false;
            stopQrCameraScanner();
            showToast(`QR leído: ${hit.code} — ${hit.type || 'Estación'}`, 'ok', 4000);
            renderFieldReport(container, { navigate });
          } else {
            showToast(`QR "${clean}" leído, pero no coincide con una estación de esta sucursal.`, 'warn', 4500);
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.src = url;
    });
  }

  if (qrToolsOpen && croquisOpen && client && branch) {
    const croquisHost = container.querySelector('#fr-croquis-host');
    if (croquisHost) {
      mountCroquisEditor(croquisHost, {
        clientId: client.id,
        branchId: branch.id,
        readings: draft.stationReadings,
        onStationInspect(st) {
          selectedStationCode = st.code;
          showToast(`Estación ${st.code} seleccionada.`, 'ok');
          renderFieldReport(container, { navigate });
        },
        onChanged() {
          const freshStations = store.getActiveTenant().clients
            .find((c) => c.id === client.id)?.branches
            .find((b) => b.id === branch.id)?.stations || [];
          const sel = container.querySelector('#qr-station-select');
          if (sel) {
            if (!selectedStationCode && freshStations[0]) selectedStationCode = freshStations[0].code;
            sel.innerHTML = freshStations.map((st) => `<option value="${escapeHtml(st.code)}" ${st.code === selectedStationCode ? 'selected' : ''}>${escapeHtml(st.code)} — ${escapeHtml(st.type)} (${escapeHtml(st.area)})</option>`).join('');
          }
        }
      });
    }
  }

  container.querySelectorAll('[data-sim-scan]').forEach((btn) => btn.addEventListener('click', () => {
    selectedStationCode = btn.dataset.simScan;
    showToast(`QR leído: ${selectedStationCode}`, 'ok');
    renderFieldReport(container, { navigate });
  }));
  container.querySelector('#qr-station-select')?.addEventListener('change', (e) => { selectedStationCode = e.target.value; });
  container.querySelector('#add-station-reading-btn')?.addEventListener('click', () => {
    const code = container.querySelector('#qr-station-select').value;
    const st = stations.find((s) => s.code === code);
    const status = container.querySelector('#qr-status-select').value;
    const captures = Number(container.querySelector('#qr-captures-input').value || 0);
    const pestType = container.querySelector('#qr-pest-select').value;
    const notes = container.querySelector('#qr-notes-input').value.trim();
    if (status === 'Captura' && captures <= 0) { showToast('Indica la cantidad de capturas (> 0).', 'warn'); return; }
    const reading = { stationId: st?.id || code, code, area: st?.area || '', status, captures: status === 'Captura' ? captures : 0, pestType, notes };
    const idx = draft.stationReadings.findIndex((r) => r.code === code);
    if (idx >= 0) draft.stationReadings[idx] = reading;
    else draft.stationReadings.push(reading);
    showToast(`Estación ${code} registrada.`, 'ok');
    renderFieldReport(container, { navigate });
  });
  container.querySelectorAll('[data-del-reading]').forEach((btn) => btn.addEventListener('click', () => {
    draft.stationReadings.splice(Number(btn.dataset.delReading), 1);
    renderFieldReport(container, { navigate });
  }));

  container.querySelector('#fr-include-croquis')?.addEventListener('change', (e) => { draft.includeCroquis = e.target.checked; });
  container.querySelector('#fr-dev-photo-input')?.addEventListener('change', async (e) => {
    for (const f of Array.from(e.target.files || [])) {
      try {
        const dataUrl = await compressImageFile(f, 800, 0.72);
        const stCode = currentStation?.code || '';
        draft.devicePhotos.push({ id: generateId('dph'), dataUrl, stationCode: stCode, caption: `${stCode || 'Estación'} revisada`, deviceType: 'Cebadero' });
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
    renderFieldReport(container, { navigate });
  });
  container.querySelectorAll('[data-station-photo]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const code = inp.dataset.stationPhoto || '';
      for (const f of Array.from(e.target.files || [])) {
        try {
          const dataUrl = await compressImageFile(f, 800, 0.72);
          draft.devicePhotos.push({ id: generateId('dph'), dataUrl, stationCode: code, caption: `Estación ${code} revisada`, deviceType: 'Cebadero' });
        } catch (err) {
          showToast(err.message, 'danger');
        }
      }
      renderFieldReport(container, { navigate });
    });
  });
  container.querySelector('#fr-demo-dev-photo-btn')?.addEventListener('click', () => {
    const code = currentStation?.code || 'CEB-01';
    draft.devicePhotos.push({ id: generateId('dph'), dataUrl: generateDemoFindingPhoto(`Revisión ${code}`, code), stationCode: code, caption: `Revisión ${code}`, deviceType: 'Cebadero' });
    renderFieldReport(container, { navigate });
  });
  container.querySelectorAll('[data-dev-photo-caption]').forEach((inp) => inp.addEventListener('input', (e) => { draft.devicePhotos[Number(inp.dataset.devPhotoCaption)].caption = e.target.value; }));
  container.querySelectorAll('[data-dev-photo-station]').forEach((sel) => sel.addEventListener('change', (e) => { draft.devicePhotos[Number(sel.dataset.devPhotoStation)].stationCode = e.target.value; }));
  container.querySelectorAll('[data-dev-photo-type]').forEach((sel) => sel.addEventListener('change', (e) => { draft.devicePhotos[Number(sel.dataset.devPhotoType)].deviceType = e.target.value; }));
  container.querySelectorAll('[data-del-dev-photo]').forEach((btn) => btn.addEventListener('click', () => {
    if (!window.confirm('¿Eliminar esta foto del reporte?')) return;
    draft.devicePhotos.splice(Number(btn.dataset.delDevPhoto), 1);
    showToast('Foto eliminada.', 'info', 2200);
    renderFieldReport(container, { navigate });
  }));

  const handleFindingPhotoFiles = async (fileList) => {
    for (const f of Array.from(fileList || [])) {
      try {
        const dataUrl = await compressImageFile(f, 800, 0.72);
        draft.photos.push({ id: generateId('ph'), dataUrl, caption: 'Hallazgo en inspección', category: 'Estructural', priority: 'Media', actionStatus: 'Abierta' });
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
    renderFieldReport(container, { navigate });
  };
  container.querySelector('#fr-photo-input')?.addEventListener('change', (e) => handleFindingPhotoFiles(e.target.files));
  container.querySelector('#fr-photo-camera-input')?.addEventListener('change', (e) => handleFindingPhotoFiles(e.target.files));
  container.querySelector('#fr-demo-photo-btn')?.addEventListener('click', () => {
    const caption = 'Grieta en puerta de almacén';
    draft.photos.push({ id: generateId('ph'), dataUrl: generateDemoFindingPhoto(caption, currentStation?.code || 'Inspección'), caption, category: 'Estructural', priority: 'Alta', actionStatus: 'Abierta' });
    renderFieldReport(container, { navigate });
  });
  container.querySelectorAll('[data-photo-caption]').forEach((inp) => inp.addEventListener('input', (e) => { draft.photos[Number(inp.dataset.photoCaption)].caption = e.target.value; }));
  container.querySelectorAll('[data-photo-cat]').forEach((sel) => sel.addEventListener('change', (e) => { draft.photos[Number(sel.dataset.photoCat)].category = e.target.value; }));
  container.querySelectorAll('[data-del-photo]').forEach((btn) => btn.addEventListener('click', () => {
    if (!window.confirm('¿Eliminar esta foto del reporte?')) return;
    draft.photos.splice(Number(btn.dataset.delPhoto), 1);
    showToast('Foto eliminada.', 'info', 2200);
    renderFieldReport(container, { navigate });
  }));

  // 5. Cierre y Firmas
  container.querySelector('#fr-reentry')?.addEventListener('input', (e) => { draft.reentryHours = Number(e.target.value || 0); });
  container.querySelector('#fr-signer-name')?.addEventListener('input', (e) => { draft.clientSignerName = e.target.value; });
  container.querySelector('#fr-signer-role')?.addEventListener('input', (e) => { draft.clientSignerRole = e.target.value; });
  container.querySelector('#fr-recommendations')?.addEventListener('input', (e) => { draft.recommendations = e.target.value; });

  const techCanvas = container.querySelector('#tech-sig-canvas');
  const clientCanvas = container.querySelector('#client-sig-canvas');
  if (techCanvas) techPad = createSignaturePad(techCanvas, { initialDataUrl: draft.techSignature, onChange: (url) => { draft.techSignature = url; } });
  if (clientCanvas) clientPad = createSignaturePad(clientCanvas, { initialDataUrl: draft.clientSignature, onChange: (url) => { draft.clientSignature = url; } });
  container.querySelector('#clear-tech-sig')?.addEventListener('click', () => {
    draft.techSignature = '';
    techPad?.clear();
  });
  container.querySelector('#clear-client-sig')?.addEventListener('click', () => {
    draft.clientSignature = '';
    clientPad?.clear();
  });
  container.querySelector('#fr-reload-tech-sig')?.addEventListener('click', () => {
    if (!tech?.signatureDataUrl) {
      showToast('Este técnico no tiene firma guardada en Empresa y Técnicos.', 'warn');
      return;
    }
    draft.techSignature = tech.signatureDataUrl;
    techPad?.setImage(tech.signatureDataUrl);
    showToast('Firma del técnico precargada.', 'ok', 2200);
  });
  container.querySelector('#fr-tech-sig-upload')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const sigUrl = await compressLogoFile(file, 420, 160);
      draft.techSignature = sigUrl;
      techPad?.setImage(sigUrl);
      showToast('Firma del técnico cargada en este reporte.', 'ok', 2800);
    } catch (err) {
      showToast(err.message || 'No se pudo cargar la imagen de firma.', 'danger');
    }
  });

  container.querySelector('#submit-field-report-btn')?.addEventListener('click', () => {
    if (!draft.checkIn) {
      showToast('Marca primero tu llegada (Check-in) en el punto 1.', 'warn');
      return;
    }

    // Si el técnico dejó una lectura seleccionada en el panel QR sin pulsar "Guardar lectura", incluirla automáticamente
    if (qrToolsOpen && stations.length > 0) {
      const pendingCode = container.querySelector('#qr-station-select')?.value;
      const pendingStatus = container.querySelector('#qr-status-select')?.value;
      const pendingCaps = Number(container.querySelector('#qr-captures-input')?.value || 0);
      const pendingPest = container.querySelector('#qr-pest-select')?.value || PEST_TYPES[0];
      const pendingNotes = container.querySelector('#qr-notes-input')?.value.trim() || '';
      const alreadySaved = draft.stationReadings.some((r) => r.code === pendingCode);
      if (pendingCode && !alreadySaved && (pendingStatus !== 'Sin actividad' || pendingCaps > 0 || pendingNotes || draft.stationReadings.length === 0)) {
        const stObj = stations.find((s) => s.code === pendingCode);
        draft.stationReadings.push({
          stationId: stObj?.id || pendingCode,
          code: pendingCode,
          area: stObj?.area || '',
          status: pendingStatus || 'Sin actividad',
          captures: pendingStatus === 'Captura' ? pendingCaps : 0,
          pestType: pendingPest,
          notes: pendingNotes
        });
      }
    }

    const activitiesExecuted = draft.activities.filter((a) => a.activity);
    const chemicalApplications = draft.pesticides
      .filter((p) => p.name.trim())
      .map((p) => ({
        inventoryId: p.inventoryId || null,
        type: p.type,
        productName: p.name.trim(),
        lab: p.lab.trim(),
        registry: p.registry.trim(),
        lot: (p.lot || '').trim(),
        dose: p.dose.trim() || 'Conforme etiqueta',
        qty: String(p.qty ?? '').trim(),
        unit: p.unit || '',
        deductedFromStock: Boolean(p.deductedFromStock),
        method: p.method || p.type
      }));
    const devicesExecuted = draft.devices.filter((d) => d.type || d.brand.trim());

    const sanitaryFindings = [];
    for (const cat of SANITARY_CATEGORIES) {
      const st = draft.sanitaryState[cat.id];
      if (!st.hasIssue) continue;
      const catName = cat.label.replace(/^\d+\.\s*/, '');
      for (const issue of st.selected) {
        sanitaryFindings.push({ categoryId: cat.id, category: catName, issue, area: st.area.trim() || 'General', priority: st.priority });
      }
      if (st.other.trim()) {
        sanitaryFindings.push({ categoryId: cat.id, category: catName, issue: st.other.trim(), area: st.area.trim() || 'General', priority: st.priority });
      }
    }

    if (!draft.checkOut) {
      draft.checkOut = { ...draft.checkIn, timestamp: new Date().toISOString() };
    }

    const payload = {
      workOrderId: draft.workOrderId,
      checkIn: draft.checkIn,
      checkOut: draft.checkOut,
      infestationFound: draft.infestationFound,
      sanitaryFindings,
      sanitaryNotes: draft.sanitaryNotes.trim(),
      pestTargets: draft.pestTargets,
      otherPests: draft.otherPestsEnabled ? draft.otherPests.trim() : '',
      areasTreated: draft.areasTreated,
      activitiesExecuted,
      chemicalApplications,
      devicesExecuted,
      stationReadings: draft.stationReadings,
      includeCroquis: draft.includeCroquis,
      devicePhotos: draft.devicePhotos,
      photos: draft.photos,
      reentryHours: draft.reentryHours,
      recommendations: draft.recommendations,
      techSignature: draft.techSignature,
      clientSignature: draft.clientSignature,
      clientSignerName: draft.clientSignerName,
      clientSignerRole: draft.clientSignerRole
    };

    if (editingReportId) {
      const updated = store.updateServiceReport(editingReportId, payload);
      editingReportId = null;
      draft = null;
      activeWorkOrderId = null;
      showToast(`Reporte ${updated?.folio || ''} actualizado correctamente.`, 'ok', 4500);
      renderFieldReport(container, { navigate, params: { workOrderId: wo.id } });
    } else {
      const result = store.completeServiceReport(payload);
      draft = null;
      activeWorkOrderId = null;
      showToast(`Reporte ${result.report.folio} completado y Certificado ${result.certificate.folio} generado.`, 'ok', 5500);
      renderFieldReport(container, { navigate, params: { workOrderId: wo.id } });
    }
  });
}
