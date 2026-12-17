import { addDaysISO, todayISO } from './utils.js';

export const PEST_TYPES = ['Roedores', 'Rastreros', 'Voladores'];

export const NOM256_PEST_OPTIONS = [
  'Cucarachas',
  'Roedores',
  'Hormigas',
  'Moscas',
  'Mosquitos',
  'Alacranes',
  'Arañas',
  'Termitas',
  'Gorgojos / Granos'
];

export const WO_ACTIVITIES = [
  'Inspección y diagnóstico sanitario',
  'Aspersión residual dirigida',
  'Nebulización ULV (en frío)',
  'Termonebulización',
  'Aplicación de gel cucarachicida',
  'Aplicación de gel hormiguicida',
  'Espolvoreo (polvo seco)',
  'Instalación / revisión de estaciones cebaderas',
  'Instalación / revisión de trampas de captura',
  'Colocación / cambio de trampas engomadas',
  'Mantenimiento / conteo de lámparas UV',
  'Sellado / exclusión y recomendaciones',
  'Otra actividad'
];

export const SUPPLY_CATEGORIES = [
  'Insecticidas',
  'Reguladores de crecimiento (IGR)',
  'Rodenticidas',
  'Geles para cucaracha',
  'Geles para hormiga',
  'Polvos secos',
  'Estaciones de cebado',
  'Estaciones de captura',
  'Trampas engomadas',
  'Lámparas UV',
  'Otro insumo / equipo'
];

export const APPLICATION_METHODS = [
  'Aspersión dirigida',
  'Nebulización ULV',
  'Aplicación de gel',
  'Cebado en estación',
  'Termonebulización',
  'Trampeo mecánico / luz UV'
];

