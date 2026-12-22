// ============================================================================
// Plaggo MIP — Cajas de texto y verificador estilo loggin.mp4
// 1. enhanceLoginInputs(root): convierte correo, contraseña y PIN en cajas
//    mate minimalistas donde cada letra o número sale suavemente desde abajo.
// 2. startLoginVerifier(input): al enviar, fusiona 6 celdas, descifra
//    caracteres aleatorios y revela "ACCESO" (verde) o "NEGADO" (rojo).
// ============================================================================

const SCRAMBLE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789$!%#&?';
const PASS_WORD = 'ACCESO';
const FAIL_WORD = 'NEGADO';

function randomChar() {
  return SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)];
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function diffInsertedRange(prev, next) {
  if (next.length <= prev.length) return { start: -1, end: -1 };
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) {
    start += 1;
  }
  let prevEnd = prev.length - 1;
  let nextEnd = next.length - 1;
  while (prevEnd >= start && nextEnd >= start && prev[prevEnd] === next[nextEnd]) {
    prevEnd -= 1;
    nextEnd -= 1;
  }
  return { start, end: nextEnd + 1 };
}

export function enhanceLoginInputs(rootEl) {
  if (!rootEl) return;
  const inputs = rootEl.querySelectorAll('input.login-input');

  inputs.forEach((inputEl) => {
    if (inputEl.dataset.riseEnhanced === '1') return;
    if (inputEl.type === 'hidden' || inputEl.type === 'checkbox' || inputEl.type === 'radio') return;
    inputEl.dataset.riseEnhanced = '1';

    const isPassword = inputEl.type === 'password';
    const placeholder = inputEl.getAttribute('placeholder') || '';

    const wrap = document.createElement('div');
    wrap.className = 'login-rise-field';
    if (inputEl.classList.contains('mono')) {
      wrap.classList.add('is-mono');
    }

    const mirror = document.createElement('div');
    mirror.className = 'login-rise-mirror';
    mirror.setAttribute('aria-hidden', 'true');

    const track = document.createElement('div');
    track.className = 'login-rise-track';
    mirror.appendChild(track);

    const parent = inputEl.parentNode;
    parent.insertBefore(wrap, inputEl);
    wrap.appendChild(inputEl);
    wrap.appendChild(mirror);

    let prevValue = inputEl.value || '';
    let maskTimerMap = new Map();
    let activeRevealSet = new Set();

    function checkIsAutofilled() {
      try {
        if (inputEl.matches(':-webkit-autofill')) return true;
      } catch (_) {}
      try {
        if (inputEl.matches(':autofill')) return true;
      } catch (_) {}
      return false;
    }

    function syncAutofillState() {
      const autofilled = checkIsAutofilled();
      wrap.classList.toggle('is-autofilled', autofilled);
      if (autofilled) {
        clearRevealTimers();
        prevValue = inputEl.value || '';
        return true;
      }
      return false;
    }

    function clearRevealTimers() {
      maskTimerMap.forEach((t) => clearTimeout(t));
      maskTimerMap.clear();
      activeRevealSet.clear();
    }

    function syncScroll() {
      const sl = inputEl.scrollLeft || 0;
      track.style.transform = `translateX(${-sl}px)`;
    }

    function renderMirror(inserted = { start: -1, end: -1 }, animate = false) {
      const val = inputEl.value || '';
      const isFocused = document.activeElement === inputEl;
      const selStart = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
      const selEnd = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : val.length;
      const hasSelection = isFocused && selEnd > selStart;

      track.innerHTML = '';

      if (!val.length) {
        if (isFocused) {
          const caret = document.createElement('span');
          caret.className = 'login-rise-caret';
          track.appendChild(caret);
        }
        if (placeholder) {
          const ph = document.createElement('span');
          ph.className = 'login-rise-placeholder';
          ph.textContent = isPassword ? '••••••' : placeholder;
          track.appendChild(ph);
        }
        syncScroll();
        return;
      }

      for (let i = 0; i < val.length; i += 1) {
        if (isFocused && !hasSelection && i === selStart) {
          const caret = document.createElement('span');
          caret.className = 'login-rise-caret';
          track.appendChild(caret);
        }

        const span = document.createElement('span');
        span.className = 'login-rise-char';
        const isNewlyInserted = animate && i >= inserted.start && i < inserted.end;

        const ch = val[i];
        const showPlain = !isPassword || activeRevealSet.has(i);
        if (ch === ' ') {
          span.textContent = '\u00a0';
        } else {
          span.textContent = showPlain ? ch : '•';
          if (isPassword && !showPlain) {
            span.classList.add('is-dot');
          }
        }

        if (isNewlyInserted) {
          span.classList.add('is-entering');
        }
        if (hasSelection && i >= selStart && i < selEnd) {
          span.classList.add('is-selected');
        }

        track.appendChild(span);
      }

      if (isFocused && !hasSelection && selStart >= val.length) {
        const caret = document.createElement('span');
        caret.className = 'login-rise-caret';
        track.appendChild(caret);
      }

      syncScroll();
    }

    inputEl.addEventListener('input', () => {
      if (syncAutofillState()) return;
      const nextVal = inputEl.value || '';
      const inserted = diffInsertedRange(prevValue, nextVal);
      const addedCount = inserted.end > inserted.start ? inserted.end - inserted.start : 0;

      // Si se pegaron muchos caracteres en contraseña, no revelar texto plano
      if (isPassword) {
        clearRevealTimers();
        if (addedCount === 1 && inserted.start >= 0) {
          const idx = inserted.start;
          activeRevealSet.add(idx);
          const timer = setTimeout(() => {
            activeRevealSet.delete(idx);
            maskTimerMap.delete(idx);
            renderMirror({ start: -1, end: -1 }, false);
          }, 360);
          maskTimerMap.set(idx, timer);
        }
      }

      prevValue = nextVal;
      renderMirror(inserted, addedCount > 0 && addedCount <= 3);
    });

    inputEl.addEventListener('change', () => {
      if (syncAutofillState()) return;
      prevValue = inputEl.value || '';
      renderMirror({ start: -1, end: -1 }, false);
    });

    inputEl.addEventListener('animationstart', (e) => {
      if (e.animationName === 'plaggoAutofillDetect') {
        wrap.classList.add('is-autofilled');
        clearRevealTimers();
        prevValue = inputEl.value || '';
      }
    });

    inputEl.addEventListener('focus', () => {
      wrap.classList.add('is-focused');
      if (syncAutofillState()) return;
      renderMirror({ start: -1, end: -1 }, false);
    });

    inputEl.addEventListener('blur', () => {
      wrap.classList.remove('is-focused');
      clearRevealTimers();
      if (syncAutofillState()) return;
      renderMirror({ start: -1, end: -1 }, false);
    });

    ['keyup', 'click', 'select', 'scroll'].forEach((evt) => {
      inputEl.addEventListener(evt, () => {
        if (syncAutofillState()) return;
        if (evt === 'scroll') {
          syncScroll();
        } else {
          renderMirror({ start: -1, end: -1 }, false);
        }
      });
    });

    // Render inicial (conserva valores precargados como en Demo local)
    if (!syncAutofillState()) {
      renderMirror({ start: -1, end: -1 }, false);
    }

    // Revisión adicional para gestores de contraseñas que rellenan tras cargar
    [120, 450, 900].forEach((delay) => {
      setTimeout(() => {
        if (syncAutofillState()) return;
        if (inputEl.value !== prevValue) {
          prevValue = inputEl.value || '';
          renderMirror({ start: -1, end: -1 }, false);
        }
      }, delay);
    });
  });
}

