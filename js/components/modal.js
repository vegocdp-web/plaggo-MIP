import { icon } from '../icons.js';
import { escapeHtml } from '../utils.js';

let escHandler = null;
let closeTimer = null;

function detachEsc() {
  if (escHandler) {
    document.removeEventListener('keydown', escHandler);
    escHandler = null;
  }
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (!root || !root.firstElementChild) return;

  const backdrop = root.querySelector('[data-modal-backdrop]');
  const modal = root.querySelector('.modal');
  if (!backdrop || backdrop.classList.contains('closing')) return;

  detachEsc();
  backdrop.classList.add('closing');
  modal?.classList.add('closing');

  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    root.innerHTML = '';
  }, 190);
}

export function openModal({ title = '', bodyHtml = '', footerHtml = '', size = 'md', onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  clearTimeout(closeTimer);
  detachEsc();

  const sizeClass = size === 'xl' ? 'modal-xl' : size === 'lg' ? 'modal-lg' : size === 'sm' ? 'modal-sm' : '';
  root.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal ${sizeClass}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal-header">
          <h3 style="margin:0;font-size:16px;">${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-sm" data-modal-close aria-label="Cerrar">${icon('x', 16)}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;

  root.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });
  const backdrop = root.querySelector('[data-modal-backdrop]');
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  escHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', escHandler);

  if (typeof onMount === 'function') {
    onMount(root.querySelector('.modal'));
  }
}

export function showToast(message, type = 'info', duration = 3800) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => el.remove(), 200);
  }, duration);
}

function sanitizePrintHtml(rawHtml) {
  const html = String(rawHtml || '');
  if (typeof DOMParser === 'undefined') return html;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, iframe, object, embed, form, meta, base, link[rel="import"]').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = String(attr.value || '').trim();
        if (name.startsWith('on') || name === 'srcdoc') {
          el.removeAttribute(attr.name);
        } else if ((name === 'src' || name === 'href' || name === 'xlink:href') && /^\s*(javascript|vbscript|data:text\/html)/i.test(val)) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return doc.body.innerHTML;
  } catch {
    return html;
  }
}

export function printDocument(htmlContent, docTitle = 'Documento MIP') {
  const printRoot = document.getElementById('print-root');
  if (!printRoot) return;
  const prevTitle = document.title;
  document.title = docTitle;
  const safeHtml = sanitizePrintHtml(htmlContent);
  const isLandscape = /cert-landscape/.test(safeHtml);
  printRoot.innerHTML = `${isLandscape ? '<style>@page { size: letter landscape; margin: 8mm; }</style>' : ''}${safeHtml}`;
  window.print();
  setTimeout(() => {
    document.title = prevTitle;
  }, 500);
}
