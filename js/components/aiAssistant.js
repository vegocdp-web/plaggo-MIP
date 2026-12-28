import { icon } from '../icons.js';
import { LAB_CATALOG_MEXICO } from '../seedData.js';
import { store } from '../store.js';
import { invokePlaggoAi } from '../supabaseClient.js';
import { buildWhatsAppUrl, escapeHtml, formatMoney, playNotificationTone, todayISO } from '../utils.js';

const ROUTE_LABELS = {
  dashboard: 'Resumen y Agenda',
  clients: 'Clientes',
  quotes: 'Cotizaciones',
  workOrders: 'Órdenes de Trabajo',
  fieldReport: 'Reporte en Campo',
  certificates: 'Certificados',
  trends: 'Tendencias',
  inventory: 'Inventario',
  billing: 'Facturación',
  auditFolder: 'Carpeta Sanitaria',
  teamSettings: 'Empresa y Técnicos',
  customization: 'Personalización'
};

const QUICK_SUGGESTIONS = {
  dashboard: [
    '¿Qué servicios tengo hoy?',
    '¿Cuántas facturas pendientes tengo?',
    'Crear borrador de cotización'
  ],
  clients: [
    '¿Cómo agrego dirección y sucursal a un cliente?',
    '¿Cómo subo un croquis de estaciones QR?',
    'Crear borrador de cotización'
  ],
  quotes: [
    '¿Cómo hago una cotización con precios variables?',
    '¿Cómo apruebo una cotización para pasarla a Facturación?',
    '¿Cómo poner IVA incluido o sin IVA?'
  ],
  workOrders: [
    '¿Cómo lleno una OT NOM-256?',
    'Avisar al cliente que el técnico ya está activo',
    '¿Cómo funciona Check-in / Check-out?'
  ],
  fieldReport: [
    '¿Cómo lleno el reporte en campo?',
    '¿Cómo registro consumo de cebos y fotos?',
    'Recomendaciones MIP para cucaracha alemana'
  ],
  certificates: [
    '¿Cómo genero un certificado NOM-256 en horizontal?',
    '¿Cómo funciona el QR del certificado?',
    '¿Cómo envío el certificado por correo?'
  ],
  trends: [
    '¿Cómo leer las 4 gráficas de tendencias?',
    '¿Qué normas internacionales cubren las gráficas?'
  ],
  inventory: [
    '¿Qué productos tienen stock bajo?',
    '¿Cómo funciona el descuento automático desde OT?',
    '¿Cómo edito el RSCO del catálogo México?'
  ],
  billing: [
    '¿Cómo marco una factura como pagada?',
    '¿Cómo envío recordatorio cordial por Email?',
    '¿Cuántas facturas pendientes tengo?'
  ],
  auditFolder: [
    '¿Cómo busco los PDFs de un cliente?',
    '¿Cómo subo mi Licencia Sanitaria o HDS en PDF?',
    '¿Cómo genero un Paquete de Auditoría?'
  ],
  teamSettings: [
    '¿Cómo cambio mi país de operación LATAM?',
    '¿Cómo agrego un técnico nuevo?'
  ],
  customization: [
    '¿Cómo cambio el color principal y el modo oscuro?',
    '¿Cómo pongo pie de página en mis PDFs?'
  ]
};

