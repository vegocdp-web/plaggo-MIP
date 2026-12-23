import { icon } from '../icons.js';
import { escapeHtml } from '../utils.js';
import { playPixelReveal } from './pixelReveal.js';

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
  }, 150);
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

  const modalEl = root.querySelector('.modal');
  if (typeof onMount === 'function') {
    onMount(modalEl);
  }
  if (modalEl) {
    requestAnimationFrame(() => playPixelReveal(modalEl, { variant: 'modal' }));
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

export function printDocument(htmlContent, docTitle = 'Documento MIP') {
  const printRoot = document.getElementById('print-root');
  if (!printRoot) return;
  const prevTitle = document.title;
  document.title = docTitle;
  const isLandscape = /cert-landscape/.test(htmlContent);
  printRoot.innerHTML = `${isLandscape ? '<style>@page { size: letter landscape; margin: 8mm; }</style>' : ''}${htmlContent}`;
  window.print();
  setTimeout(() => {
    document.title = prevTitle;
  }, 500);
}
