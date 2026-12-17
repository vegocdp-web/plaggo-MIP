/**
 * Inicializa un recuadro <canvas> táctil para firmas digitales usando Pointer Events.
 */
export function createSignaturePad(canvasEl, { initialDataUrl = '', onChange = null } = {}) {
  const ctx = canvasEl.getContext('2d');
  let drawing = false;
  let hasStroke = Boolean(initialDataUrl);

  function drawContainedImage(dataUrl) {
    const rect = canvasEl.getBoundingClientRect();
    const width = Math.max(260, Math.round(rect.width || 320));
    const height = Math.max(130, Math.round(rect.height || 150));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    if (!dataUrl) {
      hasStroke = false;
      return;
    }
    const img = new Image();
    img.onload = () => {
      const pad = 8;
      const availW = Math.max(1, width - pad * 2);
      const availH = Math.max(1, height - pad * 2);
      const scale = Math.min(availW / Math.max(1, img.width), availH / Math.max(1, img.height));
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, dx, dy, dw, dh);
      hasStroke = true;
    };
    img.src = dataUrl;
  }

  function setupCanvas() {
    const rect = canvasEl.getBoundingClientRect();
    const width = Math.max(260, Math.round(rect.width || 320));
    const height = Math.max(130, Math.round(rect.height || 150));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvasEl.width = width * dpr;
    canvasEl.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (initialDataUrl) {
      drawContainedImage(initialDataUrl);
    }
  }

  function getPos(e) {
    const rect = canvasEl.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  canvasEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvasEl.setPointerCapture(e.pointerId);
    drawing = true;
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  });

  canvasEl.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    e.preventDefault();
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    hasStroke = true;
  });

  function stopDrawing(e) {
    if (!drawing) return;
    drawing = false;
    try {
      canvasEl.releasePointerCapture(e.pointerId);
    } catch {
      // Ignorar si ya fue liberado
    }
    if (typeof onChange === 'function') {
      onChange(hasStroke ? canvasEl.toDataURL('image/png') : '');
    }
  }

  canvasEl.addEventListener('pointerup', stopDrawing);
  canvasEl.addEventListener('pointercancel', stopDrawing);

  setupCanvas();

  return {
    clear() {
      const rect = canvasEl.getBoundingClientRect();
      const width = Math.max(260, Math.round(rect.width || 320));
      const height = Math.max(130, Math.round(rect.height || 150));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      hasStroke = false;
      if (typeof onChange === 'function') onChange('');
    },
    setImage(dataUrl) {
      drawContainedImage(dataUrl);
      if (typeof onChange === 'function') onChange(dataUrl || '');
    },
    isEmpty() {
      return !hasStroke;
    },
    toDataURL() {
      return hasStroke ? canvasEl.toDataURL('image/png') : '';
    }
  };
}
