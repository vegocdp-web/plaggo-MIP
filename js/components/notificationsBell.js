import { icon } from '../icons.js';
import { escapeHtml, formatDateTime } from '../utils.js';

function readStorageKey(tenantId) {
  return `plaggo_read_notifs_${tenantId || 'default'}`;
}

export function getReadNotificationIds(tenantId) {
  try {
    const raw = localStorage.getItem(readStorageKey(tenantId));
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveReadNotificationIds(tenantId, set) {
  try {
    localStorage.setItem(readStorageKey(tenantId), JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // Ignorar error de cuota localStorage
  }
}

export function markNotificationRead(tenantId, notifId) {
  if (!notifId) return;
  const set = getReadNotificationIds(tenantId);
  set.add(notifId);
  saveReadNotificationIds(tenantId, set);
}

export function markAllNotificationsRead(tenant) {
  if (!tenant?.id) return;
  const items = buildClientNotifications(tenant);
  const set = getReadNotificationIds(tenant.id);
  for (const item of items) set.add(item.id);
  saveReadNotificationIds(tenant.id, set);
}

export function buildClientNotifications(tenant) {
  if (!tenant) return [];
  const clients = tenant.clients || [];
  const quotes = tenant.quotes || [];
  const readSet = getReadNotificationIds(tenant.id);
  const list = [];

  for (const q of quotes) {
    const client = clients.find((c) => c.id === q.clientId);
    const clientName = client?.businessName || 'Cliente';

    if (q.approvedOnline && q.approvedAt) {
      const id = `qt:approved:${q.id}:${q.approvedAt}`;
      list.push({
        id,
        kind: 'approved',
        quoteId: q.id,
        folio: q.folio || 'COT',
        clientName,
        signerName: q.approvedByName || '',
        notes: q.clientApprovalNotes || '',
        title: `Cotización ${q.folio} aprobada`,
        summary: `${clientName}${q.approvedByName ? ` · Firmó: ${q.approvedByName}` : ''}`,
        timestamp: q.approvedAt,
        unread: !readSet.has(id)
      });
    } else if (q.status === 'Rechazada' && (q.rejectedAt || q.clientApprovalNotes)) {
      const stamp = q.rejectedAt || q.sentAt || q.date || '';
      const id = `qt:changes:${q.id}:${stamp}`;
      list.push({
        id,
        kind: 'changes',
        quoteId: q.id,
        folio: q.folio || 'COT',
        clientName,
        signerName: q.approvedByName || '',
        notes: q.clientApprovalNotes || '',
        title: `Cambios / rechazo en ${q.folio}`,
        summary: `${clientName}${q.approvedByName ? ` · ${q.approvedByName}` : ''}`,
        timestamp: stamp,
        unread: !readSet.has(id)
      });
    }
  }

  for (const r of (tenant.clientRequests || [])) {
    const client = clients.find((c) => c.id === r.client_id);
    const clientName = client?.businessName || 'Cliente';
    const typeLabel = r.request_type === 'plaga'
      ? 'Reporte de plaga'
      : (r.request_type === 'visita' ? 'Solicitud de visita' : 'Petición de cliente');
    const stamp = r.created_at || r.updated_at || '';
    const id = `req:${r.id}:${r.created_at || ''}`;
    list.push({
      id,
      kind: r.urgency === 'urgente' ? 'urgent_req' : 'request',
      route: 'clients',
      clientId: r.client_id,
      quoteId: '',
      folio: r.folio || 'SOL',
      clientName,
      notes: r.message || '',
      title: `${typeLabel}${r.urgency === 'urgente' ? ' (URGENTE)' : ''} · ${r.folio || ''}`,
      summary: `${clientName}${r.branch_name ? ` · ${r.branch_name}` : ''}${r.sender_name ? ` · ${r.sender_name}` : ''}`,
      timestamp: stamp,
      unread: !readSet.has(id)
    });
  }

  for (const wo of (tenant.workOrders || [])) {
    if (!wo.clientConfirmStatus || !wo.clientConfirmedAt) continue;
    const client = clients.find((c) => c.id === wo.clientId);
    const clientName = client?.businessName || 'Cliente';
    const isOk = wo.clientConfirmStatus === 'Confirmado';
    const id = `wo:confirm:${wo.id}:${wo.clientConfirmedAt}`;
    list.push({
      id,
      kind: isOk ? 'wo_confirmed' : 'wo_reschedule',
      route: 'workOrders',
      workOrderId: wo.id,
      quoteId: '',
      clientId: '',
      folio: wo.folio || 'OT',
      clientName,
      notes: wo.clientConfirmNotes || '',
      title: isOk ? `Servicio confirmado · ${wo.folio || 'OT'}` : `Cambio solicitado · ${wo.folio || 'OT'}`,
      summary: `${clientName}${wo.clientConfirmedByName ? ` · ${wo.clientConfirmedByName}` : ''}`,
      timestamp: wo.clientConfirmedAt,
      unread: !readSet.has(id)
    });
  }

  list.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  return list;
}

export function renderNotificationsBellHTML(tenant, locale = 'es-MX', isOpen = false) {
  const items = buildClientNotifications(tenant);
  const unreadCount = items.filter((n) => n.unread).length;

  return `
    <div class="notif-wrap" id="notif-bell-wrap">
      <button type="button" class="btn btn-sm notif-bell-btn ${isOpen ? 'active' : ''}" id="notif-bell-btn" title="Notificaciones de clientes" aria-label="Notificaciones">
        ${icon('bell', 15)}
        ${unreadCount > 0 ? `<span class="notif-badge">${unreadCount > 99 ? '99+' : unreadCount}</span>` : ''}
      </button>
      ${isOpen ? `
        <div class="notif-dropdown" id="notif-dropdown">
          <div class="notif-dropdown-head">
            <div>
              <div class="fw-700" style="font-size:13px;">Avisos de Clientes</div>
              <div class="text-xs text-muted">${unreadCount > 0 ? `${unreadCount} sin leer` : 'Todo al día'}</div>
            </div>
            ${items.length > 0 && unreadCount > 0 ? `<button type="button" class="btn btn-sm" id="notif-mark-all-btn" style="min-height:26px;padding:2px 8px;font-size:11px;">Marcar leídas</button>` : ''}
          </div>
          <div class="notif-dropdown-list">
            ${items.length === 0 ? `
              <div class="text-xs text-muted" style="padding:18px 14px;text-align:center;">
                Cuando un cliente apruebe una cotización o envíe comentarios en línea, aparecerá aquí.
              </div>
            ` : items.slice(0, 20).map((n) => `
              <button type="button" class="notif-item ${n.unread ? 'unread' : ''}" data-notif-id="${escapeHtml(n.id)}" data-notif-quote="${escapeHtml(n.quoteId || '')}" data-notif-client="${escapeHtml(n.clientId || '')}" data-notif-wo="${escapeHtml(n.workOrderId || '')}">
                <div class="notif-item-top">
                  <span class="badge ${n.kind === 'approved' || n.kind === 'wo_confirmed' ? 'badge-ok' : (n.kind === 'urgent_req' ? 'badge-danger' : (n.kind === 'request' ? 'badge-info' : 'badge-warn'))}">
                    ${n.kind === 'approved' ? 'Aprobada' : (n.kind === 'wo_confirmed' ? 'Confirmado' : (n.kind === 'wo_reschedule' ? 'Reprogramar' : (n.kind === 'urgent_req' ? 'Urgente' : (n.kind === 'request' ? 'Portal Cliente' : 'Cambios'))))}
                  </span>
                  <span class="text-xs text-muted">${n.timestamp ? escapeHtml(formatDateTime(n.timestamp, locale)) : ''}</span>
                </div>
                <div class="fw-600" style="font-size:12.5px;margin-top:4px;">${escapeHtml(n.title)}</div>
                <div class="text-xs text-secondary">${escapeHtml(n.summary)}</div>
                ${n.notes ? `<div class="text-xs" style="margin-top:3px;color:var(--text);">💬 "${escapeHtml(n.notes)}"</div>` : ''}
              </button>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}
