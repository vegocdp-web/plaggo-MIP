import { icon } from '../icons.js';
import { store } from '../store.js';
import { sendCloudEmail } from '../supabaseClient.js';
import { escapeHtml } from '../utils.js';
import { reportTechnicalError } from './errorReporter.js';
import { openModal, printDocument, showToast } from './modal.js';

const HTML2PDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
const HTML2PDF_SRI = 'sha384-Yv5O+t3uE3hunW8uyrbpPW3iw6/5/Y7HitWJBLgqfMoA36NogMmy+8wWZMpn3HWc';
const HANDLE_DB_NAME = 'plaggo_mip_fs_handles_v1';
const HANDLE_STORE = 'handles';
const DIR_KEY = 'backup_dir_handle';

let cachedDirHandle = null;
let html2pdfPromise = null;

function openHandleDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDLE_STORE)) {
        req.result.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function persistDirHandle(handle) {
  try {
    const db = await openHandleDB();
    if (!db) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(handle, DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Algunos navegadores no permiten serializar handles en IDB
  }
}

export async function restoreDirHandle() {
  if (cachedDirHandle) return cachedDirHandle;
  try {
    const db = await openHandleDB();
    if (!db) return null;
    const handle = await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(DIR_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (handle) cachedDirHandle = handle;
    return cachedDirHandle;
  } catch {
    return null;
  }
}

export function hasLocalFolderSupport() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function getLinkedFolderName() {
  return cachedDirHandle?.name || '';
}

export async function linkLocalBackupFolder() {
  if (!hasLocalFolderSupport()) {
    showToast('Tu navegador no soporta carpetas directas; usa Chrome o Edge en PC. Los PDFs se descargarán normalmente.', 'warn', 5000);
    return null;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    cachedDirHandle = handle;
    await persistDirHandle(handle);
    showToast(`Carpeta de respaldo vinculada: "${handle.name}".`, 'ok', 4200);
    return handle;
  } catch (err) {
    if (err?.name !== 'AbortError') {
      showToast('No se pudo vincular la carpeta local.', 'danger');
    }
    return null;
  }
}

function sanitizeSegment(str = '', fallback = 'General') {
  const clean = String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return clean || fallback;
}

function ensurePdfName(fileName = 'Documento') {
  const base = sanitizeSegment(String(fileName).replace(/\.pdf$/i, ''), 'Documento');
  return `${base}.pdf`;
}

function loadHtml2Pdf() {
  if (typeof window.html2pdf === 'function') return Promise.resolve(window.html2pdf);
  if (html2pdfPromise) return html2pdfPromise;
  html2pdfPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = HTML2PDF_CDN;
    script.integrity = HTML2PDF_SRI;
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = () => {
      if (typeof window.html2pdf === 'function') resolve(window.html2pdf);
      else reject(new Error('html2pdf no disponible'));
    };
    script.onerror = () => {
      html2pdfPromise = null;
      reject(new Error('Sin conexión para cargar el generador PDF'));
    };
    document.head.appendChild(script);
  });
  return html2pdfPromise;
}

function sanitizeDocumentHtml(rawHtml) {
  const html = String(rawHtml || '');
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=/gi, ' data-blocked=');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.querySelectorAll('script, iframe, object, embed, form, meta, link, base').forEach((el) => el.remove());
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = String(attr.value || '').trim();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (name === 'src' || name === 'href' || name === 'xlink:href') {
        const isSafe =
          /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(val) ||
          /^(https:\/\/|mailto:|tel:|#|\.\/|\.\.\/|\/assets\/)/i.test(val);
        if (!isSafe) {
          el.removeAttribute(attr.name);
        }
      }
    }
  });
  return doc.body.innerHTML;
}

function applyCompanyPdfBranding(htmlContent) {
  const safeBase = sanitizeDocumentHtml(htmlContent);
  const branding = store.getActiveTenant()?.company?.branding;
  const footer = String(branding?.pdfFooterText || '').trim();
  if (!footer || /custom-pdf-footer/.test(safeBase)) return safeBase;
  const footerHtml = `<div class="custom-pdf-footer" style="margin-top:12px;padding-top:8px;border-top:1px solid #cbd5e1;text-align:center;font-size:10.5px;color:#475569;">${escapeHtml(footer)}</div>`;
  const lastClose = safeBase.lastIndexOf('</div>');
  if (lastClose > 0) {
    return `${safeBase.slice(0, lastClose)}${footerHtml}${safeBase.slice(lastClose)}`;
  }
  return `${safeBase}${footerHtml}`;
}

