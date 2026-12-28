import { showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import { escapeHtml, sanitizeImageSrc } from '../utils.js';

export const DEFAULT_BRANDING = {
  primaryColor: '#0a14a8',
  themeMode: 'light',
  borderStyle: 'strong',
  cornerStyle: 'rounded',
  fontSize: 'normal',
  pdfFooterText: '',
  pdfUseBrandColor: true
};

const COLOR_PRESETS = [
  { name: 'Azul Plaggo (Oficial)', hex: '#0a14a8' },
  { name: 'Verde Sanitario', hex: '#15803d' },
  { name: 'Azul Marino', hex: '#1e3a8a' },
  { name: 'Turquesa Bio', hex: '#0f766e' },
  { name: 'Rojo Industrial', hex: '#b91c1c' },
  { name: 'Ámbar Técnico', hex: '#b45309' },
  { name: 'Grafito Ejecutivo', hex: '#334155' },
  { name: 'Negro Corporativo', hex: '#111827' }
];

function parseHex(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 10, g: 20, b: 168 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  };
}

function darkenHex(hex, factor = 0.22) {
  const { r, g, b } = parseHex(hex);
  const d = (v) => Math.max(0, Math.min(255, Math.round(v * (1 - factor))));
  return `#${[d(r), d(g), d(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function lightenHex(hex, amount = 0.42) {
  const { r, g, b } = parseHex(hex);
  const l = (v) => Math.max(0, Math.min(255, Math.round(v + (255 - v) * amount)));
  return `#${[l(r), l(g), l(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function isDarkHex(hex) {
  const { r, g, b } = parseHex(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 110;
}

function hexAlpha(hex, alpha = 0.12) {
  const { r, g, b } = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const THEME_STORAGE_KEY = 'plaggo_theme_mode_v1';

export const THEME_MODES = [
  { id: 'light', label: 'Claro', desc: 'Día / Blanco limpio', iconName: 'sun', bg: '#f4f6fc', card: '#ffffff', ink: '#0f172a', border: '#c7d2fe' },
  { id: 'dark', label: 'Oscuro', desc: 'Noche / Grafito', iconName: 'moon', bg: '#0b1120', card: '#141923', ink: '#f1f5f9', border: '#273449' },
  { id: 'warm', label: 'Cálido', desc: 'Crema / Sepia suave', iconName: 'sunset', bg: '#f4ecd4', card: '#fbf5e4', ink: '#2f2618', border: '#d9caa4' }
];

const THEME_CYCLE_ORDER = ['light', 'dark', 'warm'];
let themeTransitionTimer = null;

function isValidThemeMode(mode) {
  return THEME_CYCLE_ORDER.includes(mode);
}

export function getSavedUserThemeMode() {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeMode(val) ? val : null;
  } catch {
    return null;
  }
}

function saveUserThemeMode(mode) {
  try {
    if (isValidThemeMode(mode)) {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } else {
      localStorage.removeItem(THEME_STORAGE_KEY);
    }
  } catch {
    // Ignorar error de cuota localStorage
  }
}

export function getActiveThemeMode(company) {
  const userMode = getSavedUserThemeMode();
  if (userMode) return userMode;
  const companyMode = company?.branding?.themeMode;
  return isValidThemeMode(companyMode) ? companyMode : 'light';
}

export function getThemeMeta(mode) {
  return THEME_MODES.find((t) => t.id === mode) || THEME_MODES[0];
}

function spawnThemeWaveFallback(targetMode, originEl = null) {
  const colors = { light: '#f4f6fc', dark: '#0f1218', warm: '#f4ecd4' };
  const color = colors[targetMode] || colors.light;
  const rect = originEl?.getBoundingClientRect?.();
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
  const maxR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  const overlay = document.createElement('div');
  overlay.className = 'theme-wave-overlay';
  overlay.style.background = color;
  overlay.style.left = `${x}px`;
  overlay.style.top = `${y}px`;
  overlay.style.width = `${maxR * 2}px`;
  overlay.style.height = `${maxR * 2}px`;
  document.body.appendChild(overlay);

  requestAnimationFrame(() => {
    overlay.style.transform = 'translate(-50%, -50%) scale(1)';
    overlay.style.opacity = '0';
  });
  setTimeout(() => overlay.remove(), 800);
}

export function runThemeTransition(applyFn, { originEl = null, targetMode = null } = {}) {
  const root = document.documentElement;
  if (root.dataset.perf === 'lite') {
    applyFn();
    return;
  }
  const rect = originEl?.getBoundingClientRect?.();
  const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
  const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  // Forzar desactivación momentánea de transiciones CSS internas durante la captura View Transition
  if (typeof document.startViewTransition === 'function') {
    root.classList.remove('theme-transitioning');
    try {
      const vt = document.startViewTransition(() => {
        applyFn();
      });
      vt.ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`
            ]
          },
          {
            duration: 720,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)'
          }
        );
      }).catch(() => {});
      vt.finished.catch(() => {});
      return;
    } catch {
      // Fallback garantizado abajo
    }
  }

  clearTimeout(themeTransitionTimer);
  root.classList.add('theme-transitioning');
  spawnThemeWaveFallback(targetMode || root.dataset.theme || 'light', originEl);
  applyFn();
  themeTransitionTimer = setTimeout(() => {
    root.classList.remove('theme-transitioning');
  }, 780);
}

export function setThemeModeAnimated(mode, company = null, originEl = null) {
  const next = isValidThemeMode(mode) ? mode : 'light';
  saveUserThemeMode(next);
  runThemeTransition(() => {
    applyBrandingTheme(company, { overrideThemeMode: next });
  }, { originEl, targetMode: next });
  return next;
}

export function cycleThemeMode(company = null, originEl = null) {
  const current = getActiveThemeMode(company);
  const idx = THEME_CYCLE_ORDER.indexOf(current);
  const next = THEME_CYCLE_ORDER[(idx + 1) % THEME_CYCLE_ORDER.length];
  return setThemeModeAnimated(next, company, originEl);
}

export function getCompanyBranding(company) {
  return { ...DEFAULT_BRANDING, ...(company?.branding || {}) };
}

export function applyBrandingTheme(company, { overrideThemeMode = null } = {}) {
  const b = getCompanyBranding(company);
  const root = document.documentElement;
  const primary = /^#[0-9a-fA-F]{6}$/.test(b.primaryColor) ? b.primaryColor : DEFAULT_BRANDING.primaryColor;
  const mode = isValidThemeMode(overrideThemeMode)
    ? overrideThemeMode
    : (getSavedUserThemeMode() || (isValidThemeMode(b.themeMode) ? b.themeMode : 'light'));
  const hover = darkenHex(primary, 0.22);
  const soft = hexAlpha(primary, mode === 'dark' ? 0.24 : (mode === 'warm' ? 0.12 : 0.10));
  const focusRing = hexAlpha(primary, 0.24);

  root.dataset.theme = mode;
  root.dataset.fontSize = b.fontSize || 'normal';

  const subtleBorder = mode === 'dark' ? '#2c384b' : (mode === 'warm' ? '#d9caa4' : '#cbd5e1');
  const subtleFrame = mode === 'dark' ? '#2c384b' : (mode === 'warm' ? '#d9caa4' : '#d6dce8');
  const darkReadablePrimary = isDarkHex(primary) ? lightenHex(primary, 0.52) : primary;
  const strongFrame = mode === 'dark' ? darkReadablePrimary : (mode === 'warm' ? '#c9b484' : primary);

  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-hover', hover);
  root.style.setProperty('--primary-soft', soft);
  root.style.setProperty('--primary-text', mode === 'dark' ? darkReadablePrimary : primary);
  root.style.setProperty('--cobalt', primary);
  root.style.setProperty('--info', mode === 'dark' ? darkReadablePrimary : primary);
  root.style.setProperty('--info-soft', soft);
  root.style.setProperty('--accent-magenta', primary);
  root.style.setProperty('--focus-ring', focusRing);
  root.style.setProperty('--border-strong', b.borderStyle === 'strong' ? strongFrame : subtleBorder);
  root.style.setProperty('--frame-width', b.borderStyle === 'strong' ? '2px' : '1px');
  root.style.setProperty('--frame-color', b.borderStyle === 'strong' ? strongFrame : subtleFrame);
  root.style.setProperty('--radius', b.cornerStyle === 'sharp' ? '5px' : '14px');
  root.style.setProperty('--radius-sm', b.cornerStyle === 'sharp' ? '4px' : '9px');
  root.style.setProperty('--pdf-accent', b.pdfUseBrandColor ? primary : '#1e293b');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', mode === 'dark' ? '#0b1120' : (mode === 'warm' ? '#f4ecd4' : primary));
  }
}

export function renderCustomization(container) {
  const tenant = store.getActiveTenant();
  const draft = getCompanyBranding(tenant.company);
  draft.themeMode = getActiveThemeMode(tenant.company);

  function draw() {
    const activeCompany = store.getActiveTenant().company;
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>Personalización y Marca</h2>
          <p class="text-muted text-sm">Adapta colores, marcos, modo claro/oscuro, logotipo y pie de página de PDFs para <strong>${escapeHtml(activeCompany.name)}</strong>.</p>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn btn-sm" id="cust-reset-btn">${icon('refresh-cw', 14)} Restablecer estilo Plaggo MIP</button>
          <button type="button" class="btn btn-primary" id="cust-save-btn">${icon('check', 15)} Guardar Cambios</button>
        </div>
      </div>

      <div class="grid-2" style="align-items:start;">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">1. Color Principal de tu Marca</h3>
          </div>
          <p class="text-xs text-muted" style="margin-bottom:12px;">Cambia automáticamente el color de botones, pestañas, marcos y acentos de toda la aplicación.</p>
          <div class="color-swatch-grid">
            ${COLOR_PRESETS.map((p) => `
              <button type="button" class="color-swatch-btn ${draft.primaryColor.toLowerCase() === p.hex.toLowerCase() ? 'active' : ''}" data-preset-hex="${p.hex}">
                <span class="color-swatch-dot" style="background:${p.hex};"></span>
                <span>${escapeHtml(p.name)}</span>
              </button>
            `).join('')}
          </div>
          <div style="display:flex;align-items:center;gap:10px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);flex-wrap:wrap;">
            <label class="form-label" style="margin:0;">Color personalizado (exacto de tu logo):</label>
            <input type="color" id="cust-color-picker" value="${escapeHtml(draft.primaryColor)}" style="width:44px;height:36px;border:2px solid var(--primary);border-radius:8px;cursor:pointer;padding:2px;background:var(--surface);">
            <input type="text" class="input mono" id="cust-color-hex" value="${escapeHtml(draft.primaryColor)}" style="width:110px;min-height:36px;" maxlength="7" placeholder="#0a14a8">
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">2. Apariencia de la Interfaz</h3>
          </div>
          <div class="form-group">
            <label class="form-label">Modo de Pantalla (con transición animada)</label>
            <div class="theme-mode-grid" role="radiogroup" aria-label="Modo de pantalla">
              ${THEME_MODES.map((m) => `
                <button type="button" class="theme-mode-card ${draft.themeMode === m.id ? 'active' : ''}" data-theme-pick="${m.id}">
                  <span class="theme-mode-preview" style="background:${m.bg};border-color:${m.border};">
                    <span class="theme-mode-preview-bar" style="background:${m.card};border-color:${m.border};">
                      <span class="theme-mode-preview-dot" style="background:${m.ink};"></span>
                      <span class="theme-mode-preview-line" style="background:${m.ink};opacity:0.45;"></span>
                    </span>
                  </span>
                  <span class="theme-mode-label">${icon(m.iconName, 13)} ${escapeHtml(m.label)}</span>
                  <span class="text-xs text-muted">${escapeHtml(m.desc)}</span>
                </button>
              `).join('')}
            </div>
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label">Marcos y Líneas</label>
              <select class="select" id="cust-border-style">
                <option value="strong" ${draft.borderStyle === 'strong' ? 'selected' : ''}>Marcados (2px en color de marca)</option>
                <option value="subtle" ${draft.borderStyle === 'subtle' ? 'selected' : ''}>Sutiles (1px discreto)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Estilo de Esquinas</label>
              <select class="select" id="cust-corner-style">
                <option value="rounded" ${draft.cornerStyle === 'rounded' ? 'selected' : ''}>Redondeadas (Moderno)</option>
                <option value="sharp" ${draft.cornerStyle === 'sharp' ? 'selected' : ''}>Rectas (Ejecutivo)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Tamaño de Texto</label>
              <select class="select" id="cust-font-size">
                <option value="compact" ${draft.fontSize === 'compact' ? 'selected' : ''}>Compacto (más datos en pantalla)</option>
                <option value="normal" ${draft.fontSize === 'normal' ? 'selected' : ''}>Normal (recomendado)</option>
                <option value="large" ${draft.fontSize === 'large' ? 'selected' : ''}>Grande (lectura cómoda)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      <div class="grid-2" style="align-items:start;">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">3. Logotipo de tu Empresa</h3>
          </div>
          <p class="text-xs text-muted" style="margin-bottom:12px;">Se muestra en <strong>Resumen Operativo</strong> y en todos tus documentos PDF (Cotizaciones, OT, Reportes y Certificados).</p>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
            <div style="width:120px;height:64px;border:2px dashed var(--primary);border-radius:10px;display:grid;place-items:center;background:#ffffff;padding:6px;overflow:hidden;">
              ${sanitizeImageSrc(activeCompany.logoDataUrl)
                ? `<img src="${sanitizeImageSrc(activeCompany.logoDataUrl)}" alt="Logo" style="max-width:100%;max-height:100%;object-fit:contain;">`
                : '<span class="text-xs text-muted">Sin logo</span>'}
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <label class="btn btn-sm btn-primary" style="cursor:pointer;">
                ${icon('image', 14)} Subir / Cambiar Logo
                <input type="file" id="cust-logo-input" accept="image/*" style="display:none;">
              </label>
              ${activeCompany.logoDataUrl ? `<button type="button" class="btn btn-sm btn-danger" id="cust-logo-clear">Quitar</button>` : ''}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">4. Documentos PDF (Cotizaciones, OT, Reportes y Certificados)</h3>
          </div>
          <div class="form-group">
            <label class="checkbox-chip" style="justify-content:flex-start;">
              <input type="checkbox" id="cust-pdf-brand-color" ${draft.pdfUseBrandColor ? 'checked' : ''}>
              <span>Usar mi color de marca en los encabezados de los PDFs (desmarcar para impresión clásica en negro)</span>
            </label>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Pie de página personalizado en todos los PDFs (opcional)</label>
            <input class="input" id="cust-pdf-footer" value="${escapeHtml(draft.pdfFooterText || '')}" placeholder="Ej. www.tuempresa.com · Atención 24h · Garantía por escrito en todos nuestros servicios">
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Vista Previa en Vivo</h3>
          <span class="badge badge-primary">Cambios visibles al instante</span>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <button type="button" class="btn">Botón Estándar</button>
          <button type="button" class="btn btn-primary">${icon('plus', 14)} Botón Principal</button>
          <button type="button" class="btn btn-whatsapp">${icon('message-circle', 14)} WhatsApp</button>
          <button type="button" class="btn btn-danger" data-no-suction="1">${icon('trash', 14)} Eliminar</button>
          <span class="badge badge-primary">Etiqueta de Marca</span>
        </div>
        <div class="text-xs text-muted">Recuerda pulsar <strong>Guardar Cambios</strong> arriba para conservar tu diseño al cerrar o recargar el navegador.</div>
      </div>
    `;

    function previewNow(withAnimation = false, originEl = null) {
      if (withAnimation) {
        runThemeTransition(() => {
          applyBrandingTheme({ ...activeCompany, branding: draft }, { overrideThemeMode: draft.themeMode });
        }, { originEl, targetMode: draft.themeMode });
      } else {
        applyBrandingTheme({ ...activeCompany, branding: draft }, { overrideThemeMode: draft.themeMode });
      }
    }

    container.querySelectorAll('[data-preset-hex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.primaryColor = btn.dataset.presetHex;
        previewNow(true, btn);
        draw();
      });
    });

    container.querySelectorAll('[data-theme-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.themeMode = btn.dataset.themePick;
        saveUserThemeMode(draft.themeMode);
        previewNow(true, btn);
        const topBtn = document.getElementById('quick-theme-btn');
        if (topBtn) {
          const meta = getThemeMeta(draft.themeMode);
          topBtn.innerHTML = icon(meta.iconName, 15);
          topBtn.title = `Tema: ${meta.label} (clic para cambiar)`;
          topBtn.dataset.themeMode = meta.id;
        }
        container.querySelectorAll('[data-theme-pick]').forEach((card) => {
          card.classList.toggle('active', card.dataset.themePick === draft.themeMode);
        });
      });
    });

    container.querySelector('#cust-color-picker')?.addEventListener('input', (e) => {
      draft.primaryColor = e.target.value;
      const hexInp = container.querySelector('#cust-color-hex');
      if (hexInp) hexInp.value = draft.primaryColor;
      previewNow();
    });

    container.querySelector('#cust-color-hex')?.addEventListener('input', (e) => {
      const val = e.target.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
        draft.primaryColor = val;
        const picker = container.querySelector('#cust-color-picker');
        if (picker) picker.value = val;
        previewNow();
      }
    });

    container.querySelector('#cust-theme-mode')?.addEventListener('change', (e) => {
      draft.themeMode = e.target.value;
      previewNow();
    });
    container.querySelector('#cust-border-style')?.addEventListener('change', (e) => {
      draft.borderStyle = e.target.value;
      previewNow();
    });
    container.querySelector('#cust-corner-style')?.addEventListener('change', (e) => {
      draft.cornerStyle = e.target.value;
      previewNow();
    });
    container.querySelector('#cust-font-size')?.addEventListener('change', (e) => {
      draft.fontSize = e.target.value;
      previewNow();
    });
    container.querySelector('#cust-pdf-brand-color')?.addEventListener('change', (e) => {
      draft.pdfUseBrandColor = e.target.checked;
      previewNow();
    });
    container.querySelector('#cust-pdf-footer')?.addEventListener('input', (e) => {
      draft.pdfFooterText = e.target.value;
    });

    container.querySelector('#cust-logo-input')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 1.5 * 1024 * 1024) {
        showToast('El logotipo debe pesar menos de 1.5 MB.', 'warn');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        store.updateCompanyConfig({ logoDataUrl: String(reader.result || '') });
        showToast('Logotipo actualizado.', 'ok');
        draw();
      };
      reader.readAsDataURL(f);
    });

    container.querySelector('#cust-logo-clear')?.addEventListener('click', () => {
      store.updateCompanyConfig({ logoDataUrl: '' });
      showToast('Logotipo removido.', 'info');
      draw();
    });

    container.querySelector('#cust-save-btn')?.addEventListener('click', () => {
      draft.pdfFooterText = (container.querySelector('#cust-pdf-footer')?.value || '').trim();
      saveUserThemeMode(draft.themeMode);
      store.updateCompanyConfig({ branding: { ...draft } });
      previewNow(true);
      showToast('Personalización guardada correctamente.', 'ok');
    });

    container.querySelector('#cust-reset-btn')?.addEventListener('click', () => {
      Object.assign(draft, DEFAULT_BRANDING);
      saveUserThemeMode(DEFAULT_BRANDING.themeMode);
      store.updateCompanyConfig({ branding: { ...DEFAULT_BRANDING } });
      runThemeTransition(() => {
        applyBrandingTheme(store.getActiveTenant().company, { overrideThemeMode: DEFAULT_BRANDING.themeMode });
      });
      showToast('Diseño oficial Plaggo MIP restablecido.', 'ok');
      draw();
    });
  }

  draw();
}
