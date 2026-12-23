// ============================================================================
// Plaggo MIP — Animación estilo "Genio / Aladino" para botones de eliminar
// 1. La tapa del bote de basura se levanta desde su bisagra izquierda.
// 2. Un clon flotante de la fila/tarjeta se afina en embudo y es aspirado
//    directo hacia la boca del bote (sobrevive a re-renders de tabla/nube).
// 3. La tapa se cierra con un pequeño rebote y se limpia el overlay.
// Respeta window.confirm: si el usuario pulsa "Cancelar", no ocurre nada.
// ============================================================================

let initialized = false;
let activeConfirmRestore = null;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function findSuctionTarget(btn) {
  const row = btn.closest('tr');
  if (row) return row;

  const card = btn.closest('.card, .photo-card, .wo-slot-card, .device-reading-row, .quote-item-row, .checklist-item, .audit-doc-card');
  if (card) {
    const r = card.getBoundingClientRect();
    if (r.height > 24 && r.height < window.innerHeight * 0.68 && r.width < window.innerWidth * 0.96) {
      return card;
    }
  }

  // Fallback limpio: si es un botón de encabezado (ej. "Limpiar todo"), succiona un chip del botón sin encoger toda la página
  return btn;
}

function resolveOpaqueBg(el) {
  let node = el;
  while (node && node !== document.documentElement) {
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
      return bg;
    }
    node = node.parentElement;
  }
  const theme = document.documentElement.getAttribute('data-theme');
  if (theme === 'dark') return '#161b24';
  if (theme === 'warm') return '#fbf5e4';
  return '#ffffff';
}

function buildGhostElement(targetEl, rect) {
  const ghostWrap = document.createElement('div');
  ghostWrap.className = 'trash-ghost-item';
  ghostWrap.setAttribute('aria-hidden', 'true');
  ghostWrap.style.left = `${rect.left}px`;
  ghostWrap.style.top = `${rect.top}px`;
  ghostWrap.style.width = `${rect.width}px`;
  ghostWrap.style.height = `${rect.height}px`;
  ghostWrap.style.backgroundColor = resolveOpaqueBg(targetEl);

  if (targetEl.tagName === 'TR') {
    const table = document.createElement('table');
    table.className = 'trash-ghost-table';
    table.style.width = `${rect.width}px`;
    const tbody = document.createElement('tbody');
    const rowClone = targetEl.cloneNode(true);
    rowClone.removeAttribute('id');

    const origCells = targetEl.children;
    const cloneCells = rowClone.children;
    for (let i = 0; i < origCells.length && i < cloneCells.length; i += 1) {
      const cr = origCells[i].getBoundingClientRect();
      const cs = getComputedStyle(origCells[i]);
      cloneCells[i].style.width = `${cr.width}px`;
      cloneCells[i].style.minWidth = `${cr.width}px`;
      cloneCells[i].style.maxWidth = `${cr.width}px`;
      cloneCells[i].style.padding = cs.padding;
      cloneCells[i].style.fontSize = cs.fontSize;
      cloneCells[i].style.color = cs.color;
      cloneCells[i].style.verticalAlign = cs.verticalAlign;
      cloneCells[i].removeAttribute('id');
    }
    rowClone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    tbody.appendChild(rowClone);
    table.appendChild(tbody);
    ghostWrap.appendChild(table);
    ghostWrap.style.borderRadius = '12px';
  } else {
    const clone = targetEl.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    clone.style.margin = '0';
    clone.style.width = '100%';
    clone.style.height = '100%';
    clone.style.boxSizing = 'border-box';
    ghostWrap.appendChild(clone);
    const cs = getComputedStyle(targetEl);
    ghostWrap.style.borderRadius = cs.borderRadius || '12px';
  }

  return ghostWrap;
}