export function startLoginVerifier(inputEl) {
  if (!inputEl || !inputEl.parentNode) {
    return {
      async resolve() {},
      destroy() {}
    };
  }

  // Si está envuelto en .login-rise-field, oculta todo el contenedor para evitar saltos
  const hostTarget = inputEl.closest('.login-rise-field') || inputEl;

  const bar = document.createElement('div');
  bar.className = 'login-verifier';
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');

  const cells = [];
  for (let i = 0; i < 6; i += 1) {
    const cell = document.createElement('span');
    cell.className = 'login-verifier-cell';
    cell.textContent = randomChar();
    bar.appendChild(cell);
    cells.push(cell);
  }

  const prevDisplay = hostTarget.style.display;
  hostTarget.style.display = 'none';
  hostTarget.parentNode.insertBefore(bar, hostTarget.nextSibling);

  requestAnimationFrame(() => {
    bar.classList.add('is-merged');
  });

  const startedAt = performance.now();
  let intervalId = setInterval(() => {
    for (let i = 0; i < cells.length; i += 1) {
      cells[i].textContent = randomChar();
    }
  }, 46);

  let destroyed = false;

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (bar.parentNode) bar.parentNode.removeChild(bar);
    hostTarget.style.display = prevDisplay;
  }

  async function resolve(ok) {
    if (destroyed) return;

    const minScramble = 460;
    const remaining = Math.max(0, minScramble - (performance.now() - startedAt));
    if (remaining > 0) await wait(remaining);
    if (destroyed) return;

    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }

    const word = ok ? PASS_WORD : FAIL_WORD;
    bar.classList.add(ok ? 'is-passed' : 'is-failed');

    for (let i = 0; i < cells.length; i += 1) {
      setTimeout(() => {
        if (!destroyed) {
          cells[i].textContent = word[i] || '';
          cells[i].classList.add('is-settled');
        }
      }, i * 38);
    }

    if (ok) {
      await wait(780);
      return;
    }

    await wait(520);
    if (destroyed) return;
    bar.classList.remove('is-merged');
    bar.classList.add('is-split-back');
    await wait(420);
    destroy();
  }

  return { resolve, destroy };
}
