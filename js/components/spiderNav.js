// ============================================================================
// Plaggo MIP — Animación interactiva de navegación estilo "araña con hilo"
// Al hacer clic en cualquier opción de la barra lateral o riel, una pequeña
// araña minimalista dispara un hilo de seda hacia la opción elegida, corre
// por él, "jala" el módulo hacia el área principal y vuelve a posarse arriba.
// ============================================================================

const SVG_NS = 'http://www.w3.org/2000/svg';

let stageEl = null;
let anchorThreadEl = null;
let fetchThreadEl = null;
let silkDotEl = null;
let actorEl = null;
let legsAEl = null;
let legsBEl = null;

let animToken = 0;
let rafId = null;
let spiderX = null;
let spiderY = null;
let spiderAngle = 0;
let useSpiderPull = false;
let resizeBound = false;

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(t) {
  const c1 = 1.3;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function ensureStage() {
  if (stageEl && document.body.contains(stageEl)) return stageEl;

  stageEl = createSvgEl('svg', {
    id: 'plaggo-spider-stage',
    'aria-hidden': 'true'
  });

  // Hilo vertical sutil desde el borde superior del panel principal al descanso
  anchorThreadEl = createSvgEl('path', {
    class: 'spider-thread spider-anchor-thread',
    d: ''
  });

  // Hilo diagonal dinámico que se dispara hacia el botón seleccionado
  fetchThreadEl = createSvgEl('path', {
    class: 'spider-thread spider-fetch-thread',
    d: ''
  });

  // Punto de anclaje de la seda en la opción seleccionada
  silkDotEl = createSvgEl('circle', {
    class: 'spider-silk-dot',
    r: '2.4',
    cx: '0',
    cy: '0',
    opacity: '0'
  });

  // Araña geométrica minimalista (26×26 centrada en 0,0)
  actorEl = createSvgEl('g', {
    id: 'plaggo-spider-actor',
    opacity: '0'
  });

  legsAEl = createSvgEl('g', { class: 'spider-legs spider-legs-a' });
  legsBEl = createSvgEl('g', { class: 'spider-legs spider-legs-b' });

  // Grupo A (4 patas alternadas)
  const pathsA = [
    'M -2.2 -2.6 L -6.8 -5.4 L -9.8 -9.2',
    'M -2.6 0.6 L -7.6 1.4 L -10.8 4.6',
    'M 2.4 -1.0 L 7.4 -1.4 L 10.6 -4.4',
    'M 2.2 2.2 L 6.6 5.2 L 9.2 9.4'
  ];
  // Grupo B (4 patas alternadas opuestas)
  const pathsB = [
    'M -2.4 -1.0 L -7.4 -1.4 L -10.6 -4.4',
    'M -2.2 2.2 L -6.6 5.2 L -9.2 9.4',
    'M 2.2 -2.6 L 6.8 -5.4 L 9.8 -9.2',
    'M 2.6 0.6 L 7.6 1.4 L 10.8 4.6'
  ];

  pathsA.forEach((d) => legsAEl.appendChild(createSvgEl('path', { d })));
  pathsB.forEach((d) => legsBEl.appendChild(createSvgEl('path', { d })));

  // Pedipalpos / antenitas frontales discretas
  const palps = createSvgEl('path', {
    class: 'spider-legs',
    d: 'M -1.4 -4.8 L -2.6 -7.4 M 1.4 -4.8 L 2.6 -7.4'
  });

  // Abdomen y cefalotórax
  const abdomen = createSvgEl('ellipse', {
    class: 'spider-body',
    cx: '0',
    cy: '3.2',
    rx: '4.1',
    ry: '5.0'
  });
  const gloss = createSvgEl('ellipse', {
    class: 'spider-gloss',
    cx: '-1.3',
    cy: '2.0',
    rx: '1.1',
    ry: '2.1',
    transform: 'rotate(-16 -1.3 2.0)'
  });
  const head = createSvgEl('circle', {
    class: 'spider-body',
    cx: '0',
    cy: '-2.5',
    r: '2.9'
  });

  actorEl.appendChild(legsAEl);
  actorEl.appendChild(legsBEl);
  actorEl.appendChild(palps);
  actorEl.appendChild(abdomen);
  actorEl.appendChild(gloss);
  actorEl.appendChild(head);

  stageEl.appendChild(anchorThreadEl);
  stageEl.appendChild(fetchThreadEl);
  stageEl.appendChild(silkDotEl);
  stageEl.appendChild(actorEl);

  document.body.appendChild(stageEl);

  if (!resizeBound) {
    resizeBound = true;
    window.addEventListener('resize', () => {
      if (!rafId && actorEl && actorEl.getAttribute('opacity') !== '0') {
        syncSpiderPerch();
      }
    });
  }

  return stageEl;
}

function getPerchCoords() {
  const topbar = document.querySelector('.topbar');
  const mainArea = document.querySelector('.main-area');
  const shell = document.querySelector('.app-shell');

  if (!topbar || !mainArea || !shell || shell.classList.contains('tech-mode')) {
    return null;
  }

  const topRect = topbar.getBoundingClientRect();
  const mainRect = mainArea.getBoundingClientRect();
  const isMobile = window.innerWidth <= 960;

  const anchorX = isMobile ? Math.max(24, Math.min(window.innerWidth - 36, mainRect.left + 22)) : Math.max(66, mainRect.left + 16);
  const anchorY = Math.max(0, topRect.bottom);
  const perchX = anchorX;
  const perchY = anchorY + 18;

  return { anchorX, anchorY, perchX, perchY };
}

function drawSpider(x, y, angleDeg, legPhase = 0, scale = 1) {
  spiderX = x;
  spiderY = y;
  spiderAngle = angleDeg;

  actorEl.setAttribute('opacity', '1');
  actorEl.setAttribute(
    'transform',
    `translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${angleDeg.toFixed(1)}) scale(${scale.toFixed(3)})`
  );

  const swing = Math.sin(legPhase) * 9.5;
  legsAEl.setAttribute('transform', `rotate(${swing.toFixed(2)} 0 0)`);
  legsBEl.setAttribute('transform', `rotate(${(-swing).toFixed(2)} 0 0)`);
}

function drawCurveThread(el, x1, y1, x2, y2, bow = 0, opacity = 1) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 + bow;
  el.setAttribute('d', `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
  el.setAttribute('opacity', opacity.toFixed(3));
}

function drawAnchorThread(anchorX, anchorY, sx, sy, sway = 0, opacity = 1) {
  drawCurveThread(anchorThreadEl, anchorX, anchorY, sx, sy, sway, opacity);
}

function calcHeadingDeg(dx, dy) {
  // En nuestro SVG, la cabeza apunta hacia -Y (arriba), así que +90° convierte atan2 a rotación visual
  return (Math.atan2(dy, dx) * 180) / Math.PI + 90;
}

function shortestAngleDelta(fromDeg, toDeg) {
  let d = ((toDeg - fromDeg + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

function cancelActiveAnim() {
  animToken += 1;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

export function consumeSpiderPull() {
  const flag = useSpiderPull;
  useSpiderPull = false;
  return flag;
}

export function hideSpider() {
  cancelActiveAnim();
  if (!stageEl) return;
  actorEl.setAttribute('opacity', '0');
  anchorThreadEl.setAttribute('opacity', '0');
  fetchThreadEl.setAttribute('opacity', '0');
  silkDotEl.setAttribute('opacity', '0');
}

export function syncSpiderPerch() {
  // No dejar la araña estática en reposo; solo aparece durante la animación de barra lateral
  if (rafId === null) {
    hideSpider();
  }
}

export function playSpiderNavigation(btnEl, onCommitNavigate, options = {}) {
  const { sameRoute = false } = options;

  if (!btnEl) {
    useSpiderPull = false;
    if (typeof onCommitNavigate === 'function') onCommitNavigate();
    return;
  }

  ensureStage();
  const initialPerch = getPerchCoords();
  if (!initialPerch) {
    useSpiderPull = false;
    if (typeof onCommitNavigate === 'function') onCommitNavigate();
    return;
  }

  const rect = btnEl.getBoundingClientRect();
  const targetX = Math.max(14, Math.min(window.innerWidth - 20, rect.right - 14));
  const targetY = Math.max(14, Math.min(window.innerHeight - 20, rect.top + rect.height / 2));

  // Efecto táctil breve en la opción seleccionada
  btnEl.classList.remove('spider-target-tug');
  void btnEl.offsetWidth;
  btnEl.classList.add('spider-target-tug');
  setTimeout(() => btnEl.classList.remove('spider-target-tug'), 380);

  // Punto de partida: posición actual en vivo (para clics rápidos sucesivos)
  const startX = spiderX !== null && actorEl.getAttribute('opacity') !== '0' ? spiderX : initialPerch.perchX;
  const startY = spiderY !== null && actorEl.getAttribute('opacity') !== '0' ? spiderY : initialPerch.perchY;
  const startAngle = spiderAngle || 180;

  cancelActiveAnim();
  const myToken = animToken;

  const t1End = 195;   // Dispara hilo y corre hasta la opción elegida
  const t2End = 520;   // Jala el módulo hacia el área principal
  const t3End = 740;   // Asienta en su percha superior y recoge la seda

  let committed = false;
  let endPerch = initialPerch;
  const t0 = performance.now();

  const outAngle = calcHeadingDeg(targetX - startX, targetY - startY);
  const legOutDelta = shortestAngleDelta(startAngle, outAngle);

  function frame(now) {
    if (myToken !== animToken) return;
    const elapsed = now - t0;

    if (elapsed <= t1End) {
      const p = Math.min(1, elapsed / t1End);
      const e = easeOutCubic(p);
      const arcBow = Math.sin(p * Math.PI) * -18;

      const x = startX + (targetX - startX) * e;
      const y = startY + (targetY - startY) * e + arcBow * 0.45;
      const angle = startAngle + legOutDelta * Math.min(1, p * 2.1);

      // Hilo de seda dispara rápidamente al objetivo
      const silkReach = easeOutCubic(Math.min(1, p * 1.45));
      const sx = initialPerch.anchorX + (targetX - initialPerch.anchorX) * silkReach;
      const sy = initialPerch.anchorY + (targetY - initialPerch.anchorY) * silkReach;
      drawCurveThread(fetchThreadEl, initialPerch.anchorX, initialPerch.anchorY, sx, sy, Math.sin(p * Math.PI) * -14, 0.92);

      // Hilo vertical del techo sigue suavemente mientras arranca
      drawAnchorThread(initialPerch.anchorX, initialPerch.anchorY, x, y, Math.sin(p * Math.PI) * 10, Math.max(0.2, 1 - p * 0.7));

      silkDotEl.setAttribute('cx', targetX.toFixed(1));
      silkDotEl.setAttribute('cy', targetY.toFixed(1));
      silkDotEl.setAttribute('opacity', silkReach > 0.7 ? '0.9' : '0');

      const hopScale = 1 + Math.sin(p * Math.PI) * 0.10;
      drawSpider(x, y, angle, elapsed * 0.048, hopScale);
      rafId = requestAnimationFrame(frame);
      return;
    }

    if (!committed) {
      committed = true;
      if (!sameRoute && typeof onCommitNavigate === 'function') {
        useSpiderPull = true;
        onCommitNavigate();
      }
      endPerch = getPerchCoords() || initialPerch;
    }

    if (elapsed <= t2End) {
      const p = Math.min(1, (elapsed - t1End) / (t2End - t1End));
      const e = easeInOutCubic(p);

      // Regreso en arco suave hacia la esquina superior del nuevo módulo
      const cpX = (targetX + endPerch.perchX) / 2 + 24;
      const cpY = Math.min(targetY, endPerch.perchY) - 24;
      const inv = 1 - e;
      const x = inv * inv * targetX + 2 * inv * e * cpX + e * e * endPerch.perchX;
      const y = inv * inv * targetY + 2 * inv * e * cpY + e * e * endPerch.perchY;

      const returnAngle = calcHeadingDeg(endPerch.perchX - targetX, endPerch.perchY - targetY);
      const returnDelta = shortestAngleDelta(outAngle, returnAngle);
      const angle = outAngle + returnDelta * easeOutCubic(Math.min(1, p * 1.8));

      // La seda se tensa entre la opción recién clickeada y la araña que "jala" el módulo
      drawCurveThread(fetchThreadEl, targetX, targetY, x, y, Math.sin(p * Math.PI) * 16, Math.max(0, 0.92 * (1 - p * 0.55)));
      // Hilo superior reaparece conectando el anclaje del header a la araña
      drawAnchorThread(endPerch.anchorX, endPerch.anchorY, x, y, Math.sin(p * Math.PI) * -10, 0.35 + p * 0.65);

      silkDotEl.setAttribute('opacity', Math.max(0, 0.9 * (1 - p * 1.15)).toFixed(3));

      drawSpider(x, y, angle, elapsed * 0.052, 1.04 - p * 0.04);
      rafId = requestAnimationFrame(frame);
      return;
    }

    if (elapsed <= t3End) {
      const p = Math.min(1, (elapsed - t2End) / (t3End - t2End));
      const settle = easeOutBack(p);
      const bobY = Math.sin(p * Math.PI * 2.5) * (1 - p) * 5.5;
      const sway = Math.sin(p * Math.PI * 2) * (1 - p) * 7;

      const startSettleAngle = calcHeadingDeg(endPerch.perchX - targetX, endPerch.perchY - targetY);
      const restAngle = 180;
      const angle = startSettleAngle + shortestAngleDelta(startSettleAngle, restAngle) * Math.min(1, settle);

      const x = endPerch.perchX + sway * 0.35;
      const y = endPerch.perchY + bobY;
      const fadeOut = Math.max(0, 1 - Math.max(0, (p - 0.45) / 0.55));

      drawAnchorThread(endPerch.anchorX, endPerch.anchorY, x, y, sway, fadeOut);
      fetchThreadEl.setAttribute('opacity', Math.max(0, 0.35 * (1 - p)).toFixed(3));
      silkDotEl.setAttribute('opacity', '0');

      drawSpider(x, y, angle, (1 - p) * Math.sin(p * 12) * 0.25, 1);
      actorEl.setAttribute('opacity', fadeOut.toFixed(3));
      rafId = requestAnimationFrame(frame);
      return;
    }

    // Al terminar la animación, ocultar la araña para que no quede estática
    rafId = null;
    hideSpider();
  }

  rafId = requestAnimationFrame(frame);
}
