export function formatMoney(amount, region = { currencyCode: 'MXN', currencySymbol: '$', locale: 'es-MX' }) {
  const num = Number(amount || 0);
  try {
    const formatted = new Intl.NumberFormat(region.locale || 'es-MX', {
      style: 'currency',
      currency: region.currencyCode || 'MXN',
      minimumFractionDigits: ['CLP', 'PYG', 'COP'].includes(region.currencyCode) ? 0 : 2,
      maximumFractionDigits: ['CLP', 'PYG', 'COP'].includes(region.currencyCode) ? 0 : 2
    }).format(num);
    return `${formatted} ${region.currencyCode}`;
  } catch {
    return `${region.currencySymbol || '$'}${num.toFixed(2)} ${region.currencyCode || ''}`.trim();
  }
}

export function parseQuantityNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const str = String(raw ?? '').trim().replace(',', '.');
  const m = str.match(/^\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

export function formatQuantityDisplay(qty, unit = '') {
  const raw = String(qty ?? '').trim();
  if (!raw || raw === '0') return '';
  if (/[a-zA-Z]/.test(raw)) return raw;
  const cleanUnit = String(unit || '').trim();
  return cleanUnit ? `${raw} ${cleanUnit}` : raw;
}

export function formatDate(iso, locale = 'es-MX') {
  if (!iso) return '—';
  const clean = String(iso).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return String(iso);
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return d.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: '2-digit' });
}

export function formatDateTime(iso, locale = 'es-MX') {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso, days) {
  const base = iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`) : new Date();
  base.setDate(base.getDate() + Number(days || 0));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const day = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetween(isoA, isoB) {
  if (!isoA || !isoB) return 999;
  const a = new Date(`${String(isoA).slice(0, 10)}T00:00:00`);
  const b = new Date(`${String(isoB).slice(0, 10)}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

export function frequencyToDays(freq) {
  switch (freq) {
    case 'semanal': return 7;
    case 'quincenal': return 15;
    case 'mensual': return 30;
    case 'bimestral': return 60;
    default: return 30;
  }
}

export function calcTotals(items = [], taxRate = 16, discount = null, taxMode = 'add') {
  const subtotalRaw = items.reduce((acc, item) => {
    const qty = Number(item.qty || 0);
    const price = Number(item.unitPrice || 0);
    return acc + qty * price;
  }, 0);
  const rate = Number(taxRate || 0) / 100;
  const subtotalBeforeDiscount = Math.round(subtotalRaw * 100) / 100;
  let discountAmount = 0;
  if (discount && Number(discount.value) > 0) {
    const val = Number(discount.value);
    if (discount.type === 'percent') {
      discountAmount = Math.round(subtotalBeforeDiscount * (Math.min(100, Math.max(0, val)) / 100) * 100) / 100;
    } else if (discount.type === 'amount') {
      discountAmount = Math.min(subtotalBeforeDiscount, Math.max(0, Math.round(val * 100) / 100));
    }
  }
  const netAmount = Math.round((subtotalBeforeDiscount - discountAmount) * 100) / 100;
  let subtotal = netAmount;
  let tax = 0;
  let total = netAmount;
  let effectiveTaxRate = Number(taxRate || 0);

  if (taxMode === 'exempt' || rate <= 0) {
    effectiveTaxRate = 0;
  } else if (taxMode === 'included') {
    total = netAmount;
    subtotal = Math.round((total / (1 + rate)) * 100) / 100;
    tax = Math.round((total - subtotal) * 100) / 100;
  } else {
    subtotal = netAmount;
    tax = Math.round(subtotal * rate * 100) / 100;
    total = Math.round((subtotal + tax) * 100) / 100;
  }

  return { subtotalBeforeDiscount, discountAmount, subtotal, tax, total, taxRate: effectiveTaxRate, taxMode };
}

export function buildWhatsAppUrl(phone, message, phonePrefix = '52') {
  let digits = String(phone || '').replace(/\D/g, '');
  const cleanPrefix = String(phonePrefix || '52').replace(/\D/g, '');
  if (digits && !digits.startsWith(cleanPrefix) && digits.length <= 10) {
    digits = `${cleanPrefix}${digits}`;
  }
  const encoded = encodeURIComponent(message || '');
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildGoogleMapsUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || '')}`;
}

export function buildWazeUrl(address) {
  return `https://waze.com/ul?q=${encodeURIComponent(address || '')}&navigate=yes`;
}