export function createSeedState() {
  const today = todayISO();
  const dMinus20 = addDaysISO(today, -20);
  const dMinus12 = addDaysISO(today, -12);
  const dMinus6 = addDaysISO(today, -6);
  const dMinus2 = addDaysISO(today, -2);
  const dPlus2 = addDaysISO(today, 2);
  const dPlus5 = addDaysISO(today, 5);
  const dPlus15 = addDaysISO(today, 15);
  const dPlus20 = addDaysISO(today, 20);

  const tenantMX = {
    id: 'tenant-mx',
    company: {
      name: 'Plaggo Control MX S.A. de C.V.',
      logoText: 'PMX',
      taxId: 'PCM190512KP4',
      address: 'Av. Insurgentes Sur 1458, Col. Actipan, Benito Juárez, C.P. 03230, Ciudad de México',
      phone: '55 4120 8890',
      sanitaryLicense: '24-AP-09-014-00892',
      sanitaryOfficer: 'Ing. Alejandro Vargas Soto',
      sanitaryOfficerId: 'Céd. Prof. 8472910',
      sanitaryOfficerSignature: '',
      countryCode: 'MX',
      customTaxRate: null,
      customAuthority: '',
      customRegistryLabel: '',
      customLatamLegend: ''
    },
    license: {
      baseAdminSeats: 2,
      baseTechSeats: 10,
      extraTechSeats: 0,
      extraSeatPriceUsd: 19
    },
    currentAdminId: 'adm-mx-1',
    administrators: [
      { id: 'adm-mx-1', name: 'Ing. Alejandro Vargas Soto', email: 'alejandro@plaggomx.com', password: 'admin123', roleTitle: 'Administrador General', status: 'Activo' },
      { id: 'adm-mx-2', name: 'Lic. Mariana Ríos', email: 'mariana@plaggomx.com', password: 'admin123', roleTitle: 'Administradora Operativa', status: 'Activo' }
    ],
    currentTechId: 'tech-mx-1',
    // 10 Técnicos Activos (para probar bloqueo del #11) + 1 Inactivo (no consume cupo)
    technicians: [
      { id: 'tech-mx-1', name: 'Téc. Luis Ángel Ramírez', phone: '55 3210 4411', pin: '1234', zone: 'CDMX Poniente', status: 'Activo' },
      { id: 'tech-mx-2', name: 'Téc. Sofía Hernández Cruz', phone: '442 618 9920', pin: '1234', zone: 'Querétaro / Bajío', status: 'Activo' },
      { id: 'tech-mx-3', name: 'Téc. Diego Morales Peña', phone: '55 4890 1122', pin: '1234', zone: 'CDMX Norte', status: 'Activo' },
      { id: 'tech-mx-4', name: 'Téc. Valeria Torres Mejía', phone: '81 2450 3319', pin: '1234', zone: 'Monterrey / Apodaca', status: 'Activo' },
      { id: 'tech-mx-5', name: 'Téc. Javier Castillo Ruiz', phone: '33 1902 4481', pin: '1234', zone: 'Guadalajara', status: 'Activo' },
      { id: 'tech-mx-6', name: 'Téc. Andrea Flores Gómez', phone: '55 6712 8830', pin: '1234', zone: 'CDMX Sur', status: 'Activo' },
      { id: 'tech-mx-7', name: 'Téc. Ricardo Navarro Díaz', phone: '222 410 5590', pin: '1234', zone: 'Puebla', status: 'Activo' },
      { id: 'tech-mx-8', name: 'Téc. Fernanda Ortega Silva', phone: '55 7710 2398', pin: '1234', zone: 'Estado de México', status: 'Activo' },
      { id: 'tech-mx-9', name: 'Téc. Eduardo Méndez Vega', phone: '477 290 6612', pin: '1234', zone: 'León / Silao', status: 'Activo' },
      { id: 'tech-mx-10', name: 'Téc. Paola Jiménez Reyes', phone: '55 8319 4012', pin: '1234', zone: 'CDMX Oriente', status: 'Activo' },
      { id: 'tech-mx-11', name: 'Téc. Héctor Luna (Baja)', phone: '55 1100 2200', pin: '1234', zone: 'Sin asignar', status: 'Inactivo' }
    ],
    clients: [
      {
        id: 'cli-mx-1',
        businessName: 'Restaurante La Hacienda del Valle S.A. de C.V.',
        taxId: 'RHV180412AB3',
        contactName: 'Chef Mariana López Ortega',
        whatsapp: '55 5412 8834',
        address: 'Av. Presidente Masaryk 214, Polanco, Miguel Hidalgo, C.P. 11560, CDMX',
        frequency: 'quincenal',
        nextServiceDate: dPlus2,
        internationalStandards: ['HACCP'],
        localStandards: ['NOM-256-SSA1-2012', 'Distintivo H'],
        branches: [
          {
            id: 'br-mx-1a',
            name: 'Sucursal Polanco (Matriz)',
            address: 'Av. Presidente Masaryk 214, Polanco, Ciudad de México',
            stations: [
              { id: 'st-h01', code: 'EST-H01', type: 'Estación cebadera', area: 'Patio de descarga', qrCode: 'EST-H01' },
              { id: 'st-h02', code: 'EST-H02', type: 'Trampa de goma', area: 'Cocina caliente', qrCode: 'EST-H02' },
              { id: 'st-h03', code: 'EST-H03', type: 'Trampa de luz UV', area: 'Barra y recepción', qrCode: 'EST-H03' },
              { id: 'st-h04', code: 'EST-H04', type: 'Trampa de goma', area: 'Almacén de secos', qrCode: 'EST-H04' }
            ]
          },
          {
            id: 'br-mx-1b',
            name: 'Sucursal Roma Norte',
            address: 'Colima 182, Roma Norte, Cuauhtémoc, Ciudad de México',
            stations: [
              { id: 'st-h05', code: 'EST-H05', type: 'Estación cebadera', area: 'Cuarto de residuos', qrCode: 'EST-H05' },
              { id: 'st-h06', code: 'EST-H06', type: 'Trampa de goma', area: 'Cámara fría', qrCode: 'EST-H06' }
            ]
          }
        ]
      },
      {
        id: 'cli-mx-2',
        businessName: 'Alimentos Procesados del Bajío S.A. de C.V.',
        taxId: 'APB090825KL8',
        contactName: 'Ing. Roberto Domínguez Vela',
        whatsapp: '442 390 1122',
        address: 'Carretera Estatal 200 Km 14.5, Parque Industrial El Marqués, Querétaro',
        frequency: 'semanal',
        nextServiceDate: dPlus5,
        internationalStandards: ['Codex Alimentarius', 'Acuerdos MSF y OTC de la OMC', 'HACCP', 'ISO 22000', 'BRCGS', 'AIB International'],
        localStandards: ['NOM-256-SSA1-2012'],
        branches: [
          {
            id: 'br-mx-2a',
            name: 'Planta Procesadora Querétaro',
            address: 'Parque Industrial El Marqués, Lote 12, Querétaro, Qro.',
            stations: [
              { id: 'st-b01', code: 'EST-B01', type: 'Estación cebadera', area: 'Perímetro externo Norte', qrCode: 'EST-B01' },
              { id: 'st-b02', code: 'EST-B02', type: 'Estación cebadera', area: 'Andén de embarque 1', qrCode: 'EST-B02' },
              { id: 'st-b03', code: 'EST-B03', type: 'Trampa mecánica captura viva', area: 'Pasillo de empaque', qrCode: 'EST-B03' },
              { id: 'st-b04', code: 'EST-B04', type: 'Trampa de luz UV', area: 'Línea de producción A', qrCode: 'EST-B04' }
            ]
          }
        ]
      },
      {
        id: 'cli-mx-3',
        businessName: 'Logística y Bodegas del Norte S. de R.L.',
        taxId: 'LBN151103MN2',
        contactName: 'Lic. Patricia Garza Treviño',
        whatsapp: '81 2840 7765',
        address: 'Blvd. Julián Treviño Elizondo 880, Parque Industrial Apodaca, N.L.',
        frequency: 'mensual',
        nextServiceDate: dPlus20,
        internationalStandards: ['ISO 9001', 'ISO 14001'],
        localStandards: ['NOM-256-SSA1-2012'],
        branches: [
          {
            id: 'br-mx-3a',
            name: 'Bodega Apodaca Nave 4',
            address: 'Blvd. Julián Treviño Elizondo 880, Nave 4, Apodaca, Nuevo León',
            stations: [
              { id: 'st-n01', code: 'EST-N01', type: 'Estación cebadera', area: 'Cortina de carga 1', qrCode: 'EST-N01' },
              { id: 'st-n02', code: 'EST-N02', type: 'Trampa de luz UV', area: 'Pasillo central', qrCode: 'EST-N02' }
            ]
          }
        ]
      }
    ],
    serviceCatalog: [
      { id: 'srv-1', name: 'Aspersión residual perimetral e interior', unit: 'Servicio', unitPrice: 1850 },
      { id: 'srv-2', name: 'Aplicación de gel cucarachicida grado alimenticio', unit: 'Servicio', unitPrice: 1200 },
      { id: 'srv-3', name: 'Nebulización ULV para voladores y rastreros', unit: 'Servicio', unitPrice: 2400 },
      { id: 'srv-4', name: 'Monitoreo y reposición de estaciones cebaderas', unit: 'Estación', unitPrice: 95 },
      { id: 'srv-5', name: 'Mantenimiento y conteo de trampa de luz UV', unit: 'Equipo', unitPrice: 180 }
    ],
    inventory: [
      {
        id: 'inv-1',
        category: 'Insecticidas',
        brand: 'Syngenta',
        name: 'Demand CS (Lambdacialotrina 9.7%)',
        activeIngredient: 'Lambdacialotrina 9.7% (microencapsulado)',
        registryCode: 'RSCO-URB-INAC-0177-001-034-009.7',
        lot: 'LOTE-D26-041',
        expiryDate: addDaysISO(today, 240),
        unit: 'ml',
        stock: 2800,
        minStock: 1000
      },
      {
        id: 'inv-2',
        category: 'Geles para cucaracha',
        brand: 'Bayer / Envu',
        name: 'Maxforce Gel Cucarachicida (Fipronil 0.05%)',
        activeIngredient: 'Fipronil 0.05%',
        registryCode: 'RSCO-URB-INAC-0102-322-007-000.05',
        lot: 'LOTE-MF-883',
        expiryDate: addDaysISO(today, 180),
        unit: 'g',
        stock: 420,
        minStock: 150
      },
      {
        id: 'inv-3',
        category: 'Rodenticidas',
        brand: 'Bayer / Envu',
        name: 'Rodilon Bloques Parafinados (Difetialona 0.0025%)',
        activeIngredient: 'Difetialona 0.0025%',
        registryCode: 'RSCO-URB-RODE-0511-305-006-000.0025',
        lot: 'LOTE-RD-192',
        expiryDate: addDaysISO(today, 20),
        unit: 'pzas',
        stock: 110,
        minStock: 50
      },
      {
        id: 'inv-4',
        category: 'Insecticidas',
        brand: 'Bayer / Envu',
        name: 'Biothrine Flow 25 (Deltametrina 2.5%)',
        activeIngredient: 'Deltametrina 2.5%',
        registryCode: 'RSCO-URB-INAC-0119-309-003-002.5',
        lot: 'LOTE-BT-554',
        expiryDate: addDaysISO(today, 300),
        unit: 'ml',
        stock: 450,
        minStock: 800
      }
    ],
    kardex: [
      { id: 'kx-1', date: dMinus20, inventoryId: 'inv-1', productName: 'Demand CS (Lambdacialotrina 9.7%)', type: 'Entrada', qty: 3000, unit: 'ml', reference: 'Compra OC-2026-014', user: 'Administrador' },
      { id: 'kx-2', date: dMinus12, inventoryId: 'inv-1', productName: 'Demand CS (Lambdacialotrina 9.7%)', type: 'Salida', qty: 200, unit: 'ml', reference: 'REP-2026-001 (OT-2026-001)', user: 'Téc. Luis Ángel Ramírez' }
    ],
    quotes: [
      {
        id: 'qt-1',
        folio: 'COT-2026-001',
        date: dMinus20,
        validUntil: addDaysISO(dMinus20, 15),
        clientId: 'cli-mx-1',
        branchId: 'br-mx-1a',
        status: 'OT generada',
        workOrderId: 'wo-1',
        conditions: 'Servicio quincenal bajo lineamientos Distintivo H y NOM-256-SSA1-2012.',
        items: [
          { serviceId: 'srv-1', name: 'Aspersión residual perimetral e interior', unit: 'Servicio', qty: 1, unitPrice: 1850 },
          { serviceId: 'srv-4', name: 'Monitoreo y reposición de estaciones cebaderas', unit: 'Estación', qty: 4, unitPrice: 95 }
        ],
        subtotal: 2230,
        tax: 356.8,
        total: 2586.8
      },
      {
        id: 'qt-2',
        folio: 'COT-2026-002',
        date: dMinus2,
        validUntil: dPlus15,
        clientId: 'cli-mx-2',
        branchId: 'br-mx-2a',
        status: 'Enviada',
        workOrderId: null,
        conditions: 'Incluye reporte de tendencias HACCP / BRCGS / AIB y monitoreo semanal.',
        items: [
          { serviceId: 'srv-3', name: 'Nebulización ULV para voladores y rastreros', unit: 'Servicio', qty: 1, unitPrice: 2400 },
          { serviceId: 'srv-4', name: 'Monitoreo y reposición de estaciones cebaderas', unit: 'Estación', qty: 4, unitPrice: 95 }
        ],
        subtotal: 2780,
        tax: 444.8,
        total: 3224.8
      },
      {
        id: 'qt-3',
        folio: 'COT-2026-003',
        date: today,
        validUntil: dPlus15,
        clientId: 'cli-mx-3',
        branchId: 'br-mx-3a',
        status: 'Aprobada',
        workOrderId: null,
        conditions: 'Servicio mensual preventivo en Nave 4.',
        items: [
          { serviceId: 'srv-1', name: 'Aspersión residual perimetral e interior', unit: 'Servicio', qty: 1, unitPrice: 1850 }
        ],
        subtotal: 1850,
        tax: 296,
        total: 2146
      }
    ],
    workOrders: [
      {
        id: 'wo-1',
        folio: 'OT-2026-001',
        quoteId: 'qt-1',
        clientId: 'cli-mx-1',
        branchId: 'br-mx-1a',
        scheduledAt: `${dMinus12}T08:30`,
        technicianId: 'tech-mx-1',
        serviceType: 'Control Preventivo Distintivo H',
        areas: 'Cocina caliente, barra, almacén de secos, patio de descarga',
        suggestedProducts: 'Demand CS, Maxforce Gel',
        accessNotes: 'Ingresar por puerta de proveedores antes de las 9:00 AM.',
        status: 'Completada',
        amountTotal: 2586.8,
        reportId: 'rep-1'
      },
      {
        id: 'wo-2',
        folio: 'OT-2026-002',
        quoteId: null,
        clientId: 'cli-mx-2',
        branchId: 'br-mx-2a',
        scheduledAt: `${dMinus6}T07:00`,
        technicianId: 'tech-mx-2',
        serviceType: 'Inspección Semanal HACCP / BRCGS',
        areas: 'Perímetro externo, andenes, línea de producción A',
        suggestedProducts: 'Rodilon Bloques',
        accessNotes: 'Uso obligatorio de cofia y chaleco de seguridad.',
        status: 'Completada',
        amountTotal: 3480,
        reportId: 'rep-2'
      },
      {
        id: 'wo-3',
        folio: 'OT-2026-003',
        quoteId: null,
        clientId: 'cli-mx-1',
        branchId: 'br-mx-1a',
        scheduledAt: `${today}T09:00`,
        technicianId: 'tech-mx-1',
        serviceType: 'Servicio Quincenal MIP Distintivo H',
        areas: 'Cocina caliente, almacén de secos, barra y patio',
        suggestedProducts: 'Demand CS, Maxforce Gel',
        accessNotes: 'Revisar grieta en puerta de almacén reportada previamente.',
        status: 'Programada',
        amountTotal: 2586.8,
        reportId: null
      },
      {
        id: 'wo-4',
        folio: 'OT-2026-004',
        quoteId: null,
        clientId: 'cli-mx-1',
        branchId: 'br-mx-1b',
        scheduledAt: `${today}T11:30`,
        technicianId: 'tech-mx-1',
        serviceType: 'Monitoreo Estaciones QR Roma Norte',
        areas: 'Cuarto de residuos y cámara fría',
        suggestedProducts: 'Rodilon Bloques',
        accessNotes: 'Reportarse con encargado de turno en acceso lateral.',
        status: 'En camino',
        amountTotal: 1950,
        reportId: null
      }
    ],
    serviceReports: [
      {
        id: 'rep-1',
        folio: 'REP-2026-001',
        workOrderId: 'wo-1',
        clientId: 'cli-mx-1',
        branchId: 'br-mx-1a',
        technicianId: 'tech-mx-1',
        date: dMinus12,
        status: 'Completado',
        checkIn: { lat: 19.431942, lng: -99.193125, timestamp: `${dMinus12}T08:34:00`, simulated: false },
        checkOut: { lat: 19.431950, lng: -99.193118, timestamp: `${dMinus12}T09:42:00`, simulated: false },
        pestTargets: ['Roedores', 'Rastreros'],
        areasTreated: 'Cocina caliente, barra, almacén de secos, patio',
        reentryHours: 2,
        recommendations: 'Sellar empaque inferior en puerta de almacén de secos.',
        stationReadings: [
          { stationId: 'st-h01', code: 'EST-H01', area: 'Patio de descarga', status: 'Consumo bajo', captures: 0, pestType: 'Roedores', notes: 'Reposición de cebo' },
          { stationId: 'st-h02', code: 'EST-H02', area: 'Cocina caliente', status: 'Captura', captures: 3, pestType: 'Rastreros', notes: 'Blattella germanica' }
        ],
        photos: [
          { id: 'ph-1', dataUrl: '', caption: 'Separación bajo puerta de almacén de secos', category: 'Estructural', priority: 'Alta', actionStatus: 'Abierta' }
        ],
        chemicalApplications: [
          { inventoryId: 'inv-1', productName: 'Demand CS (Lambdacialotrina 9.7%)', dose: '10 ml / L agua', qty: 200, unit: 'ml', method: 'Aspersión dirigida' }
        ],
        techSignature: '',
        clientSignature: '',
        clientSignerName: 'Chef Mariana López Ortega',
        clientSignerRole: 'Gerente de A&B',
        certificateId: 'cert-1'
      },
      {
        id: 'rep-2',
        folio: 'REP-2026-002',
        workOrderId: 'wo-2',
        clientId: 'cli-mx-2',
        branchId: 'br-mx-2a',
        technicianId: 'tech-mx-2',
        date: dMinus6,
        status: 'Completado',
        checkIn: { lat: 20.588793, lng: -100.389888, timestamp: `${dMinus6}T07:04:00`, simulated: false },
        checkOut: { lat: 20.588801, lng: -100.389872, timestamp: `${dMinus6}T08:30:00`, simulated: false },
        pestTargets: ['Roedores', 'Voladores'],
        areasTreated: 'Perímetro externo, andenes, línea de producción A',
        reentryHours: 1,
        recommendations: 'Reforzar cortina hawaiana en andén 1.',
        stationReadings: [
          { stationId: 'st-b01', code: 'EST-B01', area: 'Perímetro Norte', status: 'Consumo alto', captures: 1, pestType: 'Roedores', notes: 'Actividad exterior' },
          { stationId: 'st-b04', code: 'EST-B04', area: 'Línea A', status: 'Captura', captures: 4, pestType: 'Voladores', notes: 'Trampa UV' }
        ],
        photos: [],
        chemicalApplications: [
          { inventoryId: 'inv-3', productName: 'Rodilon Bloques Parafinados (Difetialona 0.0025%)', dose: '2 bloques/est.', qty: 10, unit: 'pzas', method: 'Cebado en estación' }
        ],
        techSignature: '',
        clientSignature: '',
        clientSignerName: 'Ing. Roberto Domínguez Vela',
        clientSignerRole: 'Jefe de Inocuidad',
        certificateId: 'cert-2'
      }
    ],
    certificates: [
      {
        id: 'cert-1',
        folio: 'CERT-2026-001',
        reportId: 'rep-1',
        workOrderId: 'wo-1',
        clientId: 'cli-mx-1',
        branchId: 'br-mx-1a',
        issuedAt: dMinus12,
        nextServiceDate: dPlus2,
        pestTargets: ['Roedores', 'Rastreros'],
        areasTreated: 'Cocina caliente, barra, almacén de secos, patio',
        reentryHours: 2,
        recommendations: 'Sellar empaque inferior en puerta de almacén de secos.',
        productsApplied: [
          { productName: 'Demand CS (Lambdacialotrina 9.7%)', activeIngredient: 'Lambdacialotrina 9.7%', registryCode: 'RSCO-URB-INAC-0177-001-034-009.7', dose: '10 ml / L agua', qtyUsed: '200 ml', method: 'Aspersión dirigida' }
        ],
        technicianName: 'Téc. Luis Ángel Ramírez',
        techSignature: '',
        clientSignerName: 'Chef Mariana López Ortega',
        clientSignerRole: 'Gerente de A&B',
        clientSignature: '',
        qrPayload: 'PLAGGO|CERT-2026-001|RHV180412AB3',
        lastEditedByAdminAt: null
      },
      {
        id: 'cert-2',
        folio: 'CERT-2026-002',
        reportId: 'rep-2',
        workOrderId: 'wo-2',
        clientId: 'cli-mx-2',
        branchId: 'br-mx-2a',
        issuedAt: dMinus6,
        nextServiceDate: dPlus5,
        pestTargets: ['Roedores', 'Voladores'],
        areasTreated: 'Perímetro externo, andenes, línea de producción A',
        reentryHours: 1,
        recommendations: 'Reforzar cortina hawaiana en andén 1.',
        productsApplied: [
          { productName: 'Rodilon Bloques Parafinados (Difetialona 0.0025%)', activeIngredient: 'Difetialona 0.0025%', registryCode: 'RSCO-URB-RODE-0511-305-006-000.0025', dose: '2 bloques/est.', qtyUsed: '10 pzas', method: 'Cebado en estación' }
        ],
        technicianName: 'Téc. Sofía Hernández Cruz',
        techSignature: '',
        clientSignerName: 'Ing. Roberto Domínguez Vela',
        clientSignerRole: 'Jefe de Inocuidad',
        clientSignature: '',
        qrPayload: 'PLAGGO|CERT-2026-002|APB090825KL8',
        lastEditedByAdminAt: null
      }
    ],
    invoices: [
      { id: 'fac-1', workOrderId: 'wo-1', clientId: 'cli-mx-1', folioFiscal: 'F-1042', issueDate: dMinus12, dueDate: today, paymentMethod: 'Transferencia', subtotal: 2230, tax: 356.8, total: 2586.8, status: 'Pagado', pdfName: 'F-1042.pdf', xmlName: 'F-1042.xml' },
      { id: 'fac-2', workOrderId: 'wo-2', clientId: 'cli-mx-2', folioFiscal: 'F-1048', issueDate: dMinus6, dueDate: dPlus2, paymentMethod: 'Crédito 15 días', subtotal: 3000, tax: 480, total: 3480, status: 'Por vencer', pdfName: 'F-1048.pdf', xmlName: 'F-1048.xml' },
      { id: 'fac-3', workOrderId: null, clientId: 'cli-mx-3', folioFiscal: 'F-1019', issueDate: dMinus20, dueDate: dMinus6, paymentMethod: 'Crédito 15 días', subtotal: 1850, tax: 296, total: 2146, status: 'Vencido', pdfName: 'F-1019.pdf', xmlName: 'F-1019.xml' }
    ],
    auditDocuments: [
      { id: 'doc-1', category: 'Licencia Sanitaria', title: 'Licencia Sanitaria COFEPRIS Vigente', code: '24-AP-09-014-00892', inventoryId: null, updatedAt: dMinus20 },
      { id: 'doc-2', category: 'Responsable Sanitario', title: 'Constancia Responsable Sanitario - Ing. Alejandro Vargas', code: 'Céd. 8472910', inventoryId: null, updatedAt: dMinus20 },
      { id: 'doc-3', category: 'Hoja de Seguridad (HDS)', title: 'HDS Demand CS (Lambdacialotrina)', code: 'HDS-DEMAND', inventoryId: 'inv-1', updatedAt: dMinus20 },
      { id: 'doc-4', category: 'Registro Sanitario', title: 'Registro RSCO Demand CS', code: 'RSCO-URB-INAC-0177-001-034-009.7', inventoryId: 'inv-1', updatedAt: dMinus20 },
      { id: 'doc-5', category: 'Registro Sanitario', title: 'Registro RSCO Rodilon Bloques', code: 'RSCO-URB-RODE-0511-305-006-000.0025', inventoryId: 'inv-3', updatedAt: dMinus20 }
    ],
    syncQueue: []
  };

  // Segundo Tenant aislado (Colombia) para demostrar arquitectura SaaS multiempresa
  const tenantCO = {
    id: 'tenant-co',
    company: {
      name: 'Fumigaciones Andinas S.A.S.',
      logoText: 'FAS',
      taxId: '901.245.881-4',
      address: 'Calle 72 # 10-34, Chapinero, Bogotá D.C., Colombia',
      phone: '310 482 9910',
      sanitaryLicense: 'SDS-BOG-2026-4418',
      sanitaryOfficer: 'Ing. Camila Restrepo Pardo',
      sanitaryOfficerId: 'Mat. Prof. 25202-88120',
      sanitaryOfficerSignature: '',
      countryCode: 'CO',
      customTaxRate: null,
      customAuthority: '',
      customRegistryLabel: '',
      customLatamLegend: ''
    },
    license: {
      baseAdminSeats: 2,
      baseTechSeats: 10,
      extraTechSeats: 0,
      extraSeatPriceUsd: 19
    },
    currentAdminId: 'adm-co-1',
    administrators: [
      { id: 'adm-co-1', name: 'Ing. Camila Restrepo Pardo', email: 'camila@andinas.co', password: 'admin123', roleTitle: 'Administradora General', status: 'Activo' }
    ],
    currentTechId: 'tech-co-1',
    technicians: [
      { id: 'tech-co-1', name: 'Téc. Andrés Felipe Gómez', phone: '311 220 3344', pin: '1234', zone: 'Bogotá Norte', status: 'Activo' },
      { id: 'tech-co-2', name: 'Téc. Laura Natalia Ríos', phone: '312 550 7788', pin: '1234', zone: 'Bogotá Occidente', status: 'Activo' },
      { id: 'tech-co-3', name: 'Téc. Mateo Ospina Cruz', phone: '300 819 4410', pin: '1234', zone: 'Medellín', status: 'Activo' }
    ],
    clients: [
      {
        id: 'cli-co-1',
        businessName: 'Panificadora Sabana Dorada S.A.S.',
        taxId: '900.812.334-1',
        contactName: 'Ing. Carolina Mejía',
        whatsapp: '315 620 4411',
        address: 'Zona Franca Fontibón, Bodega 18, Bogotá D.C.',
        frequency: 'quincenal',
        nextServiceDate: dPlus2,
        internationalStandards: ['HACCP', 'ISO 22000'],
        localStandards: ['Resolución 2674 MinSalud', 'Concepto Sanitario Sec. Salud'],
        branches: [
          {
            id: 'br-co-1a',
            name: 'Planta Fontibón',
            address: 'Zona Franca Fontibón, Bodega 18, Bogotá D.C.',
            stations: [
              { id: 'st-c01', code: 'EST-C01', type: 'Estación cebadera', area: 'Muelle de carga', qrCode: 'EST-C01' },
              { id: 'st-c02', code: 'EST-C02', type: 'Trampa de luz UV', area: 'Área de hornos', qrCode: 'EST-C02' },
              { id: 'st-c03', code: 'EST-C03', type: 'Trampa de goma', area: 'Bodega de harinas', qrCode: 'EST-C03' }
            ]
          }
        ]
      }
    ],
    serviceCatalog: [
      { id: 'srv-co-1', name: 'Control integral de rastreros y roedores', unit: 'Servicio', unitPrice: 380000 },
      { id: 'srv-co-2', name: 'Nebulización ULV áreas de proceso', unit: 'Servicio', unitPrice: 520000 }
    ],
    inventory: [
      {
        id: 'inv-co-1',
        name: 'Fendona 6 SC (Alfa-cipermetrina)',
        activeIngredient: 'Alfa-cipermetrina 6%',
        registryCode: 'INVIMA-2024SP-001928',
        lot: 'CO-26-109',
        expiryDate: addDaysISO(today, 220),
        unit: 'ml',
        stock: 1900,
        minStock: 600
      }
    ],
    kardex: [],
    quotes: [
      {
        id: 'qt-co-1',
        folio: 'COT-2026-001',
        date: today,
        validUntil: dPlus15,
        clientId: 'cli-co-1',
        branchId: 'br-co-1a',
        status: 'Aprobada',
        workOrderId: null,
        conditions: 'Incluye certificado oficial bajo Resolución 2674 y concepto sanitario vigente.',
        items: [{ serviceId: 'srv-co-1', name: 'Control integral de rastreros y roedores', unit: 'Servicio', qty: 1, unitPrice: 380000 }],
        subtotal: 380000,
        tax: 72200,
        total: 452200
      }
    ],
    workOrders: [
      {
        id: 'wo-co-1',
        folio: 'OT-2026-001',
        quoteId: null,
        clientId: 'cli-co-1',
        branchId: 'br-co-1a',
        scheduledAt: `${today}T10:00`,
        technicianId: 'tech-co-1',
        serviceType: 'Control Preventivo MIP Planta Fontibón',
        areas: 'Muelle de carga, hornos, bodega de harinas',
        suggestedProducts: 'Fendona 6 SC',
        accessNotes: 'Presentar carnet de manipulación y dotación completa.',
        status: 'Programada',
        amountTotal: 452200,
        reportId: null
      }
    ],
    serviceReports: [],
    certificates: [],
    invoices: [],
    auditDocuments: [
      { id: 'doc-co-1', category: 'Concepto Sanitario', title: 'Concepto Sanitario Favorable Sec. Salud Bogotá', code: 'SDS-BOG-2026-4418', inventoryId: null, updatedAt: dMinus20 },
      { id: 'doc-co-2', category: 'Registro INVIMA', title: 'Registro Sanitario INVIMA Fendona 6 SC', code: 'INVIMA-2024SP-001928', inventoryId: 'inv-co-1', updatedAt: dMinus20 }
    ],
    syncQueue: []
  };

  return {
    version: 1,
    role: 'admin',
    session: null,
    offlineSimulated: false,
    activeTenantId: 'tenant-mx',
    tenants: [tenantMX, tenantCO]
  };
}