const SOFTWARE_GUIDES = [
  {
    keys: ['factura', 'facturar', 'facturacion', 'cobrar', 'pagada', 'cobrado', 'semaforo', 'parpadea', 'amarill', 'recordatorio'],
    title: 'Guía: Facturación y Cobranza',
    steps: [
      'Cuando apruebas una cotización en **Cotizaciones → Aprobar**, aparece automáticamente en **Facturación** con el cliente, Subtotal, IVA y Total exactos.',
      'Usa las pestañas superiores (**Pendiente de facturar**, **Ya facturado**, **Por cobrar**, **Cobrado**) para organizar tus cobros.',
      'Pulsa **Facturar / Editar** para capturar el folio fiscal, método de pago, fechas o adjuntar PDF/XML.',
      'Para enviar un aviso amable sin presión, pulsa **Email** (mensaje cordial con servicio, sucursal, fecha y monto) o **WA** (WhatsApp).',
      'Cuando el cliente pague, pulsa el botón **✓ Pagada** en su fila: dejará de parpadear en amarillo y pasará a **Cobrado** con fecha de pago.'
    ],
    route: 'billing',
    routeLabel: 'Ir a Facturación'
  },
  {
    keys: ['cotizacion', 'cotizar', 'cotizaciones', 'partida libre', 'descuento', 'iva', 'duplicar', 'aprobar'],
    title: 'Guía: Cotizaciones con Precios Variables',
    steps: [
      'Ve a **Cotizaciones** y pulsa **+ Nueva Cotización**.',
      'Elige cliente, sucursal, plagas objetivo, frecuencia y descripción técnica del servicio.',
      'Para costos variables usa **+ Partida Libre** (elige Tipo: Servicio, Dispositivo, Insumo, Mano de obra; unidad, cantidad y precio libre) o agrega una plantilla del catálogo.',
      'Abajo elige la modalidad de **Impuesto** (*Más IVA*, *IVA incluido* o *Sin IVA / Exento*) y aplica **Descuento** (% o monto) si lo requieres.',
      'Guarda, envía por **PDF / Email / WA** y cuando el cliente acepte pulsa **Aprobar** (pasa directo a **Facturación**) y **A OT** para programar el servicio.'
    ],
    route: 'quotes',
    routeLabel: 'Ir a Cotizaciones'
  },
  {
    keys: ['orden de trabajo', 'ordenes', 'nueva ot', 'nom 256', 'nom-256', 'check-in', 'checkin', 'check-out', 'checkout', 'rastreo'],
    title: 'Guía: Órdenes de Trabajo (NOM-256) y Check-in',
    steps: [
      'Puedes generarla desde **Cotizaciones → A OT** o en **Órdenes de Trabajo → + Nueva OT** (donde puedes vincular la cotización o capturar el costo).',
      'El formulario tiene 4 pestañas: **1. General**, **2. Actividades (hasta 5)**, **3. Pesticidas (hasta 5 con laboratorio, RSCO, lote y cantidad a descontar)** y **4. Dispositivos (hasta 5)**.',
      'Al guardar con pesticidas seleccionados de tu inventario y cantidad, el sistema descuenta automáticamente el stock y lo anota en el **Kardex**.',
      'Para rastreo en campo, el técnico registra **Check-in (Llegada)** y **Check-out (Salida)**; si no registra actividad puedes contactarlo directo por WhatsApp desde la tarjeta de la OT.'
    ],
    route: 'workOrders',
    routeLabel: 'Ir a Órdenes de Trabajo'
  },
  {
    keys: ['reporte', 'campo', 'hallazgo', 'estacion', 'cebo', 'consumo', 'foto', 'croquis'],
    title: 'Guía: Reporte en Campo',
    steps: [
      'Abre **Reporte en Campo** y selecciona la Orden de Trabajo o pulsa **Nuevo Reporte**.',
      'Completa los 4 bloques rápidos: **1. Plagas y Hallazgos** (agua, estructuras, orden, limpieza sin límite + "Otro"), **2. Pesticidas aplicados** (incluye **Lote**), **3. Evidencia fotográfica de fallas** y **4. Dispositivos, Estaciones QR y Croquis**.',
      'En estaciones puedes marcar los 4 niveles de consumo (**Sin actividad**, **Actividad menor**, **Actividad moderada**, **Actividad mayor**), subir fotos de estaciones y anotar libremente el lugar del croquis.',
      'Puedes **Editar**, **Descargar PDF**, **Enviar por Email** o **Eliminar** reportes erróneos desde el historial de reportes.'
    ],
    route: 'fieldReport',
    routeLabel: 'Ir a Reporte en Campo'
  },
  {
    keys: ['certificado', 'certificados', 'qr', 'horizontal', 'desinfeccion', 'responsable sanitario'],
    title: 'Guía: Certificados Sanitarios (NOM-256)',
    steps: [
      'Entra directamente a la pestaña **Certificados** y genera el documento desde ahí.',
      'Indica si es **Control de Plagas** o **Desinfección** y el tipo de área (**Comercial, Residencial, Industrial o Institucional**).',
      'Usa **Vista Previa** para revisar todos los datos y **Editar** si necesitas corregir algo antes de entregar.',
      'El PDF se genera en **formato horizontal de 1 sola página** con firmas de Responsable Sanitario y Técnico, más un **QR real escaneable** de verificación.',
      'Puedes descargarlo en PDF o enviarlo directo por **Email** desde la misma pestaña.'
    ],
    route: 'certificates',
    routeLabel: 'Ir a Certificados'
  },
  {
    keys: ['inventario', 'stock', 'kardex', 'catalogo', 'rsco', 'cofepris', 'syngenta', 'envu', 'fmc', 'tridente', 'quimix', 'rivas', 'allister'],
    title: 'Guía: Inventario, Kardex y Catálogo México',
    steps: [
      'En **Inventario** gestionas tus productos activos, stock mínimo, lote, caducidad y el **Kardex de movimientos** (donde se ven los descuentos automáticos de cada OT).',
      'En la pestaña **Catálogo México por Laboratorio** tienes productos de Syngenta, Envu, FMC, Tridente, Quimix, Rivas y Allister.',
      'Usa **Editar RSCO** en cualquier fila para capturar el registro exacto de la etiqueta física (tienes el botón **Consultar RSCO COFEPRIS** arriba) y pulsa **+ Pasar a Mi Inventario** para darlo de alta en tu almacén.'
    ],
    route: 'inventory',
    routeLabel: 'Ir a Inventario'
  },
  {
    keys: ['carpeta sanitaria', 'archivo general', 'auditoria', 'paquete', 'hds', 'licencia', 'carpeta pc', 'respaldo'],
    title: 'Guía: Carpeta Sanitaria y Archivo General',
    steps: [
      'En la pestaña **Archivo General de PDFs** todos tus documentos guardados están **seccionados por cliente sin límite**, con buscador y filtros por categoría y cliente.',
      'En **Expediente Legal y HDS** subes tus documentos oficiales (**+ Subir Documento**) adjuntando el **PDF o imagen real** de tu Licencia Sanitaria, Constancia de Responsable Sanitario, HDS o Fichas Técnicas.',
      'Pulsa **Vincular Carpeta PC** para que cada PDF se respalde automáticamente en una carpeta de tu computadora.',
      'Usa **Generar Paquete de Auditoría** para armar un solo PDF por cliente con documentos oficiales, certificados, reportes, productos aplicados y croquis.'
    ],
    route: 'auditFolder',
    routeLabel: 'Ir a Carpeta Sanitaria'
  },
  {
    keys: ['cliente', 'clientes', 'direccion', 'sucursal', 'sucursales', 'google maps'],
    title: 'Guía: Clientes, Dirección y Sucursales',
    steps: [
      'Al crear o editar un cliente en **Clientes**, captura el nombre de su **Sucursal / Planta Principal** y su **Dirección Principal**.',
      'En la tabla principal verás las columnas **Dirección** y **Sucursales**, y puedes buscar clientes incluso por calle o colonia.',
      'Dentro del **Expediente** de cada cliente tienes la pestaña **Dirección** (con referencias, enlace a Google Maps y direcciones por sucursal) y **Sucursales y Estaciones QR** para dar de alta sucursales adicionales y sus croquis.'
    ],
    route: 'clients',
    routeLabel: 'Ir a Clientes'
  },
  {
    keys: ['tendencia', 'tendencias', 'grafica', 'graficas', 'norma internacional', 'aib', 'haccp', 'iso'],
    title: 'Guía: Tendencias MIP',
    steps: [
      'En **Tendencias** se muestran **4 gráficas separadas por grupo de plaga** (Roedores, Insectos Rastreros, Insectos Voladores y Otras Plagas/Aves) para identificar con precisión qué especie presenta actividad.',
      'Los datos se alimentan automáticamente de tus Órdenes de Trabajo y Reportes de Campo cerrados, cumpliendo con los reportes de análisis de tendencias de auditorías internacionales (HACCP, AIB, SQF, BRC, ISO 22000).'
    ],
    route: 'trends',
    routeLabel: 'Ir a Tendencias'
  },
  {
    keys: ['personalizacion', 'personalizar', 'color', 'oscuro', 'modo oscuro', 'marco', 'logo', 'pie de pagina'],
    title: 'Guía: Personalización y Marca',
    steps: [
      'Entra a **Personalización** en el menú lateral izquierdo.',
      'Elige el **Color Principal** de tu marca (paletas predefinidas o selector libre), **Modo Claro / Oscuro**, estilo de **Marcos (2px o 1px)**, **Esquinas** y **Tamaño de Texto**.',
      'Desde ahí también puedes cambiar el **Logotipo de tu Empresa**, activar el color de marca en PDFs y definir un **Pie de página personalizado** para todos tus documentos.',
      'Pulsa **Guardar Cambios** (o **Restablecer estilo Plaggo MIP** para volver al diseño oficial).'
    ],
    route: 'customization',
    routeLabel: 'Ir a Personalización'
  },
  {
    keys: ['empresa', 'tecnico', 'tecnicos', 'pais', 'latam', 'argentina', 'colombia', 'peru', 'chile', 'firma'],
    title: 'Guía: Empresa, País LATAM y Técnicos',
    steps: [
      'Ve a **Empresa y Técnicos** en el menú izquierdo.',
      'En **País de Operación (19 LATAM)** cambias de país y todo el sistema adapta moneda, impuesto local, formato de teléfono y autoridad sanitaria.',
      'En **Datos de Empresa y Firma** actualizas razón social, RFC/ID fiscal, licencia sanitaria, logo y firmas digitales.',
      'En **Técnicos y Licencias** administras tus técnicos activos y sus credenciales de acceso.'
    ],
    route: 'teamSettings',
    routeLabel: 'Ir a Empresa y Técnicos'
  }
];