export function hasScheduleOverlap(workOrders = [], technicianId, scheduledAt, excludeId = null) {
  if (!technicianId || !scheduledAt) return null;
  const targetTime = new Date(scheduledAt).getTime();
  if (Number.isNaN(targetTime)) return null;

  for (const wo of workOrders) {
    if (wo.id === excludeId) continue;
    if (wo.technicianId !== technicianId) continue;
    if (wo.status === 'Cancelada' || wo.status === 'Completada') continue;
    const otherTime = new Date(wo.scheduledAt).getTime();
    if (Number.isNaN(otherTime)) continue;
    if (Math.abs(otherTime - targetTime) < 60 * 60 * 1000) {
      return wo;
    }
  }
  return null;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeImageSrc(rawUrl) {
  const s = String(rawUrl ?? '').trim();
  if (!s) return '';
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) {
    return escapeHtml(s);
  }
  if (/^(https:\/\/|blob:|\.\/|\.\.\/|\/assets\/)/i.test(s) && !/[\r\n<>]/.test(s)) {
    return escapeHtml(s);
  }
  return '';
}

export function sanitizeDocUrl(rawUrl) {
  const s = String(rawUrl ?? '').trim();
  if (!s) return '';
  if (/^data:(application\/pdf|image\/(png|jpe?g|webp|gif));base64,[A-Za-z0-9+/=\s]+$/i.test(s)) {
    return escapeHtml(s);
  }
  if (/^(https:\/\/|blob:)/i.test(s) && !/[\r\n<>]/.test(s)) {
    return escapeHtml(s);
  }
  return '';
}

export function generateVerifyToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}${Math.random().toString(16).slice(2, 14)}`.slice(0, 32);
}

export function generateId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function nextFolio(list = [], prefix = 'FOL', year = new Date().getFullYear()) {
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`);
  let max = 0;
  for (const item of list) {
    const m = String(item.folio || '').match(pattern);
    if (m) {
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return `${prefix}-${year}-${String(max + 1).padStart(3, '0')}`;
}

export async function compressImageForUpload(file) {
  if (!file || typeof file !== 'object') return file;
  const type = String(file.type || '').toLowerCase();
  const size = Number(file.size || 0);
  // Omitir archivos que no son imagen, SVG o que ya pesan menos de 250 KB
  if (!type.startsWith('image/') || type === 'image/svg+xml' || size < 250 * 1024) {
    return file;
  }
  const compressor = typeof window !== 'undefined' ? window.imageCompression : null;
  if (typeof compressor !== 'function') {
    return file;
  }
  try {
    const compressed = await compressor(file, {
      maxSizeMB: 0.3,
      maxWidthOrHeight: 1600,
      fileType: 'image/jpeg',
      initialQuality: 0.75,
      useWebWorker: true
    });
    const baseName = String(file.name || 'imagen').replace(/\.[^.]+$/, '');
    const nextName = `${baseName}.jpg`;
    return new File([compressed], nextName, {
      type: 'image/jpeg',
      lastModified: Date.now()
    });
  } catch (err) {
    console.warn('Compresión de imagen omitida, se sube el archivo original:', err?.message || err);
    return file;
  }
}

export function compressImageFile(file, maxWidth = 800, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function generateDemoFindingPhoto(caption = 'Hallazgo en campo', stationCode = 'Área de inspección') {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ececf1';
  ctx.fillRect(0, 0, 640, 420);

  ctx.fillStyle = '#d8d6e2';
  ctx.fillRect(40, 40, 560, 290);
  ctx.strokeStyle = '#5c5366';
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, 560, 290);

  ctx.fillStyle = '#a59fb0';
  ctx.fillRect(210, 60, 220, 270);
  ctx.strokeStyle = '#e11d48';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(210, 315);
  ctx.lineTo(255, 305);
  ctx.lineTo(285, 322);
  ctx.lineTo(340, 310);
  ctx.stroke();

  ctx.strokeStyle = '#e11d48';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(280, 312, 42, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(28, 18, 36, 0.90)';
  ctx.fillRect(0, 340, 640, 80);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(`PLAGGO MIP: ${caption.slice(0, 46)}`, 18, 372);
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '14px monospace';
  ctx.fillText(`${stationCode} • ${new Date().toLocaleString('es')} • Evidencia de Prueba`, 18, 398);

  return canvas.toDataURL('image/jpeg', 0.78);
}

export function compressLogoFile(file, maxWidth = 420, maxHeight = 160) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el logotipo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido. Usa PNG, JPG o SVG.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function renderCompanyDocLogo(company, maxHeight = 58) {
  const safeSrc = sanitizeImageSrc(company?.logoDataUrl);
  if (!safeSrc) return '';
  return `<img src="${safeSrc}" alt="Logo ${escapeHtml(company?.name || '')}" style="max-height:${Number(maxHeight) || 58}px;max-width:170px;object-fit:contain;display:block;flex-shrink:0;">`;
}

export function renderCompanyContactLine(company, region) {
  const parts = [];
  if (company?.phone) parts.push(`Tel: +${escapeHtml(region?.phonePrefix || '52')} ${escapeHtml(company.phone)}`);
  if (company?.email) parts.push(`Email: ${escapeHtml(company.email)}`);
  if (company?.website) parts.push(escapeHtml(company.website));
  return parts.join(' &bull; ');
}

export function formatTimeShort(iso, locale = 'es-MX') {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function buildGpsMapUrl(gps) {
  if (!gps || typeof gps.lat !== 'number' || typeof gps.lng !== 'number') return '';
  return `https://www.google.com/maps?q=${gps.lat},${gps.lng}`;
}

export function captureQuickGps(timeoutMs = 3500) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6))
      }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
    );
  });
}