async function generatePdfBlobFromHtml(htmlContent) {
  const decoratedHtml = applyCompanyPdfBranding(htmlContent);
  const html2pdf = await loadHtml2Pdf();
  const isLandscape = /cert-landscape/.test(decoratedHtml);
  const baseWidth = isLandscape ? 1020 : 740;

  // Posicionar en (0, 0) detrás de #app-root (sin left:-9999px ni position:fixed)
  // y desactivar auto-inflado de texto de iOS WebKit
  const host = document.createElement('div');
  host.className = 'pdf-export-host';
  host.style.cssText = `position:absolute;left:0;top:0;width:${baseWidth}px;background:#ffffff;color:#0f172a;padding:0;margin:0;pointer-events:none;z-index:-1;-webkit-text-size-adjust:none;text-size-adjust:none;`;
  host.innerHTML = decoratedHtml;
  document.body.appendChild(host);

  try {
    const target = host.querySelector('.doc-sheet, .nom256-sheet') || host;
    target.style.border = 'none';
    target.style.borderRadius = '0';
    target.style.boxShadow = 'none';
    target.style.padding = isLandscape ? '10px 16px' : '8px 12px';
    target.style.maxWidth = 'none';
    target.style.width = `${baseWidth}px`;
    target.style.margin = '0';

    // Esperar a que todas las imágenes (logo, firmas, fotos) estén decodificadas
    const imgs = Array.from(target.querySelectorAll('img'));
    await Promise.all(imgs.map((img) => (
      img.complete ? Promise.resolve() : new Promise((res) => { img.onload = res; img.onerror = res; })
    )));
    try {
      await document.fonts?.ready;
    } catch {
      // Continuar si el navegador no expone FontFaceSet.ready
    }

    // Esperar dos frames de pintado antes de medir
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));

    const fullHeight = Math.max(target.scrollHeight, target.offsetHeight) + 16;
    let captureEl = target;
    let canvasWidth = baseWidth;

    // Sin CSS zoom (html2canvas lo desalinea en iOS): ampliar lienzo si un certificado es muy alto
    if (isLandscape && fullHeight > 775) {
      canvasWidth = Math.min(1380, Math.ceil(fullHeight * 1.30));
      host.style.width = `${canvasWidth}px`;
      target.style.margin = '0 auto';
      captureEl = host;
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    } else {
      // Garantizar que reportes verticales (iPhone y Android) nunca se recorten a la derecha
      const naturalW = Math.ceil(Math.max(baseWidth, target.scrollWidth || 0));
      if (naturalW > canvasWidth) {
        canvasWidth = Math.min(naturalW, 960);
        host.style.width = `${canvasWidth}px`;
        target.style.width = `${canvasWidth}px`;
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      }
    }

    // Recalcular altura final exacta tras fijar el ancho
    const finalHeight = Math.max(target.scrollHeight, target.offsetHeight) + 16;

    // Cuidar el límite de memoria de canvas en iOS Safari / Android (~16.7 MP)
    const safeScale = (canvasWidth * finalHeight * 4) > 12000000 ? 1.5 : 2;

    const blob = await html2pdf()
      .set({
        margin: isLandscape ? [6, 8, 6, 8] : [8, 8, 10, 8],
        filename: 'documento.pdf',
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: {
          scale: safeScale,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          width: canvasWidth,
          height: finalHeight,
          windowWidth: canvasWidth,
          windowHeight: finalHeight,
          onclone(clonedDoc) {
            clonedDoc.documentElement.style.width = `${canvasWidth}px`;
            clonedDoc.documentElement.style.maxWidth = 'none';
            clonedDoc.documentElement.style.overflow = 'visible';
            clonedDoc.body.style.width = `${canvasWidth}px`;
            clonedDoc.body.style.maxWidth = 'none';
            clonedDoc.body.style.overflow = 'visible';
            const clonedHost = clonedDoc.querySelector('.pdf-export-host');
            if (clonedHost) {
              clonedHost.style.width = `${canvasWidth}px`;
              clonedHost.style.maxWidth = 'none';
              clonedHost.style.left = '0';
              clonedHost.style.top = '0';
              clonedHost.style.overflow = 'visible';
            }
            const clonedTarget = clonedDoc.querySelector('.pdf-export-host .doc-sheet, .pdf-export-host .nom256-sheet');
            if (clonedTarget) {
              clonedTarget.style.width = `${isLandscape ? baseWidth : canvasWidth}px`;
              clonedTarget.style.maxWidth = 'none';
              clonedTarget.style.boxSizing = 'border-box';
              clonedTarget.style.overflow = 'visible';
            }
            const st = clonedDoc.createElement('style');
            st.textContent = `
              html, body {
                overflow: visible !important;
                max-width: none !important;
                -webkit-text-size-adjust: none !important;
                text-size-adjust: none !important;
              }
              .pdf-export-host,
              .pdf-export-host * {
                box-sizing: border-box !important;
                -webkit-text-size-adjust: none !important;
                text-size-adjust: none !important;
                font-family: Arial, Helvetica, sans-serif !important;
                letter-spacing: 0 !important;
                word-spacing: normal !important;
                font-kerning: none !important;
                font-variant-ligatures: none !important;
                font-feature-settings: "kern" 0, "liga" 0 !important;
              }
              .pdf-export-host .mono {
                font-family: "Courier New", Courier, monospace !important;
              }
              .pdf-export-host .nom256-table,
              .pdf-export-host .table {
                table-layout: fixed !important;
                width: 100% !important;
              }
              .pdf-export-host .nom256-table th,
              .pdf-export-host .nom256-table td,
              .pdf-export-host .table th,
              .pdf-export-host .table td {
                word-break: break-word !important;
                overflow-wrap: anywhere !important;
                white-space: normal !important;
              }
            `;
            clonedDoc.head.appendChild(st);
          }
        },
        jsPDF: { unit: 'mm', format: 'letter', orientation: isLandscape ? 'landscape' : 'portrait' },
        pagebreak: isLandscape
          ? { mode: [] }
          : { mode: ['css', 'legacy'], avoid: ['tr', '.doc-sigs', '.nom256-bar', '.qr-label-card', '.doc-totals-row'] }
      })
      .from(captureEl)
      .outputPdf('blob');
    return blob;
  } finally {
    host.remove();
  }
}