const MIP_KNOWLEDGE = [
  {
    keys: ['cucaracha', 'cucarachas', 'blattella', 'alemana', 'americana', 'gel'],
    title: 'Orientación MIP — Control de Cucarachas',
    body: [
      '**1. Inspección y saneamiento:** Revisa motores de refrigeradores, bisagras, coladeras, acumulación de grasa y cartón. Sin limpieza y control de humedad/alimento el gel pierde atractivo.',
      '**2. Aplicación estratégica:** En cocina y zonas sensibles prioriza **cebos en gel** en microgotas (tamaño lenteja) cerca de grietas y refugios; nunca apliques aspersión repelente encima del gel.',
      '**3. Rotación de ingredientes activos:** Alterna grupos químicos (ej. neonicotinoides, oxadiazinas, fenilpirazoles + IGR regulador de crecimiento) para prevenir resistencia.',
      '**4. Dosis segura:** Verifica siempre la dosis exacta (ml/L o puntos de gel/m²) y tiempo de reingreso en la **etiqueta física y registro RSCO vigente** del producto.'
    ]
  },
  {
    keys: ['roedor', 'roedores', 'rata', 'raton', 'cebadera', 'estacion', 'rodenticida', 'trampa'],
    title: 'Orientación MIP — Control de Roedores',
    body: [
      '**1. Anillos de protección:** Perímetro exterior con estaciones cebaderas ancladas y con llave (cada 10–15 m aprox. según presión); interior de planta/cocina solo **trampas mecánicas de captura o engomadas** (sin rodenticida en áreas de alimento).',
      '**2. Monitoreo de consumo:** Registra en el Reporte los 4 niveles (**Sin actividad**, **Menor**, **Moderada**, **Mayor**) y repón el bloque cuando haya humedad o deterioro.',
      '**3. Hermeticidad (exclusión):** Recomienda al cliente instalar guardapolvos en puertas (luz < 6 mm), rejillas en coladeras y sellado de pasos de tubería.',
      '**4. Dosis y seguridad:** Respeta el número de bloques por estación indicado en la **etiqueta RSCO** del rodenticida y retira cadáveres con EPP.'
    ]
  },
  {
    keys: ['pasto', 'cesped', 'jardin', 'amarillo', 'mancha', 'hoja', 'gallina ciega', 'hongo'],
    title: 'Orientación MIP — Césped / Pasto Amarillo o Dañado',
    body: [
      'Cuando el pasto cambia de color (amarillento, café o en parches), revisa estas 4 causas comunes antes de aplicar cualquier producto:',
      '**1. Plaga de raíz (ej. gallina ciega / gusano blanco):** Si al jalar el pasto se levanta fácil como tapete, revisa los primeros 5–10 cm de suelo en busca de larvas.',
      '**2. Insectos chupadores (chinche del pasto):** Manchas irregulares que avanzan en bordes soleados; prueba con agua jabonosa en el borde entre pasto sano y seco para hacerlos emerger.',
      '**3. Hongos por exceso de riego / drenaje:** Manchas circulares con borde oscuro o micelio en la mañana; reduce riego nocturno y mejora aireación.',
      '**4. Nutrición o compactación:** Amarillamiento uniforme suele indicar falta de nitrógeno/hierro o suelo compactado.',
      '*(Confirma el diagnóstico en campo y verifica siempre la etiqueta oficial para uso en áreas verdes/ornamentales antes de dosificar).* '
    ]
  },
  {
    keys: ['hormiga', 'hormigas', 'faraona', 'carpintera', 'fuego'],
    title: 'Orientación MIP — Control de Hormigas',
    body: [
      '**1. Identifica la especie y ruta:** Sigue los senderos hacia el nido. Evita asperjar piretroides repelentes en interiores sobre hormiga faraona, ya que puede fragmentar la colonia (*budding*).',
      '**2. Cebado dirigido:** Usa gel o cebo granular específico (dulce o proteico según preferencia estacional) para que las obreras lo lleven a la reina.',
      '**3. Barrera exterior:** Aplica insecticida no repelente en perímetro exterior siguiendo la dilución exacta de la etiqueta RSCO.'
    ]
  },
  {
    keys: ['mosca', 'moscas', 'volador', 'voladores', 'mosquito', 'zancudo', 'lampara uv', 'trampa luz'],
    title: 'Orientación MIP — Insectos Voladores',
    body: [
      '**1. Origen:** Controla cuartos de basura, drenajes con materia orgánica (mosca de drenaje) y agua estancada (mosquitos).',
      '**2. Trampas UV:** Colócalas entre 1.5 y 2 m de altura, fuera de la vista directa desde puertas exteriores para no atraer insectos de afuera y lejos de líneas abiertas de alimento.',
      '**3. Exclusión:** Mosquiteros íntegros, cortinas de aire y puertas con cierre automático.'
    ]
  },
  {
    keys: ['chinche', 'chinches', 'termita', 'termitas', 'ave', 'aves', 'paloma', 'palomas'],
    title: 'Orientación MIP — Plagas Especiales (Chinches, Termitas, Aves)',
    body: [
      '**Chinches de cama:** Inspección minuciosa de costuras, cabeceras y contactos; combina aspirado/vapor seco + aplicación focalizada y seguimiento a 10–14 días.',
      '**Termitas:** Identifica si es subterránea o de madera seca; requiere barrera química perimetral/inyección o sistema de cebos de monitoreo.',
      '**Aves (palomas):** Exclusión física (púas, mallas, cables tensados) y limpieza/desinfección de excretas con EPP respiratorio adecuado.',
      'Verifica siempre productos autorizados y dosis en su etiqueta RSCO vigente.'
    ]
  },
  {
    keys: ['prevenir', 'prevencion', 'preventivo', 'evitar plaga', 'manejo integrado', 'como empiezo'],
    title: 'Prevención MIP — 4 Pilares Fundamentales',
    body: [
      '**1. Exclusión física (hermeticidad):** Instala guardapolvos en puertas, mosquiteros íntegros, rejillas en coladeras y sella grietas, hendiduras y pasos de tubería.',
      '**2. Saneamiento y orden:** Elimina restos de alimento, grasa, agua encharcada y acumulación de cartón o tarimas pegadas a muros (mantén pasillo sanitario de 30–50 cm).',
      '**3. Monitoreo continuo:** Coloca estaciones cebaderas en perímetro exterior, trampas mecánicas/engomadas en interiores y lámparas UV en accesos para detectar actividad temprana.',
      '**4. Control dirigido (NOM-256):** Aplica barreras o geles preventivos solo donde haga falta, rotando ingredientes activos y verificando siempre la etiqueta RSCO.'
    ]
  },
  {
    keys: ['dosis', 'cuanto pongo', 'cuanto aplicar', 'mezcla', 'dilucion', 'ml', 'litro', 'reingreso', 'epp', 'etiqueta'],
    title: 'Cálculo de Dosis y Seguridad (NOM-256)',
    body: [
      '**Regla sanitaria obligatoria:** Por seguridad y cumplimiento NOM-256 / COFEPRIS, **nunca dosifiques de memoria**. La dilución exacta (`ml/L` o `g/L`) depende de la plaga objetivo, nivel de infestación (preventivo vs correctivo) y superficie (porosa vs no porosa) indicada en la **etiqueta física vigente**.',
      '**Fórmula rápida de mezcla:** `Producto total = (Dosis de etiqueta por litro) × (Litros de agua en tu aspersor)`. Ejemplo: si la etiqueta indica `10 ml/L` y cargas `5 L`, aplicas `50 ml` de producto.',
      '**EPP y Reingreso:** Usa overol, guantes de nitrilo, respirador adecuado, lentes y respeta el tiempo de reingreso marcado en etiqueta (normalmente 2 a 4 horas con ventilación).',
      'Si me escribes el **nombre de un producto de tu inventario o del Catálogo México**, te muestro su ingrediente activo, laboratorio, RSCO y stock actual.'
    ]
  }
];

