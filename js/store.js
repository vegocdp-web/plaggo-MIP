import { clearStateFromIDB, saveStateToIDB } from './offlineDb.js';
import { getCountryConfig, getEffectiveRegion } from './regions.js';
import { createSeedState } from './seedData.js';
import {
  DEFAULT_PLATFORM_SETTINGS,
  deleteCloudRecord,
  fetchCloudTechnicians,
  fetchCloudTenantAdmins,
  fetchPublicPlatformSettings,
  fetchTenantClientRequests,
  getCloudSessionContext,
  loadCloudTenantRecords,
  refreshTechnicianCloud,
  saveCloudCompanyConfig,
  signOutCloud,
  signOutTechnicianCloud,
  syncCloudTenantState,
  syncTechnicianCloudRecords,
  upsertCloudRecord
} from './supabaseClient.js';
import { addDaysISO, calcTotals, formatQuantityDisplay, frequencyToDays, generateId, generateVerifyToken, nextFolio, parseQuantityNumber, todayISO } from './utils.js';

export const PLAN_TIERS = {
  micro: {
    id: 'micro',
    label: 'Micro Empresa',
    tagline: 'Ideal para equipos pequeños que inician su operación digital MIP.',
    maxAdmins: 2,
    maxTechnicians: 5,
    monthlyPrice: 1100,
    priceLabel: '$1,100.00 MXN/mes + IVA',
    stripeUrl: 'https://buy.stripe.com/eVqfZg57V49Nd5o1EAfQI01',
    unlimitedAdmins: false,
    features: [
      'Hasta 2 administradores',
      'Hasta 5 técnicos de campo',
      'Órdenes de trabajo NOM-256 y Reporte en Campo',
      'Certificados PDF con verificación QR',
      'Asistente MIP · IA y recordatorios 24 h'
    ]
  },
  mediana: {
    id: 'mediana',
    label: 'Empresa Mediana',
    tagline: 'La opción más popular para empresas en crecimiento y múltiples rutas.',
    maxAdmins: 4,
    maxTechnicians: 10,
    monthlyPrice: 1500,
    priceLabel: '$1,500.00 MXN/mes + IVA',
    stripeUrl: 'https://buy.stripe.com/8x2fZgdEr9u72qKfvqfQI02',
    popular: true,
    unlimitedAdmins: false,
    features: [
      'Hasta 4 administradores',
      'Hasta 10 técnicos de campo',
      'Permisos granulares por administrador',
      'Portal de clientes y buzón de solicitudes',
      'Todo lo del plan Micro incluido'
    ]
  },
  grande: {
    id: 'grande',
    label: 'Empresa Grande',
    tagline: 'Capacidad empresarial para operaciones intensivas y auditorías.',
    maxAdmins: 10,
    maxTechnicians: 20,
    monthlyPrice: 4000,
    priceLabel: '$4,000.00 MXN/mes + IVA',
    stripeUrl: 'https://buy.stripe.com/bJe8wO9obgWzc1k6YUfQI03',
    unlimitedAdmins: false,
    features: [
      'Hasta 10 administradores',
      'Hasta 20 técnicos de campo',
      'Permisos granulares avanzados por rol',
      'Carpeta sanitaria y paquetes de auditoría',
      'Soporte prioritario · Todo lo de Mediana'
    ]
  }
};

export const ALL_ADMIN_MODULES = [
  { id: 'dashboard',     label: 'Resumen y Agenda' },
  { id: 'clients',       label: 'Clientes' },
  { id: 'quotes',        label: 'Cotizaciones' },
  { id: 'workOrders',    label: 'Órdenes de Trabajo' },
  { id: 'fieldReport',   label: 'Reporte en Campo' },
  { id: 'certificates',  label: 'Certificados' },
  { id: 'trends',        label: 'Tendencias' },
  { id: 'inventory',     label: 'Inventario' },
  { id: 'billing',       label: 'Facturación' },
  { id: 'auditFolder',   label: 'Carpeta Sanitaria' },
  { id: 'teamSettings',  label: 'Empresa y Técnicos' },
  { id: 'customization', label: 'Personalización' }
];

export const DEFAULT_ADMIN_PERMISSIONS = {
  fullAccess: true,
  modules: ALL_ADMIN_MODULES.map((m) => m.id),
  actions: {
    manageTechnicians: true,
    deleteRecords: true,
    manageBilling: true
  }
};

export const ADMIN_PERMISSION_PRESETS = {
  full: {
    label: 'Acceso total operativo',
    permissions: DEFAULT_ADMIN_PERMISSIONS
  },
  operations: {
    label: 'Operaciones y Calidad',
    permissions: {
      fullAccess: false,
      modules: ['dashboard', 'clients', 'workOrders', 'fieldReport', 'certificates', 'trends', 'inventory', 'auditFolder', 'teamSettings'],
      actions: { manageTechnicians: true, deleteRecords: false, manageBilling: false }
    }
  },
  commercial: {
    label: 'Comercial y Cobranza',
    permissions: {
      fullAccess: false,
      modules: ['dashboard', 'clients', 'quotes', 'billing'],
      actions: { manageTechnicians: false, deleteRecords: false, manageBilling: true }
    }
  }
};

export function resolvePlanTier({ planTier = '', planName = '', maxAdmins = 2, maxTechnicians = 5 } = {}) {
  const tierKey = String(planTier || '').toLowerCase();
  if (PLAN_TIERS[tierKey]) return PLAN_TIERS[tierKey];
  const name = String(planName || '').toLowerCase();
  if (Number(maxAdmins) >= 10 || Number(maxTechnicians) >= 20 || name.includes('grande')) return PLAN_TIERS.grande;
  if (Number(maxAdmins) >= 4 || Number(maxTechnicians) >= 10 || name.includes('mediana')) return PLAN_TIERS.mediana;
  return PLAN_TIERS.micro;
}

export function normalizeAdminPermissions(raw) {
  if (!raw || typeof raw !== 'object' || raw.fullAccess === true) {
    return {
      fullAccess: true,
      modules: ALL_ADMIN_MODULES.map((m) => m.id),
      actions: { manageTechnicians: true, deleteRecords: true, manageBilling: true }
    };
  }
  const modules = Array.isArray(raw.modules) && raw.modules.length > 0
    ? raw.modules.filter((m) => ALL_ADMIN_MODULES.some((x) => x.id === m))
    : ['dashboard'];
  return {
    fullAccess: false,
    modules,
    actions: {
      manageTechnicians: raw.actions?.manageTechnicians !== false,
      deleteRecords: raw.actions?.deleteRecords !== false,
      manageBilling: raw.actions?.manageBilling !== false
    }
  };
}

const STORAGE_KEY = 'plaggo_mip_saas_v1';

