import { showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import { escapeHtml } from '../utils.js';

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

function hexAlpha(hex, alpha = 0.12) {
  const { r, g, b } = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getCompanyBranding(company) {
  return { ...DEFAULT_BRANDING, ...(company?.branding || {}) };
}

export function applyBrandingTheme(company) {
  const b = getCompanyBranding(company);
  const root = document.documentElement;
  const primary = /^#[0-9a-fA-F]{6}$/.test(b.primaryColor) ? b.primaryColor : DEFAULT_BRANDING.primaryColor;
  const hover = darkenHex(primary, 0.22);
  const soft = hexAlpha(primary, b.themeMode === 'dark' ? 0.24 : 0.10);
  const focusRing = hexAlpha(primary, 0.24);

  root.dataset.theme = b.themeMode === 'dark' ? 'dark' : 'light';
  root.dataset.fontSize = b.fontSize || 'normal';

  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-hover', hover);
  root.style.setProperty('--primary-soft', soft);
  root.style.setProperty('--cobalt', primary);
  root.style.setProperty('--info', primary);
  root.style.setProperty('--info-soft', soft);
  root.style.setProperty('--accent-magenta', primary);
  root.style.setProperty('--focus-ring', focusRing);
  root.style.setProperty('--border-strong', b.borderStyle === 'strong' ? primary : (b.themeMode === 'dark' ? '#334155' : '#cbd5e1'));
  root.style.setProperty('--frame-width', b.borderStyle === 'strong' ? '2px' : '1px');
  root.style.setProperty('--frame-color', b.borderStyle === 'strong' ? primary : (b.themeMode === 'dark' ? '#334155' : '#d6dce8'));
  root.style.setProperty('--radius', b.cornerStyle === 'sharp' ? '5px' : '14px');
  root.style.setProperty('--radius-sm', b.cornerStyle === 'sharp' ? '4px' : '9px');
  root.style.setProperty('--pdf-accent', b.pdfUseBrandColor ? primary : '#1e293b');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', primary);
}

export function renderCustomization(container) {
  const tenant = store.getActiveTenant();
  const draft = getCompanyBranding(tenant.company);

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
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label">Modo de Pantalla</label>
              <select class="select" id="cust-theme-mode">
                <option value="light" ${draft.themeMode === 'light' ? 'selected' : ''}>Modo Claro (Día)</option>
                <option value="dark" ${draft.themeMode === 'dark' ? 'selected' : ''}>Modo Oscuro (Noche)</option>
              </select>
            </div>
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
              ${activeCompany.logoDataUrl
                ? `<img src="${escapeHtml(activeCompany.logoDataUrl)}" alt="Logo" style="max-width:100%;max-height:100%;object-fit:contain;">`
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
          <button type="button" class="btn btn-danger">${icon('trash', 14)} Eliminar</button>
          <span class="badge badge-primary">Etiqueta de Marca</span>
        </div>
        <div class="text-xs text-muted">Recuerda pulsar <strong>Guardar Cambios</strong> arriba para conservar tu diseño al cerrar o recargar el navegador.</div>
      </div>
    `;

    function previewNow() {
      applyBrandingTheme({ ...activeCompany, branding: draft });
    }

    container.querySelectorAll('[data-preset-hex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.primaryColor = btn.dataset.presetHex;
        previewNow();
        draw();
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
      store.updateCompanyConfig({ branding: { ...draft } });
      applyBrandingTheme(store.getActiveTenant().company);
      showToast('Personalización guardada correctamente.', 'ok');
    });

    container.querySelector('#cust-reset-btn')?.addEventListener('click', () => {
      Object.assign(draft, DEFAULT_BRANDING);
      store.updateCompanyConfig({ branding: { ...DEFAULT_BRANDING } });
      applyBrandingTheme(store.getActiveTenant().company);
      showToast('Diseño oficial Plaggo MIP restablecido.', 'ok');
      draw();
    });
  }

  draw();
}