async function writeBlobToLinkedFolder(blob, fileName, clientName, category) {
  const dir = await restoreDirHandle();
  if (!dir) return null;

  try {
    let perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      perm = await dir.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') return null;

    const clientFolderName = sanitizeSegment(clientName || 'Empresa_General', 'Empresa_General');
    const catFolderName = sanitizeSegment(category || 'Documentos', 'Documentos');

    const clientDir = await dir.getDirectoryHandle(clientFolderName, { create: true });
    const catDir = await clientDir.getDirectoryHandle(catFolderName, { create: true });
    const fileHandle = await catDir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();

    return `${dir.name}/${clientFolderName}/${catFolderName}/${fileName}`;
  } catch {
    return null;
  }
}

function triggerBrowserDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function shareDocumentPDF({
  htmlContent,
  fileName,
  category = 'Documento',
  title = '',
  text = '',
  clientId = null,
  clientName = 'General'
}) {
  const pdfName = ensurePdfName(fileName);
  try {
    const pdfBlob = await generatePdfBlobFromHtml(htmlContent);
    store.saveArchivedDocument({
      category,
      title: title || pdfName.replace(/\.pdf$/i, ''),
      fileName: pdfName,
      clientId,
      clientName,
      htmlContent,
      localFolderPath: (await writeBlobToLinkedFolder(pdfBlob, pdfName, clientName, category)) || ''
    });

    const pdfFile = new File([pdfBlob], pdfName, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
      await navigator.share({ files: [pdfFile], title: title || pdfName, text });
      return { ok: true, sharedNative: true, fileName: pdfName };
    }

    // En PC Chrome/Edge: descargar automáticamente el PDF para arrastrarlo en 1 segundo al chat/correo
    triggerBrowserDownload(pdfBlob, pdfName);
    return { ok: true, sharedNative: false, fileName: pdfName };
  } catch (err) {
    if (err?.name === 'AbortError') return { ok: false, aborted: true };
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      reportTechnicalError(`[PDF compartir: ${category}] ${err?.message || 'Error al generar PDF'}`, err?.stack || '');
    }
    return { ok: false, error: err?.message || 'Error al generar PDF' };
  }
}