function buildFloatingBin(btn, svgRect) {
  const bin = document.createElement('div');
  bin.className = 'trash-ghost-bin';
  bin.setAttribute('aria-hidden', 'true');

  const size = Math.max(36, Math.round(Math.max(svgRect.width, svgRect.height) + 20));
  const cx = svgRect.left + svgRect.width / 2;
  const cy = svgRect.top + svgRect.height / 2;

  bin.style.width = `${size}px`;
  bin.style.height = `${size}px`;
  bin.style.left = `${cx - size / 2}px`;
  bin.style.top = `${cy - size / 2}px`;

  const ring = document.createElement('span');
  ring.className = 'trash-ghost-ring';
  bin.appendChild(ring);

  const svg = btn.querySelector('svg');
  if (svg) {
    const svgClone = svg.cloneNode(true);
    svgClone.setAttribute('width', String(Math.max(18, Math.round(svgRect.width + 4))));
    svgClone.setAttribute('height', String(Math.max(18, Math.round(svgRect.height + 4))));
    bin.appendChild(svgClone);
  }

  return { bin, mouthX: cx, mouthY: cy };
}

function runGenieSuction(snapshot) {
  if (!snapshot || !snapshot.ghost) return;

  const { ghost, targetRect, bin, mouthX, mouthY, isSelfBtn } = snapshot;

  document.body.appendChild(ghost);
  document.body.appendChild(bin);

  // Fase 1: abre la tapa del bote flotante
  requestAnimationFrame(() => {
    bin.classList.add('is-open');
  });

  // Centro del objeto clonado y lado más cercano al bote
  const cx = targetRect.left + targetRect.width / 2;
  const cy = targetRect.top + targetRect.height / 2;
  const dx = mouthX - cx;
  const dy = mouthY - cy;

  const binOnRight = mouthX >= cx;
  const relMouthY = Math.max(12, Math.min(88, ((mouthY - targetRect.top) / Math.max(1, targetRect.height)) * 100));

  const suctionStart = 110;
  const suctionDur = isSelfBtn ? 500 : 720;
  const t0 = performance.now();

  function step(now) {
    const elapsed = now - t0;

    if (elapsed < suctionStart) {
      // Anticipación suave: el elemento se despega un poco mientras se abre la tapa
      const p = elapsed / suctionStart;
      const lift = Math.sin(p * Math.PI * 0.5);
      ghost.style.transformOrigin = `${binOnRight ? '92%' : '8%'} ${relMouthY.toFixed(1)}%`;
      ghost.style.transform = `perspective(900px) translate3d(0, ${(-lift * 8).toFixed(1)}px, 0) scale(${(1 - lift * 0.03).toFixed(4)}) rotate(${((binOnRight ? -1 : 1) * lift * 2.5).toFixed(2)}deg)`;
      requestAnimationFrame(step);
      return;
    }

    const p = Math.min(1, (elapsed - suctionStart) / suctionDur);
    // Curva fluida: permite apreciar el giro y el embudo sin "teletransportarse"
    const moveE = 0.38 * easeInOutCubic(p) + 0.62 * Math.pow(p, 2.05);
    const pinchE = easeOutCubic(Math.min(1, p * 1.25));
    const swirlE = 0.25 * p + 0.75 * Math.pow(p, 1.85);

    // Embudo estilo Genio / Aladino más marcado
    const nearTop = 0 + (relMouthY - 5) * pinchE;
    const nearBot = 100 - (95 - relMouthY) * pinchE;
    const farTop = 0 + (relMouthY - 16) * Math.pow(p, 1.7);
    const farBot = 100 - (84 - relMouthY) * Math.pow(p, 1.7);

    const clip = binOnRight
      ? `polygon(0% ${farTop.toFixed(1)}%, 100% ${nearTop.toFixed(1)}%, 100% ${nearBot.toFixed(1)}%, 0% ${farBot.toFixed(1)}%)`
      : `polygon(0% ${nearTop.toFixed(1)}%, 100% ${farTop.toFixed(1)}%, 100% ${farBot.toFixed(1)}%, 0% ${nearBot.toFixed(1)}%)`;

    // Arco suave: primero se eleva ligeramente sobre la boca del bote y luego cae girando
    const arcLiftY = Math.sin(p * Math.PI) * -44;
    const arcCurveX = Math.sin(p * Math.PI) * (binOnRight ? -16 : 16);

    const sx = Math.max(0.05, 1 - moveE * 0.95);
    const sy = Math.max(0.06, 1 - moveE * 0.92);

    // Giro en remolino claramente visible (hasta ~240° acelerando al entrar)
    const dir = binOnRight ? 1 : -1;
    const spinDeg = dir * swirlE * 240;
    const tiltX = Math.sin(p * Math.PI) * 28;
    const skewDeg = dir * Math.sin(p * Math.PI) * 14;

    const tx = dx * moveE + arcCurveX;
    const ty = dy * moveE + arcLiftY;
    const fade = p < 0.70 ? 1 : Math.max(0, 1 - (p - 0.70) / 0.30);

    ghost.style.clipPath = clip;
    ghost.style.webkitClipPath = clip;
    ghost.style.transformOrigin = '50% 50%';
    ghost.style.transform = `perspective(900px) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${spinDeg.toFixed(1)}deg) rotateX(${tiltX.toFixed(1)}deg) skewY(${skewDeg.toFixed(1)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    ghost.style.opacity = fade.toFixed(3);
    ghost.style.filter = p > 0.62 ? `blur(${((p - 0.62) * 3.0).toFixed(2)}px)` : 'none';

    if (p < 1) {
      requestAnimationFrame(step);
      return;
    }

    // Ya fue aspirado: quitar clon y cerrar tapa con rebote suave
    if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
    bin.classList.remove('is-open');
    bin.classList.add('is-closing');

    setTimeout(() => {
      bin.classList.add('is-done');
      setTimeout(() => {
        if (bin.parentNode) bin.parentNode.removeChild(bin);
      }, 240);
    }, 280);
  }

  requestAnimationFrame(step);
}

function captureSnapshot(btn) {
  const svg = btn.querySelector('svg');
  if (!svg) return null;

  const targetEl = findSuctionTarget(btn);
  const targetRect = targetEl.getBoundingClientRect();
  const svgRect = svg.getBoundingClientRect();
  if (targetRect.width < 12 || targetRect.height < 12) return null;

  const ghost = buildGhostElement(targetEl, targetRect);
  const { bin, mouthX, mouthY } = buildFloatingBin(btn, svgRect);

  return {
    ghost,
    targetRect,
    bin,
    mouthX,
    mouthY,
    isSelfBtn: targetEl === btn
  };
}

export function initTrashSuction() {
  if (initialized) return;
  initialized = true;

  // Listener en fase de captura: toma la foto visual de la fila/tarjeta antes de que se borre
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button, a');
    if (!btn || btn.disabled) return;
    if (btn.dataset.noSuction === '1' || btn.closest('[data-no-suction="1"]')) return;
    if (!btn.querySelector('.trash-lid')) return;

    // Restaura cualquier espía previo de window.confirm por seguridad
    if (activeConfirmRestore) {
      activeConfirmRestore();
      activeConfirmRestore = null;
    }

    const snapshot = captureSnapshot(btn);
    if (!snapshot) return;

    let decision = null; // null = no se usó window.confirm | true = aceptó | false = canceló
    const origConfirm = window.confirm;

    const restoreConfirm = () => {
      if (window.confirm === patchedConfirm) {
        window.confirm = origConfirm;
      }
      activeConfirmRestore = null;
    };

    const patchedConfirm = (...args) => {
      const result = origConfirm.apply(window, args);
      decision = Boolean(result);
      restoreConfirm();
      if (decision) {
        runGenieSuction(snapshot);
      }
      return result;
    };

    activeConfirmRestore = restoreConfirm;
    window.confirm = patchedConfirm;

    // Si el botón borra directo sin window.confirm, dispara la succión al terminar este clic
    setTimeout(() => {
      restoreConfirm();
      if (decision === null) {
        runGenieSuction(snapshot);
      }
    }, 0);
  }, true);
}
