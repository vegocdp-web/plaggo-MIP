import { sendEmailWithOptionalPdf } from '../components/documentExporter.js';
import { closeModal, openModal, showToast } from '../components/modal.js';
import { icon } from '../icons.js';
import { store } from '../store.js';
import { buildWhatsAppUrl, EMAIL_PROVIDERS, escapeHtml, formatDate, formatMoney } from '../utils.js';

let activeBillingTab = 'Todos';

const BILLING_STATUSES = [
  'Pendiente de facturar',
  'Ya facturado',
  'Por cobrar',
  'Por vencer',
  'Vencido',
  'Cobrado'
];

function isInvoicePaid(status) {
  return status === 'Cobrado' || status === 'Pagado';
}

function billingBadge(status) {
  switch (status) {
    case 'Cobrado':
    case 'Pagado':
      return 'badge-ok';
    case 'Ya facturado':
      return 'badge-info';
    case 'Por cobrar':
    case 'Por vencer':
      return 'badge-warn';
    case 'Vencido':
      return 'badge-danger';
    default:
      return '';
  }
}

function openInvoiceEditModal(inv, onSaved) {
  const region = store.getRegion();
  let pdfName = inv.pdfName || '';
  let xmlName = inv.xmlName || '';

  openModal({
    title: `Factura Electrónica y Cobranza (${escapeHtml(region.currencyCode)})`,
    size: 'md',
    bodyHtml: `
      <form id="inv-edit-form">
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Folio Fiscal / N° Factura *</label>
            <input class="input mono" name="folioFiscal" required value="${escapeHtml(inv.folioFiscal === 'Por emitir' ? '' : inv.folioFiscal)}" placeholder="Ej. F-1055">
          </div>
          <div class="form-group">
            <label class="form-label">Estatus / Semáforo *</label>
            <select class="select" name="status">
              ${BILLING_STATUSES.map((s) => `<option value="${s}" ${(inv.status === 'Pagado' ? 'Cobrado' : inv.status) === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Fecha de Emisión</label>
            <input type="date" class="input" name="issueDate" value="${escapeHtml(inv.issueDate)}">
          </div>
          <div class="form-group">
            <label class="form-label">Fecha de Vencimiento</label>
            <input type="date" class="input" name="dueDate" value="${escapeHtml(inv.dueDate)}">
          </div>
          <div class="form-group">
            <label class="form-label">Subtotal (${escapeHtml(region.currencyCode)})</label>
            <input type="number" step="0.01" min="0" class="input" name="subtotal" id="inv-subtotal-inp" value="${Number(inv.subtotal ?? 0)}">
          </div>
          <div class="form-group">
            <label class="form-label">${escapeHtml(region.taxName)} (${region.taxRate}%)</label>
            <input type="number" step="0.01" min="0" class="input" name="tax" id="inv-tax-inp" value="${Number(inv.tax ?? 0)}">
          </div>
          <div class="form-group">
            <label class="form-label">Total (${escapeHtml(region.currencyCode)}) *</label>
            <input type="number" step="0.01" min="0" class="input" name="total" id="inv-total-inp" required value="${Number(inv.total ?? 0)}">
          </div>
          <div class="form-group">
            <label class="form-label">Método de Pago</label>
            <input class="input" name="paymentMethod" value="${escapeHtml(inv.paymentMethod || 'Transferencia')}">
          </div>
          <div class="form-group">
            <label class="form-label">Adjuntar PDF de Factura</label>
            <input type="file" class="input" id="cfdi-pdf-input" accept=".pdf,application/pdf">
            <div class="text-xs text-muted" id="cfdi-pdf-label">${pdfName ? `Actual: ${escapeHtml(pdfName)}` : 'Sin PDF adjunto'}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Adjuntar XML de Factura</label>
            <input type="file" class="input" id="cfdi-xml-input" accept=".xml,text/xml,application/xml">
            <div class="text-xs text-muted" id="cfdi-xml-label">${xmlName ? `Actual: ${escapeHtml(xmlName)}` : 'Sin XML adjunto'}</div>
          </div>
        </div>
      </form>
    `,
    footerHtml: `<button type="button" class="btn" data-modal-close>Cancelar</button><button type="button" class="btn btn-primary" id="save-invoice-btn">Guardar Factura</button>`,
    onMount(modalEl) {
      modalEl.querySelector('#cfdi-pdf-input')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (f) {
          pdfName = f.name;
          modalEl.querySelector('#cfdi-pdf-label').textContent = `Seleccionado: ${pdfName}`;
        }
      });
      modalEl.querySelector('#cfdi-xml-input')?.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (f) {
          xmlName = f.name;
          modalEl.querySelector('#cfdi-xml-label').textContent = `Seleccionado: ${xmlName}`;
        }
      });
      const subInp = modalEl.querySelector('#inv-subtotal-inp');
      const taxInp = modalEl.querySelector('#inv-tax-inp');
      const totInp = modalEl.querySelector('#inv-total-inp');
      const rate = Number(region.taxRate || 0) / 100;
      subInp?.addEventListener('input', () => {
        const sub = Number(subInp.value || 0);
        const tax = Math.round(sub * rate * 100) / 100;
        if (taxInp) taxInp.value = tax;
        if (totInp) totInp.value = Math.round((sub + tax) * 100) / 100;
      });
      totInp?.addEventListener('input', () => {
        const tot = Number(totInp.value || 0);
        const sub = Math.round((tot / (1 + rate)) * 100) / 100;
        const tax = Math.round((tot - sub) * 100) / 100;
        if (subInp) subInp.value = sub;
        if (taxInp) taxInp.value = tax;
      });

      modalEl.querySelector('#save-invoice-btn')?.addEventListener('click', () => {
        const form = modalEl.querySelector('#inv-edit-form');
        if (!form.reportValidity()) return;
        const fd = new FormData(form);
        store.updateInvoice(inv.id, {
          folioFiscal: String(fd.get('folioFiscal')).trim() || 'Por emitir',
          status: String(fd.get('status')),
          issueDate: String(fd.get('issueDate')),
          dueDate: String(fd.get('dueDate')),
          subtotal: Number(fd.get('subtotal') || 0),
          tax: Number(fd.get('tax') || 0),
          total: Number(fd.get('total') || 0),
          paymentMethod: String(fd.get('paymentMethod')).trim(),
          pdfName,
          xmlName
        });
        closeModal();
        showToast('Factura y cobranza actualizadas.', 'ok');
        onSaved();
      });
    }
  });
}

function openSendInvoiceEmailModal(inv, onSent) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const cli = tenant.clients.find((c) => c.id === inv.clientId);
  const wo = inv.workOrderId ? tenant.workOrders.find((w) => w.id === inv.workOrderId) : null;
  const qt = (inv.quoteId || wo?.quoteId) ? tenant.quotes.find((q) => q.id === (inv.quoteId || wo?.quoteId)) : null;
  const branch = cli?.branches?.find((b) => b.id === (wo?.branchId || qt?.branchId)) || cli?.branches?.[0];

  const serviceDesc = wo?.serviceType
    || (qt?.items?.length ? qt.items.map((i) => i.name).filter(Boolean).join(', ') : '')
    || 'Servicio de Control de Plagas (MIP)';
  const rawDate = wo?.scheduledAt ? wo.scheduledAt.slice(0, 10) : (qt?.date || inv.issueDate);
  const serviceDate = formatDate(rawDate, region.locale);
  const branchName = branch?.name || 'Matriz';
  const refFolio = inv.folioFiscal && inv.folioFiscal !== 'Por emitir'
    ? `Factura ${inv.folioFiscal}`
    : (qt?.folio ? `Cotización ${qt.folio}` : (wo?.folio ? `Orden ${wo.folio}` : 'Servicio por facturar'));

  const savedProvider = tenant.company.emailProvider || 'gmail';
  const subjectDefault = `Recordatorio cordial de pago (${refFolio}) — ${tenant.company.name}`;
  const bodyDefault = [
    `Hola ${cli?.contactName || 'estimado cliente'},`,
    '',
    `Esperamos que te encuentres muy bien. Te saludamos cordialmente de ${tenant.company.name}.`,
    '',
    'Te compartimos el resumen de tu saldo pendiente correspondiente al servicio realizado:',
    `- Servicio: ${serviceDesc}`,
    `- Sucursal: ${branchName}`,
    `- Fecha del servicio: ${serviceDate}`,
    `- Referencia: ${refFolio}`,
    `- Monto total a pagar: ${formatMoney(inv.total, region)}`,
    `- Fecha de vencimiento: ${formatDate(inv.dueDate, region.locale)}`,
    '',
    'Agradecemos mucho tu apoyo con el pago cuando te sea posible. Si ya realizaste tu transferencia o requieres tu PDF/XML o algún dato adicional, con gusto te atendemos por este medio.',
    '',
    '¡Muchas gracias por tu confianza!',
    'Saludos cordiales,',
    tenant.company.name,
    tenant.company.phone ? `Tel: ${tenant.company.phone}` : ''
  ].filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '').join('\n');

  openModal({
    title: `Enviar Recordatorio Cordial por Email — ${escapeHtml(cli?.businessName || '')}`,
    size: 'md',
    bodyHtml: `
      <form id="inv-email-form">
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Servidor de Correo</label>
            <select class="select" name="provider">
              ${EMAIL_PROVIDERS.map((p) => `<option value="${p.id}" ${p.id === savedProvider ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Para (Email del cliente) *</label>
            <input type="email" class="input" name="to" required value="${escapeHtml(cli?.email || '')}" placeholder="correo@cliente.com">
          </div>
          <div class="form-group full">
            <label class="form-label">Asunto *</label>
            <input class="input" name="subject" required value="${escapeHtml(subjectDefault)}">
          </div>
          <div class="form-group full">
            <label class="form-label">Mensaje cordial (puedes ajustarlo antes de enviar)</label>
            <textarea class="textarea" name="body" style="min-height:210px;">${escapeHtml(bodyDefault)}</textarea>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn" id="inv-email-copy-btn">Copiar texto</button>
      <button type="button" class="btn" data-modal-close>Cancelar</button>
      <button type="button" class="btn btn-primary" id="inv-email-send-btn">${icon('mail', 14)} Abrir Correo y Enviar</button>
    `,
    onMount(modalEl) {
      modalEl.querySelector('#inv-email-copy-btn')?.addEventListener('click', async () => {
        const body = modalEl.querySelector('textarea[name="body"]')?.value || '';
        try {
          await navigator.clipboard.writeText(body);
          showToast('Mensaje copiado al portapapeles.', 'ok');
        } catch {
          showToast('Selecciona y copia el mensaje del recuadro.', 'info');
        }
      });

      modalEl.querySelector('#inv-email-send-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const form = modalEl.querySelector('#inv-email-form');
        if (!form.reportValidity()) return;
        btn.disabled = true;
        btn.textContent = 'Enviando...';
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
          body
        });

        if (!res.ok) {
          btn.disabled = false;
          btn.textContent = 'Abrir Correo y Enviar';
          return;
        }

        closeModal();
        if (!res.autoSent) {
          showToast(
            provider.copyFirst
              ? 'Mensaje copiado al portapapeles. Pégalo en tu webmail y envíalo.'
              : `Correo abierto en ${provider.label}.`,
            'ok',
            5000
          );
        }
        if (onSent) onSent();
      });
    }
  });
}

