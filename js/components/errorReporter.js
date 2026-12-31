// ============================================================================
// Plaggo MIP — Reporte Técnico de Errores (tipo Windows, 0 correos, ~0 MB)
// - Captura errores técnicos reales (window.onerror / unhandledrejection).
// - Exige una breve descripción de lo que se estaba haciendo antes de continuar.
// - No captura contraseñas, tokens JWT, correos ni datos privados de clientes.
// - Deduplica por huella para no molestar al usuario en bucles ni llenar la BD.
// ============================================================================

import { icon } from '../icons.js';
import { submitErrorReport } from '../supabaseClient.js';
import { escapeHtml } from '../utils.js';
import { showToast } from './modal.js';

export const APP_VERSION = 'v179';

const REPORTED_KEY = 'plaggo_err_reported_fps_v1';
let initialized = false;
let dialogOpen = false;
let contextGetters = { getRoute: () => '', getSession: () => null, isOffline: () => !navigator.onLine };

function sanitizeText(raw, maxLen = 500) {
  return String(raw || '')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[CORREO]')
    .replace(/#(portal|invite|quote|confirm|verify)=[^\s&]+/gi, '#$1=[OCULTO]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeStack(raw) {
  return String(raw || '')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[CORREO]')
    .replace(/#(portal|invite|quote|confirm|verify)=[^\s&)]+/gi, '#$1=[OCULTO]')
    .trim()
    .slice(0, 1200);
}

function hashFingerprint(input) {
  let h = 2166136261;
  const s = String(input || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `err_${(h >>> 0).toString(16)}`;
}

function getReportedSet() {
  try {
    const raw = sessionStorage.getItem(REPORTED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function markFingerprintReported(fp) {
  try {
    const set = getReportedSet();
    set.add(fp);
    const trimmed = Array.from(set).slice(-30);
    sessionStorage.setItem(REPORTED_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignorar si sessionStorage no está disponible
  }
}

function getDeviceInfo() {
  try {
    const ua = String(navigator.userAgent || '').slice(0, 140);
    const vp = `${window.innerWidth || 0}x${window.innerHeight || 0}`;
    return `${vp} | ${ua}`.slice(0, 200);
  } catch {
    return 'Desconocido';
  }
}

function shouldIgnoreError(message, stack, filename) {
  const msg = String(message || '').trim();
  const fn = String(filename || '').trim();
  const st = String(stack || '').trim();

  if (!msg) return true;
  if (/ResizeObserver loop/i.test(msg)) return true;
  if (/^Script error\.?$/i.test(msg) && !fn && !st) return true;
  if (/AbortError|The user aborted a request|cancelled/i.test(msg)) return true;
  if (/Failed to fetch|NetworkError|Load failed|Network request failed/i.test(msg)) return true;
  if (/chrome-extension:|moz-extension:|safari-extension:/i.test(fn + st)) return true;
  if (/errorReporter\.js/i.test(fn + st)) return true;
  // No interrumpir a clientes finales en pantallas públicas de portal/cotización/QR
  const hash = String(window.location.hash || '').toLowerCase();
  if (hash.startsWith('#portal=') || hash.startsWith('#quote=') || hash.startsWith('#confirm=') || hash.startsWith('#verify=')) {
    return true;
  }
  return false;
}

function ensureOverlayHost() {
  let host = document.getElementById('error-report-overlay-root');
  if (!host) {
    host = document.createElement('div');
    host.id = 'error-report-overlay-root';
    document.body.appendChild(host);
  }
  return host;
}

function openErrorDialog({ source = 'auto', message = '', stack = '', mandatory = true } = {}) {
  if (dialogOpen) return;
  const route = String(contextGetters.getRoute?.() || '').trim() || 'inicio';
  const session = contextGetters.getSession?.() || null;
  const cleanMsg = sanitizeText(message || (source === 'manual' ? 'Reporte manual de falla' : 'Error técnico inesperado'), 500);
  const cleanStack = sanitizeStack(stack || '');
  const fp = source === 'manual' ? '' : hashFingerprint(`${route}|${cleanMsg.slice(0, 140)}`);

  if (mandatory && fp && getReportedSet().has(fp)) return;

  dialogOpen = true;
  const host = ensureOverlayHost();
  const isManual = source === 'manual';

  host.innerHTML = `
    <div class="modal-backdrop" style="z-index:99999;backdrop-filter:blur(4px);" data-err-backdrop>
      <div class="modal modal-sm" role="alertdialog" aria-modal="true" aria-labelledby="err-rep-title" style="max-width:480px;">
        <div class="modal-header" style="align-items:flex-start;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="badge ${isManual ? 'badge-warn' : 'badge-danger'}" style="padding:6px 8px;">${icon('alert-triangle', 16)}</span>
            <div>
              <h3 id="err-rep-title" style="margin:0;font-size:16px;">${isManual ? 'Reportar una falla técnica' : 'Ocurrió un problema técnico'}</h3>
              <div class="text-xs text-muted">${isManual ? 'Envía los detalles directamente al soporte de Plaggo MIP.' : 'Para continuar, envíanos el reporte con una breve descripción.'}</div>
            </div>
          </div>
          ${mandatory ? '' : `<button type="button" class="btn btn-sm" id="err-rep-close" aria-label="Cerrar">${icon('x', 16)}</button>`}
        </div>
        <form id="err-rep-form">
          <div class="modal-body" style="display:flex;flex-direction:column;gap:12px;">
            <div class="alert ${isManual ? 'alert-info' : 'alert-warn'}" style="margin:0;">
              <div class="text-xs" style="line-height:1.45;">
                ${isManual
                  ? 'No se enviarán contraseñas ni datos de tus clientes. Solo la pantalla actual, tu navegador y lo que nos describas.'
                  : 'Este reporte es obligatorio y 100% confidencial: <strong>no incluye</strong> contraseñas ni datos de tus clientes, solo el código técnico para corregirlo rápido.'}
              </div>
            </div>

            <div class="form-group" style="margin:0;">
              <label class="form-label" for="err-rep-desc">¿Qué estabas haciendo cuando ocurrió? *</label>
              <textarea
                id="err-rep-desc"
                class="textarea"
                rows="3"
                required
                minlength="10"
                maxlength="600"
                placeholder="Ej. Estaba intentando guardar una orden de trabajo y al presionar Guardar apareció este error..."
              ></textarea>
              <div class="text-xs text-muted" style="margin-top:4px;">Mínimo 10 caracteres.</div>
            </div>

            ${cleanMsg && !isManual ? `
              <details style="font-size:11.5px;color:var(--text-muted);background:var(--surface-alt);border:1px solid var(--border);border-radius:8px;padding:8px 10px;">
                <summary style="cursor:pointer;font-weight:600;">Ver detalle técnico (${escapeHtml(route)})</summary>
                <div class="mono" style="margin-top:6px;word-break:break-word;white-space:pre-wrap;font-size:10.5px;">${escapeHtml(cleanMsg)}</div>
              </details>
            ` : ''}

            <div id="err-rep-status" class="text-xs" style="display:none;"></div>
          </div>
          <div class="modal-footer" style="justify-content:flex-end;gap:8px;">
            ${mandatory ? '' : `<button type="button" class="btn" id="err-rep-cancel">Cancelar</button>`}
            <button type="button" class="btn" id="err-rep-continue-offline" style="display:none;">Continuar sin enviar</button>
            <button type="submit" class="btn btn-primary" id="err-rep-submit">${icon('upload', 14)} ${isManual ? 'Enviar reporte' : 'Enviar reporte y continuar'}</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const closeOverlay = () => {
    host.innerHTML = '';
    dialogOpen = false;
  };

  if (!mandatory) {
    host.querySelector('#err-rep-close')?.addEventListener('click', closeOverlay);
    host.querySelector('#err-rep-cancel')?.addEventListener('click', closeOverlay);
    host.querySelector('[data-err-backdrop]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeOverlay();
    });
  }

  host.querySelector('#err-rep-continue-offline')?.addEventListener('click', () => {
    if (fp) markFingerprintReported(fp);
    closeOverlay();
  });

  const descInput = host.querySelector('#err-rep-desc');
  setTimeout(() => descInput?.focus(), 60);

  host.querySelector('#err-rep-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const desc = String(descInput?.value || '').trim();
    const statusEl = host.querySelector('#err-rep-status');
    const submitBtn = host.querySelector('#err-rep-submit');
    const fallbackBtn = host.querySelector('#err-rep-continue-offline');

    if (desc.length < 10) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.color = 'var(--danger)';
        statusEl.textContent = 'Por favor escribe una breve descripción (mínimo 10 caracteres).';
      }
      descInput?.focus();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando reporte...';
    }
    if (statusEl) statusEl.style.display = 'none';

    const res = await submitErrorReport({
      source,
      route,
      errorMessage: cleanMsg,
      errorStack: cleanStack,
      userDescription: desc,
      deviceInfo: getDeviceInfo(),
      appVersion: APP_VERSION,
      fingerprint: fp,
      reporterName: session?.name || '',
      userRole: session?.role || ''
    });

    if (!res?.ok) {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `${icon('upload', 14)} Reintentar envío`;
      }
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.style.color = 'var(--danger)';
        statusEl.textContent = res?.error || 'Sin conexión para enviar el reporte en este momento.';
      }
      if (fallbackBtn) fallbackBtn.style.display = 'inline-flex';
      return;
    }

    if (fp) markFingerprintReported(fp);
    closeOverlay();
    showToast('¡Gracias! Tu reporte fue enviado al equipo técnico de Plaggo MIP.', 'ok', 4500);
  });
}

export function openManualErrorReportModal() {
  openErrorDialog({
    source: 'manual',
    message: 'Reporte manual del usuario',
    stack: '',
    mandatory: false
  });
}

export function reportTechnicalError(message, stack = '') {
  if (contextGetters.isOffline?.()) return;
  if (shouldIgnoreError(message, stack, '')) return;
  openErrorDialog({ source: 'auto', message, stack, mandatory: true });
}

export function initErrorReporter({ getRoute, getSession, isOffline } = {}) {
  if (typeof getRoute === 'function') contextGetters.getRoute = getRoute;
  if (typeof getSession === 'function') contextGetters.getSession = getSession;
  if (typeof isOffline === 'function') contextGetters.isOffline = isOffline;

  if (initialized) return;
  initialized = true;

  window.addEventListener('error', (event) => {
    if (contextGetters.isOffline?.()) return;
    const msg = event?.message || event?.error?.message || '';
    const stack = event?.error?.stack || `${event?.filename || ''}:${event?.lineno || 0}:${event?.colno || 0}`;
    if (shouldIgnoreError(msg, stack, event?.filename || '')) return;
    openErrorDialog({ source: 'auto', message: msg, stack, mandatory: true });
  });

  window.addEventListener('unhandledrejection', (event) => {
    if (contextGetters.isOffline?.()) return;
    const reason = event?.reason;
    const msg = typeof reason === 'string'
      ? reason
      : (reason?.message || String(reason || ''));
    const stack = reason?.stack || '';
    if (shouldIgnoreError(msg, stack, '')) return;
    openErrorDialog({ source: 'auto', message: msg, stack, mandatory: true });
  });
}