export async function saveDocumentPDF({
  htmlContent,
  fileName,
  category = 'Documento',
  title = '',
  clientId = null,
  clientName = 'General',
  skipArchive = false,
  alsoDownloadWhenLinked = false
}) {
  const pdfName = ensurePdfName(fileName);
  let savedLocalPath = '';

  try {
    showToast(`Generando ${pdfName}...`, 'info', 2200);
    const pdfBlob = await generatePdfBlobFromHtml(htmlContent);

    // 1. Si hay carpeta independiente vinculada en la PC, guardar ahí directo organizado por Cliente / Categoría
    savedLocalPath = await writeBlobToLinkedFolder(pdfBlob, pdfName, clientName, category) || '';

    // 2. Descargar al navegador (si no hay carpeta vinculada o si se solicitó descarga adicional)
    if (!savedLocalPath || alsoDownloadWhenLinked) {
      triggerBrowserDownload(pdfBlob, pdfName);
    }

    // 3. Guardar registro congelado dentro del software (Archivo Documental interno)
    if (!skipArchive) {
      store.saveArchivedDocument({
        category,
        title: title || pdfName.replace(/\.pdf$/i, ''),
        fileName: pdfName,
        clientId,
        clientName,
        htmlContent,
        localFolderPath: savedLocalPath
      });
    }

    if (savedLocalPath) {
      showToast(`PDF guardado en Plaggo MIP y en tu PC: ${savedLocalPath}`, 'ok', 5500);
    } else {
      showToast(`PDF "${pdfName}" descargado y guardado en el archivo interno de Plaggo MIP.`, 'ok', 4500);
    }
    return { ok: true, fileName: pdfName, localFolderPath: savedLocalPath };
  } catch (err) {
    // Respaldo offline / sin CDN: guardar en archivo interno + imprimir como PDF del navegador
    if (!skipArchive) {
      store.saveArchivedDocument({
        category,
        title: title || pdfName.replace(/\.pdf$/i, ''),
        fileName: pdfName,
        clientId,
        clientName,
        htmlContent,
        localFolderPath: ''
      });
    }
    showToast('Guardado en el archivo interno. Sin conexión para descarga directa: usa "Guardar como PDF" en la ventana de impresión.', 'warn', 5500);
    printDocument(htmlContent, pdfName.replace(/\.pdf$/i, ''));
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      reportTechnicalError(`[PDF guardar: ${category}] ${err?.message || 'Error al generar PDF'}`, err?.stack || '');
    }
    return { ok: false, fallbackPrint: true };
  }
}

export function openDocumentPreviewModal({
  title = 'Vista Previa de Documento',
  fileName = 'Documento',
  category = 'Documento',
  clientId = null,
  clientName = 'General',
  htmlContent = '',
  onArchived = null
}) {
  const folderName = getLinkedFolderName();
  const supportsFolder = hasLocalFolderSupport();

  const decoratedHtml = applyCompanyPdfBranding(htmlContent);
  openModal({
    title,
    size: 'lg',
    bodyHtml: decoratedHtml,
    footerHtml: `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%;justify-content:space-between;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${supportsFolder ? `
            <button type="button" class="btn btn-sm ${folderName ? 'btn-ok' : ''}" id="doc-link-folder-btn" title="Elegir carpeta independiente en tu computadora para respaldar tus PDFs">
              ${icon('folder', 14)} <span id="doc-folder-label">${folderName ? `Carpeta PC: ${escapeHtml(folderName)}` : 'Vincular carpeta PC'}</span>
            </button>
          ` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn" id="doc-print-btn">${icon('printer', 15)} Imprimir</button>
          <button type="button" class="btn btn-primary" id="doc-save-pdf-btn">${icon('download', 15)} Guardar PDF</button>
          <button type="button" class="btn" data-modal-close>Cerrar</button>
        </div>
      </div>
    `,
    onMount(modalEl) {
      restoreDirHandle().then((dir) => {
        const lbl = modalEl.querySelector('#doc-folder-label');
        const btn = modalEl.querySelector('#doc-link-folder-btn');
        if (dir && lbl && btn) {
          lbl.textContent = `Carpeta PC: ${dir.name}`;
          btn.classList.add('btn-ok');
        }
      });

      modalEl.querySelector('#doc-link-folder-btn')?.addEventListener('click', async () => {
        const dir = await linkLocalBackupFolder();
        const lbl = modalEl.querySelector('#doc-folder-label');
        const btn = modalEl.querySelector('#doc-link-folder-btn');
        if (dir && lbl && btn) {
          lbl.textContent = `Carpeta PC: ${dir.name}`;
          btn.classList.add('btn-ok');
        }
      });

      modalEl.querySelector('#doc-print-btn')?.addEventListener('click', () => {
        printDocument(htmlContent, fileName);
      });

      const saveBtn = modalEl.querySelector('#doc-save-pdf-btn');
      saveBtn?.addEventListener('click', async () => {
        if (saveBtn.disabled) return;
        saveBtn.disabled = true;
        await saveDocumentPDF({
          htmlContent,
          fileName,
          category,
          title,
          clientId,
          clientName
        });
        saveBtn.disabled = false;
        if (typeof onArchived === 'function') onArchived();
      });
    }
  });
}