class PlaggoStore {
  constructor() {
    this.listeners = new Set();
    this.cloudSyncTimer = null;
    this.cloudSyncState = 'idle';
    this.sessionExpiredNotified = false;
    this.lastLocalMutationAt = 0;
    this.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS };
    this.state = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedState();
        for (const t of seed.tenants) this.ensureCroquisMigration(t);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tenants) || parsed.tenants.length === 0) {
        throw new Error('Estado inválido');
      }
      // Migración automática: asegurar administradores, password y pin en datos previos de localStorage
      for (const t of parsed.tenants) {
        if (!Array.isArray(t.administrators) || t.administrators.length === 0) {
          t.administrators = [
            {
              id: `adm-${t.id}-1`,
              name: t.company?.sanitaryOfficer || 'Administrador General',
              email: t.id === 'tenant-co' ? 'camila@andinas.co' : 'alejandro@plaggomx.com',
              password: 'admin123',
              roleTitle: 'Administrador General',
              status: 'Activo'
            }
          ];
        }
        for (const a of t.administrators) {
          if (!a.password) a.password = 'admin123';
        }
        for (const tech of t.technicians || []) {
          if (!tech.pin) tech.pin = '1234';
        }
        if (!Array.isArray(t.archivedDocuments)) t.archivedDocuments = [];
if (!Array.isArray(t.trashBin)) t.trashBin = [];
        // Migración automática: asegurar croquis y coordenadas base en sucursales existentes
        this.ensureCroquisMigration(t);
      }
      return parsed;
    } catch {
      const seed = createSeedState();
      for (const t of seed.tenants) this.ensureCroquisMigration(t);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      } catch {
        // Ignorar si almacenamiento local falla
      }
      return seed;
    }
  }

  ensureCroquisMigration(tenant) {
    const demoBlueprints = {
      'br-mx-1a': {
        rooms: [
          { id: 'rm-h1', label: 'Patio / Residuos', x: 3, y: 12, w: 14, h: 74, tone: 'exterior' },
          { id: 'rm-h2', label: 'Área de Comensales', x: 18, y: 12, w: 34, h: 52, tone: 'dining' },
          { id: 'rm-h3', label: 'Barra y Recepción', x: 18, y: 64, w: 34, h: 22, tone: 'office' },
          { id: 'rm-h4', label: 'Pasillo', x: 52, y: 12, w: 10, h: 74, tone: 'hall' },
          { id: 'rm-h5', label: 'Cocina Caliente', x: 62, y: 12, w: 34, h: 44, tone: 'kitchen' },
          { id: 'rm-h6', label: 'Almacén de Secos', x: 62, y: 56, w: 34, h: 30, tone: 'storage' }
        ],
        doors: [
          { id: 'dr-h1', x: 34, y: 86, orientation: 'h', label: 'Entrada' },
          { id: 'dr-h2', x: 52, y: 38, orientation: 'v', label: '' },
          { id: 'dr-h3', x: 62, y: 34, orientation: 'v', label: '' },
          { id: 'dr-h4', x: 62, y: 70, orientation: 'v', label: '' },
          { id: 'dr-h5', x: 17, y: 26, orientation: 'v', label: 'Servicio' }
        ],
        walls: [],
        zones: [],
        coords: {
          'EST-H01': { x: 9, y: 26, zoneScope: 'Exterior' },
          'EST-H02': { x: 78, y: 26, zoneScope: 'Interior' },
          'EST-H03': { x: 34, y: 74, zoneScope: 'Interior' },
          'EST-H04': { x: 82, y: 74, zoneScope: 'Interior' }
        }
      },
      'br-mx-2a': {
        rooms: [
          { id: 'rm-b1', label: 'Andén de Embarque', x: 6, y: 20, w: 22, h: 66, tone: 'storage' },
          { id: 'rm-b2', label: 'Pasillo y Empaque', x: 28, y: 20, w: 26, h: 66, tone: 'hall' },
          { id: 'rm-b3', label: 'Línea de Producción A', x: 54, y: 20, w: 40, h: 66, tone: 'kitchen' }
        ],
        doors: [
          { id: 'dr-b1', x: 6, y: 68, orientation: 'v', label: 'Cortina 1' },
          { id: 'dr-b2', x: 28, y: 50, orientation: 'v', label: '' },
          { id: 'dr-b3', x: 54, y: 50, orientation: 'v', label: '' }
        ],
        walls: [],
        zones: [
          { id: 'z-b1', label: 'Perímetro Externo Norte', x: 50, y: 9 }
        ],
        coords: {
          'EST-B01': { x: 26, y: 9, zoneScope: 'Exterior' },
          'EST-B02': { x: 13, y: 74, zoneScope: 'Interior' },
          'EST-B03': { x: 40, y: 36, zoneScope: 'Interior' },
          'EST-B04': { x: 74, y: 36, zoneScope: 'Interior' }
        }
      }
    };

    for (const cli of tenant.clients || []) {
      for (const br of cli.branches || []) {
        const demo = demoBlueprints[br.id];
        if (!br.croquis) {
          br.croquis = {
            backgroundDataUrl: '',
            rooms: demo ? demo.rooms : [],
            doors: demo ? demo.doors : [],
            walls: demo ? demo.walls : [],
            zones: demo ? demo.zones : [],
            updatedAt: todayISO(),
            updatedBy: tenant.company?.sanitaryOfficer || 'Administrador'
          };
          if (demo) {
            for (const st of br.stations || []) {
              const c = demo.coords[st.code];
              if (c) {
                if (typeof st.x !== 'number') { st.x = c.x; st.y = c.y; }
                if (!st.zoneScope) st.zoneScope = c.zoneScope;
              }
            }
          }
        } else {
          // Migración progresiva: asegurar rooms y doors en croquis previos
          if (!Array.isArray(br.croquis.rooms)) {
            br.croquis.rooms = demo ? demo.rooms : [];
            if (demo && !br.croquis.backgroundDataUrl) {
              br.croquis.walls = demo.walls;
              br.croquis.zones = demo.zones;
              br.croquis.doors = demo.doors;
              for (const st of br.stations || []) {
                const c = demo.coords[st.code];
                if (c) {
                  st.x = c.x;
                  st.y = c.y;
                  if (!st.zoneScope) st.zoneScope = c.zoneScope;
                }
              }
            }
          }
          if (!Array.isArray(br.croquis.doors)) {
            br.croquis.doors = demo ? demo.doors : [];
          }
        }
      }
    }
  }

  persist() {
    this.lastLocalMutationAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (err) {
      // Si se llena la cuota de 5MB de localStorage (por PDFs archivados pesados), depurar copias viejas y reintentar
      try {
        for (const t of this.state.tenants || []) {
          if (Array.isArray(t.archivedDocuments) && t.archivedDocuments.length > 5) {
            t.archivedDocuments = t.archivedDocuments.slice(0, 5);
          }
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (err2) {
        console.error('Error al persistir Plaggo MIP:', err2 || err);
      }
    }
    saveStateToIDB(this.state);
    this.scheduleCloudSync();
    this.notify();
  }

  scheduleCloudSync() {
    if (!this.state.session?.isCloud || this.isOffline()) return;
    if (this.getTrialStatus().isExpired) return;
    clearTimeout(this.cloudSyncTimer);
    this.cloudSyncState = 'syncing';
    this.cloudSyncTimer = setTimeout(async () => {
      const tenant = this.getActiveTenant();
      let res;
      if (this.state.session?.isCloudTech && this.state.session?.techSessionToken) {
        res = await syncTechnicianCloudRecords(this.state.session.techSessionToken, tenant);
        if (res?.expired) {
          this.logout();
          return;
        }
      } else {
        res = await syncCloudTenantState(
          this.state.session.tenantId,
          tenant,
          this.state.session.userId,
          (col) => this.canSyncCollection(col)
        );
        if (res?.sessionExpired) {
          this.markCloudSessionExpired();
          return;
        }
      }
      this.cloudSyncState = res?.ok ? 'synced' : 'error';
      this.notify();
    }, 800);
  }

  markCloudSessionExpired() {
    this.cloudSyncState = 'expired';
    this.notify();
  }

  async loadPlatformSettings() {
    const settings = await fetchPublicPlatformSettings();
    this.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS, ...(settings || {}) };
    this.notify();
    return this.platformSettings;
  }

  getPlatformSettings() {
    return this.platformSettings || { ...DEFAULT_PLATFORM_SETTINGS };
  }

  setPlatformSettings(next) {
    this.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS, ...(next || {}) };
    this.notify();
  }

  isSuperAdmin() {
    const sess = this.state.session;
    if (!sess) return false;
    if (sess.isCloud) return Boolean(sess.isSuperAdmin);
    // En modo demo local (localhost), permitir previsualización si es admin
    const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    return isLocal && this.state.role === 'admin';
  }

  applyCloudTechnicianPayload(sessionToken, payload) {
    if (!payload?.tenantRow || !payload?.tech) return { ok: false, error: 'Datos de técnico incompletos.' };
    const tenantRow = payload.tenantRow;
    const tech = payload.tech;
    const records = payload.records || {};
    const cfg = getCountryConfig(tenantRow.region_code || 'MX');
    const existingIdx = this.state.tenants.findIndex((t) => t.id === tenantRow.id);
    const cloudTenant = {
      ...(existingIdx >= 0 ? this.state.tenants[existingIdx] : {}),
      id: tenantRow.id,
      isCloud: true,
      planStatus: tenantRow.plan_status || 'active',
      planName: tenantRow.plan_name || '',
      trialEndsAt: tenantRow.trial_ends_at || null,
      subscriptionEndsAt: tenantRow.subscription_ends_at || null,
      maxTechnicians: Number(tenantRow.max_technicians || 7),
      suspendedReason: tenantRow.suspended_reason || '',
      company: {
        name: tenantRow.name || 'Mi Empresa MIP',
        countryCode: cfg.code,
        taxId: '',
        sanitaryLicense: '',
        sanitaryOfficer: '',
        sanitaryOfficerId: '',
        address: '',
        phone: '',
        email: '',
        logoDataUrl: '',
        ...(tenantRow.company_config || {})
      },
      administrators: [],
      technicians: Array.isArray(payload.technicians) && payload.technicians.length > 0 ? payload.technicians : [tech],
      currentTechId: tech.id,
      clients: records.clients || [],
      quotes: [],
      workOrders: records.workOrders || [],
      serviceReports: records.serviceReports || [],
      certificates: records.certificates || [],
      inventory: records.inventory || [],
      inventoryMovements: records.inventoryMovements || [],
      kardex: records.kardex || records.inventoryMovements || [],
      invoices: [],
      auditDocuments: [],
      archivedDocuments: [],
      trashBin: [],
      serviceCatalog: records.serviceCatalog || [],
      labCatalogCustom: records.labCatalogCustom || [],
      syncQueue: []
    };

    if (existingIdx >= 0) this.state.tenants[existingIdx] = cloudTenant;
    else this.state.tenants.unshift(cloudTenant);

    this.state.activeTenantId = cloudTenant.id;
    this.state.role = 'technician';
    this.state.session = {
      tenantId: cloudTenant.id,
      userId: tech.id,
      role: 'technician',
      name: tech.name,
      email: tech.email || '',
      phone: tech.phone || '',
      subtitle: tech.zone || 'Técnico (Nube)',
      isCloud: true,
      isCloudTech: true,
      techSessionToken: sessionToken,
      isSuperAdmin: false,
      profileActive: tech.status !== 'Inactivo',
      planStatus: cloudTenant.planStatus,
      planName: cloudTenant.planName,
      trialEndsAt: cloudTenant.trialEndsAt,
      subscriptionEndsAt: cloudTenant.subscriptionEndsAt,
      suspendedReason: cloudTenant.suspendedReason
    };
    this.cloudSyncState = 'synced';
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignorar cuota localStorage
    }
    saveStateToIDB(this.state);
    this.notify();
    return { ok: true, session: this.state.session };
  }

  async hydrateFromCloud() {
    try {
      // Si hay una sesión activa de técnico en la nube, refrescar su ruta sin necesitar Auth de Admin
      if (this.state.session?.isCloudTech && this.state.session?.techSessionToken) {
        const techRes = await refreshTechnicianCloud(this.state.session.techSessionToken);
        if (techRes?.ok && techRes?.payload) {
          return this.applyCloudTechnicianPayload(this.state.session.techSessionToken, techRes.payload);
        }
        if (techRes?.expired) {
          this.logout();
          return { ok: false, error: techRes.error || 'Tu sesión de técnico fue cerrada.' };
        }
        return { ok: false };
      }

      const ctx = await getCloudSessionContext();
      if (ctx?.platformSettings) {
        this.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS, ...ctx.platformSettings };
      }
      if (!ctx) {
        if (this.state.session?.isCloud && !this.state.session?.isCloudTech && !this.isOffline()) {
          this.logout();
          return { ok: false, sessionExpired: true, error: 'Tu sesión en la nube expiró. Inicia sesión nuevamente para sincronizar tus cambios.' };
        }
        return { ok: false };
      }
      if (!ctx.profile || !ctx.tenantRow) {
        return { ok: false, error: ctx.error || 'Falta configurar las tablas o permisos en Supabase.' };
      }
      const records = await loadCloudTenantRecords(ctx.tenantRow.id);
      const techRes = await fetchCloudTechnicians();
      const reqRes = ctx.profile.role === 'technician' ? { ok: false, requests: [] } : await fetchTenantClientRequests();
      const admRes = ctx.profile.role === 'technician' ? { ok: false, admins: [], invites: [] } : await fetchCloudTenantAdmins();
      const cfg = getCountryConfig(ctx.tenantRow.region_code || 'MX');
      const existingIdx = this.state.tenants.findIndex((t) => t.id === ctx.tenantRow.id);
      const baseCompany = {
        name: ctx.tenantRow.name || 'Mi Empresa MIP',
        countryCode: cfg.code,
        taxId: '',
        sanitaryLicense: '',
        sanitaryOfficer: ctx.profile.full_name || 'Responsable Sanitario',
        sanitaryOfficerId: '',
        address: '',
        phone: ctx.profile.phone || '',
        email: ctx.profile.email || '',
        logoDataUrl: '',
        ...(ctx.tenantRow.company_config || {})
      };
      const resolvedTier = resolvePlanTier({
        planTier: admRes?.planTier || ctx.tenantRow.plan_tier,
        planName: ctx.tenantRow.plan_name,
        maxAdmins: admRes?.maxAdmins ?? ctx.tenantRow.max_admins,
        maxTechnicians: admRes?.maxTechnicians ?? ctx.tenantRow.max_technicians
      });
      const resolvedMaxAdmins = Number(admRes?.maxAdmins ?? ctx.tenantRow.max_admins ?? resolvedTier.maxAdmins);
      const resolvedMaxTechs = Number(admRes?.maxTechnicians ?? ctx.tenantRow.max_technicians ?? resolvedTier.maxTechnicians);
      const fallbackAdmins = [{
        id: ctx.profile.id,
        name: ctx.profile.full_name,
        email: ctx.profile.email || '',
        roleTitle: ctx.profile.is_super_admin ? 'Súper Admin' : (ctx.profile.role_title || 'Administrador Principal'),
        isPrimary: ctx.profile.is_primary_admin !== false,
        status: ctx.profile.active === false ? 'Inactivo' : 'Activo',
        permissions: normalizeAdminPermissions(ctx.profile.admin_permissions)
      }];
      const cloudTenant = {
        ...(existingIdx >= 0 ? this.state.tenants[existingIdx] : {}),
        id: ctx.tenantRow.id,
        isCloud: true,
        planStatus: ctx.tenantRow.plan_status || 'active',
        planTier: resolvedTier.id,
        planName: ctx.tenantRow.plan_name || resolvedTier.label,
        trialEndsAt: ctx.tenantRow.trial_ends_at || null,
        subscriptionEndsAt: ctx.tenantRow.subscription_ends_at || null,
        monthlyPrice: Number(ctx.tenantRow.monthly_price || 0),
        currencyCode: ctx.tenantRow.currency_code || cfg.currencyCode || 'MXN',
        maxAdmins: resolvedMaxAdmins,
        maxTechnicians: resolvedMaxTechs,
        suspendedReason: ctx.tenantRow.suspended_reason || '',
        company: baseCompany,
        administrators: (admRes?.ok && Array.isArray(admRes.admins) && admRes.admins.length > 0)
          ? admRes.admins.map((a) => ({
            ...a,
            permissions: normalizeAdminPermissions(a.permissions)
          }))
          : fallbackAdmins,
        adminInvites: (admRes?.ok && Array.isArray(admRes.invites)) ? admRes.invites : [],
        technicians: (techRes?.ok && Array.isArray(techRes.technicians) && techRes.technicians.length > 0)
          ? techRes.technicians
          : (existingIdx >= 0 ? (this.state.tenants[existingIdx].technicians || []) : [{
            id: `tech-${ctx.profile.id}`,
            name: ctx.profile.full_name,
            phone: ctx.profile.phone || '',
            email: ctx.profile.email || '',
            zone: 'General',
            licenseCode: '',
            status: 'Activo',
            hasPin: false
          }]),
        clients: records?.clients || [],
        quotes: records?.quotes || [],
        workOrders: records?.workOrders || [],
        serviceReports: records?.serviceReports || [],
        certificates: records?.certificates || [],
        inventory: records?.inventory || [],
        inventoryMovements: records?.inventoryMovements || [],
        kardex: records?.kardex || records?.inventoryMovements || [],
        invoices: records?.invoices || [],
        auditDocuments: records?.auditDocuments || [],
        archivedDocuments: records?.archivedDocuments || [],
      trashBin: (records?.trashBin || []).filter((item) => !item?.expiresAt || new Date(item.expiresAt).getTime() > Date.now()),
        serviceCatalog: records?.serviceCatalog || [],
        labCatalogCustom: records?.labCatalogCustom || [],
        clientRequests: reqRes?.ok && Array.isArray(reqRes.requests) ? reqRes.requests : [],
        syncQueue: []
      };
      if (existingIdx >= 0) {
        this.state.tenants[existingIdx] = cloudTenant;
      } else {
        this.state.tenants.unshift(cloudTenant);
      }
      this.state.activeTenantId = cloudTenant.id;
      this.state.role = ctx.profile.role === 'technician' ? 'technician' : 'admin';
      const isPrimaryProfile = Boolean(
        ctx.profile.is_super_admin ||
        admRes?.isPrimaryAdmin === true ||
        ctx.profile.is_primary_admin === true ||
        (ctx.profile.is_primary_admin === undefined && this.state.role === 'admin')
      );
      const resolvedPerms = isPrimaryProfile
        ? normalizeAdminPermissions({ fullAccess: true })
        : normalizeAdminPermissions(ctx.profile.admin_permissions);
      this.state.session = {
        tenantId: cloudTenant.id,
        userId: ctx.profile.id,
        role: this.state.role,
        name: ctx.profile.full_name,
        email: ctx.profile.email || '',
        subtitle: ctx.profile.is_super_admin
          ? 'Súper Admin'
          : (this.state.role === 'admin'
            ? (isPrimaryProfile ? 'Admin Principal' : (ctx.profile.role_title || 'Administrador'))
            : 'Técnico (Nube)'),
        isCloud: true,
        isSuperAdmin: Boolean(ctx.profile.is_super_admin),
        isPrimaryAdmin: isPrimaryProfile,
        permissions: resolvedPerms,
        profileActive: ctx.profile.active !== false,
        planStatus: cloudTenant.planStatus,
        planTier: cloudTenant.planTier,
        planName: cloudTenant.planName,
        trialEndsAt: cloudTenant.trialEndsAt,
        subscriptionEndsAt: cloudTenant.subscriptionEndsAt,
        suspendedReason: cloudTenant.suspendedReason
      };
      this.cloudSyncState = 'synced';
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        // Ignorar cuota localStorage
      }
      saveStateToIDB(this.state);
      this.notify();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al conectar con Supabase.' };
    }
  }

  async refreshQuotesFromCloud() {
    if (!this.state.session?.isCloud || this.state.role === 'technician' || this.isOffline()) return { changed: false, newResponses: [], newFieldReports: [] };
    if (this.cloudSyncState === 'syncing' || this.cloudSyncState === 'error') return { changed: false, newResponses: [], newFieldReports: [] };
    if (Date.now() - (this.lastLocalMutationAt || 0) < 45000) return { changed: false, newResponses: [], newFieldReports: [] };
    try {
      const records = await loadCloudTenantRecords(this.state.session.tenantId);
      if (!records || !Array.isArray(records.quotes)) return { changed: false, newResponses: [] };
      const tenant = this.getActiveTenant();
      if (!tenant) return { changed: false, newResponses: [] };

      const prevMap = new Map((tenant.quotes || []).map((q) => [q.id, q]));
      const newResponses = [];
      let changed = records.quotes.length !== (tenant.quotes || []).length;

      for (const nextQ of records.quotes) {
        const prevQ = prevMap.get(nextQ.id);
        if (!prevQ) {
          changed = true;
          continue;
        }
        const prevSig = `${prevQ.status || ''}|${prevQ.approvedAt || ''}|${prevQ.rejectedAt || ''}|${prevQ.clientApprovalNotes || ''}`;
        const nextSig = `${nextQ.status || ''}|${nextQ.approvedAt || ''}|${nextQ.rejectedAt || ''}|${nextQ.clientApprovalNotes || ''}`;
        if (prevSig !== nextSig) {
          changed = true;
          if ((nextQ.approvedOnline && nextQ.approvedAt && nextQ.approvedAt !== prevQ.approvedAt) ||
              (nextQ.status === 'Rechazada' && nextQ.rejectedAt && nextQ.rejectedAt !== prevQ.rejectedAt)) {
            const client = (tenant.clients || []).find((c) => c.id === nextQ.clientId);
            newResponses.push({
              quoteId: nextQ.id,
              folio: nextQ.folio || 'COT',
              status: nextQ.status,
              approvedOnline: Boolean(nextQ.approvedOnline),
              approvedByName: nextQ.approvedByName || '',
              clientName: client?.businessName || 'Cliente'
            });
          }
        }
      }

      const newFieldReports = [];
      if (Array.isArray(records.serviceReports)) {
        const prevRepIds = new Set((tenant.serviceReports || []).map((r) => r.id));
        if (records.serviceReports.length !== prevRepIds.size) changed = true;
        for (const r of records.serviceReports) {
          if (!prevRepIds.has(r.id)) {
            changed = true;
            const cli = (tenant.clients || []).find((c) => c.id === r.clientId);
            newFieldReports.push({ id: r.id, folio: r.folio || 'REP', clientName: cli?.businessName || 'Cliente' });
          }
        }
      }
      const newWorkOrderUpdates = [];
      if (Array.isArray(records.workOrders)) {
        const prevWoMap = new Map((tenant.workOrders || []).map((w) => [w.id, w]));
        if (records.workOrders.length !== prevWoMap.size) changed = true;
        for (const w of records.workOrders) {
          const prevW = prevWoMap.get(w.id);
          if (!prevW) {
            changed = true;
            continue;
          }
          const prevSig = `${prevW.status || ''}|${prevW.enRouteAt || ''}|${prevW.checkIn?.at || ''}|${prevW.checkOut?.at || ''}|${prevW.reportId || ''}`;
          const nextSig = `${w.status || ''}|${w.enRouteAt || ''}|${w.checkIn?.at || ''}|${w.checkOut?.at || ''}|${w.reportId || ''}`;
          if (prevSig !== nextSig) {
            changed = true;
            if (prevW.status !== w.status) {
              const tech = (tenant.technicians || []).find((t) => t.id === w.technicianId);
              const cli = (tenant.clients || []).find((c) => c.id === w.clientId);
              newWorkOrderUpdates.push({
                id: w.id,
                folio: w.folio || 'OT',
                status: w.status,
                techName: tech?.name || 'Técnico',
                clientName: cli?.businessName || 'Cliente'
              });
            }
          }
        }
      }
      if (Array.isArray(records.certificates) && records.certificates.length !== (tenant.certificates || []).length) changed = true;

      if (changed) {
        tenant.quotes = records.quotes;
        if (Array.isArray(records.workOrders)) tenant.workOrders = records.workOrders;
        if (Array.isArray(records.serviceReports)) tenant.serviceReports = records.serviceReports;
        if (Array.isArray(records.certificates)) tenant.certificates = records.certificates;
        if (this.cloudSyncState !== 'error') {
          if (Array.isArray(records.inventory) && (records.inventory.length > 0 || (tenant.inventory || []).length === 0)) {
            tenant.inventory = records.inventory;
          }
          if (Array.isArray(records.inventoryMovements)) tenant.inventoryMovements = records.inventoryMovements;
        }
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        } catch {
          // Ignorar cuota localStorage
        }
        saveStateToIDB(this.state);
      }
      return { changed, newResponses, newFieldReports, newWorkOrderUpdates };
    } catch {
      return { changed: false, newResponses: [], newFieldReports: [], newWorkOrderUpdates: [] };
    }
  }

  async refreshClientRequestsFromCloud() {
    if (!this.state.session?.isCloud || this.state.role === 'technician' || this.isOffline()) return { changed: false, newRequests: [] };
    try {
      const res = await fetchTenantClientRequests();
      if (!res?.ok || !Array.isArray(res.requests)) return { changed: false, newRequests: [] };
      const tenant = this.getActiveTenant();
      if (!tenant) return { changed: false, newRequests: [] };

      const prevList = Array.isArray(tenant.clientRequests) ? tenant.clientRequests : [];
      const prevMap = new Map(prevList.map((r) => [r.id, r]));
      const newRequests = [];
      let changed = res.requests.length !== prevList.length;

      for (const nextR of res.requests) {
        const prevR = prevMap.get(nextR.id);
        if (!prevR) {
          changed = true;
          if (nextR.status === 'nuevo') {
            const client = (tenant.clients || []).find((c) => c.id === nextR.client_id);
            newRequests.push({
              ...nextR,
              clientName: client?.businessName || 'Cliente'
            });
          }
        } else if (`${prevR.status}|${prevR.provider_notes}|${prevR.updated_at}` !== `${nextR.status}|${nextR.provider_notes}|${nextR.updated_at}`) {
          changed = true;
        }
      }

      if (changed) {
        tenant.clientRequests = res.requests;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        } catch {
          // Ignorar cuota localStorage
        }
        saveStateToIDB(this.state);
      }
      return { changed, newRequests };
    } catch {
      return { changed: false, newRequests: [] };
    }
  }

  async refreshTechnicianFromCloud() {
    if (!this.state.session?.isCloudTech || !this.state.session?.techSessionToken || this.isOffline()) {
      return { changed: false, newOrders: [] };
    }
    if (this.cloudSyncState === 'syncing') return { changed: false, newOrders: [] };
    try {
      const techRes = await refreshTechnicianCloud(this.state.session.techSessionToken);
      if (techRes?.expired) {
        this.logout();
        return { changed: true, expired: true, newOrders: [] };
      }
      if (!techRes?.ok || !techRes?.payload) return { changed: false, newOrders: [] };

      const prevTenant = this.getActiveTenant();
      const prevWOs = Array.isArray(prevTenant?.workOrders) ? prevTenant.workOrders : [];
      const prevWoIds = new Set(prevWOs.map((w) => w.id));
      const woSig = (list) => JSON.stringify((list || []).map((w) => (
        `${w.id}|${w.status || ''}|${w.technicianId || ''}|${w.scheduledAt || ''}|${w.serviceType || ''}|${(w.pesticides || []).length}`
      )).sort());
      const prevWoSig = woSig(prevWOs);
      const prevInvCount = (prevTenant?.inventory || []).length;
      const prevClientsJson = JSON.stringify((prevTenant?.clients || []).map((c) => ({
        id: c.id,
        st: (c.branches || []).reduce((n, b) => n + ((b.stations || []).length), 0)
      })));

      const nextRecords = techRes.payload.records || {};
      const nextWOs = Array.isArray(nextRecords.workOrders) ? nextRecords.workOrders : [];
      const nextWoSig = woSig(nextWOs);
      const myTechId = prevTenant?.currentTechId || techRes.payload.tech?.id || techRes.payload.technician?.id || '';
      const newOrders = nextWOs
        .filter((w) => !prevWoIds.has(w.id) && (!myTechId || w.technicianId === myTechId) && w.status !== 'Completada' && w.status !== 'Cancelada')
        .map((w) => {
          const cli = (nextRecords.clients || []).find((c) => c.id === w.clientId);
          return { id: w.id, folio: w.folio || 'OT', clientName: cli?.businessName || 'Cliente' };
        });

      const nextInvCount = Array.isArray(nextRecords.inventory) ? nextRecords.inventory.length : prevInvCount;
      const nextClientsJson = JSON.stringify((nextRecords.clients || []).map((c) => ({
        id: c.id,
        st: (c.branches || []).reduce((n, b) => n + ((b.stations || []).length), 0)
      })));

      const changed = newOrders.length > 0 ||
        nextWOs.length !== prevWoIds.size ||
        nextWoSig !== prevWoSig ||
        nextInvCount !== prevInvCount ||
        nextClientsJson !== prevClientsJson;

      if (changed) {
        this.applyCloudTechnicianPayload(this.state.session.techSessionToken, techRes.payload);
      }
      return { changed, newOrders, invChanged: nextInvCount !== prevInvCount };
    } catch {
      return { changed: false, newOrders: [] };
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) fn(this.state);
  }

  getState() {
    return this.state;
  }

  getTrialStatus() {
    const sess = this.state.session;
    const tenant = this.getActiveTenant();
    const settings = this.getPlatformSettings();

    if (!sess?.isCloud) {
      return {
        isTrial: false,
        isSubscription: false,
        isExpiringSoon: false,
        isLifetime: true,
        isExpired: false,
        blockReason: null,
        daysLeft: null,
        planStatus: 'active',
        trialEndsAt: null,
        subscriptionEndsAt: null,
        suspendedReason: ''
      };
    }

    // El Súper Admin nunca puede quedar bloqueado
    if (sess.isSuperAdmin) {
      return {
        isTrial: false,
        isSubscription: false,
        isExpiringSoon: false,
        isLifetime: true,
        isExpired: false,
        blockReason: null,
        daysLeft: null,
        planStatus: 'active',
        trialEndsAt: null,
        subscriptionEndsAt: null,
        suspendedReason: ''
      };
    }

    const planStatus = tenant?.planStatus || sess.planStatus || 'active';
    const trialEndsAt = tenant?.trialEndsAt || sess.trialEndsAt || null;
    const subscriptionEndsAt = tenant?.subscriptionEndsAt ?? sess.subscriptionEndsAt ?? null;
    const suspendedReason = tenant?.suspendedReason || sess.suspendedReason || '';

    if (settings.maintenance_mode) {
      return {
        isTrial: false,
        isSubscription: false,
        isExpiringSoon: false,
        isLifetime: false,
        isExpired: true,
        blockReason: 'maintenance',
        daysLeft: 0,
        planStatus,
        trialEndsAt,
        subscriptionEndsAt,
        suspendedReason: ''
      };
    }

    if (sess.profileActive === false) {
      return {
        isTrial: false,
        isSubscription: false,
        isExpiringSoon: false,
        isLifetime: false,
        isExpired: true,
        blockReason: 'user_inactive',
        daysLeft: 0,
        planStatus,
        trialEndsAt,
        subscriptionEndsAt,
        suspendedReason: 'Tu usuario fue desactivado por el administrador de Plaggo MIP.'
      };
    }

    if (planStatus === 'suspended') {
      return {
        isTrial: false,
        isSubscription: false,
        isExpiringSoon: false,
        isLifetime: false,
        isExpired: true,
        blockReason: 'suspended',
        daysLeft: 0,
        planStatus,
        trialEndsAt,
        subscriptionEndsAt,
        suspendedReason
      };
    }

    if (planStatus === 'trial' && trialEndsAt) {
      const msLeft = new Date(trialEndsAt).getTime() - Date.now();
      const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
      return {
        isTrial: true,
        isSubscription: false,
        isExpiringSoon: daysLeft <= 2,
        isLifetime: false,
        isExpired: msLeft <= 0,
        blockReason: msLeft <= 0 ? 'trial_expired' : null,
        daysLeft,
        planStatus,
        trialEndsAt,
        subscriptionEndsAt,
        suspendedReason: ''
      };
    }

    if (planStatus === 'active' && subscriptionEndsAt) {
      const msLeft = new Date(subscriptionEndsAt).getTime() - Date.now();
      const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
      return {
        isTrial: false,
        isSubscription: true,
        isExpiringSoon: msLeft > 0 && daysLeft <= 5,
        isLifetime: false,
        isExpired: msLeft <= 0,
        blockReason: msLeft <= 0 ? 'subscription_expired' : null,
        daysLeft,
        planStatus,
        trialEndsAt,
        subscriptionEndsAt,
        suspendedReason: ''
      };
    }

    return {
      isTrial: false,
      isSubscription: false,
      isExpiringSoon: false,
      isLifetime: true,
      isExpired: false,
      blockReason: null,
      daysLeft: null,
      planStatus,
      trialEndsAt,
      subscriptionEndsAt,
      suspendedReason: ''
    };
  }

  getActiveTenant() {
    return this.state.tenants.find((t) => t.id === this.state.activeTenantId) || this.state.tenants[0];
  }

  getRegion() {
    return getEffectiveRegion(this.getActiveTenant().company);
  }

  switchTenant(tenantId) {
    if (this.state.tenants.some((t) => t.id === tenantId)) {
      this.state.activeTenantId = tenantId;
      this.persist();
    }
  }

  resetDemoData() {
    this.state = createSeedState();
    for (const t of this.state.tenants) this.ensureCroquisMigration(t);
    this.persist();
  }

  setRole(role) {
    this.state.role = role === 'technician' ? 'technician' : 'admin';
    this.persist();
  }

  loginAdmin(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    for (const tenant of this.state.tenants) {
      const admin = (tenant.administrators || []).find(
        (a) => String(a.email || '').trim().toLowerCase() === cleanEmail && String(a.password || '') === cleanPass
      );
      if (admin) {
        if (admin.status !== 'Activo') {
          return { ok: false, error: 'Tu cuenta de administrador está inactiva. Contacta al administrador principal.' };
        }
        this.state.activeTenantId = tenant.id;
        this.state.role = 'admin';
        tenant.currentAdminId = admin.id;
        this.state.session = {
          tenantId: tenant.id,
          userId: admin.id,
          role: 'admin',
          name: admin.name,
          subtitle: admin.roleTitle || 'Administrador'
        };
        this.persist();
        return { ok: true, session: this.state.session };
      }
    }
    return { ok: false, error: 'Correo o contraseña incorrectos.' };
  }

  loginTechnician(phone, pin) {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const cleanPin = String(pin || '').trim();
    if (!cleanPhone || !cleanPin) {
      return { ok: false, error: 'Ingresa tu teléfono y PIN de 4 dígitos.' };
    }
    for (const tenant of this.state.tenants) {
      const tech = (tenant.technicians || []).find(
        (t) => String(t.phone || '').replace(/\D/g, '') === cleanPhone && String(t.pin || '') === cleanPin
      );
      if (tech) {
        if (tech.status !== 'Activo') {
          return { ok: false, error: 'Tu cuenta de técnico está inactiva. Acceso bloqueado.' };
        }
        this.state.activeTenantId = tenant.id;
        this.state.role = 'technician';
        tenant.currentTechId = tech.id;
        this.state.session = {
          tenantId: tenant.id,
          userId: tech.id,
          role: 'technician',
          name: tech.name,
          subtitle: tech.zone || 'Técnico de Campo'
        };
        this.persist();
        return { ok: true, session: this.state.session };
      }
    }
    return { ok: false, error: 'Teléfono o PIN incorrectos.' };
  }

  logout() {
    clearTimeout(this.cloudSyncTimer);
    const prevSession = this.state.session;
    if (prevSession?.isCloud) {
      if (prevSession.isCloudTech && prevSession.techSessionToken) {
        signOutTechnicianCloud(prevSession.techSessionToken).catch(() => {});
      } else {
        signOutCloud().catch(() => {});
      }
    }
    const freshSeed = createSeedState();
    for (const t of freshSeed.tenants) this.ensureCroquisMigration(t);
    freshSeed.session = null;
    this.state = freshSeed;
    this.cloudSyncState = 'idle';
    this.sessionExpiredNotified = false;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignorar si localStorage no está disponible
    }
    try {
      sessionStorage.clear();
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
    clearStateFromIDB().catch(() => {});
    this.notify();
  }

  setCurrentTechnician(techId) {
    const tenant = this.getActiveTenant();
    tenant.currentTechId = techId;
    this.persist();
  }

  setCurrentAdmin(adminId) {
    const tenant = this.getActiveTenant();
    tenant.currentAdminId = adminId;
    this.persist();
  }

  toggleOfflineSimulation() {
    this.state.offlineSimulated = !this.state.offlineSimulated;
    if (!this.state.offlineSimulated && navigator.onLine) {
      this.getActiveTenant().syncQueue = [];
    }
    this.persist();
  }

  syncPendingQueue() {
    if (this.state.offlineSimulated || !navigator.onLine) return 0;
    const tenant = this.getActiveTenant();
    const count = tenant.syncQueue.length;
    tenant.syncQueue = [];
    this.persist();
    if (this.state.session?.isCloud) {
      this.scheduleCloudSync();
    }
    return count;
  }

  isOffline() {
    return Boolean(this.state.offlineSimulated || !navigator.onLine);
  }

  enqueueIfOffline(type, label) {
    if (this.isOffline()) {
      this.getActiveTenant().syncQueue.push({
        id: generateId('sync'),
        type,
        label,
        createdAt: new Date().toISOString()
      });
    }
  }

  // --- Configuración de Empresa y País Regional ---
  setCountry(countryCode) {
    const tenant = this.getActiveTenant();
    const cfg = getCountryConfig(countryCode);
    tenant.company.countryCode = cfg.code;
    // Al cambiar de país en vivo, limpiar overrides para que adopte inmediatamente impuesto/autoridad/etiquetas del país
    tenant.company.customTaxRate = null;
    tenant.company.customAuthority = '';
    tenant.company.customRegistryLabel = '';
    tenant.company.customLatamLegend = '';
    this.persist();
  }

  updateCompanyConfig(patch) {
    const tenant = this.getActiveTenant();
    Object.assign(tenant.company, patch);
    this.persist();
    if (this.state.session?.isCloud && this.state.role === 'admin' && !this.isOffline()) {
      saveCloudCompanyConfig(this.state.session.tenantId, tenant.company).catch(() => {});
    }
  }

  // --- Planes, Permisos y Cupo (Micro: 2/5, Mediana: 4/6, Grande: Ilimitados/12) ---
  getPlanTierInfo() {
    const tenant = this.getActiveTenant();
    return resolvePlanTier({
      planTier: tenant?.planTier,
      planName: tenant?.planName,
      maxAdmins: tenant?.maxAdmins,
      maxTechnicians: tenant?.maxTechnicians
    });
  }

  isPrimaryAdmin() {
    const sess = this.state.session;
    if (!sess) return false;
    if (sess.isSuperAdmin) return true;
    if (this.state.role !== 'admin') return false;
    return sess.isPrimaryAdmin !== false;
  }

  getAdminPermissions() {
    const sess = this.state.session;
    if (!sess || this.isPrimaryAdmin()) {
      return normalizeAdminPermissions({ fullAccess: true });
    }
    return normalizeAdminPermissions(sess.permissions);
  }

  canAccessRoute(routeId) {
    if (routeId === 'superAdmin') return this.isSuperAdmin();
    if (this.state.role === 'technician') {
      return ['workOrders', 'fieldReport', 'inventory'].includes(routeId);
    }
    if (this.isPrimaryAdmin()) return true;
    const perms = this.getAdminPermissions();
    if (perms.fullAccess) return true;
    return perms.modules.includes(routeId);
  }

  canPerformAction(actionKey) {
    if (this.isPrimaryAdmin()) return true;
    if (this.state.role !== 'admin') return false;
    const perms = this.getAdminPermissions();
    if (perms.fullAccess) return true;
    return perms.actions?.[actionKey] !== false;
  }

  canSyncCollection(collection) {
    if (this.isPrimaryAdmin()) return true;
    if (collection === '__company__') {
      return this.canAccessRoute('teamSettings') || this.canAccessRoute('customization');
    }
    switch (collection) {
      case 'clients': return this.canAccessRoute('clients');
      case 'quotes': return this.canAccessRoute('quotes');
      case 'workOrders': return this.canAccessRoute('workOrders') || this.canAccessRoute('fieldReport');
      case 'serviceReports': return this.canAccessRoute('fieldReport') || this.canAccessRoute('workOrders');
      case 'certificates': return this.canAccessRoute('certificates') || this.canAccessRoute('fieldReport');
      case 'inventory':
      case 'inventoryMovements':
      case 'kardex':
      case 'labCatalogCustom':
        return this.canAccessRoute('inventory') || this.canAccessRoute('workOrders') || this.canAccessRoute('fieldReport');
      case 'invoices': return this.canAccessRoute('billing') || this.canAccessRoute('quotes');
      case 'auditDocuments':
      case 'archivedDocuments':
        return this.canAccessRoute('auditFolder') || this.canAccessRoute('certificates') || this.canAccessRoute('fieldReport') || this.canAccessRoute('quotes') || this.canAccessRoute('workOrders');
      case 'serviceCatalog': return this.canAccessRoute('quotes') || this.canAccessRoute('teamSettings');
      case 'trashBin': return this.canPerformAction('deleteRecords');
      default: return false;
    }
  }

  getAdminQuota() {
    const tenant = this.getActiveTenant();
    const tier = this.getPlanTierInfo();
    const admins = tenant.administrators || [];
    const invites = (tenant.adminInvites || []).filter((i) => i.status === 'pending');
    const activeCount = admins.filter((a) => a.status === 'Activo').length;
    const pendingInvitesCount = invites.length;
    const includedSeats = Number(tenant.maxAdmins || tier.maxAdmins || 2);
    const unlimited = tier.unlimitedAdmins || includedSeats >= 999;
    return {
      activeCount,
      pendingInvitesCount,
      usedCount: activeCount + pendingInvitesCount,
      includedSeats,
      unlimited,
      planTier: tier,
      atLimit: !unlimited && (activeCount + pendingInvitesCount) >= includedSeats
    };
  }

  saveAdministrator(adminInput) {
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.administrators)) tenant.administrators = [];
    const existing = tenant.administrators.find((a) => a.id === adminInput.id);
    const nextStatus = adminInput.status || 'Activo';
    const quota = this.getAdminQuota();

    if (nextStatus === 'Activo' && (!existing || existing.status !== 'Activo') && quota.atLimit) {
      return { ok: false, reason: 'ADMIN_LIMIT_REACHED', quota };
    }

    if (existing) {
      Object.assign(existing, adminInput, { status: nextStatus });
    } else {
      tenant.administrators.push({
        id: generateId('adm'),
        name: adminInput.name,
        email: adminInput.email || '',
        password: adminInput.password || 'admin123',
        roleTitle: adminInput.roleTitle || 'Administrador',
        status: nextStatus
      });
    }
    this.persist();
    return { ok: true, quota: this.getAdminQuota() };
  }

  toggleAdministratorStatus(adminId) {
    const tenant = this.getActiveTenant();
    const admin = (tenant.administrators || []).find((a) => a.id === adminId);
    if (!admin) return { ok: false };
    const nextStatus = admin.status === 'Activo' ? 'Inactivo' : 'Activo';
    if (nextStatus === 'Activo' && this.getAdminQuota().atLimit) {
      return { ok: false, reason: 'ADMIN_LIMIT_REACHED', quota: this.getAdminQuota() };
    }
    admin.status = nextStatus;
    this.persist();
    return { ok: true, status: nextStatus, quota: this.getAdminQuota() };
  }

  getTechQuota() {
    const tenant = this.getActiveTenant();
    const tier = this.getPlanTierInfo();
    const activeCount = tenant.technicians.filter((t) => t.status === 'Activo').length;
    const includedSeats = Number(tenant.maxTechnicians || tier.maxTechnicians || 5);
    const totalSeats = includedSeats;
    return {
      activeCount,
      includedSeats,
      extraSeats: 0,
      totalSeats,
      planTier: tier,
      atLimit: activeCount >= totalSeats
    };
  }

  purchaseExtraTechSeat(qty = 1) {
    const tenant = this.getActiveTenant();
    tenant.license.extraTechSeats = Number(tenant.license.extraTechSeats || 0) + Number(qty || 1);
    this.persist();
    return this.getTechQuota();
  }

  saveTechnician(techInput) {
    const tenant = this.getActiveTenant();
    const existing = tenant.technicians.find((t) => t.id === techInput.id);
    const nextStatus = techInput.status || 'Activo';
    const quota = this.getTechQuota();

    const consumesNewSeat = nextStatus === 'Activo' && (!existing || existing.status !== 'Activo');
    if (consumesNewSeat && quota.atLimit) {
      return { ok: false, reason: 'SEAT_LIMIT_REACHED', quota };
    }

    if (existing) {
      Object.assign(existing, techInput, { status: nextStatus });
    } else {
      tenant.technicians.push({
        id: generateId('tech'),
        name: techInput.name,
        phone: techInput.phone || '',
        pin: techInput.pin || '1234',
        zone: techInput.zone || 'General',
        status: nextStatus,
        signatureDataUrl: techInput.signatureDataUrl || ''
      });
    }
    this.persist();
    return { ok: true, quota: this.getTechQuota() };
  }

  updateTechnicianSignature(techId, signatureDataUrl) {
    const tenant = this.getActiveTenant();
    const tech = tenant.technicians.find((t) => t.id === techId);
    if (!tech) return false;
    tech.signatureDataUrl = signatureDataUrl || '';
    this.persist();
    return true;
  }

  toggleTechnicianStatus(techId) {
    const tenant = this.getActiveTenant();
    const tech = tenant.technicians.find((t) => t.id === techId);
    if (!tech) return { ok: false };
    const nextStatus = tech.status === 'Activo' ? 'Inactivo' : 'Activo';
    if (nextStatus === 'Activo') {
      const quota = this.getTechQuota();
      if (quota.atLimit) {
        return { ok: false, reason: 'SEAT_LIMIT_REACHED', quota };
      }
    }
    tech.status = nextStatus;
    this.persist();
    return { ok: true, status: nextStatus, quota: this.getTechQuota() };
  }

  deleteTechnician(techId) {
    const tenant = this.getActiveTenant();
    const tech = tenant.technicians.find((t) => t.id === techId);
    if (!tech || tech.status !== 'Inactivo') return false;
    tenant.technicians = tenant.technicians.filter((t) => t.id !== techId);
    this.persist();
    return true;
  }

  // --- Clientes, Sucursales y Estaciones ---
  saveClient(clientInput) {
    const tenant = this.getActiveTenant();
    const idx = tenant.clients.findIndex((c) => c.id === clientInput.id);
    if (idx >= 0) {
      tenant.clients[idx] = { ...tenant.clients[idx], ...clientInput };
      this.upsertCloudIfOnline('clients', tenant.clients[idx]);
    } else {
      const id = clientInput.id || generateId('cli');
      const branches = Array.isArray(clientInput.branches) && clientInput.branches.length > 0
        ? clientInput.branches
        : [{ id: generateId('br'), name: clientInput.branchName || 'Matriz / Planta Principal', address: clientInput.address, stations: [] }];
      const created = { ...clientInput, id, branches };
      tenant.clients.unshift(created);
      this.upsertCloudIfOnline('clients', created);
    }
    this.persist();
  }

  upsertCloudIfOnline(collection, item) {
    if (this.state.session?.isCloud && !this.state.session?.isCloudTech && !this.isOffline() && item?.id) {
      upsertCloudRecord(this.state.session.tenantId, collection, item, this.state.session.userId)
        .then((res) => { if (res?.sessionExpired) this.markCloudSessionExpired(); })
        .catch(() => {});
    }
  }

  deleteCloudIfOnline(collection, id) {
    if (this.state.session?.isCloud && !this.isOffline() && id) {
      deleteCloudRecord(this.state.session.tenantId, collection, id)
        .then((res) => { if (res?.sessionExpired) this.markCloudSessionExpired(); })
        .catch(() => {});
    }
  }

  deleteClient(clientId) {
    const tenant = this.getActiveTenant();
    const target = tenant.clients.find((c) => c.id === clientId);
    if (target) this.moveToTrash('clients', target, target.businessName || 'Cliente');
    tenant.clients = tenant.clients.filter((c) => c.id !== clientId);
    this.deleteCloudIfOnline('clients', clientId);
    this.persist();
  }

  addBranch(clientId, branchInput) {
    const client = this.getActiveTenant().clients.find((c) => c.id === clientId);
    if (!client) return null;
    const branch = {
      id: generateId('br'),
      name: branchInput.name,
      address: branchInput.address,
      stations: [],
      croquis: {
        backgroundDataUrl: '',
        rooms: [],
        doors: [],
        walls: [],
        zones: [],
        updatedAt: todayISO(),
        updatedBy: this.state.session?.name || 'Administrador'
      }
    };
    client.branches.push(branch);
    this.persist();
    return branch;
  }

  addStation(clientId, branchId, stationInput) {
    const client = this.getActiveTenant().clients.find((c) => c.id === clientId);
    const branch = client?.branches.find((b) => b.id === branchId);
    if (!branch) return null;
    const code = String(stationInput.code || '').trim().toUpperCase();
    const station = {
      id: generateId('st'),
      code,
      type: stationInput.type,
      zoneScope: stationInput.zoneScope || 'Interior',
      area: stationInput.area || '',
      qrCode: stationInput.qrCode || code,
      x: typeof stationInput.x === 'number' ? stationInput.x : null,
      y: typeof stationInput.y === 'number' ? stationInput.y : null
    };
    branch.stations.push(station);
    if (branch.croquis) {
      branch.croquis.updatedAt = todayISO();
      branch.croquis.updatedBy = this.state.session?.name || branch.croquis.updatedBy || 'Usuario';
    }
    this.enqueueIfOffline('stationAdd', `${branch.name}: ${code}`);
    this.persist();
    return station;
  }

  updateStation(clientId, branchId, stationId, patch) {
    const client = this.getActiveTenant().clients.find((c) => c.id === clientId);
    const branch = client?.branches.find((b) => b.id === branchId);
    const station = branch?.stations?.find((s) => s.id === stationId);
    if (!station) return null;
    const nextPatch = { ...patch };
    if (nextPatch.code) {
      nextPatch.code = String(nextPatch.code).trim().toUpperCase();
      if (!nextPatch.qrCode) nextPatch.qrCode = nextPatch.code;
    }
    Object.assign(station, nextPatch);
    if (branch.croquis) {
      branch.croquis.updatedAt = todayISO();
      branch.croquis.updatedBy = this.state.session?.name || branch.croquis.updatedBy || 'Usuario';
    }
    this.enqueueIfOffline('stationUpdate', `${branch.name}: ${station.code}`);
    this.persist();
    return station;
  }

  deleteStation(clientId, branchId, stationId) {
    const client = this.getActiveTenant().clients.find((c) => c.id === clientId);
    const branch = client?.branches.find((b) => b.id === branchId);
    if (!branch) return false;
    branch.stations = (branch.stations || []).filter((s) => s.id !== stationId);
    if (branch.croquis) {
      branch.croquis.updatedAt = todayISO();
      branch.croquis.updatedBy = this.state.session?.name || branch.croquis.updatedBy || 'Usuario';
    }
    this.enqueueIfOffline('stationDelete', `${branch.name}`);
    this.persist();
    return true;
  }

  updateBranchCroquis(clientId, branchId, croquisPatch) {
    const client = this.getActiveTenant().clients.find((c) => c.id === clientId);
    const branch = client?.branches.find((b) => b.id === branchId);
    if (!branch) return null;
    if (!branch.croquis) {
      branch.croquis = { backgroundDataUrl: '', rooms: [], doors: [], walls: [], zones: [], updatedAt: todayISO(), updatedBy: '' };
    }
    Object.assign(branch.croquis, croquisPatch, {
      updatedAt: todayISO(),
      updatedBy: this.state.session?.name || branch.croquis.updatedBy || 'Usuario'
    });
    this.enqueueIfOffline('croquisUpdate', `Croquis ${branch.name}`);
    this.persist();
    return branch.croquis;
  }

  // --- Catálogo y Cotizaciones ---
  saveCatalogService(serviceInput) {
    const tenant = this.getActiveTenant();
    const idx = tenant.serviceCatalog.findIndex((s) => s.id === serviceInput.id);
    if (idx >= 0) {
      tenant.serviceCatalog[idx] = { ...tenant.serviceCatalog[idx], ...serviceInput };
    } else {
      tenant.serviceCatalog.push({ ...serviceInput, id: generateId('srv') });
    }
    this.persist();
  }

  deleteCatalogService(serviceId) {
    const tenant = this.getActiveTenant();
    tenant.serviceCatalog = tenant.serviceCatalog.filter((s) => s.id !== serviceId);
    this.deleteCloudIfOnline('serviceCatalog', serviceId);
    this.persist();
  }

  saveQuote(quoteInput) {
    const tenant = this.getActiveTenant();
    const region = this.getRegion();
    const totals = calcTotals(quoteInput.items || [], region.taxRate, quoteInput.discount || null, quoteInput.taxMode || 'add');
    const idx = tenant.quotes.findIndex((q) => q.id === quoteInput.id);
    if (idx >= 0) {
      tenant.quotes[idx] = { ...tenant.quotes[idx], ...quoteInput, ...totals };
      if (tenant.quotes[idx].status === 'Aprobada') {
        if (!tenant.quotes[idx].approvedAt) tenant.quotes[idx].approvedAt = new Date().toISOString();
        this.ensureInvoiceForQuote(tenant.quotes[idx]);
      }
      this.upsertCloudIfOnline('quotes', tenant.quotes[idx]);
      this.persist();
      return tenant.quotes[idx];
    }
    const created = {
      id: generateId('qt'),
      folio: nextFolio(tenant.quotes, 'COT'),
      date: quoteInput.date || todayISO(),
      validUntil: quoteInput.validUntil || addDaysISO(todayISO(), 15),
      status: quoteInput.status || 'Enviada',
      workOrderId: null,
      ...quoteInput,
      ...totals
    };
    tenant.quotes.unshift(created);
    if (created.status === 'Aprobada') {
      created.approvedAt = created.approvedAt || new Date().toISOString();
      this.ensureInvoiceForQuote(created);
    }
    this.upsertCloudIfOnline('quotes', created);
    this.persist();
    return created;
  }

  ensureInvoiceForQuote(quote, workOrderId = null) {
    if (!quote) return null;
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.invoices)) tenant.invoices = [];
    const linkedWoId = workOrderId || quote.workOrderId || null;
    const existing = tenant.invoices.find(
      (inv) => inv.quoteId === quote.id || (linkedWoId && inv.workOrderId === linkedWoId)
    );
    if (existing) {
      if (!existing.quoteId) existing.quoteId = quote.id;
      if (linkedWoId && !existing.workOrderId) existing.workOrderId = linkedWoId;
      if (existing.status === 'Pendiente de facturar') {
        existing.clientId = quote.clientId;
        existing.subtotal = Number(quote.subtotal ?? 0);
        existing.tax = Number(quote.tax ?? 0);
        existing.total = Number(quote.total ?? 0);
      }
      return existing;
    }
    const today = todayISO();
    const created = {
      id: generateId('fac'),
      quoteId: quote.id,
      workOrderId: linkedWoId,
      clientId: quote.clientId,
      folioFiscal: 'Por emitir',
      issueDate: today,
      dueDate: addDaysISO(today, 15),
      paymentMethod: 'Por definir',
      subtotal: Number(quote.subtotal ?? 0),
      tax: Number(quote.tax ?? 0),
      total: Number(quote.total ?? 0),
      status: 'Pendiente de facturar',
      pdfName: '',
      xmlName: ''
    };
    tenant.invoices.unshift(created);
    return created;
  }

  updateQuoteStatus(quoteId, status) {
    const q = this.getActiveTenant().quotes.find((item) => item.id === quoteId);
    if (!q) return;
    q.status = status;
    const now = new Date().toISOString();
    if (status === 'Enviada' && !q.sentAt) q.sentAt = now;
    if (status === 'Aprobada') {
      q.approvedAt = now;
      this.ensureInvoiceForQuote(q);
    }
    this.persist();
  }

  markQuoteSent(quoteId, channel = 'WhatsApp', recipient = '') {
    const q = this.getActiveTenant().quotes.find((item) => item.id === quoteId);
    if (!q) return;
    q.sentAt = new Date().toISOString();
    q.sentVia = channel;
    if (recipient) q.sentTo = recipient;
    if (!q.status || q.status === 'Borrador') {
      q.status = 'Enviada';
    }
    this.persist();
  }

  deleteQuote(quoteId) {
    const tenant = this.getActiveTenant();
    const target = tenant.quotes.find((q) => q.id === quoteId);
    if (target) this.moveToTrash('quotes', target, `${target.folio || 'Cotización'}`);
    tenant.quotes = tenant.quotes.filter((q) => q.id !== quoteId);
    this.deleteCloudIfOnline('quotes', quoteId);
    this.persist();
  }

  convertQuoteToWorkOrder(quoteId, options = {}) {
    const tenant = this.getActiveTenant();
    const quote = tenant.quotes.find((q) => q.id === quoteId);
    if (!quote) return null;
    if (quote.workOrderId) {
      return tenant.workOrders.find((w) => w.id === quote.workOrderId) || null;
    }
    const activeTech = tenant.technicians.find((t) => t.status === 'Activo');
    const wo = {
      id: generateId('wo'),
      folio: nextFolio(tenant.workOrders, 'OT'),
      quoteId: quote.id,
      clientId: quote.clientId,
      branchId: quote.branchId,
      scheduledAt: options.scheduledAt || `${todayISO()}T10:00`,
      technicianId: options.technicianId || activeTech?.id || tenant.technicians[0]?.id,
      serviceType: options.serviceType || quote.items.map((i) => i.name).join(', ') || 'Servicio MIP Integral',
      areas: options.areas || quote.areas || 'Áreas operativas y perimetrales indicadas en cotización',
      pestTargets: options.pestTargets || quote.pestTargets || ['Cucarachas', 'Roedores'],
      otherPests: options.otherPests || quote.otherPests || '',
      infestationLevel: options.infestationLevel || 'Preventivo / Bajo',
      eppRequired: options.eppRequired || 'Overol, guantes de nitrilo, mascarilla/respirador, lentes de seguridad y calzado antiderrapante',
      activities: options.activities || (quote.items || []).map((it) => ({
        activity: it.name,
        area: quote.areas || 'Áreas indicadas',
        pest: [...(quote.pestTargets || []), ...(quote.otherPests ? [quote.otherPests] : [])].join(', ') || 'General',
        notes: it.details || `${it.qty} ${it.unit}`
      })),
      plannedProducts: options.plannedProducts || [],
      suggestedProducts: options.suggestedProducts || 'Insumos registrados según diagnóstico en sitio',
      reentryHours: Number(options.reentryHours ?? 2),
      safetyBefore: options.safetyBefore || 'Retirar o cubrir alimentos, utensilios, materias primas y equipos sensibles antes de iniciar.',
      safetyAfter: options.safetyAfter || 'Respetar el tiempo de reingreso, ventilar áreas cerradas durante 30 min y lavar superficies de contacto con alimentos.',
      safetyMeasures: options.safetyMeasures || 'Retirar o cubrir alimentos, utensilios y mascotas antes de la aplicación; respetar tiempo de reingreso y ventilar áreas cerradas.',
      accessNotes: options.accessNotes || [quote.serviceDetails, quote.conditions].filter(Boolean).join('\n\n') || '',
      status: 'Programada',
      amountTotal: quote.total,
      reportId: null
    };
    tenant.workOrders.unshift(wo);
    quote.status = 'OT generada';
    quote.workOrderId = wo.id;
    const existingInv = tenant.invoices.find((inv) => inv.quoteId === quote.id);
    if (existingInv && !existingInv.workOrderId) existingInv.workOrderId = wo.id;
    this.persist();
    return wo;
  }

  // --- Órdenes de Trabajo ---
  _applyWorkOrderInventoryDeductions(wo) {
    const tenant = this.getActiveTenant();
    const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
    const today = todayISO();
    const list = Array.isArray(wo.pesticides) ? wo.pesticides : [];
    let deductedCount = 0;

    for (const p of list) {
      const qtyNum = parseQuantityNumber(p.qty);
      if (!p.inventoryId || qtyNum <= 0 || p.deductedFromStock) continue;
      const invItem = tenant.inventory.find((i) => i.id === p.inventoryId);
      if (!invItem) continue;
      invItem.stock = Math.max(0, Math.round((invItem.stock - qtyNum) * 100) / 100);
      tenant.kardex.unshift({
        id: generateId('kx'),
        date: today,
        inventoryId: invItem.id,
        productName: invItem.name,
        type: 'Salida',
        qty: qtyNum,
        unit: invItem.unit,
        reference: `Orden ${wo.folio}`,
        user: tech?.name || this.state.session?.name || 'Administrador'
      });
      p.deductedFromStock = true;
      deductedCount += 1;
    }

    if (Array.isArray(wo.plannedProducts)) {
      for (const pp of wo.plannedProducts) {
        if (pp.inventoryId && parseQuantityNumber(pp.qty) > 0) pp.deductedFromStock = true;
      }
    }
    return deductedCount;
  }

  saveWorkOrder(woInput) {
    const tenant = this.getActiveTenant();
    const idx = tenant.workOrders.findIndex((w) => w.id === woInput.id);
    if (idx >= 0) {
      tenant.workOrders[idx] = { ...tenant.workOrders[idx], ...woInput };
      this._applyWorkOrderInventoryDeductions(tenant.workOrders[idx]);
      this.upsertCloudIfOnline('workOrders', tenant.workOrders[idx]);
      this.persist();
      return tenant.workOrders[idx];
    }
    const created = {
      id: generateId('wo'),
      folio: nextFolio(tenant.workOrders, 'OT'),
      quoteId: woInput.quoteId || null,
      status: 'Programada',
      amountTotal: Number(woInput.amountTotal ?? 0),
      reportId: null,
      ...woInput
    };
    this._applyWorkOrderInventoryDeductions(created);
    tenant.workOrders.unshift(created);
    this.upsertCloudIfOnline('workOrders', created);
    this.persist();
    return created;
  }

  updateWorkOrderStatus(woId, status, tracking = null) {
    const wo = this.getActiveTenant().workOrders.find((w) => w.id === woId);
    if (!wo) return null;
    const nowIso = new Date().toISOString();
    const gps = tracking?.gps || null;
    wo.status = status;
    if (status === 'En camino') {
      wo.enRouteAt = nowIso;
    } else if (status === 'En sitio') {
      wo.checkIn = { at: nowIso, gps };
    } else if (status === 'Completada' || tracking?.isCheckout) {
      if (!wo.checkIn?.at) wo.checkIn = { at: nowIso, gps };
      wo.checkOut = { at: nowIso, gps };
    }
    this.enqueueIfOffline('workOrderStatus', `${wo.folio} -> ${status}`);
    if (this.state.session?.isCloud && !this.isOffline()) {
      if (this.state.session?.isCloudTech && this.state.session?.techSessionToken) {
        syncTechnicianCloudRecords(this.state.session.techSessionToken, { workOrders: [wo] }).catch(() => {});
      } else {
        this.upsertCloudIfOnline('workOrders', wo);
      }
    }
    this.persist();
    return wo;
  }

  deleteWorkOrder(woId) {
    const tenant = this.getActiveTenant();
    const target = tenant.workOrders.find((w) => w.id === woId);
    if (target) this.moveToTrash('workOrders', target, `${target.folio || 'OT'} — ${target.serviceType || 'Servicio'}`);
    tenant.workOrders = tenant.workOrders.filter((w) => w.id !== woId);
    this.deleteCloudIfOnline('workOrders', woId);
    this.persist();
  }

  deleteServiceReport(reportId) {
    const tenant = this.getActiveTenant();
    const rep = tenant.serviceReports.find((r) => r.id === reportId);
    if (!rep) return;
    this.moveToTrash('serviceReports', rep, `${rep.folio || 'Reporte en Campo'}`);
    tenant.serviceReports = tenant.serviceReports.filter((r) => r.id !== reportId);
    this.deleteCloudIfOnline('serviceReports', reportId);
    if (rep.certificateId) {
      const certTarget = tenant.certificates.find((c) => c.id === rep.certificateId);
      if (certTarget) this.moveToTrash('certificates', certTarget, `${certTarget.folio || 'Certificado'}`);
      tenant.certificates = tenant.certificates.filter((c) => c.id !== rep.certificateId);
      this.deleteCloudIfOnline('certificates', rep.certificateId);
    }
    for (const wo of tenant.workOrders) {
      if (wo.reportId === reportId) {
        wo.reportId = null;
        if (wo.status === 'Completada') wo.status = 'En sitio';
      }
    }
    this.persist();
  }

  // --- Transacción E2E: Cierre de Reporte en Campo ---
  completeServiceReport(reportInput) {
    const tenant = this.getActiveTenant();
    const region = this.getRegion();
    const wo = tenant.workOrders.find((w) => w.id === reportInput.workOrderId);
    if (!wo) throw new Error('Orden de Trabajo no encontrada.');

    const client = tenant.clients.find((c) => c.id === wo.clientId);
    const tech = tenant.technicians.find((t) => t.id === wo.technicianId);
    const today = todayISO();

    const reportId = generateId('rep');
    const reportFolio = nextFolio(tenant.serviceReports, 'REP');
    const completedReport = {
      ...reportInput,
      id: reportId,
      folio: reportFolio,
      clientId: wo.clientId,
      branchId: wo.branchId,
      technicianId: wo.technicianId,
      date: today,
      status: 'Completado',
      certificateId: null
    };

    wo.status = 'Completada';
    wo.reportId = reportId;
    const closeNow = new Date().toISOString();
    const closeGps = reportInput.checkOut || reportInput.checkIn || reportInput.gps || null;
    if (!wo.checkIn?.at) {
      wo.checkIn = {
        at: reportInput.checkIn?.timestamp || closeNow,
        gps: reportInput.checkIn?.lat ? { lat: reportInput.checkIn.lat, lng: reportInput.checkIn.lng } : closeGps
      };
    }
    if (!wo.checkOut?.at) {
      wo.checkOut = {
        at: reportInput.checkOut?.timestamp || closeNow,
        gps: reportInput.checkOut?.lat ? { lat: reportInput.checkOut.lat, lng: reportInput.checkOut.lng } : closeGps
      };
    }

    const nextServiceDate = addDaysISO(today, frequencyToDays(client?.frequency));
    if (client) client.nextServiceDate = nextServiceDate;

    // Descuento automático de inventario + Kardex (sin duplicar lo ya descontado en OT)
    const productsApplied = [];
    for (const app of reportInput.chemicalApplications || []) {
      const invItem = app.inventoryId ? tenant.inventory.find((i) => i.id === app.inventoryId) : null;
      const qtyNum = parseQuantityNumber(app.qty);
      if (invItem && qtyNum > 0) {
        if (!app.deductedFromStock) {
          invItem.stock = Math.max(0, Math.round((invItem.stock - qtyNum) * 100) / 100);
          tenant.kardex.unshift({
            id: generateId('kx'),
            date: today,
            inventoryId: invItem.id,
            productName: invItem.name,
            type: 'Salida',
            qty: qtyNum,
            unit: invItem.unit,
            reference: `${reportFolio} (${wo.folio})`,
            user: tech?.name || 'Técnico de Campo'
          });
        }
        productsApplied.push({
          productName: invItem.name,
          brand: invItem.brand || app.lab || '',
          activeIngredient: invItem.activeIngredient || '',
          registryCode: invItem.registryCode || app.registry || '',
          lot: invItem.lot || app.lot || '',
          dose: app.dose || 'Conforme etiqueta',
          qtyUsed: formatQuantityDisplay(app.qty, invItem.unit) || `${qtyNum} ${invItem.unit}`,
          method: app.method || 'Aspersión dirigida'
        });
      } else if (app.productName) {
        productsApplied.push({
          productName: app.productName,
          brand: app.lab || app.brand || '',
          activeIngredient: app.activeIngredient || '',
          registryCode: app.registry || app.registryCode || '',
          lot: app.lot || '',
          dose: app.dose || 'Conforme etiqueta',
          qtyUsed: formatQuantityDisplay(app.qty, app.unit || '') || 'Aplicado en sitio',
          method: app.method || app.type || 'Aplicación dirigida'
        });
      }
    }

    // Certificado NOM-256 (MX) o Plantilla Oficial Estándar LATAM
    const certId = generateId('cert');
    const certFolio = nextFolio(tenant.certificates, 'CERT');
    const certificate = {
      id: certId,
      folio: certFolio,
      reportId,
      workOrderId: wo.id,
      clientId: wo.clientId,
      branchId: wo.branchId,
      issuedAt: today,
      nextServiceDate,
      pestTargets: reportInput.pestTargets || ['Rastreros'],
      otherPests: reportInput.otherPests || '',
      areasTreated: reportInput.areasTreated || wo.areas,
      activitiesSummary: (reportInput.activitiesExecuted || []).map((a) => a.activity).filter(Boolean).join(', ') || wo.serviceType || 'Control Integral de Plagas',
      devicesCount: (reportInput.stationReadings || []).length || (reportInput.devicesExecuted || []).length || 0,
      serviceStartAt: reportInput.checkIn?.timestamp || wo.checkIn?.at || '',
      serviceEndAt: reportInput.checkOut?.timestamp || wo.checkOut?.at || '',
      reentryHours: Number(reportInput.reentryHours ?? 2),
      recommendations: reportInput.recommendations || 'Mantener limpieza en áreas tratadas y sellar posibles puntos de ingreso.',
      productsApplied,
      technicianName: tech?.name || 'Técnico Certificado',
      techSignature: reportInput.techSignature || '',
      clientSignerName: reportInput.clientSignerName || client?.contactName || 'Encargado en sitio',
      clientSignerRole: reportInput.clientSignerRole || 'Responsable de Sucursal',
      clientSignature: reportInput.clientSignature || '',
      verifyToken: generateVerifyToken(),
      qrPayload: `PLAGGO|${region.code}|${certFolio}|${client?.taxId || 'SIN-ID'}`,
      lastEditedByAdminAt: null
    };

    completedReport.certificateId = certId;
    tenant.serviceReports.unshift(completedReport);
    tenant.certificates.unshift(certificate);
    this.upsertCloudIfOnline('workOrders', wo);
    this.upsertCloudIfOnline('serviceReports', completedReport);
    this.upsertCloudIfOnline('certificates', certificate);

    // Registro automático en Facturación y Cobranza usando impuesto del país activo (sin duplicar si la cotización ya generó factura al aprobarse)
    const quote = wo.quoteId ? tenant.quotes.find((q) => q.id === wo.quoteId) : null;
    if (quote) {
      this.ensureInvoiceForQuote(quote, wo.id);
    } else if (!tenant.invoices.some((inv) => inv.workOrderId === wo.id)) {
      const totalAmount = Number(wo.amountTotal ?? 0);
      const divisor = 1 + Number(region.taxRate || 0) / 100;
      const subtotal = Math.round((totalAmount / divisor) * 100) / 100;
      const tax = Math.round((totalAmount - subtotal) * 100) / 100;

      tenant.invoices.unshift({
        id: generateId('fac'),
        quoteId: null,
        workOrderId: wo.id,
        clientId: wo.clientId,
        folioFiscal: 'Por emitir',
        issueDate: today,
        dueDate: addDaysISO(today, 15),
        paymentMethod: 'Por definir',
        subtotal,
        tax,
        total: totalAmount,
        status: 'Pendiente de facturar',
        pdfName: '',
        xmlName: ''
      });
    }

    this.enqueueIfOffline('serviceReport', `${reportFolio} / ${certFolio}`);
    this.persist();

    return { report: completedReport, certificate, workOrder: wo };
  }

  updateServiceReport(reportId, reportInput) {
    const tenant = this.getActiveTenant();
    const rep = tenant.serviceReports.find((r) => r.id === reportId);
    if (!rep) return null;

    const wo = tenant.workOrders.find((w) => w.id === rep.workOrderId);
    Object.assign(rep, reportInput, { updatedAt: new Date().toISOString() });

    if (wo) {
      if (reportInput.checkIn?.timestamp) {
        wo.checkIn = {
          at: reportInput.checkIn.timestamp,
          gps: reportInput.checkIn.lat ? { lat: reportInput.checkIn.lat, lng: reportInput.checkIn.lng } : wo.checkIn?.gps || null
        };
      }
      if (reportInput.checkOut?.timestamp) {
        wo.checkOut = {
          at: reportInput.checkOut.timestamp,
          gps: reportInput.checkOut.lat ? { lat: reportInput.checkOut.lat, lng: reportInput.checkOut.lng } : wo.checkOut?.gps || null
        };
      }
    }

    if (rep.certificateId) {
      const cert = tenant.certificates.find((c) => c.id === rep.certificateId);
      if (cert) {
        const productsApplied = (reportInput.chemicalApplications || []).map((app) => {
          const invItem = app.inventoryId ? tenant.inventory.find((i) => i.id === app.inventoryId) : null;
          return {
            productName: invItem?.name || app.productName,
            brand: invItem?.brand || app.lab || app.brand || '',
            activeIngredient: invItem?.activeIngredient || app.activeIngredient || '',
            registryCode: invItem?.registryCode || app.registry || app.registryCode || '',
            lot: invItem?.lot || app.lot || '',
            dose: app.dose || 'Conforme etiqueta',
            qtyUsed: formatQuantityDisplay(app.qty, invItem?.unit || app.unit || '') || 'Aplicado en sitio',
            method: app.method || app.type || 'Aplicación dirigida'
          };
        });
        Object.assign(cert, {
          pestTargets: reportInput.pestTargets || cert.pestTargets,
          otherPests: reportInput.otherPests ?? cert.otherPests ?? '',
          areasTreated: reportInput.areasTreated || cert.areasTreated,
          activitiesSummary: (reportInput.activitiesExecuted || []).map((a) => a.activity).filter(Boolean).join(', ') || cert.activitiesSummary || '',
          devicesCount: (reportInput.stationReadings || []).length || (reportInput.devicesExecuted || []).length || cert.devicesCount || 0,
          serviceStartAt: reportInput.checkIn?.timestamp || cert.serviceStartAt || '',
          serviceEndAt: reportInput.checkOut?.timestamp || cert.serviceEndAt || '',
          reentryHours: Number(reportInput.reentryHours ?? cert.reentryHours),
          recommendations: reportInput.recommendations || cert.recommendations,
          productsApplied,
          techSignature: reportInput.techSignature || cert.techSignature,
          clientSignerName: reportInput.clientSignerName || cert.clientSignerName,
          clientSignerRole: reportInput.clientSignerRole || cert.clientSignerRole,
          clientSignature: reportInput.clientSignature || cert.clientSignature,
          lastEditedByAdminAt: new Date().toISOString()
        });
      }
    }

    this.persist();
    return rep;
  }

  updateCertificate(certId, patch) {
    if (this.state.role !== 'admin') return null;
    const cert = this.getActiveTenant().certificates.find((c) => c.id === certId);
    if (!cert) return null;
    Object.assign(cert, patch, {
      verifyToken: cert.verifyToken || generateVerifyToken(),
      lastEditedByAdminAt: new Date().toISOString()
    });
    this.upsertCloudIfOnline('certificates', cert);
    this.persist();
    return cert;
  }

  createCertificate(certInput) {
    const tenant = this.getActiveTenant();
    const region = this.getRegion();
    const client = tenant.clients.find((c) => c.id === certInput.clientId);
    const tech = tenant.technicians.find((t) => t.id === certInput.technicianId);
    const certId = generateId('cert');
    const certFolio = nextFolio(tenant.certificates, 'CERT');
    const issuedAt = certInput.issuedAt || todayISO();
    const nextServiceDate = certInput.nextServiceDate || addDaysISO(issuedAt, frequencyToDays(client?.frequency));

    const cert = {
      id: certId,
      folio: certFolio,
      reportId: certInput.reportId || null,
      workOrderId: certInput.workOrderId || null,
      clientId: certInput.clientId,
      branchId: certInput.branchId || client?.branches?.[0]?.id || '',
      serviceCategory: certInput.serviceCategory || 'Control de Plagas',
      sectorType: certInput.sectorType || 'Comercial',
      issuedAt,
      nextServiceDate,
      pestTargets: certInput.pestTargets || ['Cucarachas', 'Roedores'],
      otherPests: certInput.otherPests || '',
      areasTreated: certInput.areasTreated || 'Áreas generales',
      activitiesSummary: certInput.activitiesSummary || 'Control Integral de Plagas',
      devicesCount: Number(certInput.devicesCount || 0),
      serviceStartAt: certInput.serviceStartAt || '',
      serviceEndAt: certInput.serviceEndAt || '',
      reentryHours: Number(certInput.reentryHours ?? 2),
      recommendations: certInput.recommendations || 'Mantener limpieza en áreas tratadas y sellar posibles puntos de ingreso.',
      productsApplied: Array.isArray(certInput.productsApplied) ? certInput.productsApplied : [],
      technicianName: tech?.name || certInput.technicianName || 'Técnico Certificado',
      techSignature: certInput.techSignature || tech?.signatureDataUrl || '',
      clientSignerName: certInput.clientSignerName || client?.contactName || 'Encargado en sitio',
      clientSignerRole: certInput.clientSignerRole || 'Responsable de Sucursal',
      clientSignature: certInput.clientSignature || '',
      verifyToken: certInput.verifyToken || generateVerifyToken(),
      qrPayload: `PLAGGO|${region.code}|${certFolio}|${client?.taxId || 'SIN-ID'}`,
      lastEditedByAdminAt: null
    };

    if (cert.reportId) {
      const rep = tenant.serviceReports.find((r) => r.id === cert.reportId);
      if (rep && !rep.certificateId) rep.certificateId = certId;
    }

    tenant.certificates.unshift(cert);
    this.upsertCloudIfOnline('certificates', cert);
    this.persist();
    return cert;
  }

  deleteCertificate(certId) {
    const tenant = this.getActiveTenant();
    const target = tenant.certificates.find((c) => c.id === certId);
    if (target) this.moveToTrash('certificates', target, `${target.folio || 'Certificado'} — ${target.serviceCategory || 'Control de Plagas'}`);
    tenant.certificates = tenant.certificates.filter((c) => c.id !== certId);
    this.deleteCloudIfOnline('certificates', certId);
    for (const rep of tenant.serviceReports) {
      if (rep.certificateId === certId) rep.certificateId = null;
    }
    this.persist();
  }

  toggleCorrectiveActionStatus(reportId, photoId) {
    const rep = this.getActiveTenant().serviceReports.find((r) => r.id === reportId);
    const photo = rep?.photos?.find((p) => p.id === photoId);
    if (!photo) return;
    photo.actionStatus = photo.actionStatus === 'Abierta' ? 'Cerrada' : 'Abierta';
    this.persist();
  }

  // --- Paso 2: Inventario, Facturación CFDI/Electrónica y Carpeta Sanitaria ---
  saveInventoryItem(itemInput) {
    const tenant = this.getActiveTenant();
    const idx = tenant.inventory.findIndex((i) => i.id === itemInput.id);
    if (idx >= 0) {
      tenant.inventory[idx] = { ...tenant.inventory[idx], ...itemInput };
      this.upsertCloudIfOnline('inventory', tenant.inventory[idx]);
    } else {
      const created = {
        id: generateId('inv'),
        category: itemInput.category || 'Insecticidas',
        brand: itemInput.brand || '',
        name: itemInput.name,
        activeIngredient: itemInput.activeIngredient || '',
        registryCode: itemInput.registryCode || '',
        lot: itemInput.lot || '',
        expiryDate: itemInput.expiryDate || addDaysISO(todayISO(), 180),
        unit: itemInput.unit || 'ml',
        stock: Number(itemInput.stock || 0),
        minStock: Number(itemInput.minStock || 0)
      };
      tenant.inventory.unshift(created);
      this.upsertCloudIfOnline('inventory', created);
      if (!Array.isArray(tenant.kardex)) tenant.kardex = [];
      if (created.stock > 0) {
        const kx = {
          id: generateId('kx'),
          date: todayISO(),
          inventoryId: created.id,
          productName: created.name,
          type: 'Entrada',
          qty: created.stock,
          unit: created.unit,
          reference: 'Inventario inicial',
          user: this.state.session?.name || 'Administrador'
        };
        tenant.kardex.unshift(kx);
        this.upsertCloudIfOnline('kardex', kx);
      }
    }
    this.persist();
  }

  deleteInventoryItem(itemId) {
    const tenant = this.getActiveTenant();
    const target = tenant.inventory.find((i) => i.id === itemId);
    if (target) this.moveToTrash('inventory', target, target.name || 'Producto');
    tenant.inventory = tenant.inventory.filter((i) => i.id !== itemId);
    this.deleteCloudIfOnline('inventory', itemId);
    this.persist();
  }

  saveLabCatalogProduct(itemInput) {
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.labCatalogCustom)) tenant.labCatalogCustom = [];
    const created = {
      id: generateId('labc'),
      lab: itemInput.lab || 'Syngenta',
      category: itemInput.category || 'Insecticidas',
      name: itemInput.name,
      activeIngredient: itemInput.activeIngredient || '',
      registryCode: itemInput.registryCode || '',
      unit: itemInput.unit || 'ml'
    };
    tenant.labCatalogCustom.unshift(created);
    this.persist();
    return created;
  }

  updateLabCatalogRegistry(itemId, registryCode) {
    const tenant = this.getActiveTenant();
    if (!tenant.labCatalogOverrides || typeof tenant.labCatalogOverrides !== 'object') {
      tenant.labCatalogOverrides = {};
    }
    tenant.labCatalogOverrides[itemId] = String(registryCode || '').trim();
    const custom = (tenant.labCatalogCustom || []).find((c) => c.id === itemId);
    if (custom) custom.registryCode = String(registryCode || '').trim();
    this.persist();
  }

  registerKardexMovement({ inventoryId, type, qty, reference }) {
    const tenant = this.getActiveTenant();
    const item = tenant.inventory.find((i) => i.id === inventoryId);
    const numQty = Number(qty || 0);
    if (!item || numQty <= 0) return false;

    if (type === 'Entrada') {
      item.stock = Math.round((item.stock + numQty) * 100) / 100;
    } else {
      item.stock = Math.max(0, Math.round((item.stock - numQty) * 100) / 100);
    }

    tenant.kardex.unshift({
      id: generateId('kx'),
      date: todayISO(),
      inventoryId: item.id,
      productName: item.name,
      type,
      qty: numQty,
      unit: item.unit,
      reference: reference || (type === 'Entrada' ? 'Compra / Reposición' : 'Ajuste / Merma'),
      user: this.state.session?.name || 'Administrador'
    });
    this.persist();
    return true;
  }

  updateInvoice(invoiceId, patch) {
    const inv = this.getActiveTenant().invoices.find((f) => f.id === invoiceId);
    if (!inv) return null;
    Object.assign(inv, patch);
    this.persist();
    return inv;
  }

  deleteInvoice(invoiceId) {
    const tenant = this.getActiveTenant();
    const target = tenant.invoices.find((f) => f.id === invoiceId);
    const before = tenant.invoices.length;
    tenant.invoices = tenant.invoices.filter((f) => f.id !== invoiceId);
    if (tenant.invoices.length === before) return false;
    if (target) this.moveToTrash('invoices', target, `${target.folioFiscal || 'Factura'} — ${target.clientName || ''}`.trim());
    this.deleteCloudIfOnline('invoices', invoiceId);
    this.persist();
    return true;
  }

  clearInvoices() {
    const tenant = this.getActiveTenant();
    if (!tenant.invoices.length) return false;
    tenant.invoices = [];
    this.persist();
    return true;
  }

  addAuditDocument(docInput) {
    const tenant = this.getActiveTenant();
    const created = {
      id: generateId('doc'),
      category: docInput.category,
      title: docInput.title,
      code: docInput.code || '',
      inventoryId: docInput.inventoryId || null,
      fileName: docInput.fileName || '',
      fileMime: docInput.fileMime || '',
      fileDataUrl: docInput.fileDataUrl || '',
      updatedAt: todayISO()
    };
    tenant.auditDocuments.unshift(created);
    this.persist();
    return created;
  }

  updateAuditDocument(docId, patch) {
    const doc = this.getActiveTenant().auditDocuments.find((d) => d.id === docId);
    if (!doc) return null;
    Object.assign(doc, patch, { updatedAt: todayISO() });
    this.persist();
    return doc;
  }

  deleteAuditDocument(docId) {
    const tenant = this.getActiveTenant();
    const target = tenant.auditDocuments.find((d) => d.id === docId);
    const before = tenant.auditDocuments.length;
    tenant.auditDocuments = tenant.auditDocuments.filter((d) => d.id !== docId);
    if (tenant.auditDocuments.length === before) return false;
    if (target) this.moveToTrash('auditDocuments', target, target.title || target.fileName || 'Documento Sanitario');
    this.deleteCloudIfOnline('auditDocuments', docId);
    this.persist();
    return true;
  }

  saveArchivedDocument(docInput) {
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.archivedDocuments)) tenant.archivedDocuments = [];
    const now = new Date().toISOString();
    const record = {
      id: generateId('arc'),
      category: docInput.category || 'Documento',
      title: docInput.title || docInput.fileName || 'Documento PDF',
      fileName: docInput.fileName || 'documento.pdf',
      clientId: docInput.clientId || null,
      clientName: docInput.clientName || 'General',
      htmlContent: docInput.htmlContent || '',
      savedAt: now,
      savedBy: this.state.session?.name || 'Administrador',
      localFolderPath: docInput.localFolderPath || ''
    };
    const existingIdx = tenant.archivedDocuments.findIndex(
      (d) => d.fileName === record.fileName && d.clientId === record.clientId
    );
    if (existingIdx >= 0) {
      tenant.archivedDocuments[existingIdx] = { ...tenant.archivedDocuments[existingIdx], ...record, id: tenant.archivedDocuments[existingIdx].id };
    } else {
      tenant.archivedDocuments.unshift(record);
      if (tenant.archivedDocuments.length > 60) {
        tenant.archivedDocuments = tenant.archivedDocuments.slice(0, 60);
      }
    }
    this.persist();
    return record;
  }

  deleteArchivedDocument(docId) {
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.archivedDocuments)) return;
    const target = tenant.archivedDocuments.find((d) => d.id === docId);
    if (target) this.moveToTrash('archivedDocuments', target, target.title || target.fileName || 'PDF Archivado');
    tenant.archivedDocuments = tenant.archivedDocuments.filter((d) => d.id !== docId);
    this.deleteCloudIfOnline('archivedDocuments', docId);
    this.persist();
  }

  // --- Papelera Temporal de 24 horas (privada por empresa, sin SQL extra) ---
  purgeExpiredTrash() {
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.trashBin)) {
      tenant.trashBin = [];
      return 0;
    }
    const now = Date.now();
    const expired = tenant.trashBin.filter((item) => {
      const exp = new Date(item?.expiresAt || 0).getTime();
      return !Number.isFinite(exp) || exp <= now;
    });
    if (expired.length === 0) return 0;
    tenant.trashBin = tenant.trashBin.filter((item) => new Date(item?.expiresAt || 0).getTime() > now);
    for (const item of expired) {
      this.deleteCloudIfOnline('trashBin', item.id);
    }
    this.persist();
    return expired.length;
  }

  getTrashItems() {
    this.purgeExpiredTrash();
    const tenant = this.getActiveTenant();
    return Array.isArray(tenant.trashBin) ? tenant.trashBin : [];
  }

  moveToTrash(collection, item, label = 'Registro') {
    if (!collection || !item) return null;
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.trashBin)) tenant.trashBin = [];
    this.purgeExpiredTrash();
    const now = Date.now();
    const entry = {
      id: generateId('trash'),
      collection,
      label: String(label || 'Registro').slice(0, 120),
      originalId: item.id || null,
      deletedBy: this.state.session?.name || 'Administrador',
      deletedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
      data: JSON.parse(JSON.stringify(item))
    };
    tenant.trashBin.unshift(entry);
    if (tenant.trashBin.length > 80) {
      const removed = tenant.trashBin.slice(80);
      tenant.trashBin = tenant.trashBin.slice(0, 80);
      for (const r of removed) this.deleteCloudIfOnline('trashBin', r.id);
    }
    return entry;
  }

  restoreFromTrash(trashId) {
    this.purgeExpiredTrash();
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.trashBin)) return { ok: false, error: 'La papelera está vacía.' };
    const idx = tenant.trashBin.findIndex((item) => item.id === trashId);
    if (idx < 0) return { ok: false, error: 'Este elemento ya expiró o fue eliminado.' };
    const entry = tenant.trashBin[idx];
    const col = entry.collection;
    if (!Array.isArray(tenant[col])) tenant[col] = [];
    const exists = tenant[col].some((r) => r.id === entry.data?.id);
    if (!exists && entry.data) {
      tenant[col].unshift(entry.data);
    }
    tenant.trashBin.splice(idx, 1);
    this.deleteCloudIfOnline('trashBin', trashId);
    this.persist();
    return { ok: true, entry };
  }

  permanentlyDeleteTrashItem(trashId) {
    const tenant = this.getActiveTenant();
    if (!Array.isArray(tenant.trashBin)) return false;
    const before = tenant.trashBin.length;
    tenant.trashBin = tenant.trashBin.filter((item) => item.id !== trashId);
    if (tenant.trashBin.length === before) return false;
    this.deleteCloudIfOnline('trashBin', trashId);
    this.persist();
    return true;
  }
}

export const store = new PlaggoStore();
