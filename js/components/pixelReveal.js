// ============================================================================
// Plaggo MIP — Animación de barrido en cuadrícula de píxeles (estilo 642.mp4)
// Unifica la transición al cambiar de módulo en la barra lateral y al abrir
// cualquier ventana emergente (modal): bloques verde-lima suben en escalera
// orgánica desde abajo y se disuelven revelando el contenido limpio detrás.
// ============================================================================

const activeAnimations = new WeakMap();
let nextModulePixelReveal = false;

export function markNextModulePixelReveal() {
  nextModulePixelReveal = true;
}

export function consumeModulePixelReveal() {
  const flag = nextModulePixelReveal;
  nextModulePixelReveal = false;
  return flag;
}

function getPalette() {
  const theme = document.documentElement.getAttribute('data-theme');
  const primary = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#0a14a8';
  if (theme === 'dark') {
    return [primary, '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa'];
  }
  return [primary, '#1628c4', '#1d4ed8', '#2563eb', '#3b82f6'];
}

function cleanupContainer(containerEl) {
  const prev = activeAnimations.get(containerEl);
  if (prev) {
    cancelAnimationFrame(prev.rafId);
    if (prev.canvas && prev.canvas.parentNode) {
      prev.canvas.parentNode.removeChild(prev.canvas);
    }
    activeAnimations.delete(containerEl);
  }
}

export function playPixelReveal(containerEl, options = {}) {
  if (!containerEl) return;

  const variant = options.variant === 'modal' ? 'modal' : 'module';
  const cellSize = variant === 'modal' ? 26 : 36;
  const totalDuration = variant === 'modal' ? 480 : 450;

  cleanupContainer(containerEl);

  const rect = containerEl.getBoundingClientRect();
  const width = Math.max(120, Math.round(rect.width));
  const maxVisibleHeight = variant === 'modal'
    ? Math.max(120, Math.round(rect.height))
    : Math.max(240, Math.min(Math.round(rect.height || window.innerHeight), Math.round(window.innerHeight - Math.max(0, rect.top) + 40)));

  if (width < 40 || maxVisibleHeight < 40) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement('canvas');
  canvas.className = 'pixel-reveal-canvas';
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(maxVisibleHeight * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${maxVisibleHeight}px`;

  containerEl.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(dpr, dpr);

  const cols = Math.ceil(width / cellSize);
  const rows = Math.ceil(maxVisibleHeight / cellSize);
  const palette = getPalette();

  // Precalcula cada bloque con su retardo orgánico de abajo hacia arriba (642.mp4)
  const cells = [];
  for (let r = 0; r < rows; r += 1) {
    const bottomNorm = 1 - (r / Math.max(1, rows - 1)); // 0 = abajo, 1 = arriba
    for (let c = 0; c < cols; c += 1) {
      const jitter = (Math.random() - 0.5) * 0.28;
      const enterAt = Math.max(0, Math.min(0.42, bottomNorm * 0.34 + jitter * 0.28));
      const exitAt = Math.max(enterAt + 0.14, Math.min(0.92, 0.44 + bottomNorm * 0.36 + (Math.random() - 0.5) * 0.18));
      const color = palette[Math.floor(Math.random() * palette.length)];
      cells.push({
        x: c * cellSize,
        y: r * cellSize,
        enterAt,
        exitAt,
        color
      });
    }
  }

  const startTime = performance.now();
  const state = { rafId: 0, canvas };
  activeAnimations.set(containerEl, state);

  function drawFrame(now) {
    if (activeAnimations.get(containerEl) !== state) return;
    const t = Math.min(1, (now - startTime) / totalDuration);

    ctx.clearRect(0, 0, width, maxVisibleHeight);

    let anyVisible = false;
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      if (t < cell.enterAt) continue;

      let alpha = 0;
      let scale = 1;
      if (t < cell.exitAt) {
        const enterP = Math.min(1, (t - cell.enterAt) / 0.12);
        alpha = enterP * (variant === 'modal' ? 0.94 : 0.88);
        scale = 0.72 + enterP * 0.28;
      } else {
        const exitP = Math.min(1, (t - cell.exitAt) / 0.16);
        alpha = (1 - exitP) * (variant === 'modal' ? 0.94 : 0.88);
        scale = 1 - exitP * 0.22;
      }

      if (alpha <= 0.01) continue;
      anyVisible = true;

      const drawSize = cellSize * scale + 0.6;
      const offset = (cellSize - drawSize) / 2;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = cell.color;
      ctx.fillRect(cell.x + offset, cell.y + offset, drawSize, drawSize);
    }

    ctx.globalAlpha = 1;

    if (t < 1 && (anyVisible || t < 0.5)) {
      state.rafId = requestAnimationFrame(drawFrame);
    } else {
      cleanupContainer(containerEl);
    }
  }

  state.rafId = requestAnimationFrame(drawFrame);
}
