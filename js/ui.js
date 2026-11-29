// Small UI helpers: escaping, click routing, bottom sheets, toasts, PIN pad.
import { sound, haptic } from './fx.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------- click routing ----------
// Elements with data-action="name" call the handler registered for the current
// screen (or the open sheet, which takes priority).

let screenActions = {};
let sheetActions = null;

export function setScreenActions(actions) {
  screenActions = actions;
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const name = el.dataset.action;
  const handler = (sheetActions && sheetActions[name]) || screenActions[name];
  if (handler) {
    e.preventDefault();
    handler(el, e);
  }
});

// ---------- bottom sheet ----------

let sheetEl = null;

export function openSheet(html, actions = {}, { dismissable = true, className = '' } = {}) {
  closeSheet();
  sheetEl = document.createElement('div');
  sheetEl.className = 'sheet-backdrop';
  sheetEl.innerHTML = `<div class="sheet ${className}" role="dialog" aria-modal="true">${html}</div>`;
  if (dismissable) {
    sheetEl.addEventListener('click', (e) => {
      if (e.target === sheetEl) closeSheet();
    });
  }
  document.body.appendChild(sheetEl);
  void sheetEl.offsetWidth; // start the slide-in transition from the initial styles
  sheetEl.classList.add('open');
  sheetActions = { 'close-sheet': () => closeSheet(), ...actions };
  return sheetEl.querySelector('.sheet');
}

export function closeSheet() {
  if (!sheetEl) return;
  const el = sheetEl;
  sheetEl = null;
  sheetActions = null;
  el.classList.remove('open');
  setTimeout(() => el.remove(), 250);
}

export function sheetOpen() {
  return !!sheetEl;
}

// Promise-based confirm in a sheet.
export function confirmSheet({ title, body = '', yes = 'Yes', no = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    openSheet(
      `<h2>${esc(title)}</h2>${body ? `<p class="muted">${body}</p>` : ''}
       <div class="sheet-buttons">
         <button class="btn ghost" data-action="no">${esc(no)}</button>
         <button class="btn ${danger ? 'danger' : 'primary'}" data-action="yes">${esc(yes)}</button>
       </div>`,
      {
        yes: () => { closeSheet(); resolve(true); },
        no: () => { closeSheet(); resolve(false); },
        'close-sheet': () => { closeSheet(); resolve(false); },
      },
    );
  });
}

// ---------- toast ----------

export function toast(msg, ms = 2200) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  void el.offsetWidth;
  el.classList.add('show');
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

// ---------- PIN pad ----------
// onComplete(pin) resolves to true (accepted), null (move to next step quietly),
// or a string error message.

export function pinPadHTML(title, subtitle = '') {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  return `
    <div class="pinpad">
      <h2 class="pin-title">${esc(title)}</h2>
      <p class="pin-sub muted">${esc(subtitle)}</p>
      <div class="pin-dots">${'<span></span>'.repeat(6)}</div>
      <p class="pin-error" aria-live="polite"></p>
      <div class="keys">
        ${keys.map((k) => (k === '' ? '<span></span>' : `<button class="key" data-pin-key="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>`)).join('')}
      </div>
    </div>`;
}

export function bindPinPad(root, onComplete) {
  let pin = '';
  let busy = false;
  const dots = root.querySelectorAll('.pin-dots span');
  const err = root.querySelector('.pin-error');
  const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
  root.addEventListener('click', async (e) => {
    const k = e.target.closest('[data-pin-key]')?.dataset.pinKey;
    if (!k || busy) return;
    sound('tap');
    haptic(5);
    err.textContent = '';
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (pin.length < 6) pin += k;
    draw();
    if (pin.length === 6) {
      busy = true;
      const result = await onComplete(pin);
      busy = false;
      if (result === null) {
        pin = '';
        draw();
      } else if (result !== true) {
        err.textContent = typeof result === 'string' ? result : '';
        root.querySelector('.pin-dots').classList.add('shake');
        setTimeout(() => root.querySelector('.pin-dots')?.classList.remove('shake'), 400);
        sound('nope');
        pin = '';
        draw();
      }
    }
  });
  return {
    reset(title, subtitle) {
      pin = '';
      draw();
      if (title != null) root.querySelector('.pin-title').textContent = title;
      if (subtitle != null) root.querySelector('.pin-sub').textContent = subtitle;
    },
  };
}

// ---------- number pad ----------
// Big keypad for prices and answers. Keeps the typed value as a string.

export function numPadHTML({ decimal = true } = {}) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', decimal ? '.' : '', '0', '⌫'];
  return `<div class="keys numpad">
    ${keys.map((k) => (k === '' ? '<span></span>' : `<button class="key" data-num-key="${k}" aria-label="${k === '⌫' ? 'Delete' : k === '.' ? 'Point' : k}">${k}</button>`)).join('')}
  </div>`;
}

export function bindNumPad(root, { onChange, maxInt = 3, maxDec = 2 } = {}) {
  let value = '';
  root.addEventListener('click', (e) => {
    const k = e.target.closest('[data-num-key]')?.dataset.numKey;
    if (!k) return;
    const [int, dec] = value.split('.');
    let next = value;
    if (k === '⌫') next = value.slice(0, -1);
    else if (k === '.') {
      if (dec === undefined) next = (value || '0') + '.';
    } else if (dec !== undefined) {
      if (dec.length < maxDec) next = value + k;
    } else if (int === '0') next = k;
    else if (int.length < maxInt) next = value + k;
    if (next === value) {
      sound('nope');
      return;
    }
    sound('tap');
    haptic(5);
    value = next;
    onChange?.(value);
  });
  return {
    get value() {
      return value;
    },
    clear() {
      value = '';
      onChange?.(value);
    },
  };
}