export function renderBilling(container) {
  const tenant = store.getActiveTenant();
  const region = store.getRegion();

  const totalBilled = tenant.invoices.reduce((s, f) => s + Number(f.total || 0), 0);
  const totalPaid = tenant.invoices.filter((f) => isInvoicePaid(f.status)).reduce((s, f) => s + Number(f.total || 0), 0);

  const countPending = tenant.invoices.filter((f) => f.status === 'Pendiente de facturar').length;
  const countInvoiced = tenant.invoices.filter((f) => f.status === 'Ya facturado').length;
  const countReceivable = tenant.invoices.filter((f) => f.status === 'Por cobrar' || f.status === 'Por vencer' || f.status === 'Vencido').length;
  const countPaid = tenant.invoices.filter((f) => isInvoicePaid(f.status)).length;

  const filteredInvoices = tenant.invoices.filter((f) => {
    if (activeBillingTab === 'Pendiente de facturar') return f.status === 'Pendiente de facturar';
    if (activeBillingTab === 'Ya facturado') return f.status === 'Ya facturado';
    if (activeBillingTab === 'Por cobrar') return f.status === 'Por cobrar' || f.status === 'Por vencer' || f.status === 'Vencido';
    if (activeBillingTab === 'Cobrado') return isInvoicePaid(f.status);
    return true;
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h2>Facturación y Cobranza (${escapeHtml(region.currencyCode)})</h2>
        <p class="text-muted text-sm">Semáforo de pagos, carga de PDF/XML de factura electrónica y recordatorios por WhatsApp.</p>
      </div>
      ${tenant.invoices.length > 0 ? `<div class="page-actions"><button type="button" class="btn btn-danger btn-sm" id="clear-invoices-btn">${icon('trash', 14)} Eliminar todo (${tenant.invoices.length})</button></div>` : ''}
    </div>

    <div class="grid-3">
      <div class="kpi-card"><div class="kpi-label">Total Facturado / Pendiente</div><div class="kpi-value">${formatMoney(totalBilled, region)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Cobrado</div><div class="kpi-value text-ok">${formatMoney(totalPaid, region)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Por Cobrar</div><div class="kpi-value text-warn">${formatMoney(totalBilled - totalPaid, region)}</div></div>
    </div>

    <div class="tabs">
      <button type="button" class="tab-btn ${activeBillingTab === 'Todos' ? 'active' : ''}" data-bill-tab="Todos">Todos (${tenant.invoices.length})</button>
      <button type="button" class="tab-btn ${activeBillingTab === 'Pendiente de facturar' ? 'active' : ''}" data-bill-tab="Pendiente de facturar">Pendiente de facturar (${countPending})</button>
      <button type="button" class="tab-btn ${activeBillingTab === 'Ya facturado' ? 'active' : ''}" data-bill-tab="Ya facturado">Ya facturado (${countInvoiced})</button>
      <button type="button" class="tab-btn ${activeBillingTab === 'Por cobrar' ? 'active' : ''}" data-bill-tab="Por cobrar">Por cobrar (${countReceivable})</button>
      <button type="button" class="tab-btn ${activeBillingTab === 'Cobrado' ? 'active' : ''}" data-bill-tab="Cobrado">Cobrado (${countPaid})</button>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Factura</th>
              <th>Cliente / OT</th>
              <th>Vencimiento</th>
              <th>Subtotal</th>
              <th>${escapeHtml(region.taxName)} (${region.taxRate}%)</th>
              <th>Total (${escapeHtml(region.currencyCode)})</th>
              <th>Archivos PDF/XML</th>
              <th>Semáforo</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${filteredInvoices.length === 0 ? '<tr><td colspan="9" class="text-muted">Sin registros de facturación en esta pestaña.</td></tr>' : filteredInvoices.map((inv) => {
              const cli = tenant.clients.find((c) => c.id === inv.clientId);
              const wo = inv.workOrderId ? tenant.workOrders.find((w) => w.id === inv.workOrderId) : null;
              const qt = (inv.quoteId || wo?.quoteId) ? tenant.quotes.find((q) => q.id === (inv.quoteId || wo?.quoteId)) : null;
              const waMsg = `Hola ${cli?.contactName || ''}, te recordamos el saldo de ${formatMoney(inv.total, region)} correspondiente a ${inv.folioFiscal === 'Por emitir' ? (qt?.folio || wo?.folio || 'tu servicio') : `factura ${inv.folioFiscal}`}.`;
              const displayStatus = inv.status === 'Pagado' ? 'Cobrado' : inv.status;
              return `
                <tr>
                  <td class="mono fw-700">${escapeHtml(inv.folioFiscal)}</td>
                  <td><div class="fw-600">${escapeHtml(cli?.businessName || '')}</div><div class="text-xs mono text-muted">${qt ? `Cot: ${escapeHtml(qt.folio)}` : ''}${qt && wo ? ' · ' : ''}${wo ? `OT: ${escapeHtml(wo.folio)}` : (!qt ? 'Directa' : '')}</div></td>
                  <td>${formatDate(inv.dueDate, region.locale)}</td>
                  <td>${formatMoney(inv.subtotal ?? 0, region)}</td>
                  <td>${formatMoney(inv.tax ?? 0, region)}</td>
                  <td class="fw-700">${formatMoney(inv.total, region)}</td>
                  <td class="text-xs mono">
                    ${inv.pdfName || inv.xmlName ? `${inv.pdfName ? 'PDF ' : ''}${inv.xmlName ? 'XML' : ''}` : '<span class="text-muted">Sin adjuntos</span>'}
                  </td>
                  <td>
                    ${!isInvoicePaid(inv.status)
                      ? `<span class="badge badge-blink-yellow" title="Pendiente de confirmar pago">● ${escapeHtml(displayStatus)}</span>`
                      : `<span class="badge ${billingBadge(inv.status)}">${escapeHtml(displayStatus)}</span>${inv.paidAt ? `<div class="text-xs text-muted" style="margin-top:3px;">Pagada: ${formatDate(inv.paidAt.slice(0, 10), region.locale)}</div>` : ''}`}
                  </td>
                  <td>
                    <div class="table-actions">
                      ${!isInvoicePaid(inv.status) ? `<button type="button" class="btn btn-sm btn-primary" data-mark-paid="${inv.id}" title="Confirmar que ya fue pagada">${icon('check', 14)} Pagada</button>` : ''}
                      <button type="button" class="btn btn-sm" data-edit-inv="${inv.id}">${icon('edit', 14)} Facturar / Editar</button>
                      ${!isInvoicePaid(inv.status) ? `<button type="button" class="btn btn-sm" data-email-inv="${inv.id}" title="Enviar recordatorio cordial por Email">${icon('mail', 14)} Email</button>` : ''}
                      ${!isInvoicePaid(inv.status) ? `<a class="btn btn-sm btn-whatsapp" href="${buildWhatsAppUrl(cli?.whatsapp, waMsg, region.phonePrefix)}" target="_blank" rel="noopener">${icon('message-circle', 14)} WA</a>` : ''}
                      <button type="button" class="btn btn-sm btn-danger" data-del-inv="${inv.id}" title="Eliminar registro">${icon('trash', 14)}</button>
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

  container.querySelectorAll('[data-bill-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeBillingTab = btn.dataset.billTab;
      renderBilling(container);
    });
  });

  container.querySelector('#clear-invoices-btn')?.addEventListener('click', () => {
    if (!window.confirm(`¿Eliminar los ${tenant.invoices.length} registros de facturación actuales?`)) return;
    if (store.clearInvoices()) {
      showToast('Registros de facturación eliminados.', 'ok');
      renderBilling(container);
    }
  });

  container.querySelectorAll('[data-mark-paid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inv = tenant.invoices.find((f) => f.id === btn.dataset.markPaid);
      if (!inv) return;
      store.updateInvoice(inv.id, {
        status: 'Cobrado',
        paidAt: new Date().toISOString()
      });
      showToast('Factura marcada como Pagada.', 'ok');
      renderBilling(container);
    });
  });

  container.querySelectorAll('[data-edit-inv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inv = tenant.invoices.find((f) => f.id === btn.dataset.editInv);
      if (inv) openInvoiceEditModal(inv, () => renderBilling(container));
    });
  });

  container.querySelectorAll('[data-email-inv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inv = tenant.invoices.find((f) => f.id === btn.dataset.emailInv);
      if (inv) openSendInvoiceEmailModal(inv, () => renderBilling(container));
    });
  });

  container.querySelectorAll('[data-del-inv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inv = tenant.invoices.find((f) => f.id === btn.dataset.delInv);
      if (!inv) return;
      const label = inv.folioFiscal && inv.folioFiscal !== 'Por emitir' ? inv.folioFiscal : 'este registro';
      if (!window.confirm(`¿Eliminar ${label} de Facturación?`)) return;
      if (store.deleteInvoice(inv.id)) {
        showToast('Registro eliminado de Facturación.', 'ok');
        renderBilling(container);
      }
    });
  });
}