export function getWorkOrderActivityAlert(wo) {
  if (!wo || wo.status === 'Completada' || wo.status === 'Cancelada') return null;
  const now = Date.now();
  const scheduledMs = wo.scheduledAt ? new Date(wo.scheduledAt).getTime() : NaN;
  if (wo.status === 'Programada' && !Number.isNaN(scheduledMs)) {
    const diffMin = Math.floor((now - scheduledMs) / 60000);
    if (diffMin >= 15) {
      return { level: 'danger', label: `Sin actividad (+${diffMin} min)`, minutes: diffMin };
    }
  }
  if (wo.status === 'En camino') {
    const refMs = new Date(wo.enRouteAt || wo.scheduledAt).getTime();
    if (!Number.isNaN(refMs)) {
      const diffMin = Math.floor((now - refMs) / 60000);
      if (diffMin >= 60) {
        return { level: 'warn', label: `En camino sin llegar (${diffMin} min)`, minutes: diffMin };
      }
    }
  }
  if (wo.status === 'En sitio' && !wo.checkOut?.at) {
    const refMs = new Date(wo.checkIn?.at || wo.scheduledAt).getTime();
    if (!Number.isNaN(refMs)) {
      const diffMin = Math.floor((now - refMs) / 60000);
      if (diffMin >= 180) {
        return { level: 'warn', label: `Sin salida registrada (${diffMin} min)`, minutes: diffMin };
      }
    }
  }
  return null;
}

export const EMAIL_PROVIDERS = [
  { id: 'plaggo_auto', label: 'Envío Automático Plaggo MIP (Nube con PDF adjunto)', isCloudAuto: true },
  { id: 'gmail', label: 'Gmail / Google Workspace (Web)', buildUrl: (to, su, body) => `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}` },
  { id: 'outlook_live', label: 'Outlook / Hotmail / Live (Web)', buildUrl: (to, su, body) => `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}` },
  { id: 'outlook_office', label: 'Microsoft 365 / Outlook Empresarial (Web)', buildUrl: (to, su, body) => `https://outlook.office.com/mail/0/deeplink/compose?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}` },
  { id: 'yahoo', label: 'Yahoo Mail (Web)', buildUrl: (to, su, body) => `https://compose.mail.yahoo.com/?to=${encodeURIComponent(to)}&subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}` },
  { id: 'zoho', label: 'Zoho Mail (Correo Corporativo LATAM)', buildUrl: () => 'https://mail.zoho.com/zm/#mail/compose', copyFirst: true },
  { id: 'icloud', label: 'iCloud Mail (Apple)', buildUrl: () => 'https://www.icloud.com/mail/', copyFirst: true },
  { id: 'proton', label: 'Proton Mail', buildUrl: () => 'https://mail.proton.me/', copyFirst: true },
  { id: 'mailto', label: 'App de correo de mi PC / Celular (Outlook, Apple Mail, Thunderbird)', buildUrl: (to, su, body) => `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}` },
  { id: 'webmail', label: 'Otro Webmail Corporativo (Hostinger, GoDaddy, cPanel, Roundcube)', buildUrl: null, copyFirst: true }
];

export function encodeVerifyPayload(obj) {
  try {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  } catch {
    return '';
  }
}

export function decodeVerifyPayload(token) {
  try {
    const b64 = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

let sharedAudioCtx = null;

export function playNotificationTone(kind = 'info') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }

    const now = sharedAudioCtx.currentTime;
    const notes = kind === 'urgent'
      ? [880, 660, 880]
      : kind === 'ai'
        ? [587.33, 739.99, 880]
        : (kind === 'order' ? [587.33, 880] : [523.25, 659.25]);
    const stepSec = kind === 'ai' ? 0.095 : 0.13;
    const peakGain = kind === 'ai' ? 0.11 : 0.14;

    notes.forEach((freq, idx) => {
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * stepSec);
      gain.gain.setValueAtTime(0.001, now + idx * stepSec);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + idx * stepSec + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * stepSec + 0.20);
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + idx * stepSec);
      osc.stop(now + idx * stepSec + 0.21);
    });
  } catch {
    // Ignorar si el navegador bloquea reproducción automática de audio
  }
}