// Intentar restaurar silenciosamente el nombre de la carpeta vinculada al iniciar
restoreDirHandle();

export async function generatePdfBase64FromHtml(htmlContent) {
  const blob = await generatePdfBlobFromHtml(htmlContent);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const idx = dataUrl.indexOf(',');
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('No se pudo convertir el PDF a Base64'));
    reader.readAsDataURL(blob);
  });
}

export async function sendEmailWithOptionalPdf({
  provider,
  to,
  subject,
  body,
  html = '',
  htmlContent = '',
  fileName = 'Documento',
  category = 'Documento',
  title = '',
  clientId = null,
  clientName = 'General'
}) {
  const tenant = store.getActiveTenant();
  const pdfName = ensurePdfName(fileName);

  if (provider?.isCloudAuto) {
    let attachment = null;
    if (htmlContent) {
      try {
        const contentBase64 = await generatePdfBase64FromHtml(htmlContent);
        attachment = { filename: pdfName, contentBase64 };
        store.saveArchivedDocument({
          category,
          title: title || pdfName.replace(/\.pdf$/i, ''),
          fileName: pdfName,
          clientId,
          clientName,
          htmlContent
        });
      } catch {
        // Continuar sin adjunto si falla html2pdf
      }
    }

    const res = await sendCloudEmail({
      to,
      subject,
      text: body,
      html,
      replyTo: tenant.company?.email || '',
      fromName: tenant.company?.name || 'Plaggo MIP',
      attachment
    });

    if (res.ok) {
      showToast(
        attachment
          ? `Correo enviado automáticamente a ${to} con "${pdfName}" adjunto.`
          : `Correo enviado automáticamente a ${to}.`,
        'ok',
        6000
      );
      return { ok: true, autoSent: true };
    }

    const msg = res.error === 'RESEND_API_KEY_NOT_CONFIGURED'
      ? 'Falta configurar RESEND_API_KEY en Supabase → Edge Functions → Secrets. Mientras tanto puedes elegir Gmail o Outlook.'
      : `No se pudo enviar automático (${res.error}). Puedes usar Gmail/Outlook.`;
    showToast(msg, 'warn', 6500);
    return { ok: false, error: res.error };
  }

  if (provider?.copyFirst) {
    try {
      await navigator.clipboard.writeText(`Para: ${to}\nAsunto: ${subject}\n\n${body}`);
    } catch {
      // Ignorar si el navegador restringe el portapapeles
    }
  }

  if (htmlContent) {
    await saveDocumentPDF({
      htmlContent,
      fileName: pdfName,
      category,
      title: title || pdfName.replace(/\.pdf$/i, ''),
      clientId,
      clientName,
      alsoDownloadWhenLinked: true
    });
  }

  if (typeof provider?.buildUrl === 'function') {
    window.open(provider.buildUrl(to, subject, body), provider.id === 'mailto' ? '_self' : '_blank', 'noopener');
  }
  return { ok: true, autoSent: false };
}