const OFF_TOPIC_HINTS = [
  'futbol', 'soccer', 'partido', 'chiste', 'broma', 'receta', 'cocinar', 'pelicula', 'serie',
  'musica', 'cancion', 'politica', 'presidente', 'elecciones', 'horoscopo', 'clima', 'novia',
  'novio', 'amor', 'poema', 'cuento', 'videojuego', 'minecraft', 'fortnite', 'bitcoin', 'cripto',
  'capital de', 'quien gano', 'cuanto es 2+2', 'traduceme', 'historia de roma'
];

const DOMAIN_HINTS = [
  'plaggo', 'mip', 'plaga', 'plagas', 'fumig', 'insect', 'cucarach', 'roedor', 'rata', 'raton',
  'hormig', 'mosca', 'mosquit', 'chinche', 'termit', 'ave', 'paloma', 'pasto', 'cesped', 'jardin',
  'hongo', 'gallina ciega', 'dosis', 'liquido', 'dilucion', 'mezcla', 'etiqueta', 'rsco', 'cofepris',
  'nom', '256', 'epp', 'reingreso', 'pesticid', 'plaguicid', 'rodenticid', 'gel', 'polvo', 'cebo',
  'trampa', 'estacion', 'lampara', 'uv', 'croquis', 'plano', 'qr', 'cotiz', 'factur', 'cobr',
  'pagad', 'iva', 'descuento', 'orden', 'ot', 'reporte', 'campo', 'certificad', 'tendencia',
  'inventari', 'stock', 'kardex', 'carpeta', 'sanitari', 'auditoria', 'hds', 'licencia', 'cliente',
  'sucursal', 'direccion', 'tecnico', 'activo', 'whatsapp', 'email', 'correo', 'pdf', 'personaliz',
  'color', 'oscuro', 'logo', 'empresa', 'pais', 'latam', 'ayuda', 'hola', 'buenas', 'como ',
  'donde ', 'puedo', 'hacer', 'crear', 'abrir', 'ir a', 'ver ', 'mostrar', 'avisar', 'enviar', 'mensaje'
];

let isOpen = false;
let isThinking = false;
let viewportBound = false;

function syncMobileAssistantViewport() {
  const widget = document.querySelector('#ai-assistant-root .ai-widget');
  if (!widget) return;
  if (!isOpen || window.innerWidth > 680) {
    widget.style.top = '';
    widget.style.height = '';
    widget.style.bottom = '';
    return;
  }
  const vv = window.visualViewport;
  if (vv) {
    widget.style.top = `${Math.max(6, Math.round(vv.offsetTop) + 6)}px`;
    widget.style.height = `${Math.max(240, Math.round(vv.height) - 12)}px`;
    widget.style.bottom = 'auto';
  } else {
    widget.style.top = '8px';
    widget.style.height = `${Math.max(240, window.innerHeight - 16)}px`;
    widget.style.bottom = 'auto';
  }
  const msgBox = document.getElementById('ai-messages-box');
  if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
}

function bindMobileViewportListener() {
  if (viewportBound || typeof window === 'undefined') return;
  viewportBound = true;
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncMobileAssistantViewport);
    window.visualViewport.addEventListener('scroll', syncMobileAssistantViewport);
  }
  window.addEventListener('resize', syncMobileAssistantViewport);
}
let messages = [];
let currentContext = { activeRoute: 'dashboard', navigate: () => {} };

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function formatSimpleMarkdown(text) {
  const placeholders = [];
  const keepLink = (label, url) => {
    const safeUrl = /^https?:\/\//i.test(url) ? url : '#';
    const token = `__LINK_TOKEN_${placeholders.length}__`;
    placeholders.push(
      `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary);text-decoration:underline;font-weight:600;word-break:break-word;">${escapeHtml(label)}</a>`
    );
    return token;
  };

  let raw = String(text || '');
  // Enlaces Markdown [Texto](https://...)
  raw = raw.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, (_, lbl, url) => keepLink(lbl, url));
  // Enlaces sueltos https://...
  raw = raw.replace(/(^|[\s(])(https?:\/\/[^\s<>()]+)/gi, (_, pre, url) => `${pre}${keepLink(url, url)}`);

  let html = escapeHtml(raw)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code class="mono" style="background:var(--surface-alt);padding:1px 4px;border-radius:4px;">$1</code>')
    .replace(/\n/g, '<br>');

  placeholders.forEach((anchorHtml, idx) => {
    html = html.replace(`__LINK_TOKEN_${idx}__`, anchorHtml);
  });
  return html;
}

function findMatchingClient(normText, tenant) {
  return tenant.clients.find((c) => {
    const bn = normalize(c.businessName);
    const words = bn.split(/\s+/).filter((w) => w.length >= 3);
    return normText.includes(bn) || words.some((w) => normText.includes(w));
  }) || null;
}

function findMatchingProduct(normText, tenant) {
  const inStock = tenant.inventory.find((i) => {
    const n = normalize(i.name);
    const firstWord = n.split(/\s+/)[0];
    return n.length >= 4 && (normText.includes(n) || (firstWord.length >= 5 && normText.includes(firstWord)));
  });
  if (inStock) return { source: 'inventory', item: inStock };

  const overrides = tenant.labCatalogOverrides || {};
  const allCat = [...(tenant.labCatalogCustom || []), ...LAB_CATALOG_MEXICO];
  const inCat = allCat.find((c) => {
    const n = normalize(c.name);
    const firstWord = n.split(/\s+/)[0];
    return n.length >= 4 && (normText.includes(n) || (firstWord.length >= 5 && normText.includes(firstWord)));
  });
  if (inCat) {
    return {
      source: 'catalog',
      item: {
        ...inCat,
        registryCode: overrides[inCat.id] !== undefined ? overrides[inCat.id] : inCat.registryCode
      }
    };
  }
  return null;
}

