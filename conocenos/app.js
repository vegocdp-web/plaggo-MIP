(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasFinePointer = window.matchMedia('(pointer: fine)').matches;

  /* ==================== 1. NAVBAR & MENÚ MÓVIL ==================== */
  const navbar = document.getElementById('navbar');
  const navToggle = document.getElementById('navToggle');
  const mobileMenu = document.getElementById('mobileMenu');

  function syncNavbar() {
    if (!navbar) return;
    navbar.classList.toggle('is-scrolled', window.scrollY > 36);
  }
  syncNavbar();
  window.addEventListener('scroll', syncNavbar, { passive: true });

  function setMobileMenu(open) {
    if (!navToggle || !mobileMenu) return;
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    mobileMenu.hidden = !open;
  }

  if (navToggle && mobileMenu) {
    navToggle.addEventListener('click', () => {
      const isOpen = navToggle.getAttribute('aria-expanded') === 'true';
      setMobileMenu(!isOpen);
    });
    mobileMenu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setMobileMenu(false));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setMobileMenu(false);
    });
  }

  /* ==================== 2. TABS DE LA DEMO ==================== */
  const demoTabs = Array.from(document.querySelectorAll('[data-demo-tab]'));
  const demoPanels = {
    croquis: document.getElementById('panel-croquis'),
    qr: document.getElementById('panel-qr'),
    firma: document.getElementById('panel-firma')
  };

  demoTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.demoTab;
      demoTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      Object.entries(demoPanels).forEach(([key, panel]) => {
        if (!panel) return;
        panel.hidden = key !== target;
        panel.classList.toggle('is-active', key === target);
      });
      if (target === 'firma') {
        resizeSigCanvas();
      }
      if (window.gsap && !prefersReducedMotion && demoPanels[target]) {
        window.gsap.fromTo(
          demoPanels[target],
          { opacity: 0.4, y: 10 },
          { opacity: 1, y: 0, duration: 0.34, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    });
  });

  /* ==================== 3. DEMO 1: CROQUIS INTERACTIVO ==================== */
  const STATIONS = {
    'E-01': {
      code: 'E-01',
      type: 'Estación cebadera perimetral',
      zone: 'Recepción y andén',
      product: 'Bromadiolona 0.005% · RSCO-URB-0412',
      date: 'Hoy · 09:42 h',
      status: 'ok',
      notes: {
        ok: 'Cebos íntegros, estación limpia, código QR legible.',
        warn: 'Consumo aproximado del 25%. Se repone bloque y se programa monitoreo.',
        alert: 'Roedura intensa o estación desplazada. Se refuerza exclusión y reposición.'
      }
    },
    'E-02': {
      code: 'E-02',
      type: 'Estación cebadera de acceso',
      zone: 'Línea de empaque (exterior)',
      product: 'Brodifacoum 0.005% · RSCO-URB-0881',
      date: 'Hoy · 09:55 h',
      status: 'warn',
      notes: {
        ok: 'Sin consumo ni excretas. Sello de seguridad intacto.',
        warn: 'Consumo leve (15%). Bloque reemplazado y área verificada.',
        alert: 'Actividad reciente confirmada. Notificar al supervisor de planta.'
      }
    },
    'UV-01': {
      code: 'UV-01',
      type: 'Lámpara de luz UV con goma',
      zone: 'Línea de empaque',
      product: 'Lámina engomada 42×25 · UV-A 365 nm',
      date: 'Hoy · 10:12 h',
      status: 'ok',
      notes: {
        ok: 'Conteo dentro de umbral: 2 moscas domésticas. Tubos operando al 92%.',
        warn: 'Incremento moderado (14 voladores). Revisar cortina hawaiana de andén.',
        alert: 'Umbral rebasado (>25 insectos). Se sustituye lámina y se abre hallazgo.'
      }
    },
    'C-01': {
      code: 'C-01',
      type: 'Trampa mecánica de captura',
      zone: 'Cuarto frío (antecámara)',
      product: 'Captura viva múltiple · Sin veneno',
      date: 'Hoy · 10:28 h',
      status: 'ok',
      notes: {
        ok: 'Dispositivo limpio y armado. Cero capturas.',
        warn: 'Polvo o humedad en lámina interna. Se realiza limpieza y reemplazo.',
        alert: 'Captura registrada. Se retira, sanitiza y reporta en carpeta de auditoría.'
      }
    },
    'E-03': {
      code: 'E-03',
      type: 'Estación cebadera almacén',
      zone: 'Almacén de materia prima',
      product: 'Bromadiolona 0.005% · RSCO-URB-0412',
      date: 'Hoy · 10:44 h',
      status: 'alert',
      notes: {
        ok: 'Cebo intacto, estiba separada 45 cm del muro.',
        warn: 'Consumo parcial en bloque parafínico. Reforzar inspección semanal.',
        alert: 'Bloque consumido al 80% y hallazgo de empaque roído. Acción correctiva abierta.'
      }
    },
    'T-01': {
      code: 'T-01',
      type: 'Trampa engomada de monitoreo',
      zone: 'Oficinas / acceso personal',
      product: 'Trampa adhesiva sin tóxico · T-100',
      date: 'Hoy · 11:01 h',
      status: 'ok',
      notes: {
        ok: 'Sin hallazgos de rastreros. Adhesivo en buen estado.',
        warn: 'Presencia aislada de hormigas. Aplicación puntual de gel en zoclo.',
        alert: 'Múltiples capturas de cucaracha alemana. Programar nebulización y gel.'
      }
    }
  };

  const STATUS_LABELS = {
    ok: 'Sin actividad',
    warn: 'Consumo bajo',
    alert: 'Revisión'
  };

  let selectedStationId = 'E-01';
  const stationPins = Array.from(document.querySelectorAll('[data-station]'));
  const statusButtons = Array.from(document.querySelectorAll('[data-set-status]'));

  const elStCode = document.getElementById('stCode');
  const elStType = document.getElementById('stType');
  const elStBadge = document.getElementById('stBadge');
  const elStZone = document.getElementById('stZone');
  const elStProduct = document.getElementById('stProduct');
  const elStDate = document.getElementById('stDate');
  const elStNote = document.getElementById('stNote');
  const elKpiOk = document.getElementById('kpiOk');
  const elKpiWarn = document.getElementById('kpiWarn');
  const elKpiAlert = document.getElementById('kpiAlert');

  function renderStations() {
    let ok = 0;
    let warn = 0;
    let alert = 0;

    stationPins.forEach((pin) => {
      const id = pin.dataset.station;
      const st = STATIONS[id];
      if (!st) return;
      pin.classList.remove('status-ok', 'status-warn', 'status-alert', 'is-selected');
      pin.classList.add(`status-${st.status}`);
      if (id === selectedStationId) pin.classList.add('is-selected');
      pin.setAttribute('aria-label', `Estación ${id}: ${STATUS_LABELS[st.status]}`);
      if (st.status === 'ok') ok += 1;
      else if (st.status === 'warn') warn += 1;
      else alert += 1;
    });

    if (elKpiOk) elKpiOk.textContent = String(ok);
    if (elKpiWarn) elKpiWarn.textContent = String(warn);
    if (elKpiAlert) elKpiAlert.textContent = String(alert);

    const active = STATIONS[selectedStationId];
    if (!active) return;

    if (elStCode) elStCode.textContent = active.code;
    if (elStType) elStType.textContent = active.type;
    if (elStZone) elStZone.textContent = active.zone;
    if (elStProduct) elStProduct.textContent = active.product;
    if (elStDate) elStDate.textContent = active.date;
    if (elStNote) elStNote.textContent = active.notes[active.status];
    if (elStBadge) {
      elStBadge.className = `st-badge ${active.status}`;
      elStBadge.textContent = STATUS_LABELS[active.status];
    }

    statusButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.setStatus === active.status);
    });
  }

  stationPins.forEach((pin) => {
    pin.addEventListener('click', () => {
      selectedStationId = pin.dataset.station;
      renderStations();
    });
  });

  statusButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStatus = btn.dataset.setStatus;
      if (!STATIONS[selectedStationId] || !STATUS_LABELS[nextStatus]) return;
      STATIONS[selectedStationId].status = nextStatus;
      STATIONS[selectedStationId].date = 'Actualizado ahora mismo';
      renderStations();
    });
  });

  renderStations();

  /* ==================== 4. DEMO 2: QR VECTORIAL + ESCANEO ==================== */
  function renderDemoQR() {
    const svg = document.getElementById('demoQrSvg');
    if (!svg) return;
    const size = 21;
    const ns = 'http://www.w3.org/2000/svg';
    svg.innerHTML = '';

    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', String(size));
    bg.setAttribute('height', String(size));
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    const grid = Array.from({ length: size }, () => Array(size).fill(false));
    const reserved = Array.from({ length: size }, () => Array(size).fill(false));

    function drawFinder(ox, oy) {
      for (let y = -1; y <= 7; y += 1) {
        for (let x = -1; x <= 7; x += 1) {
          const px = ox + x;
          const py = oy + y;
          if (px < 0 || py < 0 || px >= size || py >= size) continue;
          reserved[py][px] = true;
          const inOuter = x >= 0 && x <= 6 && y >= 0 && y <= 6;
          const onBorder = x === 0 || x === 6 || y === 0 || y === 6;
          const inCenter = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          grid[py][px] = inOuter && (onBorder || inCenter);
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(size - 7, 0);
    drawFinder(0, size - 7);

    // Patrones de sincronización
    for (let i = 8; i < size - 8; i += 1) {
      reserved[6][i] = true;
      grid[6][i] = i % 2 === 0;
      reserved[i][6] = true;
      grid[i][6] = i % 2 === 0;
    }

    // Módulos deterministas con aspecto QR real
    let seed = 4182026;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (reserved[y][x]) continue;
        seed = (seed * 1664525 + 1013904223) >>> 0;
        grid[y][x] = (seed & 0xff) > 120;
      }
    }

    let d = '';
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (grid[y][x]) d += `M${x},${y}h1v1h-1z`;
      }
    }
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', '#0f172a');
    svg.appendChild(path);
  }
  renderDemoQR();

  const simulateScanBtn = document.getElementById('simulateScanBtn');
  const qrCard = document.getElementById('qrCard');
  const qrStatusBanner = document.getElementById('qrStatusBanner');
  const qrStatusTitle = document.getElementById('qrStatusTitle');
  const qrStatusSub = document.getElementById('qrStatusSub');
  let scanTimer = null;

  if (simulateScanBtn && qrCard) {
    simulateScanBtn.addEventListener('click', () => {
      if (scanTimer) clearTimeout(scanTimer);
      qrCard.classList.remove('is-scanning');
      qrStatusBanner?.classList.remove('is-flash');
      void qrCard.offsetWidth; // Reinicia animación CSS
      qrCard.classList.add('is-scanning');
      if (qrStatusTitle) qrStatusTitle.textContent = 'Verificando folio CERT-MX-2026-0418…';
      if (qrStatusSub) qrStatusSub.textContent = 'Consultando registro sanitario cifrado';

      scanTimer = setTimeout(() => {
        qrCard.classList.remove('is-scanning');
        qrStatusBanner?.classList.add('is-flash');
        if (qrStatusTitle) qrStatusTitle.textContent = 'Certificado auténtico y vigente ✓';
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        if (qrStatusSub) qrStatusSub.textContent = `Validado a las ${hh}:${mm} h · Sin alteraciones`;
      }, 1150);
    });
  }

  /* ==================== 5. DEMO 3: FIRMA DIGITAL ==================== */
  const sigCanvas = document.getElementById('demoSignatureCanvas');
  const sigBox = sigCanvas?.closest('.sig-canvas-box');
  const clearSigBtn = document.getElementById('clearSigBtn');
  const applySigBtn = document.getElementById('applySigBtn');
  const sigRenderedImg = document.getElementById('sigRenderedImg');
  const sigEmptyTxt = document.getElementById('sigEmptyTxt');
  const sigRoleLabel = document.getElementById('sigRoleLabel');
  const certSeal = document.getElementById('certSeal');
  const roleBtns = Array.from(document.querySelectorAll('[data-signer]'));

  let sigCtx = null;
  let drawing = false;
  let hasInk = false;
  let lastPt = null;

  function resizeSigCanvas() {
    if (!sigCanvas) return;
    const rect = sigCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const snapshot = hasInk ? sigCanvas.toDataURL('image/png') : null;
    sigCanvas.width = Math.round(rect.width * dpr);
    sigCanvas.height = Math.round(rect.height * dpr);
    sigCtx = sigCanvas.getContext('2d');
    sigCtx.scale(dpr, dpr);
    sigCtx.lineWidth = 2.6;
    sigCtx.lineCap = 'round';
    sigCtx.lineJoin = 'round';
    sigCtx.strokeStyle = '#0f172a';
    if (snapshot) {
      const img = new Image();
      img.onload = () => sigCtx.drawImage(img, 0, 0, rect.width, rect.height);
      img.src = snapshot;
    }
  }

  function getPoint(e) {
    const rect = sigCanvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  if (sigCanvas) {
    resizeSigCanvas();
    window.addEventListener('resize', () => {
      if (!demoPanels.firma?.hidden) resizeSigCanvas();
    });

    sigCanvas.addEventListener('pointerdown', (e) => {
      if (!sigCtx) resizeSigCanvas();
      drawing = true;
      lastPt = getPoint(e);
      sigCanvas.setPointerCapture(e.pointerId);
    });

    sigCanvas.addEventListener('pointermove', (e) => {
      if (!drawing || !sigCtx) return;
      const pt = getPoint(e);
      sigCtx.beginPath();
      sigCtx.moveTo(lastPt.x, lastPt.y);
      sigCtx.lineTo(pt.x, pt.y);
      sigCtx.stroke();
      lastPt = pt;
      if (!hasInk) {
        hasInk = true;
        sigBox?.classList.add('has-ink');
      }
    });

    const endDraw = () => {
      drawing = false;
      lastPt = null;
    };
    sigCanvas.addEventListener('pointerup', endDraw);
    sigCanvas.addEventListener('pointercancel', endDraw);
  }

  clearSigBtn?.addEventListener('click', () => {
    if (!sigCanvas || !sigCtx) return;
    const rect = sigCanvas.getBoundingClientRect();
    sigCtx.clearRect(0, 0, rect.width, rect.height);
    hasInk = false;
    sigBox?.classList.remove('has-ink');
    if (sigRenderedImg) {
      sigRenderedImg.hidden = true;
      sigRenderedImg.removeAttribute('src');
    }
    if (sigEmptyTxt) sigEmptyTxt.hidden = false;
    if (certSeal) {
      certSeal.textContent = 'BORRADOR';
      certSeal.classList.remove('is-signed');
    }
  });

  applySigBtn?.addEventListener('click', () => {
    if (!sigCanvas || !hasInk) {
      sigBox?.classList.add('is-shake');
      if (sigEmptyTxt) sigEmptyTxt.textContent = 'Dibuja tu firma primero →';
      setTimeout(() => sigBox?.classList.remove('is-shake'), 350);
      return;
    }
    const url = sigCanvas.toDataURL('image/png');
    if (sigRenderedImg) {
      sigRenderedImg.src = url;
      sigRenderedImg.hidden = false;
    }
    if (sigEmptyTxt) sigEmptyTxt.hidden = true;
    if (certSeal) {
      certSeal.textContent = 'FIRMADO ✓';
      certSeal.classList.add('is-signed');
    }
  });

  roleBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      roleBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
      if (sigRoleLabel) sigRoleLabel.textContent = btn.dataset.signer;
    });
  });

  /* ==================== 6. SELECTOR DE PAÍS LATAM ==================== */
  const COUNTRIES = [
    {
      code: 'MX',
      name: 'México',
      region: 'Norteamérica y Caribe',
      authority: 'COFEPRIS',
      registry: 'Registro RSCO',
      taxId: 'RFC',
      tax: 'MXN · IVA 16%',
      standards: ['NOM-256-SSA1-2012', 'Distintivo H'],
      legend: 'Servicio ejecutado conforme a la Norma Oficial Mexicana NOM-256-SSA1-2012 y disposiciones sanitarias vigentes de COFEPRIS.'
    },
    {
      code: 'CO',
      name: 'Colombia',
      region: 'Sudamérica',
      authority: 'Secretaría de Salud',
      registry: 'Reg. Sanitario INVIMA / MinSalud',
      taxId: 'NIT',
      tax: 'COP · IVA 19%',
      standards: ['Concepto Sanitario', 'BPM Alimentos'],
      legend: 'Certificado de Manejo Integrado de Plagas expedido bajo lineamientos sanitarios vigentes de la Secretaría de Salud y BPM.'
    },
    {
      code: 'PE',
      name: 'Perú',
      region: 'Sudamérica',
      authority: 'DIGESA',
      registry: 'Reg. Sanitario DIGESA',
      taxId: 'RUC',
      tax: 'PEN · IGV 18%',
      standards: ['R.M. 449-2001-SA', 'Principios HACCP'],
      legend: 'Certificado de saneamiento ambiental y control de plagas emitido conforme a las normas vigentes de DIGESA.'
    },
    {
      code: 'CL',
      name: 'Chile',
      region: 'Sudamérica',
      authority: 'SEREMI de Salud',
      registry: 'Reg. Sanitario ISP',
      taxId: 'RUT',
      tax: 'CLP · IVA 19%',
      standards: ['D.S. 157/2005', 'RSA Alimentos'],
      legend: 'Servicio ejecutado conforme al Reglamento de Pesticidas de Uso Sanitario y Doméstico (D.S. 157) y SEREMI de Salud.'
    },
    {
      code: 'AR',
      name: 'Argentina',
      region: 'Sudamérica',
      authority: 'Min. de Salud',
      registry: 'Reg. ANMAT / SENASA',
      taxId: 'CUIT',
      tax: 'ARS · IVA 21%',
      standards: ['Código Alimentario Arg.', 'BPM / POES'],
      legend: 'Certificado de control de plagas urbanas expedido conforme a habilitación sanitaria vigente y productos registrados.'
    },
    {
      code: 'CR',
      name: 'Costa Rica',
      region: 'Centroamérica',
      authority: 'Ministerio de Salud CR',
      registry: 'Reg. Sanitario Min. Salud',
      taxId: 'Cédula Jurídica',
      tax: 'CRC · IVA 13%',
      standards: ['Reglamento Sanitario CR', 'RTCA Alimentos'],
      legend: 'Certificado oficial de control de plagas emitido bajo autorización sanitaria vigente del Ministerio de Salud de Costa Rica.'
    },
    {
      code: 'EC',
      name: 'Ecuador',
      region: 'Sudamérica',
      authority: 'ARCSA',
      registry: 'Notificación Sanitaria ARCSA',
      taxId: 'RUC',
      tax: 'USD · IVA 15%',
      standards: ['Normativa ARCSA', 'BPM Inocuidad'],
      legend: 'Servicio de Manejo Integrado de Plagas conforme a los requisitos sanitarios de ARCSA vigentes en Ecuador.'
    },
    {
      code: 'GT',
      name: 'Guatemala',
      region: 'Centroamérica',
      authority: 'MSPAS',
      registry: 'Reg. Sanitario MSPAS',
      taxId: 'NIT',
      tax: 'GTQ · IVA 12%',
      standards: ['Reglamento Sanitario MSPAS', 'RTCA Alimentos'],
      legend: 'Certificado oficial emitido conforme a las normas sanitarias del Ministerio de Salud Pública y Asistencia Social (MSPAS).'
    },
    {
      code: 'DO',
      name: 'Rep. Dominicana',
      region: 'Norteamérica y Caribe',
      authority: 'Min. de Salud Pública (MSP)',
      registry: 'Reg. Sanitario MSP',
      taxId: 'RNC',
      tax: 'DOP · ITBIS 18%',
      standards: ['Reglamento Sanitario MSP', 'NORDOM Inocuidad'],
      legend: 'Certificado oficial de Manejo Integrado de Plagas emitido conforme al Ministerio de Salud Pública de República Dominicana.'
    },
    {
      code: 'PA',
      name: 'Panamá',
      region: 'Centroamérica',
      authority: 'MINSA Panamá',
      registry: 'Reg. Sanitario MINSA',
      taxId: 'RUC',
      tax: 'USD · ITBMS 7%',
      standards: ['Normativa MINSA', 'AUPSA / Inocuidad'],
      legend: 'Certificado oficial de control de plagas expedido bajo licencia sanitaria vigente del Ministerio de Salud de Panamá.'
    }
  ];

  const countryPills = document.getElementById('countryPills');
  const regCard = document.getElementById('regCard');
  const elRegRegion = document.getElementById('regRegion');
  const elRegCountry = document.getElementById('regCountry');
  const elRegCode = document.getElementById('regCode');
  const elRegAuthority = document.getElementById('regAuthority');
  const elRegRegistry = document.getElementById('regRegistry');
  const elRegTaxId = document.getElementById('regTaxId');
  const elRegTax = document.getElementById('regTax');
  const elRegStandards = document.getElementById('regStandards');
  const elRegLegend = document.getElementById('regLegend');

  function selectCountry(code) {
    const c = COUNTRIES.find((item) => item.code === code) || COUNTRIES[0];
    countryPills?.querySelectorAll('.c-pill').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.country === c.code);
    });
    if (regCard) {
      regCard.classList.add('is-updating');
      setTimeout(() => regCard.classList.remove('is-updating'), 220);
    }
    if (elRegRegion) elRegRegion.textContent = c.region;
    if (elRegCountry) elRegCountry.textContent = c.name;
    if (elRegCode) elRegCode.textContent = c.code;
    if (elRegAuthority) elRegAuthority.textContent = c.authority;
    if (elRegRegistry) elRegRegistry.textContent = c.registry;
    if (elRegTaxId) elRegTaxId.textContent = c.taxId;
    if (elRegTax) elRegTax.textContent = c.tax;
    if (elRegLegend) elRegLegend.textContent = c.legend;
    if (elRegStandards) {
      elRegStandards.innerHTML = '';
      c.standards.forEach((std) => {
        const span = document.createElement('span');
        span.textContent = std;
        elRegStandards.appendChild(span);
      });
    }
  }

  if (countryPills) {
    COUNTRIES.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `c-pill${c.code === 'MX' ? ' is-active' : ''}`;
      btn.dataset.country = c.code;
      btn.textContent = c.name;
      btn.addEventListener('click', () => selectCountry(c.code));
      countryPills.appendChild(btn);
    });
    const more = document.createElement('span');
    more.className = 'c-more';
    more.textContent = '+ 9 países más';
    countryPills.appendChild(more);
  }

  /* ==================== 7. ACORDEÓN FAQ ==================== */
  const faqItems = Array.from(document.querySelectorAll('.faq-item'));
  faqItems.forEach((item) => {
    const qBtn = item.querySelector('.faq-q');
    if (!qBtn) return;
    qBtn.addEventListener('click', () => {
      const willOpen = !item.classList.contains('is-open');
      faqItems.forEach((other) => {
        other.classList.remove('is-open');
        other.querySelector('.faq-q')?.setAttribute('aria-expanded', 'false');
      });
      if (willOpen) {
        item.classList.add('is-open');
        qBtn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  /* ==================== 9. INTRO ANIMADA ESTILO REVELACIÓN + GSAP ==================== */
  const introSplash = document.getElementById('introSplash');
  const introLockup = document.getElementById('introLockup');
  const introMarkWrap = document.getElementById('introMarkWrap');
  const introWordMask = document.getElementById('introWordMask');
  const introSkip = document.getElementById('introSkip');

  let heroStarted = false;
  let introFinished = false;
  const introTimers = [];

  function clearIntroTimers() {
    while (introTimers.length) clearTimeout(introTimers.pop());
  }

  function startHeroEntrance() {
    if (heroStarted) return;
    heroStarted = true;
    if (prefersReducedMotion || !window.gsap) return;

    const { gsap } = window;

    gsap.from('[data-hero]', {
      y: 24,
      opacity: 0,
      duration: 0.72,
      stagger: 0.08,
      ease: 'power3.out',
      clearProps: 'transform,opacity'
    });

    gsap.from('[data-hero-stage]', {
      y: 32,
      opacity: 0,
      scale: 0.965,
      duration: 0.86,
      delay: 0.12,
      ease: 'power3.out',
      clearProps: 'transform,opacity'
    });

    const sparkPath = document.querySelector('.spark-line');
    if (sparkPath && typeof sparkPath.getTotalLength === 'function') {
      const len = sparkPath.getTotalLength();
      gsap.set(sparkPath, { strokeDasharray: len, strokeDashoffset: len });
      gsap.to(sparkPath, {
        strokeDashoffset: 0,
        duration: 1.45,
        delay: 0.35,
        ease: 'power2.out'
      });
    }
  }

  function finishIntro(immediate = false) {
    if (introFinished) return;
    introFinished = true;
    clearIntroTimers();
    document.body.classList.remove('is-intro-active');

    if (!introSplash) {
      startHeroEntrance();
      return;
    }

    if (immediate) {
      introSplash.classList.add('is-done');
      startHeroEntrance();
      return;
    }

    introSplash.classList.add('is-exiting');
    startHeroEntrance();
    setTimeout(() => {
      introSplash.classList.add('is-done');
    }, 620);
  }

  function playIntro() {
    if (!introSplash) {
      startHeroEntrance();
      return;
    }

    document.body.classList.add('is-intro-active');

    const measureAndRun = () => {
      if (introFinished) return;
      if (introLockup && introMarkWrap && introWordMask) {
        const wordW = introWordMask.getBoundingClientRect().width;
        const gap = parseFloat(getComputedStyle(introLockup).columnGap) || 20;
        const shiftPx = (wordW + gap) / 2;
        introMarkWrap.style.setProperty('--intro-shift', `${shiftPx.toFixed(2)}px`);
      }

      // Fase 1: Halo sutil + entrada elástica del isotipo Plaggo en el centro
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (introFinished) return;
          introSplash.classList.add('is-aura-in', 'is-mark-in');
        });
      });

      // Fase 2: El aura se disuelve a blanco limpio, el isotipo se desliza a la izquierda
      //         y la palabra "Plaggo" se revela fluidamente hacia la derecha
      introTimers.push(setTimeout(() => {
        if (introFinished) return;
        introSplash.classList.add('is-revealed');
      }, 950));

      // Fase 3: Pausa del lockup limpio (~1s) + transición suave hacia la landing
      introTimers.push(setTimeout(() => {
        finishIntro(false);
      }, 2900));
    };

    const fontReady = document.fonts?.ready
      ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 180))])
      : Promise.resolve();

    fontReady.then(measureAndRun);
  }

  introSkip?.addEventListener('click', () => finishIntro(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !introFinished) finishIntro(false);
  });

  // Inicializa ScrollTrigger antes o junto a la intro
  if (!prefersReducedMotion && window.gsap) {
    const { gsap } = window;
    if (window.ScrollTrigger) {
      gsap.registerPlugin(window.ScrollTrigger);
    }

    // Flotación suave en tarjetas satélite del Hero
    gsap.utils.toArray('[data-float]').forEach((card, i) => {
      gsap.to(card, {
        y: i % 2 === 0 ? -9 : 9,
        duration: 3 + i * 0.6,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut'
      });
    });
  }

  playIntro();

  if (prefersReducedMotion || !window.gsap) return;
  const { gsap } = window;

  // Scroll-linked reveals y contadores
  if (window.ScrollTrigger) {
    gsap.utils.toArray('[data-reveal]').forEach((el) => {
      gsap.from(el, {
        y: 28,
        opacity: 0,
        duration: 0.72,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: el,
          start: 'top 86%',
          once: true
        }
      });
    });

    // Bento stagger
    const bentoCards = gsap.utils.toArray('[data-bento]');
    if (bentoCards.length) {
      gsap.from(bentoCards, {
        y: 26,
        opacity: 0,
        duration: 0.62,
        stagger: 0.06,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '.bento-grid',
          start: 'top 82%',
          once: true
        }
      });
    }

    // Línea de progreso en "Cómo funciona"
    const lineFill = document.getElementById('stepsLineFill');
    if (lineFill) {
      gsap.fromTo(
        lineFill,
        { scaleX: 0 },
        {
          scaleX: 1,
          ease: 'none',
          scrollTrigger: {
            trigger: '.steps-grid',
            start: 'top 80%',
            end: 'bottom 65%',
            scrub: 0.4
          }
        }
      );
    }

    // Contadores numéricos
    gsap.utils.toArray('[data-counter]').forEach((node) => {
      const target = Number(node.dataset.counter);
      if (!Number.isFinite(target)) return;
      const counterObj = { val: 0 };
      gsap.to(counterObj, {
        val: target,
        duration: 1.35,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: node,
          start: 'top 90%',
          once: true
        },
        onUpdate: () => {
          node.textContent = String(Math.round(counterObj.val));
        }
      });
    });
  }

  // Efecto magnético sutil en CTAs principales (solo escritorio / ratón)
  if (hasFinePointer) {
    document.querySelectorAll('.magnetic').forEach((btn) => {
      btn.addEventListener('pointermove', (e) => {
        const rect = btn.getBoundingClientRect();
        const x = (e.clientX - (rect.left + rect.width / 2)) * 0.14;
        const y = (e.clientY - (rect.top + rect.height / 2)) * 0.18;
        gsap.to(btn, { x, y, duration: 0.25, ease: 'power2.out' });
      });
      btn.addEventListener('pointerleave', () => {
        gsap.to(btn, { x: 0, y: 0, duration: 0.4, ease: 'elastic.out(1, 0.5)' });
      });
    });
  }
})();
