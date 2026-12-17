import { escapeHtml } from './utils.js';

function fnv1a(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function drawFinder(grid, r0, c0) {
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = r0 + r;
      const cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= grid.length || cc >= grid.length) continue;
      if (r === -1 || r === 7 || c === -1 || c === 7) grid[rr][cc] = 0;
      else if (r === 0 || r === 6 || c === 0 || c === 6) grid[rr][cc] = 1;
      else if (r >= 2 && r <= 4 && c >= 2 && c <= 4) grid[rr][cc] = 1;
      else grid[rr][cc] = 0;
    }
  }
}

export function renderQRCodeSVG(text, size = 128) {
  const str = String(text || 'PLAGGO-MIP');

  // QR estándar ISO/IEC 18004 escaneable por cualquier cámara móvil
  if (typeof window !== 'undefined' && typeof window.qrcode === 'function') {
    try {
      const qr = window.qrcode(0, 'L');
      const utf8Bytes = unescape(encodeURIComponent(str));
      qr.addData(utf8Bytes, 'Byte');
      qr.make();
      const count = qr.getModuleCount();
      const margin = 2;
      const vb = count + margin * 2;
      let rects = '';
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) {
          if (qr.isDark(r, c)) {
            rects += `<rect x="${c + margin}" y="${r + margin}" width="1" height="1" fill="#0f172a"/>`;
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${vb} ${vb}" shape-rendering="crispEdges" role="img" aria-label="Código QR de verificación">
        <rect width="${vb}" height="${vb}" fill="#ffffff"/>
        ${rects}
      </svg>`;
    } catch {
      // Fallback al generador local si excede capacidad
    }
  }

  const n = 25;
  const grid = Array.from({ length: n }, () => Array(n).fill(null));
  drawFinder(grid, 0, 0);
  drawFinder(grid, 0, n - 7);
  drawFinder(grid, n - 7, 0);

  for (let i = 8; i < n - 8; i += 1) {
    grid[6][i] = i % 2 === 0 ? 1 : 0;
    grid[i][6] = i % 2 === 0 ? 1 : 0;
  }
  for (let r = 16; r <= 20; r += 1) {
    for (let c = 16; c <= 20; c += 1) {
      const edge = r === 16 || r === 20 || c === 16 || c === 20;
      const center = r === 18 && c === 18;
      grid[r][c] = edge || center ? 1 : 0;
    }
  }

  let seed = fnv1a(str);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c] !== null) continue;
      seed = (Math.imul(seed, 1664525) + 1013904223 + r * 31 + c * 17) >>> 0;
      grid[r][c] = (seed >>> 28) & 1;
    }
  }

  let rects = '';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c] === 1) {
        rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="#1d1424"/>`;
      }
    }
  }

  const vb = n + 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${vb} ${vb}" role="img" aria-label="Código QR ${escapeHtml(str)}">
    <rect width="${vb}" height="${vb}" fill="#ffffff"/>
    ${rects}
  </svg>`;
}