function generateAssistantReply(userText) {
  const norm = normalize(userText);
  const tenant = store.getActiveTenant();
  const region = store.getRegion();
  const state = store.getState();
  const isTech = state.role === 'technician';

  // 1. Saludo inicial
  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)\b/.test(norm) && norm.length < 35) {
    const routeName = ROUTE_LABELS[currentContext.activeRoute] || 'Plaggo MIP';
    return {
      text: `¡Hola! Soy el **Asistente Plaggo MIP** (actualmente estás en **${routeName}**).\n\nPuedo ayudarte con:\n• **Paso a paso del software** (cotizaciones, OT NOM-256, reportes, certificados, facturación, inventario, carpeta sanitaria).\n• **Consultas técnicas de MIP** (plagas, buenas prácticas, productos de tu inventario/catálogo).\n• **Acciones rápidas con confirmación** (abrir borradores de cotización, avisar por WhatsApp que un técnico ya está activo o revisar pendientes).`
    };
  }

  // 2. Acción: Avisar a cliente que técnico está activo / en camino
  if ((norm.includes('avis') || norm.includes('mensaje') || norm.includes('whatsapp') || norm.includes('notific')) && (norm.includes('activo') || norm.includes('camino') || norm.includes('lleg') || norm.includes('tecnico'))) {
    const cli = findMatchingClient(norm, tenant);
    const activeWOs = tenant.workOrders.filter((w) => w.status !== 'Completada' && w.status !== 'Cancelada');
    const targetWo = (cli ? activeWOs.find((w) => w.clientId === cli.id) : null) || activeWOs[0] || tenant.workOrders[0];
    const targetCli = cli || (targetWo ? tenant.clients.find((c) => c.id === targetWo.clientId) : tenant.clients[0]);
    const tech = targetWo ? tenant.technicians.find((t) => t.id === targetWo.technicianId) : tenant.technicians[0];
    const branch = targetCli?.branches?.find((b) => b.id === targetWo?.branchId) || targetCli?.branches?.[0];

    if (!targetCli) {
      return { text: 'Aún no hay clientes registrados para enviar el aviso. Registra primero un cliente en **Clientes**.', actions: [{ label: 'Ir a Clientes', type: 'navigate', route: 'clients' }] };
    }

    const msg = `Hola ${targetCli.contactName || targetCli.businessName}, te informamos de ${tenant.company.name} que nuestro técnico ${tech?.name || 'asignado'} ya se encuentra activo y en ruta para tu servicio${branch ? ` en ${branch.name}` : ''}${targetWo ? ` (OT ${targetWo.folio})` : ''}. ¡Gracias por tu confianza!`;
    const waUrl = buildWhatsAppUrl(targetCli.whatsapp, msg, region.phonePrefix);

    return {
      text: `Preparé el aviso de **técnico activo** para **${targetCli.businessName}**${branch ? ` (${branch.name})` : ''}:\n\n"${msg}"\n\nConfirma con un clic para abrir WhatsApp y enviarlo:`,
      actions: [
        { label: 'Confirmar y Abrir WhatsApp', type: 'openUrl', url: waUrl, variant: 'whatsapp' },
        { label: 'Ver Órdenes de Trabajo', type: 'navigate', route: 'workOrders' }
      ]
    };
  }

  // 3. Acción: Crear / llenar cotización
  if (!isTech && (norm.includes('crea') || norm.includes('llena') || norm.includes('haz') || norm.includes('borrador') || norm.includes('nueva')) && norm.includes('cotiz')) {
    const cli = findMatchingClient(norm, tenant);
    if (cli) {
      return {
        text: `Listo para abrir un **borrador de cotización** prellenado para **${cli.businessName}**.\n\nAl confirmar te llevaré a **Cotizaciones** con el cliente ya seleccionado para que captures tus partidas libres, IVA y descuento.`,
        actions: [
          { label: `Confirmar: Cotizar a ${cli.businessName}`, type: 'navigate', route: 'quotes', params: { prefillClientId: cli.id }, variant: 'primary' }
        ]
      };
    }
    const firstCli = tenant.clients[0];
    return {
      text: `Puedo abrirte el formulario de **Nueva Cotización** de inmediato.${firstCli ? ` Si me dices el nombre del cliente (ej. *"crea una cotización para ${firstCli.businessName}"*), te la prelleno directo.` : ''}\n\n¿Confirmas abrir **Nueva Cotización** ahora?`,
      actions: [
        { label: 'Confirmar y Abrir Cotización', type: 'navigate', route: 'quotes', params: firstCli ? { prefillClientId: firstCli.id } : {}, variant: 'primary' }
      ]
    };
  }

  // 4. Consultas de estado en vivo: facturas pendientes / cobranza
  if (!isTech && (norm.includes('cuantas') || norm.includes('cuanto') || norm.includes('pendiente') || norm.includes('vencid') || norm.includes('resumen')) && (norm.includes('factur') || norm.includes('cobr') || norm.includes('pag'))) {
    const pending = tenant.invoices.filter((i) => i.status !== 'Cobrado' && i.status !== 'Pagado');
    const pendingSum = pending.reduce((s, i) => s + Number(i.total || 0), 0);
    return {
      text: `Actualmente tienes **${pending.length} factura(s) pendiente(s)** por un total de **${formatMoney(pendingSum, region)}**.\n\nRecuerda que todas las pendientes parpadean en amarillo hasta que pulses **✓ Pagada**.`,
      actions: [{ label: 'Abrir Facturación', type: 'navigate', route: 'billing', variant: 'primary' }]
    };
  }

  // 5. Consultas de estado en vivo: stock bajo
  if ((norm.includes('stock') || norm.includes('bajo') || norm.includes('falta') || norm.includes('quedan')) && (norm.includes('inventari') || norm.includes('producto') || norm.includes('stock'))) {
    const low = tenant.inventory.filter((i) => Number(i.stock) <= Number(i.minStock));
    if (low.length === 0) {
      return {
        text: `¡Todo en orden! Ningún producto de tu inventario está por debajo del stock mínimo (${tenant.inventory.length} producto(s) monitoreados).`,
        actions: [{ label: 'Ver Inventario', type: 'navigate', route: 'inventory' }]
      };
    }
    const list = low.slice(0, 5).map((i) => `• **${i.name}**: ${i.stock} ${i.unit} (mín. ${i.minStock})`).join('\n');
    return {
      text: `Tienes **${low.length} producto(s) en stock bajo o agotado**:\n${list}`,
      actions: [{ label: 'Ir a Inventario', type: 'navigate', route: 'inventory', variant: 'primary' }]
    };
  }

  // 6. Consultas de estado en vivo: servicios de hoy
  if ((norm.includes('hoy') || norm.includes('agenda') || norm.includes('programad')) && (norm.includes('servicio') || norm.includes('orden') || norm.includes('ot') || norm.includes('tengo'))) {
    const today = todayISO();
    const todayWOs = tenant.workOrders.filter((w) => String(w.scheduledAt || '').startsWith(today));
    const openWOs = tenant.workOrders.filter((w) => w.status !== 'Completada' && w.status !== 'Cancelada');
    return {
      text: `Para **hoy (${today})** tienes **${todayWOs.length} servicio(s)** programado(s), y **${openWOs.length} Orden(es) de Trabajo activa(s)** en total.`,
      actions: [
        { label: 'Ver Órdenes de Trabajo', type: 'navigate', route: 'workOrders', variant: 'primary' },
        ...(!isTech ? [{ label: 'Ver Resumen y Agenda', type: 'navigate', route: 'dashboard' }] : [])
      ]
    };
  }

  // 7. Consulta de producto específico en Inventario o Catálogo México
  const prodMatch = findMatchingProduct(norm, tenant);
  if (prodMatch) {
    const p = prodMatch.item;
    if (prodMatch.source === 'inventory') {
      return {
        text: `Encontré **${p.name}** en tu **Inventario**:\n• **Marca / Lab:** ${p.brand || '—'}\n• **Ingrediente activo:** ${p.activeIngredient || '—'}\n• **Registro RSCO:** \`${p.registryCode || 'Sin capturar'}\`\n• **Lote:** ${p.lot || '—'} · **Stock disponible:** **${p.stock} ${p.unit}**\n\n⚠️ *Para dosificación exacta (ml/L o g/m²), verifica siempre la etiqueta física vigente del envase conforme a la NOM-256.*`,
        actions: [{ label: 'Abrir Inventario', type: 'navigate', route: 'inventory' }]
      };
    }
    return {
      text: `Encontré **${p.name}** en el **Catálogo México por Laboratorio**:\n• **Laboratorio:** ${p.lab}\n• **Categoría:** ${p.category}\n• **Ingrediente activo:** ${p.activeIngredient}\n• **Registro RSCO:** \`${p.registryCode || 'Capturar de etiqueta física'}\`\n\n⚠️ *Verifica siempre la dosis exacta y tiempo de reingreso en la etiqueta física vigente antes de aplicar.*`,
      actions: [{ label: 'Abrir Catálogo México', type: 'navigate', route: 'inventory' }]
    };
  }

  // 8. Bloqueo estricto de temas fuera de Plaggo MIP y MIP
  const hasOffTopic = OFF_TOPIC_HINTS.some((k) => norm.includes(k));
  const hasDomain = DOMAIN_HINTS.some((k) => norm.includes(k));
  if (hasOffTopic && !hasDomain) {
    return {
      text: 'Soy el **Asistente de Plaggo MIP** y estoy enfocado únicamente en ayudarte con el **uso del software** (cotizaciones, órdenes de trabajo, reportes, certificados, facturación, inventario, auditorías) y con temas de **Manejo Integrado de Plagas (MIP)**.\n\n¿En qué te puedo apoyar hoy con tu operación o algún servicio MIP?'
    };
  }

  // 9. Guías paso a paso del software (puntaje por coincidencia)
  let bestGuide = null;
  let bestGuideScore = 0;
  for (const g of SOFTWARE_GUIDES) {
    const score = g.keys.reduce((acc, k) => acc + (norm.includes(k) ? 1 : 0), 0);
    if (score > bestGuideScore) {
      bestGuideScore = score;
      bestGuide = g;
    }
  }

  // 10. Conocimiento técnico MIP (puntaje por coincidencia)
  let bestMip = null;
  let bestMipScore = 0;
  for (const m of MIP_KNOWLEDGE) {
    const score = m.keys.reduce((acc, k) => acc + (norm.includes(k) ? 1 : 0), 0);
    if (score > bestMipScore) {
      bestMipScore = score;
      bestMip = m;
    }
  }

  if (bestMip && bestMipScore >= bestGuideScore && bestMipScore > 0) {
    return {
      text: `**${bestMip.title}**\n\n${bestMip.body.join('\n')}`
    };
  }

  if (bestGuide && bestGuideScore > 0) {
    const stepsTxt = bestGuide.steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n');
    const canNav = !isTech || ['workOrders', 'fieldReport', 'inventory'].includes(bestGuide.route);
    return {
      text: `**${bestGuide.title}**\n\n${stepsTxt}`,
      actions: canNav ? [{ label: bestGuide.routeLabel, type: 'navigate', route: bestGuide.route, variant: 'primary' }] : []
    };
  }

  // 11. Si no coincide con ningún tema del dominio, redirigir amablemente al ámbito MIP / Plaggo MIP
  if (!hasDomain) {
    return {
      text: 'Recuerda que soy el **Asistente de Plaggo MIP** y solo atiendo consultas sobre el **manejo del software** y temas de **Manejo Integrado de Plagas (MIP)**.\n\nPrueba preguntándome por ejemplo:\n• *"¿Cómo marco una factura como pagada?"*\n• *"¿Cómo hago una cotización con precios variables?"*\n• *"¿Qué hacer cuando el pasto se pone amarillo?"*\n• *"Avisar al cliente que el técnico ya está activo"*'
    };
  }

  return {
    text: 'Puedo orientarte mejor si me indicas el módulo o plaga específica (por ejemplo: **Cotizaciones**, **Facturación**, **OT NOM-256**, **Reporte en Campo**, **Certificados**, **Inventario**, **Carpeta Sanitaria**, o una plaga/producto específico).'
  };
}