export const LAB_CATALOG_MEXICO = [
  // Syngenta
  { id: 'lab-syn-1', lab: 'Syngenta', category: 'Insecticidas', name: 'Demand 10 CS', activeIngredient: 'Lambda-cihalotrina (microencapsulado)', registryCode: '', unit: 'ml' },
  { id: 'lab-syn-2', lab: 'Syngenta', category: 'Insecticidas', name: 'Icon 2.5 EW / Icon Prof', activeIngredient: 'Lambda-cihalotrina', registryCode: '', unit: 'ml' },
  { id: 'lab-syn-3', lab: 'Syngenta', category: 'Geles para cucaracha', name: 'Advion Cucaracha Gel', activeIngredient: 'Indoxacarb 0.6%', registryCode: 'RSCO-URB-INAC-01020-X0021-092-0.60', unit: 'g' },
  { id: 'lab-syn-4', lab: 'Syngenta', category: 'Geles para hormiga', name: 'Advion Hormiga Gel', activeIngredient: 'Indoxacarb 0.05%', registryCode: '', unit: 'g' },
  { id: 'lab-syn-5', lab: 'Syngenta', category: 'Geles para hormiga', name: 'Optigard Gel Hormiga', activeIngredient: 'Tiametoxam 0.01%', registryCode: '', unit: 'g' },
  { id: 'lab-syn-6', lab: 'Syngenta', category: 'Insecticidas', name: 'Optigard Flex', activeIngredient: 'Tiametoxam', registryCode: '', unit: 'ml' },

  // Envu (antes Bayer)
  { id: 'lab-env-1', lab: 'Envu', category: 'Insecticidas', name: 'Temprid SC / Temprid Max', activeIngredient: 'Imidacloprid + Betaciflutrina', registryCode: '', unit: 'ml' },
  { id: 'lab-env-2', lab: 'Envu', category: 'Insecticidas', name: 'Suspend PolyZone / Suspend SC', activeIngredient: 'Deltametrina', registryCode: '', unit: 'ml' },
  { id: 'lab-env-3', lab: 'Envu', category: 'Insecticidas', name: 'K-Othrine Flow / WG', activeIngredient: 'Deltametrina', registryCode: '', unit: 'ml' },
  { id: 'lab-env-4', lab: 'Envu', category: 'Geles para cucaracha', name: 'Maxforce Forte / Prime Gel', activeIngredient: 'Fipronil / Imidacloprid', registryCode: '', unit: 'g' },
  { id: 'lab-env-5', lab: 'Envu', category: 'Geles para hormiga', name: 'Maxforce Quantum', activeIngredient: 'Imidacloprid 0.03%', registryCode: '', unit: 'g' },
  { id: 'lab-env-6', lab: 'Envu', category: 'Rodenticidas', name: 'Rodilon Bloque / Pellets', activeIngredient: 'Difetialona 0.0025%', registryCode: '', unit: 'kg' },

  // FMC
  { id: 'lab-fmc-1', lab: 'FMC', category: 'Insecticidas', name: 'Biflex AquaMax / Biflex Ultra', activeIngredient: 'Bifentrina', registryCode: '', unit: 'ml' },
  { id: 'lab-fmc-2', lab: 'FMC', category: 'Insecticidas', name: 'Cynoff EC / Cynoff WP', activeIngredient: 'Cipermetrina', registryCode: '', unit: 'ml' },
  { id: 'lab-fmc-3', lab: 'FMC', category: 'Insecticidas', name: 'Dragnet FT', activeIngredient: 'Permetrina', registryCode: '', unit: 'ml' },
  { id: 'lab-fmc-4', lab: 'FMC', category: 'Insecticidas', name: 'Talstar Pro / Xtra', activeIngredient: 'Bifentrina', registryCode: '', unit: 'ml' },

  // Tridente
  { id: 'lab-tri-1', lab: 'Tridente', category: 'Insecticidas', name: 'Tridente Cipermetrina Urbana', activeIngredient: 'Cipermetrina', registryCode: '', unit: 'ml' },
  { id: 'lab-tri-2', lab: 'Tridente', category: 'Insecticidas', name: 'Tridente Diclorvos Urbano', activeIngredient: 'Diclorvos (DDVP)', registryCode: '', unit: 'ml' },
  { id: 'lab-tri-3', lab: 'Tridente', category: 'Polvos secos', name: 'Tridente Polvo Seco Urbano', activeIngredient: 'Piretroide en polvo', registryCode: '', unit: 'g' },

  // Quimix
  { id: 'lab-qmx-1', lab: 'Quimix', category: 'Geles para cucaracha', name: 'Quimix Gel Cucarachicida', activeIngredient: 'Fipronil / Imidacloprid', registryCode: '', unit: 'g' },
  { id: 'lab-qmx-2', lab: 'Quimix', category: 'Rodenticidas', name: 'Quimix Raticida Bloque / Pellet', activeIngredient: 'Anticoagulante urbano', registryCode: '', unit: 'kg' },
  { id: 'lab-qmx-3', lab: 'Quimix', category: 'Insecticidas', name: 'Quimix Piretroide Urbano', activeIngredient: 'Cipermetrina / Deltametrina', registryCode: '', unit: 'ml' },

  // Rivas
  { id: 'lab-riv-1', lab: 'Rivas', category: 'Insecticidas', name: 'Rivas Cipermetrina Urbana', activeIngredient: 'Cipermetrina', registryCode: '', unit: 'ml' },
  { id: 'lab-riv-2', lab: 'Rivas', category: 'Insecticidas', name: 'Rivas Deltametrina Urbana', activeIngredient: 'Deltametrina', registryCode: '', unit: 'ml' },
  { id: 'lab-riv-3', lab: 'Rivas', category: 'Polvos secos', name: 'Rivas Polvo Insecticida', activeIngredient: 'Piretroide uso urbano', registryCode: '', unit: 'g' },

  // Allister
  { id: 'lab-all-1', lab: 'Allister', category: 'Insecticidas', name: 'Allister Piretroide Urbano', activeIngredient: 'Cipermetrina / Bifentrina', registryCode: '', unit: 'ml' },
  { id: 'lab-all-2', lab: 'Allister', category: 'Rodenticidas', name: 'Allister Rodenticida Urbano', activeIngredient: 'Anticoagulante 2a generación', registryCode: '', unit: 'kg' },
  { id: 'lab-all-3', lab: 'Allister', category: 'Geles para cucaracha', name: 'Allister Cebo en Gel Urbano', activeIngredient: 'Cebo insecticida urbano', registryCode: '', unit: 'g' }
];