function renderAssistant() {
  const host = document.getElementById('ai-assistant-root');
  if (!host) return;

  const state = store.getState();
  if (!state.session || window.location.hash.startsWith('#verify=') || window.location.hash.startsWith('#portal=') || window.location.hash.startsWith('#quote=')) {
    host.innerHTML = '';
    return;
  }

  const routeLabel = ROUTE_LABELS[currentContext.activeRoute] || 'Plaggo MIP';
  const isTech = state.role === 'technician';
  const suggestions = QUICK_SUGGESTIONS[currentContext.activeRoute] || QUICK_SUGGESTIONS.dashboard;

  if (messages.length === 0) {
    messages.push({
      role: 'assistant',
      text: `¡Hola **${state.session.name}**! Soy tu **Asistente Plaggo MIP** (${isTech ? 'Modo Técnico' : 'Modo Admin'}).\n\nPregúntame paso a paso cómo usar cualquier pestaña, dudas de **MIP** (plagas, productos, césped, NOM-256) o pídeme preparar una acción como **cotizar** o **avisar a un cliente**.`
    });
  }

  host.innerHTML = isOpen ? `
    <div class="ai-widget open">
      <div class="ai-panel" role="dialog" aria-label="Asistente Plaggo MIP">
        <div class="ai-header">
          <div style="display:flex;align-items:center;gap:9px;min-width:0;">
            <img src="./assets/plaggo-mark.png" alt="Plaggo MIP" class="ai-header-logo">
            <div style="min-width:0;">
              <div class="ai-title">Asistente Plaggo MIP · IA</div>
              <div class="ai-subtitle">IA para Plaggo MIP y Manejo Integral de Plagas</div>
            </div>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" class="ai-icon-btn" id="ai-clear-btn" title="Nueva conversación">${icon('refresh-cw', 14)}</button>
            <button type="button" class="ai-icon-btn" id="ai-close-btn" title="Minimizar">${icon('x', 15)}</button>
          </div>
        </div>

        <div class="ai-messages" id="ai-messages-box">
          ${messages.map((m, idx) => `
            <div class="ai-msg ai-msg-${m.role}">
              <div class="ai-bubble">${formatSimpleMarkdown(m.text)}</div>
              ${Array.isArray(m.sources) && m.sources.length > 0 ? `
                <div class="ai-actions" style="margin-top:2px;">
                  ${m.sources.map((src) => `
                    <a class="btn btn-sm" href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(src.url)}" style="font-size:11px;min-height:26px;padding:2px 8px;">
                      ${icon('globe', 12)} ${escapeHtml(src.title || 'Fuente web')}
                    </a>
                  `).join('')}
                </div>
              ` : ''}
              ${Array.isArray(m.actions) && m.actions.length > 0 ? `
                <div class="ai-actions">
                  ${m.actions.map((act, aIdx) => `
                    <button type="button" class="btn btn-sm ${act.variant === 'whatsapp' ? 'btn-whatsapp' : (act.variant === 'primary' ? 'btn-primary' : '')}" data-ai-msg="${idx}" data-ai-act="${aIdx}">
                      ${escapeHtml(act.label)}
                    </button>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `).join('')}
          ${isThinking ? `<div class="ai-msg ai-msg-assistant"><div class="ai-bubble text-muted">Consultando Plaggo MIP IA...</div></div>` : ''}
        </div>

        <div class="ai-suggestions">
          ${suggestions.map((s) => `<button type="button" class="ai-chip" data-ai-suggest="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}
        </div>

        <form class="ai-input-row" id="ai-chat-form">
          <input type="text" class="input ai-input" id="ai-chat-input" placeholder="Consulta sobre Plaggo MIP o Manejo Integral de Plagas..." autocomplete="off">
          <button type="submit" class="btn btn-sm btn-primary" title="Enviar">${icon('arrow-right', 15)}</button>
        </form>
        <div class="ai-footer-note">IA especializada en Plaggo MIP y Manejo Integral de Plagas · Con búsqueda web</div>
      </div>
    </div>
  ` : '';

  const topbarBtn = document.getElementById('ai-topbar-toggle');
  if (topbarBtn) topbarBtn.classList.toggle('active', isOpen);

  const msgBox = host.querySelector('#ai-messages-box');
  if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
  bindMobileViewportListener();
  syncMobileAssistantViewport();

  host.querySelector('#ai-chat-input')?.addEventListener('focus', () => {
    syncMobileAssistantViewport();
    setTimeout(syncMobileAssistantViewport, 120);
    setTimeout(syncMobileAssistantViewport, 350);
  });

  host.querySelector('#ai-fab-btn')?.addEventListener('click', () => {
    isOpen = !isOpen;
    renderAssistant();
    if (isOpen && window.innerWidth > 680) host.querySelector('#ai-chat-input')?.focus();
  });

  host.querySelector('#ai-close-btn')?.addEventListener('click', () => {
    isOpen = false;
    renderAssistant();
  });

  host.querySelector('#ai-clear-btn')?.addEventListener('click', () => {
    messages = [];
    renderAssistant();
  });

  async function handleSend(rawText) {
    const text = String(rawText || '').trim();
    if (!text || isThinking) return;
    messages.push({ role: 'user', text });

    // 1. Responder al instante (0 ms) acciones rápidas, saludos, bloqueos obvios y guías del software
    const norm = normalize(text);
    const isGreeting = /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)\b/.test(norm) && norm.length < 35;
    const isObviousOffTopic = OFF_TOPIC_HINTS.some((k) => norm.includes(k)) && !DOMAIN_HINTS.some((k) => norm.includes(k));
    const isGuideQuestion = SOFTWARE_GUIDES.some((g) => g.keys.reduce((acc, k) => acc + (norm.includes(k) ? 1 : 0), 0) >= 1) && (norm.includes('como ') || norm.includes('donde ') || norm.includes('paso') || norm.includes('software') || norm.includes('pestana'));
    const isActionOrLiveQuery =
      ((norm.includes('avis') || norm.includes('mensaje') || norm.includes('whatsapp') || norm.includes('notific')) && (norm.includes('activo') || norm.includes('camino') || norm.includes('lleg') || norm.includes('tecnico')))
      || ((norm.includes('crea') || norm.includes('llena') || norm.includes('haz') || norm.includes('borrador') || norm.includes('nueva')) && norm.includes('cotiz'))
      || ((norm.includes('cuantas') || norm.includes('cuanto') || norm.includes('pendiente') || norm.includes('vencid') || norm.includes('resumen')) && (norm.includes('factur') || norm.includes('cobr') || norm.includes('pag')))
      || ((norm.includes('stock') || norm.includes('bajo') || norm.includes('falta') || norm.includes('quedan')) && (norm.includes('inventari') || norm.includes('producto') || norm.includes('stock')))
      || ((norm.includes('hoy') || norm.includes('agenda') || norm.includes('programad')) && (norm.includes('servicio') || norm.includes('orden') || norm.includes('ot') || norm.includes('tengo')));

    if (isGreeting || isObviousOffTopic || isGuideQuestion || isActionOrLiveQuery || store.isOffline()) {
      const reply = generateAssistantReply(text);
      messages.push({ role: 'assistant', text: reply.text, actions: reply.actions || [] });
      renderAssistant();
      if (window.innerWidth > 680) host.querySelector('#ai-chat-input')?.focus();
      return;
    }

    // 2. Preguntas abiertas de MIP: consultar Gemini (con límite de 12s para nunca quedarse colgado)
    isThinking = true;
    renderAssistant();
    const tenant = store.getActiveTenant();
    const region = store.getRegion();
    const pendingInv = tenant.invoices.filter((i) => i.status !== 'Cobrado' && i.status !== 'Pagado').length;
    const openWOs = tenant.workOrders.filter((w) => w.status !== 'Completada' && w.status !== 'Cancelada').length;
    const aiCall = invokePlaggoAi({
      message: text,
      history: messages.slice(0, -1).slice(-4).map((m) => ({ role: m.role, text: m.text })),
      techSessionToken: store.getState().session?.techSessionToken || '',
      context: {
        role: store.getState().role,
        routeLabel: ROUTE_LABELS[currentContext.activeRoute] || 'Resumen y Agenda',
        companyName: tenant.company.name,
        regionName: region.name,
        stats: `${tenant.clients.length} clientes, ${openWOs} OTs activas, ${pendingInv} facturas pendientes`,
        inventorySample: tenant.inventory.slice(0, 6).map((i) => `${i.name} (${i.registryCode || 'sin RSCO'}, ${i.stock} ${i.unit})`).join('; ')
      }
    });
    const timeoutCall = new Promise((resolve) => setTimeout(() => resolve({ error: 'timeout' }), 18000));
    const aiRes = await Promise.race([aiCall, timeoutCall]);
    isThinking = false;

    if (aiRes.text) {
      messages.push({ role: 'assistant', text: aiRes.text, sources: aiRes.sources || [], actions: [] });
    } else {
      // Fallback automático al motor local si la Edge Function aún no está desplegada
      const fallback = generateAssistantReply(text);
      messages.push({ role: 'assistant', text: fallback.text, actions: fallback.actions || [] });
    }
    renderAssistant();
    if (window.innerWidth > 680) host.querySelector('#ai-chat-input')?.focus();
  }

  host.querySelector('#ai-chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = host.querySelector('#ai-chat-input');
    handleSend(inp?.value || '');
  });

  host.querySelectorAll('[data-ai-suggest]').forEach((chip) => {
    chip.addEventListener('click', () => handleSend(chip.dataset.aiSuggest));
  });

  host.querySelectorAll('[data-ai-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = messages[Number(btn.dataset.aiMsg)];
      const act = m?.actions?.[Number(btn.dataset.aiAct)];
      if (!act) return;
      if (act.type === 'navigate' && currentContext.navigate) {
        currentContext.navigate(act.route, act.params || {});
      } else if (act.type === 'openUrl' && act.url) {
        window.open(act.url, '_blank', 'noopener');
      }
    });
  });
}

let welcomeBubbleEl = null;
let welcomeShowTimer = null;
let welcomeHideTimer = null;
const AI_GREET_KEY = 'plaggo_ai_greeted_v1';

function dismissAiWelcomeBubble(immediate = false) {
  clearTimeout(welcomeShowTimer);
  clearTimeout(welcomeHideTimer);
  welcomeShowTimer = null;
  welcomeHideTimer = null;
  if (!welcomeBubbleEl) return;
  const el = welcomeBubbleEl;
  welcomeBubbleEl = null;
  if (immediate) {
    el.remove();
    return;
  }
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 220);
}

function positionWelcomeBubble(bubbleEl) {
  const anchor = document.getElementById('ai-topbar-toggle');
  const arrow = bubbleEl.querySelector('.ai-welcome-arrow');
  const margin = 12;
  const bw = bubbleEl.offsetWidth || 310;

  if (anchor) {
    const r = anchor.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      const center = r.left + r.width / 2;
      let left = center - bw / 2;
      left = Math.max(margin, Math.min(window.innerWidth - bw - margin, left));
      const top = Math.max(52, r.bottom + 12);
      bubbleEl.style.left = `${Math.round(left)}px`;
      bubbleEl.style.top = `${Math.round(top)}px`;
      bubbleEl.style.right = 'auto';
      if (arrow) {
        const arrowX = Math.max(18, Math.min(bw - 24, center - left - 6));
        arrow.style.left = `${Math.round(arrowX)}px`;
        arrow.style.display = 'block';
      }
      return;
    }
  }

  // Fallback (por ejemplo vista móvil de técnico sin botón en topbar)
  bubbleEl.style.left = 'auto';
  bubbleEl.style.right = '14px';
  bubbleEl.style.top = '66px';
  if (arrow) arrow.style.display = 'none';
}

function maybeShowAiWelcomeBubble() {
  const state = store.getState();
  const session = state.session;
  if (!session) {
    dismissAiWelcomeBubble(true);
    return;
  }

  const sessionKey = `${session.userId || session.email || session.name || 'user'}:${state.role || 'admin'}`;
  try {
    if (sessionStorage.getItem(AI_GREET_KEY) === sessionKey) return;
    sessionStorage.setItem(AI_GREET_KEY, sessionKey);
  } catch (_) {}

  dismissAiWelcomeBubble(true);

  welcomeShowTimer = setTimeout(() => {
    if (!store.getState().session || isOpen) return;

    const bubble = document.createElement('div');
    bubble.className = 'ai-welcome-bubble';
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-live', 'polite');
    bubble.innerHTML = `
      <span class="ai-welcome-arrow" aria-hidden="true"></span>
      <div class="ai-welcome-head">
        <div class="ai-welcome-brand">
          <img src="./assets/plaggo-mark.png" alt="" class="ai-welcome-logo">
          <span>Asistente MIP · IA</span>
        </div>
        <button type="button" class="ai-welcome-close" aria-label="Cerrar saludo">${icon('x', 13)}</button>
      </div>
      <p class="ai-welcome-text">Hola, soy tu Asistente MIP · IA. Resuelvo dudas de operación en Plaggo, protocolos MIP y cumplimiento NOM-256.</p>
      <div class="ai-welcome-foot">Haz clic aquí para consultarme →</div>
    `;

    document.body.appendChild(bubble);
    welcomeBubbleEl = bubble;
    positionWelcomeBubble(bubble);
    playNotificationTone('ai');

    const scheduleAutoHide = () => {
      clearTimeout(welcomeHideTimer);
      welcomeHideTimer = setTimeout(() => dismissAiWelcomeBubble(false), 8500);
    };

    bubble.addEventListener('mouseenter', () => clearTimeout(welcomeHideTimer));
    bubble.addEventListener('mouseleave', scheduleAutoHide);

    bubble.querySelector('.ai-welcome-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissAiWelcomeBubble(false);
    });

    bubble.addEventListener('click', () => {
      dismissAiWelcomeBubble(true);
      if (!isOpen) toggleAiAssistant();
    });

    scheduleAutoHide();
  }, 550);
}

export function toggleAiAssistant() {
  dismissAiWelcomeBubble(true);
  isOpen = !isOpen;
  renderAssistant();
  if (isOpen && window.innerWidth > 680) {
    document.getElementById('ai-chat-input')?.focus();
  }
}

export function syncAiAssistant({ activeRoute = 'dashboard', navigate = () => {} } = {}) {
  currentContext = { activeRoute, navigate };
  renderAssistant();
  maybeShowAiWelcomeBubble();
}
